module.exports = {
  preset: 'jest-expo',
  // @eat2goal/shared is built as ES modules. Jest resolves the workspace symlink to
  // packages/shared/dist (outside node_modules), so it is transformed by default.
  // The pattern below also keeps it transformed if it is ever copied into node_modules.
  // standard-navigation (used by expo-router) also ships ES modules.
  transformIgnorePatterns: [
    'node_modules/(?!(?:.pnpm/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|react-navigation|@react-navigation/.*|@eat2goal/.*|standard-navigation))',
  ],
  // npm nests expo-modules-core inside expo/node_modules, but jest-expo requires it directly.
  // Let Jest look there too. (Cleaner fix: add expo-modules-core as an explicit devDependency.)
  moduleDirectories: ['node_modules', '<rootDir>/node_modules/expo/node_modules'],
  moduleNameMapper: {
    // Same reason as in metro.config.js: libraries hoisted to the repo root (react-query, react-hook-form,
    // zustand) must use this app's React 19, not the web app's React 18.
    '^react$': '<rootDir>/node_modules/react',
    '^react/(.*)$': '<rootDir>/node_modules/react/$1',
    // Every Reanimated mock (including the one expo-router/testing-library installs) uses our stand-in.
    '^react-native-reanimated/mock$': '<rootDir>/test-utils/reanimatedMock.ts',
  },
  setupFilesAfterEnv: ['<rootDir>/test-utils/setup.tsx'],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
  // The first slow render of a file can pass 5 seconds when the whole `npm test` runs every workspace at once.
  testTimeout: 20000,
};
