---
name: security-review
description: "Review a branch's diff for security issues: injection, leaked secrets, missing access checks, unsafe input handling. Each finding names the file and line. Use in the before-PR checkpoint, or when the user asks for a security review."
---

The **Security** review of the before-PR checkpoint: does the branch's diff open a hole an attacker could use, or leak a secret? It reads only what the diff adds or changes, and answers pass or fail with findings.

## Process

### 1. Pin the diff

The fixed point is the one you were given; with none, it's the default branch (`origin/HEAD`). Capture `git diff <fixed-point>...HEAD` (three-dot, against the merge-base) and `git log <fixed-point>..HEAD --oneline`. Confirm the fixed point resolves and the diff is non-empty; an empty diff passes with "nothing to review".

### 2. Run the brief in a fresh context

The reviewer starts from only the diff command, the commit list and **the brief** below, pasted in full: a sub-agent where the agent has them, otherwise `factory review security`. Start the sub-agent as the `reviewer` agent where your agent supports agent types: it reads and runs, and can't edit. A session that `factory review` started is already that fresh context: run the brief there.

In CI, `factory review security` runs the same brief headless and posts its report as a PR comment. It's advisory and never blocks a merge.

### 3. Report

Present the reviewer's report under a `## Security` heading, beside the other reviews' headings rather than merged into them. End with one line: **fail** when there's any hard finding, else **pass**, with the counts of hard findings and judgement calls, and the worst one.

## The brief

"Review `git diff <fixed-point>...HEAD` for security issues. Only lines the diff adds or changes can be findings; read the code around them to follow the data from where it enters to where it's used.

Hunt for:

- **Injection**: input reaching a SQL query, shell command, file path, template, HTML, regex, deserializer or `eval` without parameterising, escaping or an allow-list.
- **Leaked secret**: a real credential in code, config, a fixture or a committed `.env`: an API key, token, password, private key or connection string with a password. Placeholders (`changeme`, `xxx`, `<token>`, documented example keys) are fine.
- **Broken access**: a new route, handler or query that skips the authentication or authorisation its neighbours apply, or trusts an id from the request to reach another user's data.
- **Unsafe handling**: requests to URLs taken from input (SSRF), redirects to them, weak or home-made crypto, secrets or personal data written to logs, security checks turned off (TLS verification, CSRF, CORS `*` with credentials).

Report each finding as `path:line`: the issue, how an attacker reaches it, and the fix. Quote code, but show a secret by its first four characters only: this report may be posted on the PR. Mark each finding **hard** (exploitable as written, or a real secret) or a **judgement call** (risky, but depends on what you can't see). A leaked secret is hard, and its fix includes rotating it. When nothing qualifies, say so. Under 400 words."
