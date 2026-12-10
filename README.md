# handoff-check

**Before you hand work to the next agent (or human), check the handoff** — summary, status, verification, real file paths, no secrets, no placeholders — scored 0–100 with a plain-language verdict. Zero dependencies.

**把工作交给下一个 agent（或同事）之前，先给交接文档做一次安检** —— 摘要、状态、验证、文件路径是否真实存在、有没有混进密钥、有没有没填的占位符 —— 0–100 分打分加白话结论。零依赖。

## The problem / 问题

Agent-to-agent (and human-to-human) handoffs fail in predictable ways: no status, "it should work" instead of a verification command, file paths that don't exist, a `TODO` left as the whole plan — and occasionally a real API key pasted straight into the notes. The receiver wastes the first hour reconstructing what the sender already knew.

交接翻车的方式高度可预测：没写状态、用一句"应该没问题"代替验证命令、文件路径根本不存在、整个计划只剩一个 `TODO`——偶尔还会把真 API 密钥直接粘进交接笔记。接手的人要花第一个小时，重建交接人本来就知道的东西。

## Quick start / 快速上手

```bash
# 1. Check a handoff (Markdown or JSON). Exit code 1 on errors — CI friendly.
node bin/handoff-check.js check HANDOFF.md

# 2. Start from the template (it intentionally fails the check until you fill it in)
node bin/handoff-check.js init HANDOFF.md

# 3. Machine-readable output
node bin/handoff-check.js check HANDOFF.md --json

# 4. List every rule
node bin/handoff-check.js rules
```

Real output on the bundled bad example (`examples/bad/HANDOFF.md`):

```text
$ handoff-check check examples/bad/HANDOFF.md
score: 0/100 — BLOCKED
  [error] HC-02 No status stated (done / in progress / blocked): ...
  [error] HC-03 Missing "What was done / Changes" section: ...
  [error] HC-04 Missing Verification section: ...
  [error] HC-05 Missing Files section: ...
  [error] HC-07 Possible secret in handoff (inline credential assignment): ...
  [error] HC-08 Unresolved placeholder matched /\bTODO\b/: ...
  [warn]  HC-09 Missing Next steps / Blockers section: ...
```

And on the good example (`examples/good/HANDOFF.md`): `score: 100/100 — READY`, exit code 0.

## What it accepts / 输入格式

- **Markdown** — a `HANDOFF.md` with `##` sections. English and Chinese headings are both recognised (`Summary`/`摘要`, `Status`/`状态`, `Verification`/`验证`, `Files`/`文件`, `Next steps`/`下一步`, …).
- **JSON** — an object with `summary`, `status`, `done`, `verification`, `files`, `next_steps`, `date`, `owner` fields.

## Checks / 检查项

| Code | Level | Rule |
| --- | --- | --- |
| HC-01 | error | Summary present, at least 20 characters |
| HC-02 | error | Status stated (done / in progress / blocked) |
| HC-03 | error | What-was-done / Changes section present |
| HC-04 | error | Verification present, naming a re-runnable command or concrete step |
| HC-05 | error | Files section present |
| HC-06 | error | Files listed in the Files section actually exist |
| HC-07 | error | No secrets (private keys, `ghp_`/`sk-` tokens, AWS keys, inline credentials…) |
| HC-08 | error | No unresolved placeholders (TODO / TBD / `<fill in>` / 待补充…) |
| HC-09 | warn | Next steps / Blockers present (or explicitly "none") |
| HC-10 | warn | No vague untested claims ("should work", 未测试…) |
| HC-11 | warn | Date present (YYYY-MM-DD) |
| HC-12 | warn | Owner / author named |
| HC-13 | warn | At least 200 characters of substance |
| HC-14 | warn | Relative link targets exist |

Score: 100 minus 20 per error and 5 per warning. Verdicts: `READY`, `READY WITH WARNINGS`, `NEEDS WORK`, `BLOCKED`.

评分：100 分起，每条 error 扣 20、每条 warning 扣 5。结论四档：`READY` / `READY WITH WARNINGS` / `NEEDS WORK` / `BLOCKED`。

## Tests / 测试

```bash
npm test   # 15/15 passing (node --test, zero dependencies)
```

## License / 许可

MIT
