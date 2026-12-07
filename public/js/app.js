/**
 * Page controller: wires the form to the API and shows the results.
 * `initApp(doc)` does all the wiring, so a test can run it against a stand-in document.
 */
import { validateAqi, validateCity } from '/shared/validate.js';
import { fetchConfig, fetchPlan } from './api.js';
import { clear } from './dom.js';
import { restoreForm, saveForm } from './form-state.js';
import {
  FIX_FIELD_MESSAGE,
  checkedProfile,
  lookup,
  openParentDetails,
  setBusy,
  setStatus,
  showError,
  syncNotesCount,
  syncPurifier,
  syncRoutine,
} from './form-ui.js';
import { renderResults } from './render.js';

const GEOLOCATION_OPTIONS = { timeout: 10000, maximumAge: 600000 };

/**
 * @param {unknown} err
 * @returns {string} readable text for a caught value
 */
const messageOf = (err) => (err instanceof Error ? err.message : String(err));

/**
 * @param {import('./form-ui.js').Ui} ui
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
 * Validate the form and send `where` ({city} | {lat, lon} | {aqi}) with the profile.
 * @param {import('./form-ui.js').Ui} ui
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
 * Handle a typed AQI. Returns true when the field was used (valid or not).
 * @param {import('./form-ui.js').Ui} ui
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
    void run(ui, { aqi: aqi.value });
    return true;
  }
  showError(ui.aqiError, input, aqi.error);
  openParentDetails(input);
  input.focus();
  setStatus(ui, FIX_FIELD_MESSAGE, true);
  return true;
}

/**
 * @param {import('./form-ui.js').Ui} ui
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
    void run(ui, { city: city.value });
    return;
  }
  showError(ui.cityError, cityInput, city.error);
  cityInput.focus();
  setStatus(ui, FIX_FIELD_MESSAGE, true);
}

/**
 * Ask the device for its position. Both request buttons stay disabled until it answers.
 * @param {import('./form-ui.js').Ui} ui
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

/**
 * Wire the page: listeners, saved form state and the server's AI setting.
 * @param {Pick<Document, 'getElementById'>} doc
 * @param {Pick<Navigator, 'geolocation'>|{}} [nav] the browser's navigator
 * @returns {import('./form-ui.js').Ui} the elements it wired, for tests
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
  void fetchConfig().then((config) => {
    ui.aiToggle.hidden = !config.aiEnabled;
  });
  return ui;
}

// In a real page the form exists, so start up. A test imports this file without one.
if (typeof document !== 'undefined' && document.getElementById('plan-form')) {
  initApp(document);
}
