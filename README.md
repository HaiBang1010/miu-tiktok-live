# Miu Arena

A TikTok LIVE quiz game that runs on a single Mac. Four AI-generated cats represent four teams. Viewers join a team by commenting `1`–`4`, answer quiz questions in the chat, and send gifts that make their team's cat eat, play or get groomed. Team points turn into cat EXP that carries over from one stream to the next, and cats unlock new outfits as they level up.

Everything runs locally: no server, no AI calls during the stream, read-only access to the live.

> Status: week 5 code done — each care action shows its item's picture in the corner of the cat's clip, room events play a background effect (falling fish, confetti with food, slow disco beams) with their own sound, and the waiting screen and the summary alternate with a weekly "Sen chính" (head keeper) page per cat. Real AI item and effect pictures are still placeholders. Still to do by hand: read a real live for 15 minutes with the TikTok bridge (week 4), and the week 3 check in LIVE Studio. Needs bars, likes as petting, the menu book and the big-gifter board are dropped to keep the game easy to follow; no more cat care code weeks are planned.
> Full design (Vietnamese): [docs/Miu Arena — Kiến trúc & Setup.md](docs/Miu%20Arena%20—%20Kiến%20trúc%20&%20Setup.md)

## How it works

```
TikTok LIVE ──▶ miu-bridge ──▶ miu-core ──WS──▶ miu-stage (overlay) ──▶ TikTok LIVE Studio / OBS ──▶ TikTok LIVE
                                  ▲
                                  └──WS──▶ miu-admin (control panel)
```

| Component | Path | Role |
| --- | --- | --- |
| `miu-bridge` | `apps/core/src/bridge` | Reads chat, gifts, likes, follows, room joins and viewer counts; normalizes them to `LiveEvent`. Real read-only (`tiktok`) and `mock` adapters; records and replays lives. |
| `miu-core` | `apps/core` | Game engine: session state machine, teams, scoring, gifts and care actions, EXP, weekly head keepers. Single source of truth, stores data in SQLite. |
| `miu-stage` | `apps/stage` | 1080×1920 overlay in React; cat clips play in DOM `<video>` elements, and two transparent PixiJS layers draw item pictures and room-event effects. Only draws what core sends. |
| `miu-admin` | `apps/admin` | Start/pause/end the session, watch the bridge status and restart it ("Kết nối lại"), simulate viewers joining and answering, comments, gifts and a gift rain ("Mưa quà"), watch logs. |
| `miu-studio` | `tools/studio` | Placeholder cat clips, item and effect pictures and sounds, and a clip and picture checker (ffmpeg), driven by the cat manifest and the item catalog. |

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
pnpm studio:placeholders   # once after cloning: placeholder cat clips, pictures and sounds (gitignored)
pnpm dev
```

| URL | What |
| --- | --- |
| http://localhost:5174 | Admin panel |
| http://localhost:5173 | Overlay (dev) |
| http://localhost:4000/stage | Overlay (built, use this in LIVE Studio) |

Add `?debug=1` to an overlay URL to show the live event feed at the bottom.

Start with `BRIDGE_MODE=mock` and drive the game from the admin panel: add simulated viewers, press Start and Next round, and tick "Answer every round" so they answer each question (about 60% right). Rounds advance on their own; End saves cat and player EXP. The gift simulator sends one finished gift streak (a configured gift or an unknown one with its diamonds, a repeat count, and a giver in a team or without one); "Mưa quà" makes 30 fake viewers send random gifts at once. To test with real, read-only data, switch to `BRIDGE_MODE=tiktok` with `TIKTOK_USERNAME` set to any channel that is live; admin shows the bridge status ("đã kết nối", "kênh chưa live", reconnect attempts) and, once the bridge has given up, a "Kết nối lại" button.

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `BRIDGE_MODE` | `mock` | `mock` or `tiktok` |
| `TIKTOK_USERNAME` | | Channel to read, with or without `@`; required with `BRIDGE_MODE=tiktok` |
| `SIGN_API_KEY` | | Optional Euler Stream signing key: connecting works without one, a key only raises the signing rate limits |
| `CORE_PORT` | `4000` | Core HTTP + WebSocket port |
| `DB_PATH` | `./data/miu.db` | SQLite file |
| `RECORD_LIVE` | `0` | `1` writes every live event the bridge emits to `data/recordings/live-<UTC time>.jsonl` (gitignored); not allowed together with `REPLAY_FILE` |
| `REPLAY_FILE` | | Mock mode only: a recording to replay at startup, relative to the repo root |
| `REPLAY_SPEED` | `1` | How many times faster than recorded the replay runs |

### Record and replay

Record a real live with `BRIDGE_MODE=tiktok RECORD_LIVE=1`: each event is one JSON line, `{"at": <arrival ms>, "event": <LiveEvent>}`. Replay it later without a stream with `BRIDGE_MODE=mock REPLAY_FILE=data/recordings/live-….jsonl REPLAY_SPEED=5`: the mock bridge sends the recorded events through the normal core path, keeping their spacing at the chosen speed and stamping them with the replay time. Recorded connection events are skipped, a malformed line is logged and skipped, and stopping core ends the replay (the mock bridge is always connected, so it has no "Kết nối lại" button). Core refuses to start with both `RECORD_LIVE=1` and `REPLAY_FILE`, so a replay is never recorded again.

## Gifts, levels and the bridge

Rules live in `config/*.json`; the numbers below are today's values.

- **Gifts** (`config/items.json`, `config/gifts.json`): a finished gift streak becomes one item for the giver's cat. A known gift id gets its configured item; an unknown gift becomes food at a tier set by the streak's total diamonds (diamonds × repeat count): 1–9, 10–99, 100–499, 500–2,999. A total of 3,000 or more is a room event: all four cats dance together. The known gift ids are guesses until checked against a real recording. A viewer without a team is thanked and reminded to join; no cat gets an item. Every gift is stored in the `gifts` table.
- **Care actions** (`care` in `config/game.json`): each cat plays its care actions one at a time, 4 seconds each (`actionSeconds`), with at most 5 waiting (`maxQueuedActions`); the celebration and the summary go first. While a care action plays, its item's picture pops into the bottom-right corner of the cat's clip square (`props` in `config/stage.json`: 96px, 8px from the edges, popping in from 40% size over 250 ms); there is none during the celebration, the summary, a level-up clip or a room event's dance.
- **Room events**: all four cats dance for `actionSeconds` while the stage plays the event's `effect` from `config/items.json` behind the panels and cat tiles — `fishRain` (falling fish), `buffet` (confetti and the food pictures rising) or `disco` (soft beams sweeping once every 6 seconds, no flashing) — and the `roomEvent` sound once. The effect is decoration, so it covers the whole 1080×1920 stage, outside the safe area too; everything viewers must read stays inside the safe area and in front of it. Its look (fade, picture count, size and speed, disco beams and sweep) is tuned in `effects` in `config/stage.json`; validation rejects a disco sweep under 1 second, so it cannot flash more than 3 times per second. Ordinary gifts make no sound.
- **Head keeper ("Sen chính")**: each cat's player with the most correct answers for its team this week (weeks start Monday 00:00 at UTC+7, each answer counted in the week it was given; ties go to whoever reached the count first; gifts never count). The waiting screen and the summary switch between their own page and "Sen chính tuần này" every 8 seconds (`content.pageSeconds`).
- **Levels and outfits**: level n starts at `levelBase × n^levelExponent` = 70 × n^1.55 cat EXP, so level 2 at 205, level 4 at 601, level 7 at 1,429. Each cat unlocks an outfit for good at levels 2, 4 and 7 (`unlockLevel` in `config/cats.json`); add more by adding manifest entries and clips. The outfit is always worked out from the level and never stored. On the summary, a level-up that unlocks an outfit reads "Cấp 4 · đồ mới!" on the cat's row; the level-up toast reads "Miu Cam lên cấp 4, mặc đồ mới!".
- **Toasts** (`toasts` in `config/stage.json`): 3 on screen at once for 3 seconds each, at most 6 waiting (`maxQueued`). When the queue is full, the oldest waiting gift, room event or follow toast is dropped; level-up, team join and other toasts never are.
- **TikTok bridge** (`config/bridge.json`): retries after 5, 15, 30, 60, 60… seconds, each attempt on a fresh library connection, up to 10 attempts, then waits for "Kết nối lại". The button is hidden, and core refuses the restart, while the bridge still retries on its own, since each attempt costs a signing request. It closes a gift streak itself after 10 seconds without an update. It uses `tiktok-live-connector` 2.6.0 (AGPL-3.0), imported only by `apps/core/src/bridge/tiktok.ts`.

## Assets

Cat clips, pictures and sounds are gitignored; `pnpm studio:placeholders` makes stand-ins until the real ones exist. Core serves them from the repo's `assets/` folder at the same paths (the dev stage proxies `/assets` to core).

| Folder | Served at | What |
| --- | --- | --- |
| `assets/cats/` | `/assets/cats/…` | Cat clips: `<catId>/<outfitId>/<state>.webm` and `<catId>/levelup.webm`, WebM VP9, 720×720, 30fps |
| `assets/items/` | `/assets/items/…` | One picture per food, toy and grooming item, named by item id: `food-salmon.png` |
| `assets/effects/` | `/assets/effects/…` | Room-event effect pictures: `fish.png` (`fishRain`) and `confetti.png` (`buffet`, which also uses the food pictures); `disco` uses none |
| `assets/sfx/` | `/assets/sfx/…` | Background music and SFX, as listed in `config/audio.json` |

Item and effect pictures are static PNGs with an alpha channel (transparent background), sRGB, 512×512, the subject centred with about 8% margin. The checker enforces PNG, size and alpha.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Run core, stage and admin in watch mode |
| `pnpm build` | Build all apps |
| `pnpm start` | Run core in production mode (serves the built overlay at `/stage`) |
| `pnpm test` | Run Vitest |
| `pnpm typecheck` | Type-check every package |
| `pnpm lint` | Lint every package |
| `pnpm studio:placeholders` | Generate the placeholder cat clips from `config/cats.json` (64 today: every outfit's states plus a level-up clip per cat), a placeholder picture per food, toy and grooming item in `config/items.json` (12 today), the 2 room-event effect pictures, and the placeholder sounds from `config/audio.json` (7 today) (needs ffmpeg) |
| `pnpm studio:check` | Check every clip the cat manifest expects exists at 720×720 and 30fps, every level-up clip lasts `catClips.levelUpClipSeconds`, and every item and effect picture is a 512×512 PNG with an alpha channel; reports every problem in one run ("All 64 clips and 14 pictures pass." today) |

## Project layout

```
apps/core        game engine + bridge
apps/stage       overlay
apps/admin       control panel
packages/shared  shared types and event names
tools/studio     clip and sound tooling
assets/          cat clips, item and effect pictures, SFX, approved questions
config/          game rules, items and gift rules, bridge settings, cat manifest
data/            SQLite database and live recordings (not committed)
docs/            design documents
```

## Streaming rules

- No webcam and no voice; everything is shown as overlay text, visuals, music and SFX. No AI/TTS voice.
- Gifts never affect points, cat EXP, player EXP or outfits, and are never exchanged for money or goods. Toasts thank givers and never ask for gifts.
- Read-only access to TikTok: the bridge never logs in, sends a session or cookies, or posts comments.
- Cats are original AI creations, labeled "Mèo do AI tạo" on the overlay. Music and SFX must be licensed.
