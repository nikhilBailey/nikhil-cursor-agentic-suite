---
name: test-condensing-auditor
description: >-
  Audit tests in the current change and recommend any clean condensation via
  the test-condensing-auditor subagent. Condensations keep every current
  case and add none. Test suite only. Use when the user asks to condense
  tests, parametrize duplicates, run test-condensing-auditor, or when
  pre-commit review runs the condensing gate.
---

# Test condensing auditor

When the user wants test condensing recommendations, **do not search or judge tests in the parent agent**. Your **first tool call** must be the Task launch below. Do not Grep, Read, Glob, or Shell the codebase first.

## Launch

Use the Task tool with:

- `subagent_type: "test-condensing-auditor"`
- `description: "Test condensing auditor"` (or a short concrete title)
- `run_in_background: false` unless the user explicitly asks to run in background

Pass the diff basis, scope anchor, and repository path in the Task `prompt`.

Prompt shape:

```text
Audit tests in this change for clusters that can be cleanly condensed, including new tests. Tests do not have to be identical. Recommend whatever condensed form fits, keep every current case, and add none. Produce the structured condensing report only. Do not recommend production-code changes, new cases, or other test-quality fixes. Do not implement fixes.

Full Repository Path: <absolute repository path if known>

Diff basis: <uncommitted changes | branch changes>

Scope anchor (if any):
<original task / ticket in 1–3 bullets>

Extra context from the user (if any):
<optional>
```

### Diff basis selection

- Committing current working tree / staged set → `uncommitted changes`
- Branch commits are part of the same task → `branch changes`
- Unspecified → `uncommitted changes` if local dirty work; otherwise `branch changes`

## Parent-agent constraints

- Do **not** implement, edit test files, or draft parameterized rewrites yourself.
- Do **not** Grep/Read/Glob/Shell the product or test codebase in the parent turn before or instead of Task.
- Do **not** expand the audit into a production-code review.
- After the subagent finishes, present its report. Prefer the subagent's structure; do not rewrite it into an implementation plan.
- Do **not** apply findings unless the user explicitly asks for that next step (pre-commit review applies **Should fix** items per its own skill).

## Retries

- Bad invocation (wrong type, empty prompt): correct once and retry.
- Other transient Task failures: retry once with the same prompt.
- If Task rejects `test-condensing-auditor` as unknown/unregistered: retry **once** as `generalPurpose` whose prompt starts with the full contents of `~/.cursor/agents/test-condensing-auditor.md`, then the prompt shape above. Tell the user a **Developer: Reload Window** (or restart Cursor) will register the subagent for later chats.
- If that fallback also fails, stop. Do not audit in the parent unless they explicitly ask you to proceed without the subagent.
