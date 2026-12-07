import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, findAll, flush, installBrowser, makeForm, textOf } from './fake-dom.js';
import { buildPlan } from '../shared/planner.js';
import { aqiToPm25 } from '../shared/aqi.js';

const PAGE_IDS = [
  'status',
  'results',
  'results-body',
  'submit',
  'locate',
  'city',
  'city-error',
  'manual-aqi',
  'aqi-error',
  'routine-error',
  'cadr-field',
  'cadr-error',
  'notes',
  'notes-count',
  'ai-toggle',
];
const doc = new FakeDocument(PAGE_IDS);
const form = makeForm(doc);
doc.nodes.set('plan-form', form);
installBrowser(doc);

const { renderResults } = await import('../public/js/render.js');
const { renderForecast } = await import('../public/js/render-forecast.js');
const { renderMethod } = await import('../public/js/render-method.js');
const { initApp } = await import('../public/js/app.js');

const PROFILE = {
  household: { children: true, elderly: false, respiratory: true, pregnant: false },
  commute: { mode: 'twowheeler', hours: 1 },
  exercise: { outdoorHours: 0.5 },
  home: { windows: 'open', purifier: false, purifierCadr: 0, cooking: 'lpg' },
};

function hourly(aqi) {
  return Array.from({ length: 24 }, (_, i) => ({
    time: `2026-12-05T${String(i).padStart(2, '0')}:00`,
    pm25: aqiToPm25(aqi + (i === 10 || i === 11 ? -40 : 0)),
    aqi: aqi + (i === 10 || i === 11 ? -40 : 0),
  }));
}

function response({ aqi = 180, source = 'live', ai = { source: 'off', label: 'AI is off.' } } = {}) {
  const points = source === 'live' ? hourly(aqi) : [];
  const air = {
    place: source === 'live' ? { name: 'Delhi', region: '', country: 'India', lat: 28.6, lon: 77.2 } : null,
    current: { aqi, pm25: aqiToPm25(aqi), pm10: null, time: source === 'live' ? '2026-12-05T08:00' : null },
    hourly: points,
    source,
    dataSource: 'test',
  };
  const plan = buildPlan(PROFILE, { aqi, pm25: aqiToPm25(aqi), hourly: points, source });
  return { air, plan, ai };
}

const GEMINI = {
  source: 'gemini',
  model: 'gemini-test',
  summary: 'A short summary.',
  notice: 'Your note was not used.',
  steps: [{ title: 'Step one', action: 'Do it.', why: 'It helps.', when: 'morning', category: 'routine' }],
};

test('renderResults builds the air card, plan source, forecast, exposure, steps and method', () => {
  const text = textOf(renderResults(response()));
  assert.match(text, /Air in Delhi, India/);
  assert.match(text, /AI is off\./);
  assert.match(text, /Rule-based plan/);
  assert.match(text, /The next 24 hours/);
  assert.match(text, /What your choices change/);
  assert.match(text, /How the numbers are calculated/);
  assert.match(text, /Model forecast, not a street monitor/);
});

test('a Gemini plan shows its model, steps and notice; a fallback shows the reason', () => {
  const gemini = textOf(renderResults(response({ ai: GEMINI })));
  assert.match(gemini, /Personalised by Gemini \(gemini-test\)/);
  assert.match(gemini, /Step one/);
  assert.match(gemini, /morning, routine/);
  assert.match(gemini, /Your note was not used\./);
  const noNotice = textOf(renderResults(response({ ai: { ...GEMINI, notice: undefined } })));
  assert.doesNotMatch(noNotice, /Your note was not used/);
  const fallback = textOf(
    renderResults(response({ ai: { source: 'fallback', reason: 'timeout', label: 'Too slow.', detail: 'took 30 s', notice: 'Note.' } })),
  );
  assert.match(fallback, /Rule-based fallback plan/);
  assert.match(fallback, /Reason: timeout \(took 30 s\)/);
  const bare = textOf(renderResults(response({ ai: { source: 'fallback', reason: 'timeout', label: 'Too slow.' } })));
  assert.match(bare, /Reason: timeout/);
  assert.doesNotMatch(bare, /\(took/);
});

test('a manual AQI has no forecast and says so; a low AQI says current habits are fine', () => {
  const manual = renderResults(response({ source: 'manual', aqi: 40 }));
  const text = textOf(manual);
  assert.match(text, /Air in your reading/);
  assert.match(text, /Based on the AQI you entered/);
  assert.doesNotMatch(text, /The next 24 hours/);
  assert.match(text, /already keep the PM2.5 you inhale low/);
});

test('the plan items show impact and notes when the plan has them', () => {
  const text = textOf(renderResults(response({ aqi: 320 })));
  assert.match(text, /less/);
  assert.match(text, /Why:/);
});

test('the forecast marks the cleanest two hours and gives screen readers a table', () => {
  const { air, plan } = response();
  const panel = renderForecast(plan, air);
  const best = findAll(panel, (n) => n.className.includes(' best'));
  assert.equal(best.length, 2);
  assert.equal(findAll(panel, (n) => n.tag === 'tr').length, 25);
  assert.match(textOf(panel), /Cleanest window to be outside/);
  assert.match(textOf(panel), /Unhealthy/);
  assert.equal(renderForecast(plan, { hourly: [] }), null);
  assert.equal(renderForecast(plan, {}), null);
  const none = renderForecast({ ...plan, bestWindow: null }, air);
  assert.equal(findAll(none, (n) => n.className.includes(' best')).length, 0);
  assert.match(textOf(none), /No clean window stands out today/);
});

test('renderMethod lists the formulas and constants', () => {
  const text = textOf(renderMethod());
  assert.match(text, /C_in =/);
  assert.match(text, /protection factor of 5/);
});

const planReply = (overrides = {}) => ({ ok: true, status: 200, json: async () => ({ ...response(), ...overrides }) });
const configReply = (aiEnabled) => ({ ok: true, status: 200, json: async () => ({ aiEnabled }) });

function route(handlers) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return handlers(url, init);
  };
  return calls;
}

const node = (id) => doc.getElementById(id);
const geo = (behaviour) => ({ geolocation: { getCurrentPosition: behaviour } });

async function start(nav = geo(() => {}), aiEnabled = true) {
  route((url) => (url === '/api/config' ? configReply(aiEnabled) : planReply()));
  const ui = initApp(doc, nav);
  await flush();
  return ui;
}

test('initApp sets the page up: AI toggle follows the server, notes counter and routine fields sync', async () => {
  node('notes').value = 'abc';
  form.controls.mode.value = 'wfh';
  await start();
  assert.equal(node('ai-toggle').hidden, false);
  assert.equal(node('notes-count').textContent, '3');
  assert.equal(form.controls.commuteHours.disabled, true);
  assert.equal(form.controls.commuteHours.value, '0');
  assert.equal(node('cadr-field').hidden, true);
  form.controls.mode.value = 'bus';
  form.controls.mode.dispatch('change');
  assert.equal(form.controls.commuteHours.disabled, false);
  form.controls.purifier.checked = true;
  form.controls.purifier.dispatch('change');
  assert.equal(node('cadr-field').hidden, false);
  node('notes').value = 'abcdef';
  node('notes').dispatch('input');
  assert.equal(node('notes-count').textContent, '6');
  await start(
    geo(() => {}),
    false,
  );
  assert.equal(node('ai-toggle').hidden, true);
});

test('submitting a city builds the plan, shows it and re-enables the buttons', async () => {
  form.controls.mode.value = 'bus';
  form.controls.commuteHours.disabled = false;
  form.controls.commuteHours.value = '1';
  form.controls.purifier.checked = false;
  node('city').value = 'Delhi';
  node('manual-aqi').value = '';
  await start();
  const calls = route(() => planReply());
  form.dispatch('submit');
  assert.equal(node('submit').disabled, true);
  assert.equal(node('locate').disabled, true);
  assert.equal(form.attrs.get('aria-busy'), 'true');
  assert.match(node('status').textContent, /asking Gemini/);
  await flush();
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.city, 'Delhi');
  assert.equal(body.useAi, true);
  assert.equal(body.profile.commute.mode, 'bus');
  assert.equal(node('results').hidden, false);
  assert.equal(node('results').focused, true);
  assert.equal(doc.body.dataset.level, String(response().plan.level));
  assert.match(node('status').textContent, /Plan ready for Delhi\. AQI 180/);
  assert.equal(node('submit').disabled, false);
  assert.equal(node('locate').disabled, false);
  assert.equal(form.attrs.get('aria-busy'), undefined);
  route(() => planReply({ air: response({ source: 'manual' }).air }));
  form.dispatch('submit');
  await flush();
  assert.match(node('status').textContent, /Plan ready for your reading/);
});

test('without the AI toggle on, the status line does not mention Gemini', async () => {
  await start(
    geo(() => {}),
    false,
  );
  node('city').value = 'Delhi';
  form.dispatch('submit');
  assert.match(node('status').textContent, /building your plan/);
  await flush();
});

test('a bad city or AQI stops the submit and points at the field', async () => {
  await start();
  const calls = route(() => planReply());
  node('city').value = '';
  node('manual-aqi').value = '';
  form.dispatch('submit');
  assert.equal(node('city-error').hidden, false);
  assert.equal(node('city').attrs.get('aria-invalid'), 'true');
  assert.equal(node('city').focused, true);
  assert.match(node('status').textContent, /fix the highlighted field/);
  node('manual-aqi').value = '900';
  form.dispatch('submit');
  assert.equal(node('aqi-error').hidden, false);
  assert.equal(node('manual-aqi').focused, true);
  assert.equal(calls.length, 0);
});

test('a valid typed AQI is sent instead of a city', async () => {
  await start();
  const calls = route(() => planReply());
  node('city').value = 'Delhi';
  node('manual-aqi').value = '150';
  form.dispatch('submit');
  await flush();
  assert.equal(JSON.parse(calls[0].init.body).aqi, 150);
  assert.equal(JSON.parse(calls[0].init.body).city, undefined);
  node('manual-aqi').value = '';
});

test('profile problems set aria-invalid, focus the invalid input and nothing is sent', async () => {
  await start();
  const calls = route(() => planReply());
  node('city').value = 'Delhi';
  form.controls.commuteHours.value = '12';
  form.dispatch('submit');
  assert.equal(node('routine-error').hidden, false);
  assert.equal(form.controls.commuteHours.attrs.get('aria-invalid'), 'true');
  assert.equal(form.controls.commuteHours.focused, true);
  form.controls.commuteHours.value = '1';
  form.controls.exerciseHours.value = '10';
  form.dispatch('submit');
  assert.equal(form.controls.commuteHours.attrs.get('aria-invalid'), undefined);
  assert.equal(form.controls.exerciseHours.attrs.get('aria-invalid'), 'true');
  assert.equal(form.controls.exerciseHours.focused, true);
  form.controls.exerciseHours.value = '0.5';
  form.controls.purifier.checked = true;
  form.controls.cadr.value = '5';
  form.dispatch('submit');
  assert.equal(node('cadr-error').hidden, false);
  assert.equal(form.controls.cadr.attrs.get('aria-invalid'), 'true');
  assert.equal(form.controls.cadr.focused, true);
  assert.match(node('cadr-error').textContent, /Purifier/);
  assert.equal(calls.length, 0);
  form.controls.purifier.checked = false;
  form.controls.purifier.dispatch('change');
  assert.equal(form.controls.cadr.attrs.get('aria-invalid'), undefined);
  assert.equal(node('cadr-error').hidden, true);
  form.controls.cadr.value = '200';
  form.controls.commuteHours.value = '12';
  form.dispatch('submit');
  assert.equal(form.controls.commuteHours.attrs.get('aria-invalid'), 'true');
  form.controls.mode.value = 'wfh';
  form.controls.mode.dispatch('change');
  assert.equal(form.controls.commuteHours.attrs.get('aria-invalid'), undefined);
  assert.equal(node('routine-error').hidden, true);
  form.controls.mode.value = 'bus';
  form.controls.mode.dispatch('change');
  form.controls.commuteHours.value = '1';
});

test('invalid manual AQI opens a collapsed details parent and scrollIntoView respects reduced motion', async () => {
  await start();
  const details = doc.createElement('details');
  details.open = false;
  details.append(node('manual-aqi'));
  node('city').value = 'Delhi';
  node('manual-aqi').value = '900';
  form.dispatch('submit');
  assert.equal(details.open, true);
  assert.equal(node('manual-aqi').focused, true);
  node('manual-aqi').value = '';

  const scrolls = [];
  node('results').scrollIntoView = (opts) => scrolls.push(opts);
  const originalMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  try {
    route(() => planReply());
    form.dispatch('submit');
    await flush();
    assert.deepEqual(scrolls, [{ behavior: 'auto', block: 'start' }]);
  } finally {
    globalThis.matchMedia = originalMatchMedia;
  }
});

test('a failed request shows the readable message and frees the buttons', async () => {
  await start();
  route(() => ({ ok: false, status: 404, json: async () => ({ message: 'We could not find that place.' }) }));
  node('city').value = 'Nowhere';
  form.dispatch('submit');
  await flush();
  assert.equal(node('status').textContent, 'We could not find that place.');
  assert.equal(node('status').classes.has('is-error'), true);
  assert.equal(node('submit').disabled, false);
  assert.equal(node('locate').disabled, false);
});

test('locate: no geolocation gives a message and starts nothing', async () => {
  const ui = await start({});
  ui.locateBtn.dispatch('click');
  assert.match(node('status').textContent, /cannot share location/);
  assert.equal(node('locate').disabled, false);
});

test('locate: both buttons stay disabled while waiting, then the position is used', async () => {
  let deliver;
  const ui = await start(geo((ok) => (deliver = ok)));
  const calls = route(() => planReply());
  ui.locateBtn.dispatch('click');
  assert.equal(node('locate').disabled, true);
  assert.equal(node('submit').disabled, true);
  assert.match(node('status').textContent, /Asking your device/);
  deliver({ coords: { latitude: 28.6, longitude: 77.2 } });
  await flush();
  assert.deepEqual([JSON.parse(calls[0].init.body).lat, JSON.parse(calls[0].init.body).lon], [28.6, 77.2]);
  assert.equal(node('locate').disabled, false);
  assert.equal(node('submit').disabled, false);
});

test('locate: a denied request re-enables the buttons and asks for a city', async () => {
  const ui = await start(geo((ok, fail) => fail()));
  ui.locateBtn.dispatch('click');
  assert.match(node('status').textContent, /Location was not shared/);
  assert.equal(node('locate').disabled, false);
  assert.equal(node('submit').disabled, false);
});

test('locate: a position with an invalid form still re-enables the buttons', async () => {
  let deliver;
  const ui = await start(geo((ok) => (deliver = ok)));
  form.controls.commuteHours.value = '12';
  ui.locateBtn.dispatch('click');
  deliver({ coords: { latitude: 1, longitude: 2 } });
  await flush();
  assert.equal(node('locate').disabled, false);
  assert.equal(node('submit').disabled, false);
  form.controls.commuteHours.value = '1';
});
