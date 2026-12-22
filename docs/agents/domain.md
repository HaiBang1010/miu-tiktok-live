# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root: the shared vocabulary for core, stage, admin, bridge and studio.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.
- **`docs/Miu Arena — Kiến trúc & Setup.md`**: the design doc and the primary source for game rules and architecture. It is written in Vietnamese and stays Vietnamese; do not translate it. When it and an ADR disagree, the newer ADR wins, and flag the drift.

If `GLOSSARY.md` or `docs/adr/` don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

This is a single-context repo: the pnpm workspaces (`apps/*`, `packages/*`, `tools/*`) all share one domain.

```
/
├── GLOSSARY.md
├── docs/
│   ├── Miu Arena — Kiến trúc & Setup.md
│   └── adr/
│       ├── 0001-...md
│       └── 0002-...md
├── apps/
├── packages/
└── tools/
```

## Language

`GLOSSARY.md` and ADRs are written in English, like everything else in the repo. Glossary terms should match the identifiers used in code (`LiveEvent`, `StageEvent`, `seq`, `state.snapshot`…). Where a viewer-facing Vietnamese string or chat command (`!diem`, `!thucdon`) names a concept, record it alongside the English term.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
