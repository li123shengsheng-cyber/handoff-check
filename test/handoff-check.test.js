'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { checkFile, findSections } = require('../src/index');

const root = path.join(__dirname, '..');
const bin = path.join(root, 'bin', 'handoff-check.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hc-'));
function write(dir, name, content) { const p = path.join(dir, name); fs.writeFileSync(p, content); return p; }

const GOOD = `# Handoff: demo

Date: 2026-12-10
Owner: tester

## Summary
A complete handoff for a small finished change, ready to pick up.

## Status
done

## What was done
- Built the thing and documented it.

## Verification
- Ran: \`npm test\` — all tests passed.

## Files
- \`HANDOFF.md\` — this file

## Next steps
none
`;

test('good example scores 100 and is READY', () => {
  const r = checkFile(path.join(root, 'examples', 'good', 'HANDOFF.md'));
  assert.equal(r.score, 100);
  assert.equal(r.verdict, 'READY');
  assert.equal(r.errors, 0);
});

test('bad example is BLOCKED with secret + placeholder errors', () => {
  const r = checkFile(path.join(root, 'examples', 'bad', 'HANDOFF.md'));
  assert.ok(r.errors >= 3);
  assert.ok(r.findings.some((f) => f.code === 'HC-07'));
  assert.ok(r.findings.some((f) => f.code === 'HC-08'));
  assert.equal(r.verdict, 'BLOCKED');
});

test('complete markdown in a temp dir passes clean', () => {
  const d = tmp(); const p = write(d, 'HANDOFF.md', GOOD);
  const r = checkFile(p);
  assert.equal(r.errors, 0, JSON.stringify(r.findings));
  assert.equal(r.score, 100);
});

test('missing verification section is an error', () => {
  const d = tmp(); const p = write(d, 'HANDOFF.md', GOOD.replace(/## Verification[\s\S]*?(?=## Files)/, ''));
  const r = checkFile(p);
  assert.ok(r.findings.some((f) => f.code === 'HC-04' && f.level === 'error'));
});

test('files section pointing at a missing file is an error (HC-06)', () => {
  const d = tmp(); const p = write(d, 'HANDOFF.md', GOOD.replace('`HANDOFF.md`', '`src/nope.js`'));
  const r = checkFile(p);
  assert.ok(r.findings.some((f) => f.code === 'HC-06'));
});

test('GitHub token pattern is flagged as a secret', () => {
  const d = tmp(); const p = write(d, 'HANDOFF.md', GOOD + '\ntoken ghp_' + 'a'.repeat(30) + '\n');
  const r = checkFile(p);
  assert.ok(r.findings.some((f) => f.code === 'HC-07'));
});

test('Chinese headings are recognised', () => {
  const zh = `# 交接：演示\n\n日期：2026-12-10\n负责人：测试者\n\n## 摘要\n这是一份完整的中文交接文档，内容足够详细，可以直接接手继续工作。\n\n## 状态\n已完成\n\n## 完成了什么\n- 做完了演示功能并写好文档。\n\n## 验证\n- 运行：\`npm test\` —— 全部通过。\n\n## 文件\n- \`HANDOFF.md\` —— 本文件\n\n## 下一步\n无\n`;
  const d = tmp(); const p = write(d, 'HANDOFF.md', zh);
  const r = checkFile(p);
  assert.equal(r.errors, 0, JSON.stringify(r.findings));
});

test('JSON handoff with all fields passes', () => {
  const d = tmp();
  const real = write(d, 'real.txt', 'x');
  const p = write(d, 'handoff.json', JSON.stringify({
    summary: 'A JSON handoff describing finished work in enough detail.',
    status: 'done', done: ['built it'], verification: 'ran npm test, all passed',
    files: ['real.txt'], next_steps: 'none', date: '2026-12-10', owner: 'tester',
  }));
  const r = checkFile(p);
  assert.equal(r.errors, 0, JSON.stringify(r.findings));
  assert.ok(fs.existsSync(real));
});

test('invalid JSON is BLOCKED, not a crash', () => {
  const d = tmp(); const p = write(d, 'handoff.json', '{nope');
  const r = checkFile(p);
  assert.equal(r.verdict, 'BLOCKED');
});

test('vague untested claim produces a warning', () => {
  const d = tmp(); const p = write(d, 'HANDOFF.md', GOOD + '\nThis part is untested.\n');
  const r = checkFile(p);
  assert.ok(r.findings.some((f) => f.code === 'HC-10' && f.level === 'warn'));
});

test('findSections maps synonyms to canonical keys', () => {
  const s = findSections('## Overview\nhello world this is long\n\n## Next steps\nnone\n');
  assert.ok(s.summary.includes('hello'));
  assert.equal(s.next, 'none');
});

test('CLI: check good example exits 0, bad exits 1', () => {
  const out = execFileSync('node', [bin, 'check', path.join(root, 'examples', 'good', 'HANDOFF.md')], { encoding: 'utf8' });
  assert.match(out, /100\/100 — READY/);
  assert.throws(() => execFileSync('node', [bin, 'check', path.join(root, 'examples', 'bad', 'HANDOFF.md')], { encoding: 'utf8' }));
});

test('CLI: init writes a template and refuses to overwrite', () => {
  const d = tmp(); const target = path.join(d, 'HANDOFF.md');
  execFileSync('node', [bin, 'init', target], { encoding: 'utf8' });
  assert.ok(fs.readFileSync(target, 'utf8').includes('## Summary'));
  assert.throws(() => execFileSync('node', [bin, 'init', target], { encoding: 'utf8' }));
});

test('CLI: rules lists all 14 checks', () => {
  const out = execFileSync('node', [bin, 'rules'], { encoding: 'utf8' });
  assert.equal((out.match(/HC-\d\d/g) || []).length, 14);
});

test('CLI: --json output is parseable and carries the verdict', () => {
  const out = execFileSync('node', [bin, 'check', path.join(root, 'examples', 'good', 'HANDOFF.md'), '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.verdict, 'READY');
  assert.equal(parsed.score, 100);
});
