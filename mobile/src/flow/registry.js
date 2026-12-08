/**
 * PD-037 — In-memory ticket registry for the agent flow, until the SQLite
 * store lands (PD-019 index / registrations). Holds numbers only: no ID,
 * name or date. TODO(PD-019): persist ref + ticket + business fields in the
 * encrypted DB and allocate tickets there.
 *
 * Contract used by AgentFlow: { nextTicket(): number|Promise<number>,
 *                               count(): number }
 */
export function createMemoryRegistry({ nextTicket = 1, count = 0 } = {}) {
  let next = nextTicket;
  let registered = count;
  return Object.freeze({
    nextTicket() {
      const n = next;
      next += 1;
      registered += 1;
      return n;
    },
    count: () => registered,
  });
}

/** DEV demo seed (literal `__DEV__` so Metro drops it from the field bundle). */
export function defaultRegistry() {
  return __DEV__
    ? createMemoryRegistry(require('./devDemo').DEMO_REGISTRY_SEED)
    : createMemoryRegistry();
}
