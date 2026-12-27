#!/usr/bin/env node
// Validates the userscript metadata block in pmvhaven-toolkit.user.js.
// Zero dependencies. Run in CI on every push/PR, and by the release
// workflow with EXPECTED_TAG=vX.Y.Z to check the tag matches the version.
import { readFileSync } from 'node:fs';

const FILE = new URL('../pmvhaven-toolkit.user.js', import.meta.url);
const src = readFileSync(FILE, 'utf8');
const errors = [];
const fail = (msg) => errors.push(msg);

const block = src.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/);
if (!block) {
  console.error('No ==UserScript== metadata block found.');
  process.exit(1);
}

const fields = new Map();
for (const line of block[1].split('\n')) {
  const m = line.match(/^\/\/\s+@(\S+)\s+(.+?)\s*$/);
  if (!m) continue;
  if (!fields.has(m[1])) fields.set(m[1], []);
  fields.get(m[1]).push(m[2]);
}
const one = (key) => (fields.get(key) || [])[0];

for (const key of ['name', 'version', 'description', 'author', 'license',
                   'homepageURL', 'supportURL', 'updateURL', 'downloadURL',
                   'match', 'run-at', 'grant']) {
  if (!one(key)) fail(`Missing required metadata field @${key}`);
}

if (/YOUR_NAME|YOUR_USER/.test(block[1])) {
  fail('Metadata still contains YOUR_NAME/YOUR_USER placeholders');
}

const version = one('version') || '';
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  fail(`@version "${version}" is not valid semver (X.Y.Z)`);
}

const codeVersion = (src.match(/const VERSION = '([^']+)'/) || [])[1];
if (!codeVersion) {
  fail('Could not find const VERSION in the script body');
} else if (codeVersion !== version) {
  fail(`@version (${version}) does not match const VERSION (${codeVersion})`);
}

const RELEASE_URL =
  'https://github.com/broxmox69/pmvhaven-toolkit/releases/latest/download/pmvhaven-toolkit.user.js';
for (const key of ['updateURL', 'downloadURL']) {
  if (one(key) && one(key) !== RELEASE_URL) {
    fail(`@${key} must be the tag-based release URL: ${RELEASE_URL}`);
  }
}

if (one('grant') && one('grant') !== 'none') {
  fail(`@grant must stay "none" (found "${one('grant')}")`);
}
if (one('run-at') && one('run-at') !== 'document-start') {
  fail(`@run-at must stay "document-start" (found "${one('run-at')}")`);
}
for (const host of ['https://pmvhaven.com/*', 'https://www.pmvhaven.com/*']) {
  if (!(fields.get('match') || []).includes(host)) {
    fail(`Missing @match ${host}`);
  }
}

const expectedTag = process.env.EXPECTED_TAG;
if (expectedTag && expectedTag !== `v${version}`) {
  fail(`Tag ${expectedTag} does not match script version v${version}`);
}

if (errors.length) {
  console.error('Metadata validation failed:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`Metadata OK: PMVHaven Toolkit v${version}`);
