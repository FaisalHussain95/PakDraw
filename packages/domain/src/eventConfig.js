'use strict';

/**
 * PD-083 — Event creation rules: defaults and validation of the admin's
 * "New event" form (PLAN §6.1, §5.A.4, §1 "Affichage public").
 * PLAN §1 target: none directly (admin setup, off the registration path).
 *
 * The config has exactly the shape PakEvent.createEvent takes (ADR-0001 A4
 * §11.2): { name, eventDate: 'YYYY-MM-DD', minAge, cap,
 *           display: 'ticket'|'ticket_name', supervisorContact: string|null }
 *
 * defaultEventConfig(today) -> the form's starting values
 * validateEventConfig(input) -> { ok, errors: string[], config | null }
 *
 * Rules:
 *  - name: required, trimmed, 1..EVENT_NAME_MAX_LENGTH characters (code
 *    points, so Urdu letters count once), no control, bidi-control,
 *    invisible or interlinear-annotation characters (they could spoof what
 *    other screens show). ZWNJ/ZWJ (U+200C/U+200D) stay allowed for Urdu.
 *  - eventDate: a real calendar date as 'YYYY-MM-DD' (`{y,m,d}` accepted
 *    and normalized to the string).
 *  - minAge: an integer in [MIN_MAJORITY_AGE, MAX_MAJORITY_AGE], the same
 *    bounds checkMajority accepts. Default 18 (D-29).
 *  - cap: exactly 1 (D-28: one participation per ID). Absent = 1.
 *  - display: one of EVENT_DISPLAY. Absent = ticket only (PD-083 AC2: no
 *    explicit choice stores ticket-only).
 *  - supervisorContact: optional; null, or a trimmed string of at most
 *    SUPERVISOR_CONTACT_MAX_LENGTH characters with the same character rule
 *    as the name. Empty = null.
 *  - There is no expired-card setting: expired cards are always refused
 *    (D-36). Unknown keys are rejected, so such a flag can never be stored.
 *
 * Errors are reason codes only, never the offending value (the event name
 * must not reach logs, PD-083 AC6).
 */

const { toDate, formatIsoDate } = require('./dates');
const {
  DEFAULT_MAJORITY_CONFIG,
  MIN_MAJORITY_AGE,
  MAX_MAJORITY_AGE,
} = require('./majority');

const EVENT_NAME_MAX_LENGTH = 60;
const SUPERVISOR_CONTACT_MAX_LENGTH = 80;

/** D-28: one participation per ID, not configurable in V1. */
const EVENT_CAP = 1;

const EVENT_DISPLAY = Object.freeze({
  TICKET: 'ticket',
  TICKET_NAME: 'ticket_name',
});
const EVENT_DISPLAY_VALUES = Object.freeze(Object.values(EVENT_DISPLAY));

const EVENT_CONFIG_ERRORS = Object.freeze({
  INPUT_INVALID: 'event_config_invalid',
  UNKNOWN_FIELD: 'event_config_unknown_field',
  NAME_REQUIRED: 'event_name_required',
  NAME_TOO_LONG: 'event_name_too_long',
  NAME_INVALID: 'event_name_invalid',
  DATE_INVALID: 'event_date_invalid',
  MIN_AGE_INVALID: 'min_age_invalid',
  CAP_INVALID: 'cap_invalid',
  DISPLAY_INVALID: 'display_invalid',
  CONTACT_INVALID: 'supervisor_contact_invalid',
});

const FIELDS = Object.freeze([
  'name',
  'eventDate',
  'minAge',
  'cap',
  'display',
  'supervisorContact',
]);

// C0/C1 controls (incl. newline, tab); ZWSP, LRM, RLM, Arabic letter mark;
// line/paragraph separators; bidi embeddings, overrides and isolates; BOM
// (ZWNBSP); interlinear annotation anchors. Not ZWNJ/ZWJ (Urdu needs them).
const FORBIDDEN_TEXT_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF\uFFF9-\uFFFB]/;

/** The form's starting values; `today` is injected (no clock read here). */
function defaultEventConfig(today) {
  const date = toDate(today);
  return Object.freeze({
    name: '',
    eventDate: date ? formatIsoDate(date) : null,
    minAge: DEFAULT_MAJORITY_CONFIG.majorityAge,
    cap: EVENT_CAP,
    display: EVENT_DISPLAY.TICKET,
    supervisorContact: null,
  });
}

/** Trimmed text, or an error code. `required` false: empty -> null. */
function checkText(value, { max, required, missing, tooLong, invalid }) {
  if (value === undefined || value === null) {
    return required ? { error: missing } : { value: null };
  }
  if (typeof value !== 'string') {
    return { error: required ? missing : invalid };
  }
  const text = value.trim();
  if (text.length === 0) {
    return required ? { error: missing } : { value: null };
  }
  if (FORBIDDEN_TEXT_CHARS.test(text)) {
    return { error: invalid };
  }
  if (Array.from(text).length > max) {
    return { error: tooLong };
  }
  return { value: text };
}

function validateEventConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([EVENT_CONFIG_ERRORS.INPUT_INVALID]),
      config: null,
    });
  }
  const errors = [];
  if (Object.keys(input).some(k => !FIELDS.includes(k))) {
    errors.push(EVENT_CONFIG_ERRORS.UNKNOWN_FIELD);
  }

  const name = checkText(input.name, {
    max: EVENT_NAME_MAX_LENGTH,
    required: true,
    missing: EVENT_CONFIG_ERRORS.NAME_REQUIRED,
    tooLong: EVENT_CONFIG_ERRORS.NAME_TOO_LONG,
    invalid: EVENT_CONFIG_ERRORS.NAME_INVALID,
  });
  if (name.error) {
    errors.push(name.error);
  }

  const date = toDate(input.eventDate);
  if (date === null) {
    errors.push(EVENT_CONFIG_ERRORS.DATE_INVALID);
  }

  const { minAge } = input;
  if (
    !Number.isInteger(minAge) ||
    minAge < MIN_MAJORITY_AGE ||
    minAge > MAX_MAJORITY_AGE
  ) {
    errors.push(EVENT_CONFIG_ERRORS.MIN_AGE_INVALID);
  }

  const cap = input.cap === undefined ? EVENT_CAP : input.cap;
  if (cap !== EVENT_CAP) {
    errors.push(EVENT_CONFIG_ERRORS.CAP_INVALID);
  }

  const display =
    input.display === undefined ? EVENT_DISPLAY.TICKET : input.display;
  if (!EVENT_DISPLAY_VALUES.includes(display)) {
    errors.push(EVENT_CONFIG_ERRORS.DISPLAY_INVALID);
  }

  const contact = checkText(input.supervisorContact, {
    max: SUPERVISOR_CONTACT_MAX_LENGTH,
    required: false,
    tooLong: EVENT_CONFIG_ERRORS.CONTACT_INVALID,
    invalid: EVENT_CONFIG_ERRORS.CONTACT_INVALID,
  });
  if (contact.error) {
    errors.push(contact.error);
  }

  if (errors.length) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze(errors),
      config: null,
    });
  }
  return Object.freeze({
    ok: true,
    errors: Object.freeze([]),
    config: Object.freeze({
      name: name.value,
      eventDate: formatIsoDate(date),
      minAge,
      cap,
      display,
      supervisorContact: contact.value,
    }),
  });
}

module.exports = {
  EVENT_NAME_MAX_LENGTH,
  SUPERVISOR_CONTACT_MAX_LENGTH,
  EVENT_CAP,
  EVENT_DISPLAY,
  EVENT_DISPLAY_VALUES,
  EVENT_CONFIG_ERRORS,
  defaultEventConfig,
  validateEventConfig,
};
