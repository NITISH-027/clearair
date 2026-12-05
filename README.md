# ClearAir: urban air quality assistant

PromptWars Challenge 6, Urban Air Quality Assistant. Built for severe winter smog.

ClearAir reads the live air quality for a city (or GPS position), takes a short description of the user's day, and returns a plan for **routine**, **home air** and **lower-emission swaps**. Every step says why, and a mass-balance exposure model shows how many micrograms of PM2.5 each choice avoids. An optional Gemini layer rewrites the plan in plain language. If Gemini is off or fails, a rule-based plan is shown and labelled as such.

## Architecture

```mermaid
flowchart LR
  B[Browser UI<br/>public/] -->|POST /api/plan| S[server/app.js<br/>CSP, CORS allowlist, body cap,<br/>validation, rate limits]
  S --> V[shared/validate.js + sanitize.js]
  V --> A[server/air.js<br/>Open-Meteo geocode + AQI<br/>15 min TTL cache]
  V --> P[shared/planner.js<br/>rules + exposure.js model]
  A --> P
  P --> G{useAi and key and under rate limit?}
  G -->|yes| M[server/ai-plan.js<br/>Gemini, responseSchema,<br/>30 s timeout, 85 s budget,<br/>retry + model fallback chain<br/>15 min TTL cache]
  G -->|no| F[Labelled rule-based plan]
  M -->|invalid, timeout, API error| F
  M -->|valid JSON| R[Response: air + plan + ai]
  F --> R
  R --> B
```

## Project structure

```
server.js                 process entry point (reads PORT, starts the server)
server/
  config.js               ports, timeouts, rate limits, cache sizes, URLs, MIME types, security headers
  app.js                  builds the HTTP server and wires the pieces together
  routes.js               request routing: /healthz, /api/config, /api/plan, static files
  static.js               in-memory static file lookup and responses
  http.js                 JSON responses and bounded JSON body reading
  security.js             client key for rate limits, CORS allowlist
  request.js              validation of the POST /api/plan body
  errors.js               HttpError, ValidationError, NotFoundError, UpstreamApiError, RateLimitError, UpstreamError, AiError
  error-handler.js        the one place errors become HTTP responses
  logger.js               structured JSON logger (LOG_LEVEL)
  plan-service.js         air data + rule-based plan + optional Gemini plan, with fallback
  air.js                  Open-Meteo place lookup and air quality, cache in front
  upstream.js, retry.js   fetch JSON with timeout, retry with backoff
  cache.js, ratelimit.js  TTL cache with request coalescing, fixed-window limiter
  ai-config.js            Gemini models, budgets, response schema, system prompt
  ai-prompt.js            facts, prompt text and cache key for the model
  ai-validate.js          parsing and strict validation of the model answer
  ai-plan.js              Gemini calls: model order, schema and JSON-only modes, retries
shared/                   code that runs in the browser and on the server
  constants.js            AQI breakpoints, exposure coefficients, limits (with units and sources)
  aqi.js                  PM2.5 <-> AQI conversion and categories
  exposure.js             daily PM2.5 inhalation model
  actions.js              the rule-based action catalogue (sections, typedefs); the actions live in actions/routine.js, indoor.js, swaps.js, care.js
  planner.js              builds the plan from a profile and the air data
  validate.js, sanitize.js, util.js
  types.js                shared JSDoc types (profile, air, plan, response, Gemini block)
public/                   the page (index.html, styles.css, img/)
  js/app.js               page controller
  js/form-state.js        read, save and restore the form
  js/api.js, dom.js       server calls, tiny DOM helper
  js/render.js, render-forecast.js, render-method.js   results rendering
test/                     Node test runner suites (fake-dom.js is the stand-in browser for the page tests)
```

## Rubric mapping

| Parameter | Where it is addressed |
| --- | --- |
| Problem statement alignment | Routine, indoor-air and low-emission steps; tailored by city or GPS, commute, cooking fuel, windows, purifier CADR, children, older adults, asthma, pregnancy; each step has a Why and a measured effect (`shared/planner.js`) |
| Code quality | Small single-purpose ES modules (`server/`, `shared/`, `public/js/`), no runtime dependencies, pure planning and model code separated from I/O, JSDoc and cited formulas, ESLint with strict complexity rules (complexity 8, cognitive complexity 10, 35 lines per function, depth 3, 3 parameters) plus `eslint-plugin-sonarjs`, Prettier, `tsc --checkJs` with 0 errors, structured logger and one central error handler |
| Security | Strict CSP, CORS allowlist, per-route input validation and body cap, rate limits (plan 20/min, Gemini 8/min per client), prompt-injection defense, key only in env and header, `.env.example`, `.gitignore`, ESLint security plugin and Semgrep clean, `npm audit` 0 |
| Efficiency | 15 min TTL caches with in-flight de-duplication for AQI fetches and identical Gemini requests, preloaded static files, no runtime dependencies, repo well under 1 MB |
| Testing | 158 tests (unit, HTTP integration and the browser modules against a fake DOM) using the Node test runner, coverage gate in CI |
| Accessibility | Semantic landmarks, labelled fields, visible 3 px focus ring, text contrast 7:1 or better for body and muted text (measured), control borders 3:1, live region for results, reduced-motion support, decorative art hidden from screen readers, works without a mouse; axe 0 violations, Lighthouse 100 |

## Gemini pipeline (`server/ai-plan.js`, with `ai-config.js`, `ai-prompt.js`, `ai-validate.js`)

- Request: REST `generateContent` with `responseMimeType: application/json` and a `responseSchema`. The key is sent in the `x-goog-api-key` header, never in a URL or log. Model defaults to `gemini-3.5-flash-lite`; set `GEMINI_MODEL` to change it (`gemini-2.5-flash` and `gemini-2.5-flash-lite` are closed to new users). Schema mode comes first. If Google rejects the schema request (400) or is overloaded (5xx) after one retry, the same model is asked in JSON-only mode (schema described in the prompt) and the reply is validated by our own strict validator. If the model times out, answers 404, 429 or 5xx in both modes, the pipeline tries `gemini-3.8-flash` then `gemini-flash-latest` before falling back to the rule-based plan. Auth and bad-request errors (400, 401, 403) do not switch models (a timeout does: a hung model is skipped without a second wait).
- Output is parsed and **strictly validated** (types, lengths, step count). Malformed output is repaired where safe (code fences, text around the JSON, trailing commas); anything that still fails validation counts as `invalid_output` and is retried, then falls back.
- Reliability: per-attempt timeout (30 s), an 85 s budget across all models, one retry per model on 429/5xx/network errors with exponential backoff and jitter; a timeout moves straight to the next model.
- Rule-based plan: shown (labelled) when the key is missing, the user did not opt in (`ai.source` is `off`), the Gemini rate limit is hit, or the call fails (`timeout`, `api_error`, `invalid_output`, `rate_limited`, `no_api_key`). The response carries `ai.source` (`gemini`, `fallback`, `off`) and a human label, and the UI shows a banner saying which plan you are reading.
- Prompt-injection defense: the model only receives server-built facts (AQI and PM2.5, a forecast summary, ticked household groups, commute, home settings, the modelled exposure and the rule-based step titles), never raw request fields. The place name comes from the geocoder and is reduced to letters, digits and basic punctuation, 60 characters. Free-text notes (200 chars max) are normalised, scanned with a word-window detector (no backtracking regex), dropped completely if they look like instructions, and otherwise placed between delimiters in a data-only section the system prompt tells the model to treat as untrusted. Model text is cleaned of markup before display and rendered with `textContent`.

## Exposure model (`shared/exposure.js`)

Daily inhaled dose, in micrograms of PM2.5:

```
dose = sum over microenvironments of  C_i * V_i * t_i        (ug/day)
```

`C_i` is concentration (ug/m3), `V_i` inhalation rate (m3/h), `t_i` hours. Indoor concentration uses the steady-state single-zone mass balance:

```
C_in = ( P * a * C_out + S / V ) / ( a + k + CADR / V )
```

`P` penetration 0.8, `a` air changes per hour (2.0 windows open, 0.5 closed), `k` deposition 0.2 /h, `CADR` purifier clean air delivery rate (default 200 m3/h, user adjustable 20 to 1000), `V` room volume 40 m3 (kitchen 15 m3), `S` source emission rate (ug/h). Kitchen emissions by fuel: biomass 46800, LPG 3000, induction/electric 600 ug/h; an exhaust fan raises kitchen air changes from 5 to 15 /h. Commute uses in-vehicle to ambient ratios (walk 1.0, cycle 1.0, two-wheeler 1.1, bus 0.9, metro 0.7, car 0.6) with mode-specific breathing rates. Masks apply a protection factor of 5, deliberately half the OSHA assigned factor of 10 for a well-fitted filtering facepiece, to allow for real-world leakage. Compared with the WHO 24-hour guideline of 15 ug/m3.

Sources: US EPA Exposure Factors Handbook (2011) ch. 6 (inhalation rates); Klepeis et al. 2001, J Expo Anal Environ Epidemiol 11:231 (time spent indoors); Riley et al. 2002, Environ Sci Technol 36:200 (indoor particle dynamics); Wallace 1996, J Air Waste Manag Assoc 46:98 (indoor particle review); Chen and Zhao 2011, Atmos Environ 45:275 (penetration and deposition); Kaur, Nieuwenhuijsen and Colvile 2007, Atmos Environ 41:4781 (commuter exposure); Smith et al. 2014, Annu Rev Public Health 35:185 (household air pollution exposure and risk assessment, used for the order of magnitude of cooking-fuel emissions); OSHA 29 CFR 1910.134; WHO Global Air Quality Guidelines 2021. The same formulas appear in the in-app "How the numbers are calculated" panel and tooltips.

**Honest limit:** the constants are assumptions chosen from the ranges in these sources. The model compares choices; it does not measure any person's exposure and is not medical advice.

AQI uses the US EPA PM2.5 breakpoint table (2024 revision). PM2.5 above the top breakpoint (325.4 ug/m3) is capped at AQI 500 and AQI inputs above 500 are capped at 500.

## API

| Route | Notes |
| --- | --- |
| `GET /healthz` | `{ok:true}`; GET and HEAD only, other methods get 405 |
| `GET /api/config` | `{aiEnabled}` |
| `POST /api/plan` | Body `{city \| lat+lon \| aqi, profile, notes?, useAi?}` returns `{air, plan, ai}`. Validated, 8 KB body cap, 20/min per client, Gemini 8/min per client. Errors are `{error, message}` (`error` is a stable code such as `bad_city`) with 400, 403 (origin not allowed), 404, 405, 413, 415, 429 or 502 |

## Run locally

```bash
npm install          # dev tools only; the app has no runtime dependencies
export GEMINI_API_KEY=...   # macOS/Linux; omit to see the labelled rule-based plan
npm start            # http://localhost:8080
npm run check        # lint + type check + format check + tests with coverage gate
```

Windows PowerShell: `$env:GEMINI_API_KEY = "..."` then `npm start`. The server reads environment variables only; `.env.example` lists the names (`GEMINI_API_KEY`, `GEMINI_MODEL`, `PORT`, `TRUST_PROXY`, `ALLOWED_ORIGINS`) and is not loaded automatically. An invalid `PORT` falls back to 8080, and the server closes cleanly on SIGTERM or SIGINT.

If the page shows the rule-based fallback while AI is ticked, the banner and the server log (`gemini_fallback`) print the reason and Google's error. Set `GEMINI_MODEL` if the model name is rejected.

Get a free Gemini key at https://aistudio.google.com/apikey. Node 20 or newer.

### Docker

```bash
docker build -t clearair .
docker run -p 8080:8080 -e GEMINI_API_KEY=... -e TRUST_PROXY=1 clearair
```

The image includes a `/healthz` health check and runs as the non-root `node` user.

### Live demo notes

Deploy the Dockerfile on Render or Cloud Run, set `GEMINI_API_KEY` and `TRUST_PROXY=1` as environment variables. Free tiers sleep when idle: open `/healthz` a minute before a demo. Try city "Delhi", tick children and asthma, enable AI, then compare "your day as is" with "with this plan".

## Quality checks

```bash
npm run lint            # ESLint, strict rules + eslint-plugin-security + eslint-plugin-sonarjs: 0 errors, 0 warnings
npm run typecheck       # tsc --noEmit --allowJs --checkJs: 0 errors
npm run format:check    # Prettier
semgrep --config p/javascript --metrics off .   # 0 findings (68 rules)
npm audit               # 0 vulnerabilities
npm run test:coverage   # 158 tests; 100% lines, 97.9% branches, 99.7% functions
```

CI (`.github/workflows/ci.yml`) runs lint, type check, format check, `npm audit`, Semgrep, tests with coverage thresholds, and a Docker build.

## Known limits

- The Gemini path is covered by tests with a fake `fetch` (valid, malformed, timeout, error, injection, model fallback) and was also run live on 26 Nov 2026 with `gemini-3.5-flash-lite`. Google renames models often, so set `GEMINI_MODEL` if the default stops working.
- Air data comes from Open-Meteo (modelled CAMS data, not a ground monitor). If it is down the API returns 502 with a clear message.
- Rate limits and caches are in memory, per process.
- Static files are served from memory with a content ETag (304 when unchanged) and gzip for text files.
- All seven browser modules are unit tested against a small fake DOM and counted by the coverage gate. No real browser or visual test is run, so layout is checked by hand.
