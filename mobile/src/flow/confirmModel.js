/**
 * PD-037 — Confirmation screen model (pure, no React). Turns the fields of
 * one scan (ADR-0001 §4.2 `onResult.fields` shape) plus the agent's edits
 * into display rows, blockers and the verdict of the Confirm button.
 * PLAN §1 target: T-reg (keyboard-free confirmation, no manual age maths).
 *
 * Field shape: { value: string|null, status, corrected?, correctedFrom? }
 *  - status (wire): 'proposed' | 'confirmed' | 'uncertain' | 'missing';
 *    JS adds 'edited' for values the agent typed or changed.
 *  - dates are ISO 'YYYY-MM-DD' (native normalizes card dates, ADR-0001 A1);
 *    JS only formats them for display and compares calendar dates.
 *  - `correctedFrom` (optional, not yet in ADR-0001 §4.2): index from which
 *    native corrected characters, for the underlined "Corrected" mark.
 *
 * Chips never say "verified": native `confirmed` (a machine consistency
 * check) shows as "Matches", `proposed` as "Read" (ADR-0001 A2 §9.5).
 */
import {
  checkMajority,
  DEFAULT_MAJORITY_CONFIG,
  compareDates,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  MAJORITY_STATUS,
} from '@pakdraw/domain';

/**
 * Event rules used by the confirmation screen. Until event setup passes the
 * event's own rules, the domain's event-creation defaults apply (majority
 * age 18, D-29; event_day, mar1).
 */
export const DEFAULT_RULES = Object.freeze({
  majorityAge: DEFAULT_MAJORITY_CONFIG.majorityAge,
  referenceDateRule: DEFAULT_MAJORITY_CONFIG.referenceDateRule,
  leapDayRule: DEFAULT_MAJORITY_CONFIG.leapDayRule,
});

const MISSING = Object.freeze({ value: null, status: 'missing' });

/** Wire status -> chip state (read/match/check/missing/fixed/edited). */
export function chipStatus(field) {
  const f = field || MISSING;
  if (f.status === 'edited') {
    return 'edited';
  }
  if (f.status === 'missing' || f.value === null || f.value === undefined) {
    return 'missing';
  }
  if (f.status === 'uncertain') {
    return 'check';
  }
  if (f.corrected) {
    return 'fixed';
  }
  return f.status === 'confirmed' ? 'match' : 'read';
}

/** 'YYYY-MM-DD' -> 'DD/MM/YYYY' for display; null when not a valid date. */
export function formatDisplayDate(iso) {
  const d = parseIsoDate(iso);
  if (!d) {
    return null;
  }
  const p = n => String(n).padStart(2, '0');
  return `${p(d.d)}/${p(d.m)}/${d.y}`;
}

/** Split a value into [plain, correctedTail] for the "Corrected" mark. */
function splitMark(field) {
  const v = field.value;
  const from = field.correctedFrom;
  if (
    !field.corrected ||
    typeof v !== 'string' ||
    !Number.isInteger(from) ||
    from <= 0 ||
    from >= v.length
  ) {
    return { value: v, mark: '' };
  }
  return { value: v.slice(0, from), mark: v.slice(from) };
}

const isBlocking = status => status === 'check' || status === 'missing';

/**
 * @param {object} fields scan fields (identityNumber, name, nameUrdu,
 *        relationType, relationName, gender, dateOfBirth, dateOfExpiry)
 * @param {{ relation?: string|null, gender?: string|null, dob?: string|null,
 *           presence?: boolean }} edits
 * @param {object} rules DEFAULT_RULES shape
 * @param {{y:number,m:number,d:number}} today event/registration day
 */
export function buildConfirmModel(fields, edits, rules, today) {
  const F = k => (fields && fields[k]) || MISSING;
  const e = edits || {};

  const idF = F('identityNumber');
  const id = { ...splitMark(idF), status: chipStatus(idF) };

  const name = { value: F('name').value, status: chipStatus(F('name')) };
  const nameUrdu = {
    value: F('nameUrdu').value,
    status: chipStatus(F('nameUrdu')),
  };

  // Relation (ADR-0001 §9.5: 'unknown' is uncertain, never defaulted).
  const relType = F('relationType');
  const relName = F('relationName');
  let relation;
  const knownType =
    (relType.value === 'father' || relType.value === 'husband') &&
    relType.status !== 'uncertain';
  if (knownType) {
    relation = {
      kind: 'text',
      type: relType.value,
      value: relName.value,
      status: chipStatus(relName),
    };
  } else if (
    !e.relation &&
    (relType.value === null || relType.status === 'missing') &&
    relName.value === null
  ) {
    relation = { kind: 'text', type: null, value: null, status: 'missing' };
  } else {
    relation = {
      kind: 'choice',
      picked: e.relation || null,
      sub: relName.value,
      status: e.relation ? 'edited' : 'check',
    };
  }

  const gF = F('gender');
  const gRead = gF.value === 'M' || gF.value === 'F' ? gF.value : null;
  const gender = {
    value: e.gender || gRead,
    status:
      e.gender && e.gender !== gRead
        ? 'edited'
        : gRead
        ? chipStatus(gF)
        : 'missing',
  };

  const dobF = F('dateOfBirth');
  const dobIso = e.dob || dobF.value;
  const dobStatus = e.dob ? 'edited' : chipStatus(dobF);
  const majority = dobIso
    ? checkMajority({
        dateOfBirth: dobIso,
        majorityAge: rules.majorityAge,
        referenceDateRule: rules.referenceDateRule,
        leapDayRule: rules.leapDayRule,
        eventDay: today,
        registrationDay: today,
      })
    : null;
  const dob = {
    iso: dobIso,
    value: dobIso ? formatDisplayDate(dobIso) : null,
    status: dobStatus,
    eligibility:
      dobStatus === 'check' || !majority
        ? null
        : majority.status === MAJORITY_STATUS.ELIGIBLE
        ? 'adult'
        : majority.status === MAJORITY_STATUS.UNDERAGE
        ? 'under'
        : null,
  };

  const expF = F('dateOfExpiry');
  const exp = parseIsoDate(expF.value);
  const expired = exp ? compareDates(exp, today) < 0 : false;
  const expiry = {
    value: exp ? formatDisplayDate(expF.value) : null,
    status: chipStatus(expF),
    eligibility: exp ? (expired ? 'expired' : 'inDate') : null,
  };

  const idBlock = isBlocking(id.status);
  const dobBlock =
    isBlocking(dob.status) ||
    (majority !== null && majority.status === MAJORITY_STATUS.BLOCKED);
  const presenceBlock = !e.presence;
  const blockReason = idBlock
    ? 'id'
    : dobBlock
    ? 'dob'
    : presenceBlock
    ? 'presence'
    : null;

  let verdict = null;
  if (!blockReason) {
    if (majority && majority.status === MAJORITY_STATUS.UNDERAGE) {
      verdict = 'under18';
    } else if (expired) {
      // D-36: expired cards are always refused, no per-event setting.
      verdict = 'expired';
    } else {
      verdict = 'ok';
    }
  }

  return {
    id,
    name,
    nameUrdu,
    relation,
    gender,
    dob,
    expiry,
    blocked: blockReason !== null,
    blockReason,
    verdict,
    majority,
    majorityAge: rules.majorityAge,
  };
}

/** Start value of the DOB sheet: the current DOB, else 01/01/1990 (design). */
export function dobDraftFrom(iso) {
  const d = parseIsoDate(iso);
  return d ? { y: d.y, m: d.m, d: d.d } : { y: 1990, m: 1, d: 1 };
}

/**
 * One up/down step on the DOB sheet. Clamps like the design (day 1..31,
 * month 1..12, year 1920..this year) and, unlike the design, also keeps
 * the day inside the month (no 31/02).
 */
export function adjustDobDraft(draft, part, delta, maxYear) {
  const next = { ...draft };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  if (part === 'y') {
    next.y = clamp(draft.y + delta, 1920, maxYear);
  } else if (part === 'm') {
    next.m = clamp(draft.m + delta, 1, 12);
  } else {
    next.d = clamp(draft.d + delta, 1, daysInMonth(draft.y, draft.m));
  }
  next.d = Math.min(next.d, daysInMonth(next.y, next.m));
  return next;
}

export const draftToIso = draft => formatIsoDate(draft);

/** Fields after a manual lookup: only the typed ID, everything else missing. */
export function manualFields(displayId) {
  return {
    identityNumber: { value: displayId, status: 'edited' },
  };
}
