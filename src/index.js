'use strict';
// handoff-check: deterministic readiness check for agent handoff documents.
// Zero dependencies. Accepts HANDOFF.md (Markdown) or handoff.json.

const fs = require('fs');
const path = require('path');

const SECRET_PATTERNS = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: 'private key block' },
  { re: /\bghp_[A-Za-z0-9]{20,}\b/, label: 'GitHub personal access token' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, label: 'GitHub fine-grained token' },
  { re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/, label: 'API secret key (sk-...)' },
  { re: /\bAKIA[0-9A-Z]{16}\b/, label: 'AWS access key id' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, label: 'Slack token' },
  { re: /(?:password|passwd|api[_-]?key|secret|token)\s*[:=]\s*["']?[^\s"']{8,}/i, label: 'inline credential assignment' },
];

const PLACEHOLDER_PATTERNS = [
  /\bTODO\b/, /\bTBD\b/, /\bFIXME\b/, /\bXXX\b/,
  /<fill in[^>]*>/i, /<your [^>]+>/i, /\{\{[^}]+\}\}/,
  /待补充/, /待填写/,
];

const VAGUE_PATTERNS = [
  /should work/i, /probably works/i, /untested/i, /not tested/i,
  /应该没问题/, /大概可以/, /未测试/, /没测过/,
];

// Section synonyms: canonical name -> heading keywords (EN + ZH)
const SECTIONS = {
  summary: ['summary', 'overview', '摘要', '概述', '简介'],
  status: ['status', 'state', '状态'],
  done: ['done', 'changes', 'what changed', 'completed', '完成了什么', '改动', '变更', '做了什么'],
  verification: ['verification', 'verify', 'how to verify', 'tests', 'testing', '验证', '测试', '如何验证'],
  files: ['files', 'files changed', 'changed files', '文件', '改动文件', '涉及文件'],
  next: ['next steps', 'next', 'blockers', 'remaining', '下一步', '阻塞', '待办', '后续'],
};

function findSections(md) {
  const found = {};
  const lines = md.split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    const h = line.match(/^#{1,4}\s+(.+?)\s*$/);
    if (h) {
      const title = h[1].toLowerCase();
      current = null;
      for (const [key, words] of Object.entries(SECTIONS)) {
        if (words.some((w) => title.includes(w))) { current = key; break; }
      }
      if (current && !found[current]) found[current] = [];
      continue;
    }
    if (current) found[current].push(line);
  }
  for (const k of Object.keys(found)) found[k] = found[k].join('\n').trim();
  return found;
}

function parseJsonHandoff(obj) {
  const get = (...keys) => {
    for (const k of keys) if (obj[k] != null) return obj[k];
    return undefined;
  };
  const list = (v) => (Array.isArray(v) ? v.join('\n') : v == null ? '' : String(v));
  return {
    summary: list(get('summary', 'overview')),
    status: list(get('status', 'state')),
    done: list(get('done', 'changes', 'completed')),
    verification: list(get('verification', 'verify', 'tests')),
    files: list(get('files', 'changed_files', 'files_changed')),
    next: list(get('next_steps', 'next', 'blockers', 'remaining')),
    date: list(get('date', 'updated', 'updated_at')),
    owner: list(get('owner', 'author', 'from')),
    raw: JSON.stringify(obj, null, 2),
    fileList: Array.isArray(get('files', 'changed_files', 'files_changed')) ? get('files', 'changed_files', 'files_changed') : [],
  };
}

function checkText({ sections, raw, baseDir, fileList }) {
  const findings = [];
  const add = (code, level, msg) => findings.push({ code, level, message: msg });
  const text = (k) => (sections[k] || '').trim();

  // HC-01 summary
  if (!text('summary')) add('HC-01', 'error', 'Missing Summary section: the next agent cannot tell in 10 seconds what this handoff is about.');
  else if (text('summary').length < 20) add('HC-01', 'warn', 'Summary is shorter than 20 characters: say what was done and why.');

  // HC-02 status
  const statusWords = ['done', 'complete', 'completed', 'in progress', 'in-progress', 'blocked', 'ready', '已完成', '完成', '进行中', '阻塞', '就绪'];
  if (!text('status') && !statusWords.some((w) => raw.toLowerCase().includes(w)))
    add('HC-02', 'error', 'No status stated (done / in progress / blocked): the receiver cannot tell whether to build on this or wait.');
  // HC-03 done
  if (!text('done')) add('HC-03', 'error', 'Missing "What was done / Changes" section: list concrete completed work, not intentions.');
  // HC-04 verification
  if (!text('verification')) add('HC-04', 'error', 'Missing Verification section: state exactly how the result was checked (commands run, tests, manual steps).');
  else if (!/(npm|node|python|pytest|curl|test|run|check|命令|运行|执行)/i.test(text('verification')))
    add('HC-04', 'warn', 'Verification section names no runnable command or concrete step: add the exact command a receiver can re-run.');
  // HC-05 files
  if (!text('files') && (!fileList || fileList.length === 0))
    add('HC-05', 'error', 'Missing Files section: list every file created or changed so the receiver can find the work.');
  // HC-06 referenced files exist
  if (baseDir) {
    const refs = new Set(fileList || []);
    for (const m of raw.matchAll(/`([^`\n]+)`/g)) {
      const p = m[1].trim();
      if (/^[\w.@/-]+\/[\w.@/-]+$/.test(p) && !/^(https?:|git@)/.test(p) && !p.includes(' ') && /\.[A-Za-z0-9]{1,8}$/.test(p)) refs.add(p);
    }
    const missing = [...refs].filter((p) => !fs.existsSync(path.resolve(baseDir, p)) && !fs.existsSync(path.resolve(baseDir, '..', p)));
    // Only report paths that look project-relative and are listed in the Files section.
    const inFiles = (sections.files || '') + '\n' + (fileList || []).join('\n');
    const missingListed = missing.filter((p) => inFiles.includes(p));
    if (missingListed.length) add('HC-06', 'error', `Files section lists path(s) that do not exist relative to the handoff: ${missingListed.join(', ')}`);
  }
  // HC-07 secrets
  for (const { re, label } of SECRET_PATTERNS) {
    if (re.test(raw)) { add('HC-07', 'error', `Possible secret in handoff (${label}): remove it and reference the vault/secret store instead.`); break; }
  }
  // HC-08 placeholders
  const ph = PLACEHOLDER_PATTERNS.find((re) => re.test(raw));
  if (ph) add('HC-08', 'error', `Unresolved placeholder matched ${ph}: fill it in or delete it before handing off.`);
  // HC-09 next steps / blockers
  if (!text('next')) add('HC-09', 'warn', 'Missing Next steps / Blockers section: write the next action, or explicitly "none".');
  else if (!/none|无|没有/.test(text('next')) && text('next').length < 5) add('HC-09', 'warn', 'Next steps section is effectively empty.');
  // HC-10 vague verification claims
  if (VAGUE_PATTERNS.some((re) => re.test(raw))) add('HC-10', 'warn', 'Vague or untested claim found ("should work" / "untested" / 未测试…): verify it, or state plainly what was not verified.');
  // HC-11 date
  if (!sections.date && !/\b20\d{2}-\d{2}-\d{2}\b/.test(raw)) add('HC-11', 'warn', 'No date (YYYY-MM-DD) in the handoff: stale handoffs are indistinguishable from fresh ones.');
  // HC-12 owner
  if (!sections.owner && !/(owner|author|from|负责人|作者|交接人)\s*[:：]/i.test(raw)) add('HC-12', 'warn', 'No owner/author named: the receiver does not know who to ask.');
  // HC-13 minimum substance
  if (raw.trim().length < 200) add('HC-13', 'warn', 'Handoff is under 200 characters: too thin to resume work from.');
  // HC-14 links sanity
  for (const m of raw.matchAll(/\]\(([^)]+)\)/g)) {
    const u = m[1].trim();
    if (u && !/^(https?:\/\/|#|mailto:)/.test(u) && baseDir && !fs.existsSync(path.resolve(baseDir, u)))
      add('HC-14', 'warn', `Relative link target does not exist: ${u}`);
  }

  const errors = findings.filter((f) => f.level === 'error').length;
  const warns = findings.filter((f) => f.level === 'warn').length;
  const score = Math.max(0, 100 - errors * 20 - warns * 5);
  const verdict = errors === 0 && score >= 85 ? 'READY' : errors === 0 ? 'READY WITH WARNINGS' : score >= 40 ? 'NEEDS WORK' : 'BLOCKED';
  return { findings, errors, warns, score, verdict };
}

function checkFile(file) {
  const abs = path.resolve(file);
  const rawFile = fs.readFileSync(abs, 'utf8');
  const baseDir = path.dirname(abs);
  if (abs.endsWith('.json')) {
    let obj;
    try { obj = JSON.parse(rawFile); } catch (e) {
      return { findings: [{ code: 'HC-00', level: 'error', message: `Invalid JSON: ${e.message}` }], errors: 1, warns: 0, score: 0, verdict: 'BLOCKED' };
    }
    const p = parseJsonHandoff(obj);
    return checkText({ sections: p, raw: p.raw, baseDir, fileList: p.fileList });
  }
  const sections = findSections(rawFile);
  // Date/owner may appear as plain lines in markdown.
  const dateM = rawFile.match(/\b20\d{2}-\d{2}-\d{2}\b/);
  if (dateM) sections.date = dateM[0];
  const ownerM = rawFile.match(/(?:owner|author|from|负责人|交接人)\s*[:：]\s*(.+)/i);
  if (ownerM) sections.owner = ownerM[1];
  return checkText({ sections, raw: rawFile, baseDir, fileList: [] });
}

const TEMPLATE = `# Handoff: <title>

Date: 2026-01-01
Owner: <your name>

## Summary
<One or two sentences: what this work is and where it stands.>

## Status
<done | in progress | blocked — and why, if blocked>

## What was done
- <Concrete completed item 1>
- <Concrete completed item 2>

## Verification
- Ran: \`<exact command>\` — <result, e.g. 24/24 tests passed>

## Files
- \`path/to/file.ext\` — <what it is>

## Next steps
<The next action, or "none". Name blockers explicitly.>
`;

const RULES = [
  ['HC-01', 'error', 'Summary section present and at least 20 characters'],
  ['HC-02', 'error', 'Status stated (done / in progress / blocked)'],
  ['HC-03', 'error', 'What-was-done / Changes section present'],
  ['HC-04', 'error', 'Verification section present, naming a re-runnable command or concrete step'],
  ['HC-05', 'error', 'Files section present (every created/changed file listed)'],
  ['HC-06', 'error', 'Files listed in the Files section actually exist'],
  ['HC-07', 'error', 'No secrets (keys, tokens, passwords, private keys) in the handoff'],
  ['HC-08', 'error', 'No unresolved placeholders (TODO / TBD / <fill in> / 待补充…)'],
  ['HC-09', 'warn', 'Next steps / Blockers section present (or explicitly "none")'],
  ['HC-10', 'warn', 'No vague untested claims ("should work", 未测试…)'],
  ['HC-11', 'warn', 'Date present (YYYY-MM-DD)'],
  ['HC-12', 'warn', 'Owner / author named'],
  ['HC-13', 'warn', 'At least 200 characters of substance'],
  ['HC-14', 'warn', 'Relative link targets exist'],
];

module.exports = { checkFile, checkText, findSections, TEMPLATE, RULES, SECRET_PATTERNS };
