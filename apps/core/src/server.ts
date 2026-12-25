import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  canRestartBridge,
  CAT_CLIPS_DIR,
  EFFECT_PICTURES_DIR,
  ITEM_PICTURES_DIR,
  clientMessageSchema,
  SOUNDS_DIR,
  WS_PATH,
  type LiveEvent,
} from '@miu/shared';
import Fastify from 'fastify';
import type { WebSocket } from 'ws';
import { createBridge, MockBridge } from './bridge/index.js';
import { openRecordingFile, parseRecording, recordEvents, RECORDINGS_DIR } from './bridge/recording.js';
import { systemClock } from './clock.js';
import { loadConfig, ROOT_DIR } from './config.js';
import { GameEngine } from './game/engine.js';
import { createSanitizer } from './moderation.js';
import { createQuestionBank, loadQuestionFiles } from './questions/index.js';
import { systemRandom } from './random.js';
import { openStore, resolveDbPath } from './store/index.js';
import { StageHub } from './ws/hub.js';

const config = loadConfig();
const store = openStore(resolveDbPath(config.env.DB_PATH, ROOT_DIR));
// Approved question files are validated at startup (an invalid file stops core
// with a readable error) and become the playable set in the question bank.
const questions = loadQuestionFiles(join(ROOT_DIR, 'assets/questions'), config.game.questions);
store.syncQuestions(questions);
const isDev = config.env.NODE_ENV !== 'production';

const app = Fastify({
  logger: isDev
    ? { transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname' } } }
    : true,
});

const hub: StageHub = new StageHub(() => engine.snapshot());
const engine = new GameEngine({
  game: config.game,
  cats: config.cats,
  gifts: config.gifts,
  bridgeMode: config.env.BRIDGE_MODE,
  audio: config.audio.defaults,
  sanitize: createSanitizer(config.bannedWords),
  emit: (event) => hub.broadcast(event),
  clock: systemClock,
  store,
  random: systemRandom,
  questions: createQuestionBank({
    store,
    clock: systemClock,
    random: systemRandom,
    repeatWindowDays: config.game.questions.repeatWindowDays,
  }),
});
const bridge = createBridge(config.env, config.bridge, (message) => app.log.warn(`bridge: ${message}`));
// RECORD_LIVE=1: every event the bridge emits is also written to data/recordings/.
const recording = config.env.RECORD_LIVE
  ? openRecordingFile(join(ROOT_DIR, RECORDINGS_DIR), {
      onError: (error) => app.log.error(error, 'recording write failed'),
    })
  : undefined;
if (recording) app.log.info(`recording live events to ${recording.path}`);
const handleEngineEvent = (event: LiveEvent) => engine.handle(event);
const handleLiveEvent = recording ? recordEvents(handleEngineEvent, recording.sink) : handleEngineEvent;

/**
 * REPLAY_FILE (mock mode only): replays a recording through the mock bridge,
 * so its events take the same path as live ones. Malformed lines are logged
 * and skipped; a missing file stops core with a readable error.
 */
function startReplay(file: string, speed: number): void {
  if (!(bridge instanceof MockBridge)) return;
  const path = resolve(ROOT_DIR, file);
  const { entries, problems } = parseRecording(readFileSync(path, 'utf8'));
  for (const problem of problems) {
    app.log.warn(`replay ${file} line ${problem.line} skipped: ${problem.message}`);
  }
  app.log.info(`replaying ${entries.length} events from ${file} at ${speed}x`);
  bridge.replay(entries, speed);
}

/** Restarts in order, so two quick clicks never leave an old connection open. */
let bridgeRestart: Promise<void> = Promise.resolve();

/** "Kết nối lại": restarts the bridge once it gave up reconnecting (see `canRestartBridge`). */
function restartBridge(): Promise<void> {
  bridgeRestart = bridgeRestart
    .catch(() => {})
    .then(async () => {
      await bridge.stop();
      await bridge.start(handleLiveEvent);
    });
  return bridgeRestart;
}

/** Simulated answers all arrive at least this long before the answer window closes. */
const SIMULATED_ANSWER_MARGIN_MS = 1000;

function sendError(socket: WebSocket, message: string): void {
  socket.send(JSON.stringify({ error: message }));
}

/** One id per connection, so core can tell several overlays' audio reports apart. */
const stageIds = new WeakMap<WebSocket, string>();
function stageIdOf(socket: WebSocket): string {
  let id = stageIds.get(socket);
  if (!id) {
    id = randomUUID();
    stageIds.set(socket, id);
  }
  return id;
}

function handleClientMessage(socket: WebSocket, raw: string): void {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    sendError(socket, 'invalid JSON');
    return;
  }
  const parsed = clientMessageSchema.safeParse(json);
  if (!parsed.success) {
    sendError(socket, 'invalid message');
    return;
  }
  const message = parsed.data;

  switch (message.type) {
    case 'hello':
      hub.setRole(socket, message.role);
      hub.sendSnapshot(socket);
      return;
    case 'snapshot.request':
      hub.sendSnapshot(socket);
      return;
    case 'host.command': {
      // Host commands drive the real game, so they work with every bridge mode.
      if (hub.roleOf(socket) !== 'admin') {
        sendError(socket, 'host commands require role admin');
        return;
      }
      if (message.command.type === 'restartBridge') {
        // Each attempt costs a signing request: a restart must not reset the
        // attempt count while the bridge still retries on its own.
        if (!canRestartBridge(engine.snapshot().bridge)) {
          sendError(socket, 'the bridge is still reconnecting on its own; restart it once it gives up');
          return;
        }
        restartBridge().catch((error: unknown) => {
          app.log.error(error, 'bridge restart failed');
          sendError(socket, 'bridge restart failed');
        });
        return;
      }
      const result = engine.command(message.command);
      if (!result.ok) sendError(socket, result.error);
      return;
    }
    case 'stage.audioBlocked':
    case 'stage.audioResumed':
      // Only the overlay plays audio, so only it can say whether the browser blocks it.
      if (hub.roleOf(socket) !== 'stage') {
        sendError(socket, 'audio reports require role stage');
        return;
      }
      engine.stageAudio(stageIdOf(socket), message.type === 'stage.audioBlocked' ? 'blocked' : 'resumed');
      return;
    case 'admin.simulate':
    case 'admin.simulateViewers':
    case 'admin.simulateGift':
    case 'admin.simulateGiftRain':
    case 'admin.simulateAnswers': {
      if (hub.roleOf(socket) !== 'admin') {
        sendError(socket, 'admin commands require role admin');
        return;
      }
      // Never mix fake events into a real live session.
      if (!(bridge instanceof MockBridge)) {
        sendError(socket, 'simulation is only available with BRIDGE_MODE=mock');
        return;
      }
      switch (message.type) {
        case 'admin.simulate':
          bridge.inject(message.event);
          return;
        case 'admin.simulateViewers':
          bridge.simulateViewers(message.count);
          return;
        case 'admin.simulateGift':
          bridge.simulateGift(message.gift, message.repeatCount, message.catId);
          return;
        case 'admin.simulateGiftRain':
          bridge.simulateGiftRain(message.count, config.gifts.rules);
          return;
        case 'admin.simulateAnswers': {
          const open = engine.openQuestion();
          if (!open) {
            sendError(socket, 'no question is open for answers');
            return;
          }
          // Leave a margin so the last answer still lands inside the answer window.
          const withinMs = Math.max(0, open.endsAt - systemClock.now() - SIMULATED_ANSWER_MARGIN_MS);
          bridge.simulateAnswers(open.question, withinMs);
          return;
        }
      }
      return;
    }
  }
}

await app.register(fastifyWebsocket);

app.get('/health', async () => ({ ok: true, bridge: bridge.mode, clients: hub.size }));

app.get(WS_PATH, { websocket: true }, (socket) => {
  hub.add(socket);
  socket.on('message', (data) => handleClientMessage(socket, String(data)));
  // A closed or reloaded overlay no longer holds the audio-blocked warning open.
  socket.on('close', () => {
    const stageId = stageIds.get(socket);
    if (stageId) engine.stageLeft(stageId);
  });
});

// Cat clips at their manifest paths from the root, so the built overlay (/stage)
// and the dev stage (which proxies /assets here) load them from the same URLs.
await app.register(fastifyStatic, { root: join(ROOT_DIR, CAT_CLIPS_DIR), prefix: `/${CAT_CLIPS_DIR}/` });

// Music and SFX, at the same path the audio config names them by (`assets/sfx/…`).
await app.register(fastifyStatic, {
  root: join(ROOT_DIR, SOUNDS_DIR),
  prefix: `/${SOUNDS_DIR}/`,
  decorateReply: false,
});

// Item pictures, shown on a cat tile while its care action plays (`assets/items/<itemId>.png`).
await app.register(fastifyStatic, {
  root: join(ROOT_DIR, ITEM_PICTURES_DIR),
  prefix: `/${ITEM_PICTURES_DIR}/`,
  decorateReply: false,
});

// Room-event effect pictures, drawn behind the panels while the cats dance (`assets/effects/<name>.png`).
await app.register(fastifyStatic, {
  root: join(ROOT_DIR, EFFECT_PICTURES_DIR),
  prefix: `/${EFFECT_PICTURES_DIR}/`,
  decorateReply: false,
});

// Built overlay, served at a fixed address for TikTok LIVE Studio / OBS.
const stageDist = join(ROOT_DIR, 'apps/stage/dist');
if (existsSync(stageDist)) {
  // Only the first static root decorates `reply`.
  await app.register(fastifyStatic, { root: stageDist, prefix: '/stage/', decorateReply: false });
  app.get('/stage', (_req, reply) => reply.redirect('/stage/'));
} else {
  app.log.warn('apps/stage/dist not found; run `pnpm build` to serve the overlay at /stage');
}

app.log.info(`loaded ${questions.length} approved questions into the question bank`);
await bridge.start(handleLiveEvent);
if (config.env.REPLAY_FILE !== '') startReplay(config.env.REPLAY_FILE, config.env.REPLAY_SPEED);
await app.listen({ port: config.env.CORE_PORT, host: '127.0.0.1' });

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  await bridge.stop();
  await recording?.close();
  await app.close();
  store.close();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
