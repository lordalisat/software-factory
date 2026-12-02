# 34: The run digest

**What to build:** When a run ends, it writes a digest of its transcripts, with no agent: identical tool calls repeated in one session, commands that failed or weren't found, edit-run-fail loops on one file, time and tokens per stage, and the skills invoked against those the stage expected. See spec decision 31.

**Blocked by:** 30 (The run).

**Status:** resolved

- [x] A session that ran the same command three times shows up in the digest with the command and the count (A24)
- [x] A command not found in the container is listed with the session it was in
- [x] The digest is written when the run ends, without calling an agent

## Comments

- 2026-12-01: Built `src/digest.js` (`writeDigest(runDir, { roles })`), called by `factory run` whenever a run ends once its folder exists: after the batches, and also when planning fails, proposes nothing or isn't approved. It writes `<run>/digest.md` from each `<folder>/<session>.jsonl` (never the `code/` checkouts), with no agent: repeated identical tool calls per session (Bash by command, other tools by input) with counts; commands not found (exit 127, `command not found`, `: not found`) and other failed commands (`is_error`) with their session and the output's first line; edit-run-fail loops (a file edited then a failing run, three in a row without a passing run); time and tokens per stage, the stage being the skill last invoked (`building`/`planning` before any), tokens from each assistant message's usage counted once per message id, time from the batch's `journal.jsonl` (a planning session's from its result's `duration_ms`); and per session the skills invoked against those expected (the next-batch role's for planning; `build`, the spec-check role, `spec-review`, the implement role, `code-review`, `security-review`, the close role and `open-pr` for a batch, with `experience-review` and `clean-up` optional). README describes it.
- 2026-12-01: Left for a human: checking against a real run's transcripts that Claude Code's stream-json shapes match what the digest reads (a failed Bash result's `is_error` and `Exit code N` text, per-message `usage` repeated across a message's events, sub-agent events in the same stream), since the sandbox has no agent or container.
