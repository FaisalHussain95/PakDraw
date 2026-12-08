/**
 * Injected clock of the agent flow: `today()` is the event/registration day
 * used for age and expiry (calendar date on the device, local time).
 */
export const systemClock = Object.freeze({
  today() {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  },
});

/** Fixed clock for tests and demos. */
export const fixedClock = today =>
  Object.freeze({ today: () => ({ ...today }) });
