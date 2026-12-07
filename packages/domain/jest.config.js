/**
 * Plain Node Jest config: no React Native preset, no Babel transform.
 * Domain code is CommonJS so it runs as-is in Node, Jest and Metro.
 */
module.exports = {
  testEnvironment: 'node',
  transform: {},
  roots: ['<rootDir>/src', '<rootDir>/test'],
  collectCoverageFrom: ['src/**/*.js'],
  coverageReporters: ['text-summary', 'lcov'],
};
