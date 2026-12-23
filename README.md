# Miu Arena

A TikTok LIVE quiz game that runs on a single Mac. Four AI-generated cats represent four teams. Viewers join a team by commenting `1`–`4`, answer quiz questions in the chat, and send gifts that dress up and care for their team's cat. Team points turn into cat EXP that carries over from one stream to the next.

Everything runs locally: no server, no AI calls during the stream, read-only access to the live.

> Status: week 2 (game loop) done — xstate session machine, multiple-choice and fill-in rounds, fair scoring, cat and player EXP in SQLite, checkpoints and crash recovery; a full 10-round session runs with the mock bridge. Next: week 3 overlay and cat clips.
> Full design (Vietnamese): [docs/Miu Arena — Kiến trúc & Setup.md](docs/Miu%20Arena%20—%20Kiến%20trúc%20&%20Setup.md)

## How it works

```
TikTok LIVE ──▶ miu-bridge ──▶ miu-core ──WS──▶ miu-stage (overlay) ──▶ TikTok LIVE Studio / OBS ──▶ TikTok LIVE
                                  ▲
                                  └──WS──▶ miu-admin (control panel)
```

| Component | Path | Role |
| --- | --- | --- |
| `miu-bridge` | `apps/core/src/bridge` | Reads chat, gifts, likes and follows; normalizes them to `LiveEvent`. Real (`tiktok`) and `mock` adapters. |
| `miu-core` | `apps/core` | Game engine: session state machine, teams, scoring, gifts, EXP. Single source of truth, stores data in SQLite. |
| `miu-stage` | `apps/stage` | 1080×1920 overlay rendered with PixiJS. Only draws what core sends. |
| `miu-admin` | `apps/admin` | Start/pause/end the session, simulate viewers joining and answering, comments and gifts, watch logs. |
| `miu-studio` | `tools/studio` | ffmpeg scripts, clip validation, placeholder clips, question import. |

## Requirements

- Apple Silicon Mac (M1 or later), 16 GB RAM recommended
- Node.js 22 LTS, pnpm, ffmpeg
- TikTok LIVE Studio for macOS (or OBS as a fallback)
- Chrome for development (WebM with alpha support)

```bash
xcode-select --install
brew install git ffmpeg fnm
fnm install 22 && fnm default 22
corepack enable && corepack prepare pnpm@latest --activate
```

## Getting started

```bash
pnpm install
cp .env.example .env
pnpm dev
```

| URL | What |
| --- | --- |
| http://localhost:5174 | Admin panel |
| http://localhost:5173 | Overlay (dev) |
| http://localhost:4000/stage | Overlay (built, use this in LIVE Studio) |

Add `?debug=1` to an overlay URL to show the live event feed at the bottom.

Start with `BRIDGE_MODE=mock` and drive the game from the admin panel: add simulated viewers, press Start and Next round, and tick "Answer every round" so they answer each question (about 60% right). Rounds advance on their own; End saves cat and player EXP. From week 4, switch to `BRIDGE_MODE=tiktok` with `TIKTOK_USERNAME` set to any channel that is live to test with real, read-only data.

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `BRIDGE_MODE` | `mock` | `mock` or `tiktok` |
| `TIKTOK_USERNAME` | | Channel to read, without `@` |
| `SIGN_API_KEY` | | Only if the live connector library requires it |
| `CORE_PORT` | `4000` | Core HTTP + WebSocket port |
| `DB_PATH` | `./data/miu.db` | SQLite file |
| `RECORD_LIVE` | `0` | `1` writes every live event the bridge emits to `data/recordings/live-<UTC time>.jsonl` (gitignored) |
| `REPLAY_FILE` | | Mock mode only: a recording to replay at startup, relative to the repo root |
| `REPLAY_SPEED` | `1` | How many times faster than recorded the replay runs |

### Record and replay

Record a real live with `BRIDGE_MODE=tiktok RECORD_LIVE=1`: each event is one JSON line, `{"at": <arrival ms>, "event": <LiveEvent>}`. Replay it later without a stream with `BRIDGE_MODE=mock REPLAY_FILE=data/recordings/live-….jsonl REPLAY_SPEED=5`: the mock bridge sends the recorded events through the normal core path, keeping their spacing at the chosen speed and stamping them with the replay time. Recorded connection events are skipped, a malformed line is logged and skipped, and "Kết nối lại" (or stopping core) ends the replay.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Run core, stage and admin in watch mode |
| `pnpm build` | Build all apps |
| `pnpm start` | Run core in production mode (serves the built overlay at `/stage`) |
| `pnpm test` | Run Vitest |
| `pnpm typecheck` | Type-check every package |
| `pnpm lint` | Lint every package |
| `pnpm studio:placeholders` | Generate the placeholder cat clips from `config/cats.json` (needs ffmpeg) |
| `pnpm studio:check` | Check every clip the cat manifest expects exists at 720×720 and 30fps, and every level-up clip lasts `catClips.levelUpClipSeconds` |

## Project layout

```
apps/core        game engine + bridge
apps/stage       overlay
apps/admin       control panel
packages/shared  shared types and event names
tools/studio     clip and question tooling
assets/          cat clips, SFX, approved questions
config/          game rules, gift tiers, cat manifest
data/            SQLite database (not committed)
docs/            design documents
```

## Streaming rules

- No webcam and no voice; everything is shown as overlay text, visuals, music and SFX. No AI/TTS voice.
- Gifts never affect quiz scores and are never exchanged for money or goods.
- Read-only access to TikTok; the app never posts comments.
- Cats are original AI creations, labeled "Mèo do AI tạo" on the overlay. Music and SFX must be licensed.
