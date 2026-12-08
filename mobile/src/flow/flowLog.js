/**
 * PD-037 / PD-020 — Logger of the agent flow. Reason codes and numbers only
 * (ticket, device code); never a field value. App-level refusal codes are
 * registered with the domain logger's allow-list.
 */
import { createAppLogger } from '../log';

export const FLOW_REASON_CODES = Object.freeze({
  under18: 'under_majority_age', // domain MAJORITY_REASONS.UNDER_MAJORITY_AGE
  expired: 'card_expired',
  limit: 'ticket_limit_reached',
  photo: 'photo_mismatch',
});

export const flowLog = createAppLogger({
  extraReasonCodes: [
    'card_expired',
    'ticket_limit_reached',
    'photo_mismatch',
    'lookup_failed',
  ],
});
