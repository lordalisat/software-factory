# 06: The Pocock pack template

**What to build:** `packs/pocock/` holds the Pocock pack: its pinned skills (`grill-with-docs`, `to-spec`, `to-questionnaire`, `wayfinder` with `research` and `prototype`, and `to-tickets`, `triage`, `implement`), its roles (next batch: `batch`; implement: `implement`; close; no spec check), a setup step that writes the issue tracker docs (with their wayfinding operations) and triage label docs, and a setup check. The doctor runs the pack's setup check as one conformance rule, without knowing the pack's layout.

**Blocked by:** 05 (Upstream pins and the lock rule).

**Status:** ready-for-agent

- [ ] The doctor's "pack setup" rule runs the pack template's setup check and reports its fix
- [ ] A project missing the Pocock tracker docs fails that rule; after the setup step it passes
- [ ] No backbone code imports from `packs/` or names a pack's paths (A7)
- [ ] A role naming a skill the release doesn't pin or the pack doesn't own, for that pack, fails this repo's check and the doctor
- [ ] Close marks the batch's markdown tickets `resolved` and returns their paths; with the GitHub tracker it changes no files and returns `Closes #N` lines

## Comments

- 2026-11-26: Re-cut after ADR 0005. The template now names the pack's roles, and the close role is defined here. Pack-owned skills live under `packs/pocock/skills/`.
