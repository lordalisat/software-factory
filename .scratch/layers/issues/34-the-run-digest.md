# 34: The run digest

**What to build:** When a run ends, it writes a digest of its transcripts, with no agent: identical tool calls repeated in one session, commands that failed or weren't found, edit-run-fail loops on one file, time and tokens per stage, and the skills invoked against those the stage expected. See spec decision 31.

**Blocked by:** 30 (The run).

**Status:** ready-for-agent

- [ ] A session that ran the same command three times shows up in the digest with the command and the count (A24)
- [ ] A command not found in the container is listed with the session it was in
- [ ] The digest is written when the run ends, without calling an agent
