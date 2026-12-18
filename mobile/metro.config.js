const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');
const sharedRoot = path.resolve(repoRoot, 'shared');

const config = getDefaultConfig(projectRoot);

// Watch only the shared/ folder at the repo root (do not watch repoRoot/.git/.next/node_modules)
config.watchFolders = [sharedRoot];

// Prioritize mobile/node_modules while keeping hierarchical lookup enabled for nested packages
// inside mobile/node_modules (e.g. react-native/node_modules/@react-native/virtualized-lists).
// Root repo node_modules are excluded below via blockList so web deps never shadow SDK 53.
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.disableHierarchicalLookup = false;

// Exclude native build outputs and root node_modules from Metro's file map and watcher
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const existingBlockList = config.resolver.blockList;
const existingBlockSources = Array.isArray(existingBlockList)
  ? existingBlockList.map((r) => `(?:${r.source})`)
  : existingBlockList instanceof RegExp
    ? [`(?:${existingBlockList.source})`]
    : [];
const nativeBuildPatterns = [
  `${escapeRegex(path.resolve(projectRoot, 'android'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(projectRoot, 'ios'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(repoRoot, 'android'))}[\\\\/].*`,
  `${escapeRegex(path.resolve(repoRoot, 'node_modules'))}[\\\\/].*`,
];
config.resolver.blockList = new RegExp(
  [...existingBlockSources, ...nativeBuildPatterns].join('|')
);

// @shared alias
config.resolver.extraNodeModules = {
  '@shared': sharedRoot,
};

module.exports = withNativeWind(config, { input: './global.css' });
