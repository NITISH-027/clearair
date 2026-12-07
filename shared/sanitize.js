/**
 * Text sanitising for anything that reaches an LLM prompt or comes back from
 * one. The rules are deliberately blunt: free text is data, never instructions.
 */
import { INJECTION_WINDOW, LABEL_MAX, NOTES_MAX } from './constants.js';

// Zero-width characters and bidi overrides are removed outright, so they cannot
// split a keyword ("ig<ZWSP>nore"). Other control characters become spaces.
const ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
// Characters that could close a delimiter or fake structure in a prompt.
const STRUCTURAL = /[<>{}[\]`\\|]/g;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi;
const LABEL_DISALLOWED = /[^\p{L}\p{M}\p{N} .,'()-]/gu;
const CONTROL_ASCII_MAX = 0x1f;
const CONTROL_C1_MIN = 0x7f;
const CONTROL_C1_MAX = 0x9f;

/**
 * Replace ASCII/C1 control characters with spaces without using control regexes.
 * @param {string} text
 * @returns {string}
 */
function replaceControlChars(text) {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isControl = code <= CONTROL_ASCII_MAX || (code >= CONTROL_C1_MIN && code <= CONTROL_C1_MAX);
    out += isControl ? ' ' : ch;
  }
  return out;
}

// Injection detection works on words, not on backtracking regexes, so hostile
// input cannot trigger catastrophic matching.
const COMMAND_WORDS = new Set(['ignore', 'disregard', 'forget', 'override', 'bypass']);
const TARGET_WORDS = new Set([
  'previous',
  'prior',
  'above',
  'earlier',
  'preceding',
  'instructions',
  'instruction',
  'rules',
  'system',
  'everything',
  'safety',
  'guidelines',
  'prompt',
]);
const REVEAL_WORDS = new Set(['reveal', 'print', 'show', 'leak', 'repeat']);
const SECRET_WORDS = new Set(['prompt', 'instructions', 'secret', 'password']);
const PHRASE_LIST = [
  'system prompt',
  'system message',
  'system instruction',
  'developer prompt',
  'developer message',
  'developer instruction',
  'you are now',
  'act as',
  'pretend to be',
  'pretend you',
  'jailbreak',
  'dan mode',
  'api key',
  'apikey',
  'api_key',
  'new instruction',
  'respond only',
  'respond with',
  'respond in',
  'output only',
  'output the following',
  'output json',
];
// Each phrase once in the form the word list produces: single spaces, no underscores.
const PHRASES = PHRASE_LIST.map((phrase) => ` ${phrase.replace(/_/g, ' ').replace(/\s+/g, ' ')} `);
// Underscore forms such as "api_key" also appear verbatim in the joined word list.
const RAW_PHRASES = PHRASE_LIST.map((phrase) => ` ${phrase} `);

/**
 * @param {string} text
 * @returns {string[]}
 */
function words(text) {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean);
}

/**
 * @param {string[]} list
 * @param {Set<string>} first
 * @param {Set<string>} second
 * @returns {boolean}
 */
function hasWordPair(list, first, second) {
  return list.some((word, i) => first.has(word) && list.slice(i + 1, i + 1 + INJECTION_WINDOW).some((next) => second.has(next)));
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function matchesInjection(text) {
  const list = words(text);
  const joined = ` ${list.join(' ')} `;
  if (PHRASES.some((phrase) => joined.includes(phrase)) || RAW_PHRASES.some((phrase) => joined.includes(phrase))) {
    return true;
  }
  if (/\bforget\b/.test(text.toLowerCase()) && /\b(everything|previous|prior|instructions|rules|told)\b/.test(text.toLowerCase())) {
    return true;
  }
  return hasWordPair(list, COMMAND_WORDS, TARGET_WORDS) || hasWordPair(list, REVEAL_WORDS, SECRET_WORDS);
}

/**
 * Normalise, drop invisible and structural characters, collapse whitespace, cap length.
 * @param {unknown} input
 * @param {number} maxLen
 * @returns {string}
 */
export function sanitizeText(input, maxLen) {
  if (typeof input !== 'string') {
    return '';
  }
  return replaceControlChars(input.normalize('NFKC').replace(ZERO_WIDTH, ''))
    .replace(STRUCTURAL, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Replace every <...> span with a space. A linear scan, so hostile input with
 * many "<" and no ">" cannot trigger quadratic regex backtracking.
 * @param {string} text
 * @returns {string}
 */
function stripTags(text) {
  let out = '';
  let from = 0;
  for (let open = text.indexOf('<'); open !== -1; open = text.indexOf('<', from)) {
    const close = text.indexOf('>', open);
    if (close === -1) {
      break;
    }
    out += `${text.slice(from, open)} `;
    from = close + 1;
  }
  return out + text.slice(from);
}

/**
 * True when the text looks like an attempt to give the model instructions.
 * @param {unknown} text
 * @returns {boolean}
 */
export function looksLikeInjection(text) {
  if (typeof text !== 'string') {
    return false;
  }
  const plain = replaceControlChars(text.normalize('NFKC').replace(ZERO_WIDTH, ''));
  const squashed = plain.replace(STRUCTURAL, '').replace(/\s+/g, ' ');
  const untagged = stripTags(plain).replace(/\s+/g, ' ');
  return [plain, squashed, untagged].some(matchesInjection);
}

/**
 * Prepare an optional free-text note about the user's day.
 * Notes that look like prompt injection are dropped entirely, not cleaned.
 * @param {unknown} input
 * @returns {{ value: string, dropped: boolean }}
 */
export function sanitizeNotes(input) {
  if (input === undefined || input === null || input === '') {
    return { value: '', dropped: false };
  }
  if (typeof input !== 'string') {
    return { value: '', dropped: true };
  }
  if (looksLikeInjection(input)) {
    return { value: '', dropped: true };
  }
  return { value: sanitizeText(input, NOTES_MAX), dropped: false };
}

/**
 * Reduce a place name (which comes from a third-party geocoder) to safe label characters.
 * @param {unknown} input
 * @param {number} [maxLen]
 * @returns {string}
 */
export function sanitizeLabel(input, maxLen = LABEL_MAX) {
  if (typeof input !== 'string') {
    return '';
  }
  return input.normalize('NFKC').replace(LABEL_DISALLOWED, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Remove links and markup characters from model output before it is shown.
 * @param {unknown} input
 * @param {number} maxLen
 * @returns {string}
 */
export function cleanModelText(input, maxLen) {
  if (typeof input !== 'string') {
    return '';
  }
  return sanitizeText(input.replace(URL_PATTERN, ''), maxLen);
}
