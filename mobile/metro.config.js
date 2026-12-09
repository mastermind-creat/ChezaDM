const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

// Watch the shared/ folder at the repo root
config.watchFolders = [repoRoot];

// Look for node_modules in both mobile/ and the repo root
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(repoRoot, 'node_modules'),
];

// @shared alias
config.resolver.extraNodeModules = {
  '@shared': path.resolve(repoRoot, 'shared'),
};

module.exports = withNativeWind(config, { input: './global.css' });
