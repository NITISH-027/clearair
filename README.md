# ClearAir: urban air quality assistant

PromptWars Challenge 6 — Urban Air Quality Assistant built for severe winter smog.

ClearAir reads live air quality for a city or GPS coordinates (with a manual AQI fallback), takes a short household and routine profile, and generates an actionable plan across **daily routine**, **indoor air**, **lower-emission swaps**, and **sensitive-group care**. Every step explains *why* it helps, and an explicit mass-balance inhalation model quantifies how many micrograms of PM2.5 each choice avoids. An optional Google Gemini layer rewrites the plan in tailored plain language; if Gemini is disabled, rate-limited, or unavailable, ClearAir displays a clearly labelled rule-based plan.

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

## Rubric Alignment & Engineering Summary

| Dimension | How it is implemented & verified |
| --- | --- |
| **Problem statement alignment** | Actionable recommendations across routine, indoor air, lower-emission swaps, and sensitive-member care (`shared/actions/*.js`, `shared/planner.js`). Tailored by city, GPS coordinates, or manual AQI, plus children, older adults, asthma/heart/lung conditions, pregnancy, commute mode/hours, outdoor exercise, cooking fuel, windows, and purifier CADR. Each choice includes a *Why* explanation and modelled PM2.5 dose reduction (`shared/exposure.js`). |
| **Code quality** | Zero-runtime-dependency ES modules separated into `server/`, `shared/`, and `public/js/`. Pure domain logic (`shared/`) is isolated from HTTP/API I/O (`server/`). Enforced by ESLint (`complexity <= 8`, `sonarjs/cognitive-complexity <= 10`, `max-lines-per-function <= 35`, `max-depth <= 3`, `max-params <= 3`, `eslint-plugin-sonarjs`), TypeScript `tsc --checkJs` (`strict: true`, 0 errors), Prettier LF formatting (`.gitattributes` + `.editorconfig`), structured JSON logging (`server/logger.js`), and centralized error mapping (`server/error-handler.js`). |
| **Security** | Strict CSP (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP/CORP. CORS allowlist (`server/security.js`) validates `http:`/`https:` origins and non-empty `Host`. Exact `application/json` content-type check, upfront `Content-Length` + 8 KB streaming cap (`server/http.js`), safe URL parsing (`server/routes.js`), fixed-window rate limits (20/min plan, 8/min AI) with `net.isIP`-checked `X-Forwarded-For` when `TRUST_PROXY=1`. Prompt-injection filtering (`shared/sanitize.js`), `x-goog-api-key` header only, `eslint-plugin-security`, Semgrep (`p/javascript`), and `npm audit` (0 vulnerabilities). |
| **Efficiency** | 15-minute bounded `TtlCache` with in-flight request coalescing for Open-Meteo lookups and identical Gemini requests (`server/cache.js`), preloaded in-memory static files with SHA-256 ETag (`304`) and gzip compression (`server/static.js`), zero runtime dependencies. |
| **Testing** | 161 automated tests across 12 suites (`test/*.test.js`) using the built-in Node test runner (unit, HTTP integration, security/static checks, and all 7 browser modules via cross-platform `test/fake-dom.js`). CI enforces coverage thresholds (`>= 98%` lines, `>= 95%` branches, `>= 98%` functions); current run: **99.97% lines, 97.47% branches, 99.69% functions**. |
| **Accessibility** | Semantic landmarks (`<header>`, `<main id="main" tabindex="-1">`, `<footer>`), skip link to `#main`, clean heading hierarchy (`h1` → `h2` → `h3`) with `aria-labelledby` panel wiring, explicit labels, inline `role="alert"` errors with `aria-invalid` and focus movement (including auto-opening `<details class="manual">`), visible 3 px `:focus-visible` outlines, 7:1+ body/muted contrast (`12.59:1` / `7.00:1`) and `3.07:1` control borders, `prefers-reduced-motion` honoured in CSS and JS `scrollIntoView`, `@media (forced-colors: active)` support for segmented radios/buttons/badges, a visually hidden `<table>` for the hourly forecast, and `alt=""` on decorative art. |

## Project structure

```text
server.js                 Process entry point (reads PORT, handles SIGTERM/SIGINT)
server/
  config.js               Ports, timeouts, rate limits, cache sizes, URLs, MIME types, security headers
  app.js                  HTTP server composition and timeouts
  routes.js               Routing for /healthz, /api/config, /api/plan, and static assets
  static.js               In-memory static asset cache with SHA-256 ETag and gzip
  http.js                 JSON responses and size/type-bounded JSON body reader
  security.js             net.isIP client key extraction and HTTP/HTTPS CORS allowlist
  request.js              Strict POST /api/plan payload validation
  errors.js               Domain error hierarchy (HttpError, ValidationError, NotFoundError, etc.)
  error-handler.js        Single central error-to-HTTP-JSON mapper
  logger.js               Structured JSON logger (LOG_LEVEL)
  plan-service.js         Orchestrates air lookup, rule-based plan, and Gemini with fallback
  air.js                  Open-Meteo geocoding and air quality with caching
  upstream.js, retry.js   Timeout-bounded fetch and exponential backoff with jitter
  cache.js, ratelimit.js  Bounded TTL cache with request coalescing, fixed-window rate limiter
  ai-config.js            Gemini models, budgets, response schema, system prompt
  ai-prompt.js            Server-built facts, delimited prompts, and SHA-256 cache key
  ai-validate.js          JSON recovery and strict schema/content validation for model output
  ai-plan.js              Gemini orchestration: schema/JSON-only modes, retries, model fallback chain
shared/                   Isomorphic code shared by browser and server
  constants.js            EPA AQI breakpoints, exposure coefficients, validation limits (cited)
  aqi.js                  PM2.5 <-> US AQI conversion and categories
  exposure.js             Single-zone mass-balance and time-weighted PM2.5 inhalation model
  actions.js              Rule-based action catalogue; rules live in actions/{routine,indoor,swaps,care}.js
  planner.js              Plan builder, cleanest 2-hour window finder, per-step impact calculator
  validate.js             Shared validation for city, coordinates, AQI, and household profile
  sanitize.js             Word-window prompt-injection detector, label sanitizer, model output cleaner
  util.js                 Numeric rounding, plain-object check, ISO hour formatting
  types.js                Shared JSDoc type definitions
public/                   Static frontend (no build step, strict CSP)
  index.html, styles.css, favicon.svg, img/*.webp
  js/app.js               Page controller, accessible error/focus management, reduced-motion scroll
  js/form-state.js        Form reading and validated localStorage persistence
  js/api.js, dom.js       Timeout-bounded fetch wrappers and textContent-only DOM builder
  js/render.js, render-forecast.js, render-method.js   Results, chart/table, and methodology rendering
test/                     12 Node test runner suites (161 tests; fake-dom.js for browser modules)
```

## Gemini pipeline (`server/ai-plan.js`, `ai-config.js`, `ai-prompt.js`, `ai-validate.js`)

- **Request:** Calls REST `generateContent` with `responseMimeType: application/json` and a strict `responseSchema`. The API key is sent only in the `x-goog-api-key` header (never in URLs, responses, or logs). Default model is `gemini-3.5-flash-lite` (override via `GEMINI_MODEL`).
- **Degradation & fallback chain:** Starts in schema-enforced mode. If schema mode fails with HTTP `400` or `5xx` after retries, it retries the same model in JSON-only mode. On timeouts, `404`, `429`, or `5xx` in both modes, it falls through `gemini-3.8-flash` and `gemini-flash-latest` within an 85 s total budget (30 s per attempt) before falling back to the rule-based plan. Auth/bad-request errors (`400`/`401`/`403`) do not switch models.
- **Validation & recovery:** `parseModelJson` safely recovers code fences, surrounding prose, and trailing commas, while `validateAiPlan` enforces field types, lengths, enum values, and step count (`3–10`). Failures surface as `invalid_output` and never populate the cache.
- **Prompt-injection defense:** Gemini only sees server-computed `<facts>` (never raw request fields). Geocoder place names are sanitized to safe characters (`60` chars max) and scanned for injection patterns. Optional free-text notes (`200` chars max) are NFKC-normalized, stripped of zero-width/control/delimiter characters, scanned with a non-backtracking word-window detector (`shared/sanitize.js`), dropped entirely if suspicious (with a user notice), and otherwise fenced inside `<user_notes>`. Model output is stripped of URLs/markup and rendered exclusively via `textContent`.

## Exposure model (`shared/exposure.js`)

Daily inhaled PM2.5 dose (ug/day):

```text
dose = sum over microenvironments of  C_i * V_i * t_i        (ug/day)
```

Indoor concentration uses the steady-state single-zone mass balance:

```text
C_in = ( P * a * C_out + S / V ) / ( a + k + CADR / V )
```

- `P` = 0.8 penetration factor; `a` = air changes per hour (`2.0` windows open, `0.5` closed); `k` = 0.2 /h deposition; `CADR` = purifier clean air delivery rate (default `200` m3/h, user-adjustable `20–1000`); `V` = 40 m3 room volume (15 m3 kitchen); `S` = indoor source emission rate (`46800` ug/h biomass, `3000` ug/h LPG, `600` ug/h induction/electric; exhaust fan raises kitchen air exchange from `5` to `15` /h).
- Commute modes apply microenvironment ratios (`walk` 1.0, `cycle` 1.0, `twowheeler` 1.1, `bus` 0.9, `metro` 0.7, `car` 0.6) and mode-specific inhalation rates. Masks apply an effective protection factor of 5 (half of OSHA APF 10 to account for real-world fit leakage). Daily mean concentration is compared against the WHO 24-hour guideline of `15 ug/m3`.
- **Sources:** US EPA Exposure Factors Handbook (2011) ch. 6; Klepeis et al. 2001 (*J Expo Anal Environ Epidemiol* 11:231); Riley et al. 2002 (*Environ Sci Technol* 36:200); Wallace 1996 (*J Air Waste Manag Assoc* 46:98); Chen & Zhao 2011 (*Atmos Environ* 45:275); Kaur et al. 2007 (*Atmos Environ* 41:4781); Smith et al. 2014 (*Annu Rev Public Health* 35:185); OSHA 29 CFR 1910.134; WHO Global Air Quality Guidelines 2021; US EPA PM2.5 AQI breakpoints (2024 revision).
- **Scope:** Constants represent mid-range literature assumptions for comparing personal mitigation choices—not a direct measurement or medical advice.

## API

| Route | Behaviour |
| --- | --- |
| `GET /healthz` | Returns `{ok:true}` (`GET`/`HEAD` only; other methods return `405`). |
| `GET /api/config` | Returns `{aiEnabled}`. |
| `POST /api/plan` | Accepts `{city \| lat+lon \| aqi, profile, notes?, useAi?}` and returns `{air, plan, ai}`. Enforces `application/json`, 8 KB body cap, `20/min` plan rate limit, `8/min` AI rate limit. Error responses return `{error, message}` with status `400`, `403`, `404`, `405`, `413`, `415`, `429`, or `502`. |

## Run locally

Requires Node.js 20 or newer (CI runs Node 22).

```bash
npm install                # dev tools only; zero runtime dependencies
export GEMINI_API_KEY=...  # optional; omit to use the labelled rule-based plan
npm start                  # http://localhost:8080
npm run check              # lint + typecheck + format:check + test:coverage
```

Windows PowerShell: `$env:GEMINI_API_KEY = "..."` then `npm start`. See `.env.example` for supported environment variables (`GEMINI_API_KEY`, `GEMINI_MODEL`, `PORT`, `TRUST_PROXY`, `ALLOWED_ORIGINS`). Invalid `PORT` values fall back to `8080`; `SIGTERM` and `SIGINT` shut the server down cleanly.

### Docker

```bash
docker build -t clearair .
docker run -p 8080:8080 -e GEMINI_API_KEY=... -e TRUST_PROXY=1 clearair
```

The container runs as the non-root `node` user with a `/healthz` health check.

## Quality checks & CI

```bash
npm run lint            # ESLint + eslint-plugin-security + eslint-plugin-sonarjs: 0 errors, 0 warnings
npm run typecheck       # tsc --noEmit --allowJs --checkJs: 0 errors
npm run format:check    # Prettier LF check: all files pass
npm run test:coverage   # 161 / 161 passing; 99.97% lines, 97.47% branches, 99.69% functions
npm audit --audit-level=high   # 0 vulnerabilities
```

CI ([ci.yml](.github/workflows/ci.yml)) runs `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm audit --audit-level=high`, `semgrep --config p/javascript`, `npm run test:coverage`, and `docker build`.

## Known limits

- The Gemini pipeline is tested offline with mocked `fetch` responses (valid, malformed, timeout, HTTP errors, injection, schema degradation, and model fallback); live behavior depends on the configured `GEMINI_MODEL` remaining active in Google's API.
- Live air quality uses Open-Meteo (CAMS model estimates, not a local ground monitor); upstream outages return `502` with a clear error message, and users can enter an AQI reading manually.
- Rate limits and TTL caches are in-memory per process.
- Browser modules are tested in Node against `test/fake-dom.js` rather than a headless browser engine.
