#!/usr/bin/env node
// Keeps the TWA shell version in one place.
//
// Every build of the Android wrapper must report which version it is, so the web
// app can tell an outdated install from a current one. JavaScript inside a
// Trusted Web Activity has no API for that, so the start URL carries it:
//
//   "startUrl": "/?shell=1.0.0"
//
// This script rewrites appVersionName / appVersionCode / startUrl together so
// they can never drift apart.
//
// Usage:
//   node android-twa/version.mjs 1.1.0            bump to 1.1.0, versionCode +1
//   node android-twa/version.mjs 1.1.0 --code 7   force a specific versionCode
//   node android-twa/version.mjs                  print the current values
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MANIFEST_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'twa-manifest.json');
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (err) {
    fail(`could not read ${MANIFEST_PATH}: ${err.message}`);
  }
}

function shellStartUrl(version) {
  return `/?shell=${version}`;
}

const argv = process.argv.slice(2);
const codeFlagIndex = argv.findIndex((arg) => arg === '--code');
const codeValueIndex = codeFlagIndex >= 0 ? codeFlagIndex + 1 : -1;
const forcedCode =
  codeFlagIndex >= 0 ? Number.parseInt(argv[codeFlagIndex + 1], 10) : undefined;
const positional = argv.filter(
  (arg, index) => !arg.startsWith('--') && index !== codeValueIndex
);
const requestedVersion = positional[0];

const manifest = readManifest();
const currentVersionName = String(manifest.appVersionName || manifest.appVersion || '');
const currentVersionCode = Number(manifest.appVersionCode) || 0;

if (!requestedVersion) {
  console.log(
    `current: ${currentVersionName} (versionCode ${currentVersionCode}), startUrl ${manifest.startUrl}`
  );
  process.exit(0);
}

if (!VERSION_PATTERN.test(requestedVersion)) {
  fail(`"${requestedVersion}" is not a version like 1.1.0`);
}

if (forcedCode !== undefined && (!Number.isInteger(forcedCode) || forcedCode < 1)) {
  fail('--code must be a positive integer');
}

// Same version means "rebuild what is already declared" — keep the code so a
// repeated dispatch or a retried CI run does not inflate it.
const versionChanged = requestedVersion !== currentVersionName;
const nextCode = forcedCode ?? (versionChanged ? currentVersionCode + 1 : currentVersionCode || 1);

const updated = {
  ...manifest,
  appVersion: requestedVersion,
  appVersionName: requestedVersion,
  appVersionCode: nextCode,
  startUrl: shellStartUrl(requestedVersion),
};

fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');

console.log(`appVersionName ${requestedVersion} | appVersionCode ${nextCode}`);
console.log(`startUrl        ${updated.startUrl}`);
console.log('');
console.log('next: bubblewrap update --skipVersionUpgrade && bubblewrap build');
console.log('The web app reads the version from /api/version, which parses this file.');
