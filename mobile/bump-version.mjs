#!/usr/bin/env node
/**
 * Syncs mobile/app.json (expo.version + android.versionCode) and mobile/package.json
 * in one step before running `npx expo prebuild --clean` and building a release APK.
 *
 * Usage:
 *   node bump-version.mjs 2.5.6
 *   node bump-version.mjs 2.5.6 --code 8
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appJsonPath = path.join(__dirname, 'app.json');
const pkgJsonPath = path.join(__dirname, 'package.json');

const args = process.argv.slice(2);
const rawVersion = (args[0] || '').trim().replace(/^v/i, '');
const codeFlagIdx = args.indexOf('--code');
const forcedCode =
  codeFlagIdx !== -1 && args[codeFlagIdx + 1]
    ? Number.parseInt(args[codeFlagIdx + 1], 10)
    : null;

if (!/^\d+\.\d+\.\d+$/.test(rawVersion)) {
  console.error('Usage: node bump-version.mjs <semver> [--code N]   (example: node bump-version.mjs 2.5.6)');
  process.exit(1);
}

const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));

const currentVersion = String(appJson?.expo?.version || '0.0.0');
const currentCode = Number(appJson?.expo?.android?.versionCode || 0) || 0;
const nextCode =
  forcedCode && Number.isInteger(forcedCode) && forcedCode > 0
    ? forcedCode
    : currentCode + 1;

appJson.expo.version = rawVersion;
appJson.expo.android = appJson.expo.android || {};
appJson.expo.android.versionCode = nextCode;
pkgJson.version = rawVersion;

fs.writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`, 'utf8');
fs.writeFileSync(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');

console.log(
  `Updated ChezaDM mobile: v${currentVersion} (code ${currentCode}) -> v${rawVersion} (code ${nextCode})`
);
console.log('Next step: npx expo prebuild --clean && build your release APK.');
