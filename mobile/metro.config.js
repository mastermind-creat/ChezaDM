const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');
const sharedRoot = path.resolve(repoRoot, 'shared');

const config = getDefaultConfig(projectRoot);

// Watch only the shared/ folder at the repo root (do not watch repoRoot/.git/.next/node_modules)
config.watchFolders = [sharedRoot];

// Look for node_modules in both mobile/ and the repo root
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(repoRoot, 'node_modules'),
];

// Exclude native Android/iOS build outputs from Metro's file map and watcher on Windows
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const existingBlockSource =
  config.resolver.blockList instanceof RegExp ? config.resolver.blockList.source : null;
const nativeBuildPatterns = [
  `${escapeRegex(path.resolve(projectRoot, 'android'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(projectRoot, 'ios'))}[\\\\/].*`,
];
config.resolver.blockList = new RegExp(
  [...(existingBlockSource ? [existingBlockSource] : []), ...nativeBuildPatterns].join('|')
);

// @shared alias
config.resolver.extraNodeModules = {
  '@shared': sharedRoot,
};

module.exports = withNativeWind(config, { input: './global.css' });
