/**
 * Form UI helpers: DOM lookup, status/error updates, field sync and profile validation.
 */
import { validateProfile } from '/shared/validate.js';
import { byId } from './dom.js';
import { readProfile } from './form-state.js';

export const FIX_FIELD_MESSAGE = 'Please fix the highlighted field.';
const ARIA_INVALID = 'aria-invalid';
const ARIA_BUSY = 'aria-busy';

/**
 * Find every element the page controller touches.
 * @param {Pick<Document, 'getElementById'>} doc
 */
export function lookup(doc) {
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
 * @param {Ui} ui
 * @param {string} message
 * @param {boolean} [isError]
 */
export function setStatus(ui, message, isError = false) {
  ui.statusEl.textContent = message;
  ui.statusEl.classList.toggle('is-error', isError);
}

/**
 * @param {HTMLElement} node
 * @param {HTMLElement|null} input
 * @param {string} [message]
 */
export function showError(node, input, message) {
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
 * Enable or disable both request buttons and mark the form busy for assistive tech.
 * @param {Ui} ui
 * @param {boolean} busy
 */
export function setBusy(ui, busy) {
  ui.submitBtn.disabled = busy;
  ui.locateBtn.disabled = busy;
  if (busy) {
    ui.form.setAttribute(ARIA_BUSY, 'true');
  } else {
    ui.form.removeAttribute(ARIA_BUSY);
  }
}

/** @param {Ui} ui */
export function syncRoutine(ui) {
  const { elements } = ui.form;
  const home = elements.mode.value === 'wfh';
  elements.commuteHours.disabled = home;
  if (home) {
    elements.commuteHours.value = '0';
    elements.commuteHours.removeAttribute(ARIA_INVALID);
    if (!elements.exerciseHours.getAttribute?.(ARIA_INVALID)) {
      ui.routineError.textContent = '';
      ui.routineError.hidden = true;
    }
  }
}

/** @param {Ui} ui */
export function syncPurifier(ui) {
  const active = ui.form.elements.purifier.checked;
  ui.cadrField.hidden = !active;
  if (!active) {
    showError(ui.cadrError, ui.form.elements.cadr, '');
  }
}

/** @param {Ui} ui */
export function syncNotesCount(ui) {
  ui.notesCount.textContent = String(ui.notesInput.value.length);
}

/**
 * Ensure a collapsed parent <details> is opened before focusing a field inside it.
 * @param {HTMLElement} input
 */
export function openParentDetails(input) {
  const details = /** @type {HTMLDetailsElement|null} */ (input.closest?.('details') ?? null);
  if (details) {
    details.open = true;
  }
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
export function checkedProfile(ui) {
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
