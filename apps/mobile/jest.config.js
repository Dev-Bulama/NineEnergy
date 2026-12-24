const path = require('path');

module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['./jest.setup.js'],
  // packages/shared's imports (zod) come from this app's node_modules, as in metro.config.js.
  // Without this, Jest only finds them when the website's packages are installed too.
  modulePaths: ['<rootDir>/node_modules'],
  moduleNameMapper: {
    // Jest picks the icon library's ES-module build; its CommonJS build needs no transform.
    '^lucide-react-native/icons/(.*)$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
    '^@nine/shared$': path.join(__dirname, '../../packages/shared/src/index.js'),
    '^@nine/shared/(.*)$': path.join(__dirname, '../../packages/shared/src/$1.js'),
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|lucide-react-native|react-native-svg|react-native-screens|react-native-safe-area-context|react-native-keychain|react-native-config|react-native-gesture-handler|@react-native-async-storage|@testing-library|@tanstack)/)',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/__tests__/helpers.js'],
};
