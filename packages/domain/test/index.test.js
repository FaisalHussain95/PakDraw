'use strict';

describe('@pakdraw/domain entry point', () => {
  it('exports a frozen API with a version', () => {
    const domain = require('../src');
    expect(domain.DOMAIN_VERSION).toBe('0.0.1');
    expect(Object.isFrozen(domain)).toBe(true);
  });

  it('has no side effects at import time (PD-002 AC3)', () => {
    const globalsBefore = new Set(Object.getOwnPropertyNames(globalThis));
    jest.isolateModules(() => {
      require('../src');
    });
    const added = Object.getOwnPropertyNames(globalThis).filter(
      name => !globalsBefore.has(name),
    );
    expect(added).toEqual([]);
  });
});
