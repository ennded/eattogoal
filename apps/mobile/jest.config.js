module.exports = {
  preset: 'jest-expo',
  // @eat2goal/shared is built as ES modules. Jest resolves the workspace symlink to
  // packages/shared/dist (outside node_modules), so it is transformed by default.
  // The pattern below also keeps it transformed if it is ever copied into node_modules.
  transformIgnorePatterns: [
    'node_modules/(?!(?:.pnpm/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|react-navigation|@react-navigation/.*|@eat2goal/.*))',
  ],
  // npm nests expo-modules-core inside expo/node_modules, but jest-expo requires it directly.
  // Let Jest look there too. (Cleaner fix: add expo-modules-core as an explicit devDependency.)
  moduleDirectories: ['node_modules', '<rootDir>/node_modules/expo/node_modules'],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
};
