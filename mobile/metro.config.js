const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');
const sharedRoot = path.resolve(repoRoot, 'shared');

const config = getDefaultConfig(projectRoot);

// Watch only the shared/ folder at the repo root (do not watch repoRoot/.git/.next/node_modules)
config.watchFolders = [sharedRoot];

// Resolve packages strictly from mobile/node_modules so root web/Expo deps never shadow SDK 53
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.disableHierarchicalLookup = true;

// Exclude native build outputs and root node_modules from Metro's file map and watcher
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const existingBlockSource =
  config.resolver.blockList instanceof RegExp ? config.resolver.blockList.source : null;
const nativeBuildPatterns = [
  `${escapeRegex(path.resolve(projectRoot, 'android'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(projectRoot, 'ios'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(repoRoot, 'android'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(repoRoot, 'node_modules'))}[\\\\/].*`,
];
config.resolver.blockList = new RegExp(
  [...(existingBlockSource ? [existingBlockSource] : []), ...nativeBuildPatterns].join('|')
);

// @shared alias
config.resolver.extraNodeModules = {
  '@shared': sharedRoot,
};

module.exports = withNativeWind(config, { input: './global.css' });
