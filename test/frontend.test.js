import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, installBrowser, makeForm } from './fake-dom.js';

const doc = new FakeDocument(['present']);
const storage = installBrowser(doc);

const { el, clear, byId } = await import('../public/js/dom.js');
const { readProfile, saveForm, restoreForm } = await import('../public/js/form-state.js');
const { fetchConfig, fetchPlan } = await import('../public/js/api.js');

test('el builds a node from text, class and plain attributes and appends children', () => {
  const child = el('span', { text: 'inner' });
  const node = el('p', { class: 'note', text: 'hello', role: 'status' }, [child, 'tail']);
  assert.equal(node.tag, 'p');
  assert.equal(node.className, 'note');
  assert.equal(node.textContent, 'hello');
  assert.equal(node.attrs.get('role'), 'status');
  assert.deepEqual(node.kids, [child, 'tail']);
  assert.equal(child.textContent, 'inner');
});

test('el never turns text into markup', () => {
  const node = el('p', { text: '<img src=x onerror=alert(1)>' });
  assert.equal(node.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(node.kids.length, 0);
});

test('clear removes children and byId finds a node or throws a clear error', () => {
  const node = el('div', {}, ['a', 'b']);
  clear(node);
  assert.deepEqual(node.kids, []);
  assert.equal(byId('present'), doc.getElementById('present'));
  assert.equal(byId('present', doc), doc.getElementById('present'));
  assert.throws(() => byId('absent'), /Missing element #absent/);
});

test('readProfile reads checkboxes and fields from the form', () => {
  const form = makeForm(doc);
  form.boxes.children.checked = true;
  form.controls.purifier.checked = true;
  const read = readProfile(form);
  assert.deepEqual(read.household, { children: true, elderly: false, respiratory: false, pregnant: false });
  assert.deepEqual(read.commute, { mode: 'bus', hours: '1' });
  assert.equal(read.home.purifier, true);
  assert.equal(read.home.cooking, 'lpg');
});

test('a saved form restores into a fresh form, re-validated', () => {
  storage.clear();
  const source = makeForm(doc);
  source.boxes.children.checked = true;
  source.boxes.respiratory.checked = true;
  Object.assign(source.controls.mode, { value: 'metro' });
  Object.assign(source.controls.commuteHours, { value: '2' });
  Object.assign(source.controls.exerciseHours, { value: '1' });
  Object.assign(source.controls.cooking, { value: 'induction' });
  Object.assign(source.controls.windows, { value: 'closed' });
  Object.assign(source.controls.purifier, { checked: true });
  Object.assign(source.controls.cadr, { value: '300' });
  saveForm({ form: source, cityInput: { value: 'Delhi' } });

  const target = makeForm(doc);
  const targetCity = { value: '' };
  restoreForm({ form: target, cityInput: targetCity });
  assert.equal(targetCity.value, 'Delhi');
  assert.equal(target.boxes.children.checked, true);
  assert.equal(target.boxes.elderly.checked, false);
  assert.equal(target.controls.mode.value, 'metro');
  assert.equal(target.controls.cadr.value, '300');
  assert.equal(target.controls.purifier.checked, true);
});

test('restore ignores missing, corrupt, invalid or city-less saved state', () => {
  const key = 'clearair.profile.v2';
  const city = { value: 'keep' };
  const form = makeForm(doc);
  storage.clear();
  restoreForm({ form, cityInput: city });
  storage.set(key, '{not json');
  restoreForm({ form, cityInput: city });
  storage.set(key, JSON.stringify({ city: 'x', profile: { commute: { mode: 'rocket', hours: 1 } } }));
  restoreForm({ form, cityInput: city });
  assert.equal(city.value, 'keep');
  assert.equal(form.controls.mode.value, 'bus');
  const profile = {
    household: { children: true },
    commute: { mode: 'metro', hours: 2 },
    exercise: { outdoorHours: 1 },
    home: { windows: 'closed', purifier: true, purifierCadr: 300, cooking: 'induction' },
  };
  storage.set(key, JSON.stringify({ city: 42, profile }));
  restoreForm({ form, cityInput: city });
  assert.equal(city.value, 'keep');
  assert.equal(form.controls.mode.value, 'metro');
  assert.equal(form.controls.cadr.value, '300');
});

test('saving does not throw when storage is blocked', () => {
  const original = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => {
    throw new Error('blocked');
  };
  assert.doesNotThrow(() => saveForm({ form: makeForm(doc), cityInput: { value: 'Delhi' } }));
  globalThis.localStorage.setItem = original;
});

const reply = (data, ok = true, status = ok ? 200 : 500) => ({ ok, status, json: async () => data });

test('fetchConfig returns the server setting and falls back to AI off on any failure or bad shape', async () => {
  globalThis.fetch = async () => reply({ aiEnabled: true });
  assert.deepEqual(await fetchConfig(), { aiEnabled: true });
  globalThis.fetch = async () => reply({ aiEnabled: 'yes' });
  assert.deepEqual(await fetchConfig(), { aiEnabled: false });
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await fetchConfig(), { aiEnabled: false });
});

test('fetchPlan posts JSON and returns the parsed body', async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return reply({ plan: 'ok' });
  };
  assert.deepEqual(await fetchPlan({ city: 'Delhi' }), { plan: 'ok' });
  assert.equal(seen.url, '/api/plan');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen.init.body), { city: 'Delhi' });
  assert.ok(seen.init.signal);
});

test('fetchPlan turns server errors, bad bodies and network failures into readable errors', async () => {
  globalThis.fetch = async () => reply({ error: 'bad_city', message: 'We could not find that place.' }, false, 404);
  await assert.rejects(fetchPlan({}), { message: 'We could not find that place.' });
  globalThis.fetch = async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw new Error('not json');
    },
  });
  await assert.rejects(fetchPlan({}), { message: 'Something went wrong. Please try again.' });
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new Error('html error page');
    },
  });
  await assert.rejects(fetchPlan({}), { message: /Unexpected response/ });
  globalThis.fetch = async () => reply(['not', 'an', 'object']);
  await assert.rejects(fetchPlan({}), { message: /Unexpected response/ });
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  await assert.rejects(fetchPlan({}), { message: /Could not reach the server/ });
});
