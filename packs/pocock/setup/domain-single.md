# Domain docs

How the engineering skills read this repo's domain documentation before they explore the code.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root: the project's domain language.
- **`GLOSSARY-MAP.md`** at the repo root, when there is one: it points at one `GLOSSARY.md` per context. Read each one relevant to the topic.
- **`docs/adr/`**: the ADRs that touch the area you're about to work in.

When one of these doesn't exist, go on without it: don't flag its absence or suggest creating it. The `domain-modeling` skill (reached through `grill-with-docs`) creates them when a term or a decision is actually resolved.

## File structure

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-<decision>.md
│   └── 0002-<decision>.md
└── src/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as `GLOSSARY.md` defines it. Don't drift to synonyms the glossary avoids.

A concept you need that the glossary lacks is a signal: either you're inventing language the project doesn't use (reconsider), or there's a real gap (note it for `domain-modeling`).

## Flag ADR conflicts

When your output contradicts an existing ADR, say so explicitly rather than silently overriding it:

> _Contradicts ADR-0007 (<its title>), but worth reopening because…_
