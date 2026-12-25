# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Language rules

- **Chat with the user in Vietnamese.** Every reply, question and summary in the conversation is Vietnamese.
- **Everything in the repo is English**: code, identifiers, comments, commit messages, branch names, log messages, error messages, config keys, file and folder names, test names, and technical terms (state machine, overlay, adapter, snapshot, leaderboard…).
- **Exception 1 — the design doc stays Vietnamese:** `docs/Miu Arena — Kiến trúc & Setup.md`. Edit it in Vietnamese; do not translate it.
- **Exception 2 — text shown to viewers is Vietnamese:** overlay labels, toasts, gift lines and chat commands (`!diem`) are for Vietnamese viewers. Keep these strings in locale/config files (e.g. `config/` or `packages/shared/src/i18n/vi.ts`), never hard-coded inside logic. The code around them stays English.

## Project

Miu Arena is a TikTok LIVE quiz game that runs locally on one Mac. Four AI cats represent four teams; viewers join a team and answer questions through comments, gifts make their team's cat eat, play or get groomed, and team points become cat EXP that persists across streams and unlocks new outfits. Full design: [docs/Miu Arena — Kiến trúc & Setup.md](docs/Miu%20Arena%20—%20Kiến%20trúc%20&%20Setup.md).

Component code names: `miu-bridge` (reads the live), `miu-core` (game engine), `miu-stage` (overlay), `miu-admin` (control panel), `miu-studio` (clip tooling).

## Stack

pnpm monorepo, TypeScript everywhere, Node.js 22 LTS.

- `apps/core`: Fastify + `ws`, `xstate` session machine, `zod` validation, SQLite via `better-sqlite3` + `drizzle-orm`. Contains the bridge adapters in `src/bridge/`: `tiktok.ts` (read-only, the only module importing `tiktok-live-connector`) and `mock.ts` (admin simulation and recording replay).
- `apps/stage`: Vite + React + `zustand`, 1080×1920 overlay with its own background (`?transparent=1` drops it). Cat clips play in DOM `<video>` elements; PixiJS 8 draws only two transparent layers from presenter output: item pictures inside each clip square (`src/PropsLayer.tsx`) and the room-event effect on the full stage behind the panels and cat tiles (`src/EffectsLayer.tsx`); their scenes and the shared `pixi-layer.ts` hook are in `src/pixi/`. Layout, safe area, toasts, page timing, props and room-event effect tuning (`effects`) live in `config/stage.json`, music and SFX in `config/audio.json`; dev aids are `?guides=1`, `?debug=1`, `?transparent=1`, never on the live URL.
- `apps/admin`: Vite + React + Tailwind.
- `packages/shared`: event types (`LiveEvent`, `StageEvent`) and shared constants.
- `tools/studio`: placeholder clip, picture and sound generator and checker, driven by the cat manifest (`config/cats.json`) and the item catalog (`config/items.json`); needs ffmpeg.
- Tests: Vitest.

Ports: core `4000` (HTTP + WS, also serves the stage build at `/stage` and cat clips, item pictures, effect pictures and sounds at `/assets/cats`, `/assets/items`, `/assets/effects` and `/assets/sfx`; the dev stage proxies `/assets` to core), stage `5173`, admin `5174`.

## Commands

```bash
pnpm install
pnpm dev        # core + stage + admin in watch mode
pnpm test       # Vitest
pnpm typecheck
pnpm lint
pnpm studio:placeholders  # generate placeholder cat clips, item and effect pictures, and sounds (gitignored; run once after cloning)
pnpm studio:check         # confirm every clip in the cat manifest exists at 720×720, 30fps (level-up clips at catClips.levelUpClipSeconds), and every item and effect picture is a 512×512 PNG with alpha
```

## Architecture rules

- **Core is the single source of truth.** Stage and admin only render what core sends. Every `StageEvent` carries an increasing `seq`; a client that sees a gap requests `state.snapshot`.
- **The bridge is a swappable adapter.** Game code depends on the normalized `LiveEvent` type, never on `tiktok-live-connector` types. `BRIDGE_MODE=mock` must keep working so the game can be developed without a live stream.
- **No AI calls at runtime.** Questions and cat clips are generated and approved offline; the live path never calls an AI API.
- **Read-only TikTok access.** Never send comments or perform actions with a logged-in session.
- **No webcam, no voice, no TTS.** All information reaches viewers as overlay text, visuals, background music and SFX.
- **Gifts never change points, cat EXP, player EXP or outfits.** They only trigger a care action for the giver's cat, or a room event for all four cats.
- **Outfits come only from cat levels.** A cat wears the highest outfit its level unlocks (`unlockLevel` in `config/cats.json`).
- **Identify players by TikTok `userId`**, never by nickname.
- Game rules (round timings, points, level thresholds, gift tiers) live in `config/*.json`, not in code constants.
- Filter banned words before showing any nickname or chat text on the overlay.

## Conventions

- Strict TypeScript, ESM, no `any` without a comment explaining why.
- Validate every external input (TikTok events, WS messages, config files) with `zod` at the boundary.
- Scoring, team assignment and progression are pure functions with Vitest tests; change a rule only together with its test.
- Do not commit `.env`, `data/*.db`, raw AI clips, or cat clips, item and effect pictures and sounds (all gitignored).

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature>/` (gitignored, kept off the public repo). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, each label string equal to its role name, recorded as a `Status:` line in the issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, plus the Vietnamese design doc. See `docs/agents/domain.md`.
