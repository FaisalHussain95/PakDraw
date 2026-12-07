/* eslint-env jest */
// Safe-area context native module mock (official mock shipped by the library).
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
