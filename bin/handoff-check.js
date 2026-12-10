#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { checkFile, TEMPLATE, RULES } = require('../src/index');

function usage() {
  console.log(`handoff-check — is this agent handoff safe to pick up?

Usage:
  handoff-check check <HANDOFF.md|handoff.json> [--json]
  handoff-check init [path]        Write a bilingual handoff template (default: HANDOFF.md)
  handoff-check rules              List all checks

Exit code: 0 when READY / READY WITH WARNINGS, 1 when NEEDS WORK / BLOCKED (CI friendly).`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === '--help' || cmd === '-h') { usage(); process.exit(cmd ? 0 : 1); }

if (cmd === 'rules') {
  for (const [code, level, desc] of RULES) console.log(`${code}  [${level}]  ${desc}`);
  process.exit(0);
}
if (cmd === 'init') {
  const target = path.resolve(rest[0] || 'HANDOFF.md');
  if (fs.existsSync(target)) { console.error(`refusing to overwrite existing file: ${target}`); process.exit(1); }
  fs.writeFileSync(target, TEMPLATE);
  console.log(`wrote template to ${target}`);
  process.exit(0);
}
if (cmd === 'check') {
  const file = rest.find((a) => !a.startsWith('--'));
  const asJson = rest.includes('--json');
  if (!file) { usage(); process.exit(1); }
  let result;
  try { result = checkFile(file); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); process.exit(1); }
  if (asJson) {
    console.log(JSON.stringify({ file, ...result }, null, 2));
  } else {
    console.log(`score: ${result.score}/100 — ${result.verdict}`);
    for (const f of result.findings) console.log(`  [${f.level}] ${f.code} ${f.message}`);
    if (!result.findings.length) console.log('  no findings');
  }
  process.exit(result.errors === 0 ? 0 : 1);
}
console.error(`unknown command: ${cmd}`);
usage();
process.exit(1);
