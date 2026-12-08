/**
 * PD-082 — Which mode this phone runs in, from PakStore.getActiveEvent()
 * (ADR-0001 A4 §11.3): `null` | { eventId, mode: 'admin'|'agent',
 * deviceCode, state, name, eventDate, minAge, … }.
 *
 *  - no active event (fresh install, or only closed events): the chooser;
 *  - mode 'admin': admin home;
 *  - any other mode: the agent flow (least privilege: an unknown mode never
 *    reaches admin screens or the chooser, which would allow a second
 *    event, PD-082 AC4).
 *
 * Used by the DEBUG-build role router only. The field build mounts the
 * agent flow directly until the native modules and the admin UI ship
 * (TODO(PD-078/PD-082)).
 */
export const ROUTES = Object.freeze({
  CHOOSER: 'chooser',
  ADMIN: 'admin',
  AGENT: 'agent',
});

export function routeFor(activeEvent) {
  if (!activeEvent || typeof activeEvent !== 'object') {
    return { route: ROUTES.CHOOSER, event: null };
  }
  return {
    route: activeEvent.mode === 'admin' ? ROUTES.ADMIN : ROUTES.AGENT,
    event: activeEvent,
  };
}
