import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

// The page imports '/shared/...' (a URL path in the browser). Map it to the repo folder for Node.
const sharedRoot = pathToFileURL(new URL('../shared/', import.meta.url).pathname).href;
const hook = `export const resolve = (specifier, context, next) =>
  next(specifier.startsWith('/shared/') ? ${JSON.stringify(sharedRoot)} + specifier.slice(8) : specifier, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

/** Minimal DOM stand-ins: enough for the page helpers, no browser needed. */
class FakeNode {
  constructor(tag) {
    this.tag = tag;
    this.attrs = new Map();
    this.kids = [];
    this.textContent = '';
    this.className = '';
  }
  setAttribute(key, value) {
    this.attrs.set(key, value);
  }
  append(child) {
    this.kids.push(child);
  }
  replaceChildren() {
    this.kids = [];
  }
}

const storage = new Map();
const byIdMap = new Map();
globalThis.document = {
  createElement: (tag) => new FakeNode(tag),
  getElementById: (id) => byIdMap.get(id) ?? null,
};
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
};

const { el, clear, byId } = await import('../public/js/dom.js');
const { readProfile, saveForm, restoreForm } = await import('../public/js/form-state.js');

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
  byIdMap.set('present', node);
  assert.equal(byId('present'), node);
  assert.throws(() => byId('absent'), /Missing element #absent/);
});

const profile = {
  household: { children: true, elderly: false, respiratory: true, pregnant: false },
  commute: { mode: 'metro', hours: 2 },
  exercise: { outdoorHours: 1 },
  home: { windows: 'closed', purifier: true, purifierCadr: 300, cooking: 'induction' },
};

/** Look up a key without indexing an object by a variable. */
const pick = (obj, key) => new Map(Object.entries(obj)).get(key);

/** A form whose controls are plain objects, plus a FormData stand-in that reads from it. */
function makeForm() {
  const controls = {
    mode: { value: 'bus' },
    commuteHours: { value: '1' },
    exerciseHours: { value: '0.5' },
    cooking: { value: 'lpg' },
    windows: { value: 'open' },
    purifier: { checked: false },
    cadr: { value: '200' },
  };
  const boxes = Object.fromEntries(['children', 'elderly', 'respiratory', 'pregnant'].map((n) => [n, { checked: false }]));
  return { controls, boxes, elements: { ...controls, namedItem: (name) => pick(boxes, name) } };
}

globalThis.FormData = class {
  constructor(form) {
    this.form = form;
  }
  has(name) {
    const c = pick(this.form.boxes, name) ?? pick(this.form.controls, name);
    return Boolean(c?.checked);
  }
  get(name) {
    return pick(this.form.controls, name).value;
  }
};

test('readProfile reads checkboxes and fields from the form', () => {
  const form = makeForm();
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
  const source = makeForm();
  source.boxes.children.checked = true;
  source.boxes.respiratory.checked = true;
  source.controls.mode.value = 'metro';
  source.controls.commuteHours.value = '2';
  source.controls.exerciseHours.value = '1';
  source.controls.cooking.value = 'induction';
  source.controls.windows.value = 'closed';
  source.controls.purifier.checked = true;
  source.controls.cadr.value = '300';
  const cityInput = { value: 'Delhi' };
  saveForm({ form: source, cityInput });

  const target = makeForm();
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
  const form = makeForm();
  storage.clear();
  restoreForm({ form, cityInput: city });
  storage.set(key, '{not json');
  restoreForm({ form, cityInput: city });
  storage.set(key, JSON.stringify({ city: 'x', profile: { commute: { mode: 'rocket', hours: 1 } } }));
  restoreForm({ form, cityInput: city });
  assert.equal(city.value, 'keep');
  assert.equal(form.controls.mode.value, 'bus');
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
  assert.doesNotThrow(() => saveForm({ form: makeForm(), cityInput: { value: 'Delhi' } }));
  globalThis.localStorage.setItem = original;
});
