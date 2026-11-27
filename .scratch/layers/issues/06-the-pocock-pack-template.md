# 06: The Pocock pack template

**What to build:** `packs/pocock/` holds the Pocock pack: its pinned spec skills (`grill-with-docs`, `to-spec`, `to-questionnaire`, and `wayfinder` with `research` and `prototype`), a setup step that writes the issue tracker docs (with their wayfinding operations) and triage label docs, and a setup check. The doctor runs the pack's setup check as one conformance rule, without knowing the pack's layout.

**Blocked by:** 05 (Upstream pins and the lock rule).

**Status:** ready-for-agent

- [ ] The doctor's "pack setup" rule runs the pack template's setup check and reports its fix
- [ ] A project missing the Pocock tracker docs fails that rule; after the setup step it passes
- [ ] No backbone code imports from `packs/` or names a pack's paths (A7)
