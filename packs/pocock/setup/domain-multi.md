# Domain docs

How the engineering skills read this repo's domain documentation before they explore the code. This repo has more than one context, each with its own domain language.

## Before exploring, read these

- **`GLOSSARY-MAP.md`** at the repo root: it points at one `GLOSSARY.md` per context. Read each one relevant to the topic.
- **`docs/adr/`** at the repo root: the system-wide decisions that touch the area you're about to work in.
- **`<context>/docs/adr/`**: the context's own decisions, for each context you work in.

When one of these doesn't exist, go on without it: don't flag its absence or suggest creating it. The `domain-modeling` skill (reached through `grill-with-docs`) creates them when a term or a decision is actually resolved.

## File structure

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← system-wide decisions
└── src/
    ├── <context>/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← the context's decisions
    └── <context>/
        ├── GLOSSARY.md
        └── docs/adr/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as its context's `GLOSSARY.md` defines it. Don't drift to synonyms the glossary avoids, or carry one context's term into another that names it differently.

A concept you need that the glossary lacks is a signal: either you're inventing language the project doesn't use (reconsider), or there's a real gap (note it for `domain-modeling`).

## Flag ADR conflicts

When your output contradicts an existing ADR, system-wide or the context's, say so explicitly rather than silently overriding it:

> _Contradicts ADR-0007 (<its title>), but worth reopening because…_
