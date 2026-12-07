/**
 * Page controller: wires the form to the API and shows the results.
 * `initApp(doc)` does all the wiring, so a test can run it against a stand-in document.
 */
import { validateCity, validateProfile, validateAqi } from '/shared/validate.js';
import { fetchConfig, fetchPlan } from './api.js';
import { renderResults } from './render.js';
import { byId, clear } from './dom.js';
import { readProfile, restoreForm, saveForm } from './form-state.js';

const FIX_FIELD_MESSAGE = 'Please fix the highlighted field.';
const ARIA_INVALID = 'aria-invalid';
const GEOLOCATION_OPTIONS = { timeout: 10000, maximumAge: 600000 };

/**
 * Find every element the page controller touches.
 * @param {Pick<Document, 'getElementById'>} doc
 */
function lookup(doc) {
  /** @param {string} id */
  const get = (id) => byId(id, doc);
  return {
    form: /** @type {import('./form-state.js').PlanForm} */ (/** @type {unknown} */ (get('plan-form'))),
    statusEl: get('status'),
    results: get('results'),
    resultsBody: get('results-body'),
    submitBtn: /** @type {HTMLButtonElement} */ (get('submit')),
    locateBtn: /** @type {HTMLButtonElement} */ (get('locate')),
    cityInput: /** @type {HTMLInputElement} */ (get('city')),
    cityError: get('city-error'),
    aqiInput: /** @type {HTMLInputElement} */ (get('manual-aqi')),
    aqiError: get('aqi-error'),
    routineError: get('routine-error'),
    cadrField: get('cadr-field'),
    cadrError: get('cadr-error'),
    notesInput: /** @type {HTMLTextAreaElement} */ (get('notes')),
    notesCount: get('notes-count'),
    aiToggle: get('ai-toggle'),
  };
}

/** @typedef {ReturnType<typeof lookup>} Ui */

/**
 * @param {unknown} err
 * @returns {string} readable text for a caught value
 */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/**
 * @param {Ui} ui
 * @param {string} message
 * @param {boolean} [isError]
 */
function setStatus(ui, message, isError = false) {
  ui.statusEl.textContent = message;
  ui.statusEl.classList.toggle('is-error', isError);
}

/**
 * @param {HTMLElement} node
 * @param {HTMLElement|null} input
 * @param {string} [message]
 */
function showError(node, input, message) {
  node.textContent = message ?? '';
  node.hidden = !message;
  if (input) {
    if (message) {
      input.setAttribute(ARIA_INVALID, 'true');
    } else {
      input.removeAttribute(ARIA_INVALID);
    }
  }
}

/**
 * Enable or disable both buttons that start a request, so requests cannot overlap.
 * @param {Ui} ui
 * @param {boolean} busy
 */
function setBusy(ui, busy) {
  ui.submitBtn.disabled = busy;
  ui.locateBtn.disabled = busy;
}

/** @param {Ui} ui */
function syncRoutine(ui) {
  const { elements } = ui.form;
  const home = elements.mode.value === 'wfh';
  elements.commuteHours.disabled = home;
  if (home) {
    elements.commuteHours.value = '0';
  }
}

/** @param {Ui} ui */
function syncPurifier(ui) {
  ui.cadrField.hidden = !ui.form.elements.purifier.checked;
}

/**
 * @param {Ui} ui
 * @param {import('/shared/types.js').PlanResponse} result
 */
function show(ui, result) {
  ui.results.ownerDocument.body.dataset.level = String(result.plan.level);
  clear(ui.resultsBody);
  ui.resultsBody.append(renderResults(result));
  ui.results.hidden = false;
  ui.results.focus({ preventScroll: true });
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  ui.results.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Map a profile validation error message to its inline error element and input.
 * @param {Ui} ui
 * @param {string} message
 * @returns {{node: HTMLElement, input: HTMLInputElement}}
 */
function profileErrorTarget(ui, message) {
  const { elements } = ui.form;
  if (message.startsWith('Purifier')) {
    return { node: ui.cadrError, input: elements.cadr };
  }
  if (message.startsWith('Outdoor')) {
    return { node: ui.routineError, input: elements.exerciseHours };
  }
  return { node: ui.routineError, input: elements.commuteHours };
}

/**
 * Validate the profile part of the form. Shows the first problem and returns null when invalid.
 * @param {Ui} ui
 * @returns {import('/shared/types.js').Profile|null}
 */
function checkedProfile(ui) {
  const { elements } = ui.form;
  showError(ui.routineError, elements.commuteHours, '');
  elements.exerciseHours.removeAttribute(ARIA_INVALID);
  showError(ui.cadrError, elements.cadr, '');
  const profile = validateProfile(readProfile(ui.form));
  if (profile.ok) {
    return profile.value;
  }
  const message = profile.errors[0];
  const { node, input } = profileErrorTarget(ui, message);
  showError(node, input, message);
  input.focus();
  setStatus(ui, FIX_FIELD_MESSAGE, true);
  return null;
}

/**
 * Validate the form and send `where` ({city} | {lat, lon} | {aqi}) with the profile.
 * @param {Ui} ui
 * @param {Record<string, unknown>} where
 */
async function run(ui, where) {
  const profile = checkedProfile(ui);
  if (!profile) {
    return;
  }
  setBusy(ui, true);
  // When the server has no AI key, still ask: the response then labels the rule-based plan clearly.
  const useAi = ui.aiToggle.hidden || ui.form.elements.useAi.checked;
  setStatus(
    ui,
    useAi && !ui.aiToggle.hidden ? 'Reading the air and asking Gemini for your plan...' : 'Reading the air and building your plan...',
  );
  try {
    const result = await fetchPlan({ ...where, profile, notes: ui.notesInput.value, useAi });
    show(ui, result);
    saveForm({ form: ui.form, cityInput: ui.cityInput });
    const placeName = result.air.place ? result.air.place.name : 'your reading';
    setStatus(ui, `Plan ready for ${placeName}. AQI ${result.plan.aqi}, ${result.plan.category}.`);
  } catch (err) {
    setStatus(ui, messageOf(err), true);
  } finally {
    setBusy(ui, false);
  }
}

/**
 * Start `run` safely without leaving an unhandled rejection.
 * @param {Ui} ui
 * @param {Record<string, unknown>} where
 */
function launchRun(ui, where) {
  run(ui, where).catch((err) => {
    setBusy(ui, false);
    setStatus(ui, messageOf(err), true);
  });
}

/**
 * Ensure a collapsed parent <details> is opened before focusing a field inside it.
 * @param {HTMLElement} input
 */
function openParentDetails(input) {
  const details = /** @type {HTMLDetailsElement|null} */ (input.closest?.('details') ?? null);
  if (details) {
    details.open = true;
  }
}

/**
 * Handle a typed AQI. Returns true when the field was used (valid or not).
 * @param {Ui} ui
 * @returns {boolean}
 */
function submitManualAqi(ui) {
  const input = ui.aqiInput;
  const manual = input.value.trim();
  if (manual === '') {
    return false;
  }
  const aqi = validateAqi(manual);
  if (aqi.ok) {
    launchRun(ui, { aqi: aqi.value });
    return true;
  }
  showError(ui.aqiError, input, aqi.error);
  openParentDetails(input);
  input.focus();
  setStatus(ui, FIX_FIELD_MESSAGE, true);
  return true;
}

/**
 * @param {Ui} ui
 * @param {Event} event
 */
function onSubmit(ui, event) {
  event.preventDefault();
  const { cityInput } = ui;
  showError(ui.cityError, cityInput, '');
  showError(ui.aqiError, ui.aqiInput, '');
  if (submitManualAqi(ui)) {
    return;
  }
  const city = validateCity(cityInput.value);
  if (city.ok) {
    launchRun(ui, { city: city.value });
    return;
  }
  showError(ui.cityError, cityInput, city.error);
  cityInput.focus();
  setStatus(ui, FIX_FIELD_MESSAGE, true);
}

/**
 * Ask the device for its position. Both request buttons stay disabled until it answers.
 * @param {Ui} ui
 * @param {Pick<Navigator, 'geolocation'>|{}} nav
 */
function onLocate(ui, nav) {
  if (!('geolocation' in nav)) {
    setStatus(ui, 'Your browser cannot share location. Type your city instead.', true);
    return;
  }
  setBusy(ui, true);
  setStatus(ui, 'Asking your device for your location...');
  nav.geolocation.getCurrentPosition(
    (pos) => run(ui, { lat: pos.coords.latitude, lon: pos.coords.longitude }).finally(() => setBusy(ui, false)),
    () => {
      setBusy(ui, false);
      setStatus(ui, 'Location was not shared. Type your city instead.', true);
    },
    GEOLOCATION_OPTIONS,
  );
}

/** @param {Ui} ui */
function syncNotesCount(ui) {
  ui.notesCount.textContent = String(ui.notesInput.value.length);
}

/**
 * Wire the page: listeners, saved form state and the server's AI setting.
 * @param {Pick<Document, 'getElementById'>} doc
 * @param {Pick<Navigator, 'geolocation'>|{}} [nav] the browser's navigator
 * @returns {Ui} the elements it wired, for tests
 */
export function initApp(doc, nav = globalThis.navigator) {
  const ui = lookup(doc);
  ui.form.addEventListener('submit', (event) => onSubmit(ui, event));
  ui.locateBtn.addEventListener('click', () => onLocate(ui, nav));
  ui.form.elements.mode.addEventListener('change', () => syncRoutine(ui));
  ui.form.elements.purifier.addEventListener('change', () => syncPurifier(ui));
  ui.notesInput.addEventListener('input', () => syncNotesCount(ui));
  restoreForm({ form: ui.form, cityInput: ui.cityInput });
  syncRoutine(ui);
  syncPurifier(ui);
  syncNotesCount(ui);
  fetchConfig()
    .then((config) => {
      ui.aiToggle.hidden = !config.aiEnabled;
    })
    .catch(() => {
      ui.aiToggle.hidden = true;
    });
  return ui;
}

// In a real page the form exists, so start up. A test imports this file without one.
if (typeof document !== 'undefined' && document.getElementById('plan-form')) {
  initApp(document);
}
