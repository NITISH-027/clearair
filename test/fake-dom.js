/**
 * Tiny stand-ins for the browser, so the page code in public/js can run under
 * the Node test runner. Only what the page code touches is implemented.
 */
import { register } from 'node:module';

export class FakeNode {
  constructor(tag = 'div', ownerDocument = null) {
    this.tag = tag;
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.attrs = new Map();
    this.kids = [];
    this.listeners = new Map();
    this.classes = new Set();
    this.styleProps = new Map();
    this.dataset = {};
    this.textContent = '';
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.open = false;
    this.value = '';
    this.focused = false;
    this.style = { setProperty: (key, value) => this.styleProps.set(key, value) };
    this.classList = { toggle: (name, on) => (on ? this.classes.add(name) : this.classes.delete(name)) };
  }
  setAttribute(key, value) {
    this.attrs.set(key, value);
  }
  getAttribute(key) {
    return this.attrs.get(key) ?? null;
  }
  removeAttribute(key) {
    this.attrs.delete(key);
  }
  append(...children) {
    for (const child of children) {
      if (child instanceof FakeNode) {
        child.parentNode = this;
      }
      this.kids.push(child);
    }
  }
  closest(tag) {
    for (let cur = this; cur; cur = cur.parentNode) {
      if (cur.tag === tag) {
        return cur;
      }
    }
    return null;
  }
  replaceChildren() {
    this.kids = [];
  }
  addEventListener(type, handler) {
    this.listeners.set(type, handler);
  }
  dispatch(type, event = {}) {
    return this.listeners.get(type)?.({ preventDefault() {}, ...event });
  }
  focus() {
    this.focused = true;
  }
  scrollIntoView() {}
}

export class FakeDocument {
  constructor(ids = []) {
    this.body = new FakeNode('body', this);
    this.nodes = new Map(ids.map((id) => [id, new FakeNode('div', this)]));
  }
  createElement(tag) {
    return new FakeNode(tag, this);
  }
  createDocumentFragment() {
    return new FakeNode('#fragment', this);
  }
  getElementById(id) {
    return this.nodes.get(id) ?? null;
  }
}

/** All text under a node, in order. */
export function textOf(node) {
  if (typeof node === 'string') {
    return node;
  }
  return [node.textContent, ...node.kids.map(textOf)].filter(Boolean).join(' ');
}

/** Every descendant (and the node itself) that matches. */
export function findAll(node, test) {
  if (typeof node === 'string') {
    return [];
  }
  return [...(test(node) ? [node] : []), ...node.kids.flatMap((kid) => findAll(kid, test))];
}

/** Look a key up without indexing an object by a variable. */
export const pick = (obj, key) => new Map(Object.entries(obj)).get(key);

/** One tick of the event loop, enough for the page's promise chains to settle. */
export const flush = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Map the page's '/shared/...' imports (URL paths in the browser) to the repo folder,
 * and install the document and storage the page code expects.
 * @param {FakeDocument} doc
 * @returns {Map<string, string>} the backing store for localStorage
 */
export function installBrowser(doc) {
  const sharedRoot = new URL('../shared/', import.meta.url).href;
  const hook = `export const resolve = (specifier, context, next) =>
  next(specifier.startsWith('/shared/') ? ${JSON.stringify(sharedRoot)} + specifier.slice(8) : specifier, context);`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);
  const storage = new Map();
  globalThis.document = doc;
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  return storage;
}

/**
 * A plan form whose named controls are FakeNodes. `FormData` is replaced so the
 * page's readProfile can read them.
 */
export function makeForm(doc) {
  const node = (props = {}) => Object.assign(new FakeNode('input', doc), props);
  const controls = {
    mode: node({ value: 'bus' }),
    commuteHours: node({ value: '1' }),
    exerciseHours: node({ value: '0.5' }),
    cooking: node({ value: 'lpg' }),
    windows: node({ value: 'open' }),
    purifier: node({ checked: false }),
    cadr: node({ value: '200' }),
    useAi: node({ checked: true }),
  };
  const boxes = Object.fromEntries(['children', 'elderly', 'respiratory', 'pregnant'].map((n) => [n, node()]));
  const form = new FakeNode('form', doc);
  form.controls = controls;
  form.boxes = boxes;
  form.elements = { ...controls, namedItem: (name) => pick(boxes, name) };
  globalThis.FormData = class {
    constructor(source) {
      this.source = source;
    }
    has(name) {
      return Boolean((pick(this.source.boxes, name) ?? pick(this.source.controls, name))?.checked);
    }
    get(name) {
      return pick(this.source.controls, name).value;
    }
  };
  return form;
}
