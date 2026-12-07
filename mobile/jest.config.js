module.exports = {
  preset: '@react-native/jest-preset',
  // Android only (no iOS in this project).
  haste: {
    defaultPlatform: 'android',
    platforms: ['android', 'native'],
  },
  // The preset only transforms js/ts/tsx; this app is JS + JSX.
  transform: {
    '^.+\\.(js|jsx)$': 'babel-jest',
  },
  setupFiles: ['<rootDir>/jest.setup.js'],
  // Hoisted RN packages live in the monorepo root node_modules.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|react-native-safe-area-context)/)',
  ],
};
