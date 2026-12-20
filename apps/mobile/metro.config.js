// Metro config for an npm-workspaces monorepo.
// Expo auto-detects most of this; the settings below are explicit so the shared
// package (packages/shared) always resolves, and a second copy of React is never picked up.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch the whole repo so edits in packages/shared reload the app.
config.watchFolders = [workspaceRoot];

// Look in apps/mobile/node_modules first (React 19 lives here), then the repo root.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

module.exports = config;
