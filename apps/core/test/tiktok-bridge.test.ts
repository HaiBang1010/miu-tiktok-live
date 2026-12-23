import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveEventSchema, type LiveEvent } from '@miu/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelNotLiveError,
  connectionOptions,
  TikTokBridge,
  type TikTokConnection,
  type TikTokEventName,
} from '../src/bridge/tiktok.js';
import type { BridgeConfig } from '../src/config.js';

/** What one connect() does; it may emit on the connection while it runs. */
type ConnectOutcome = (connection: FakeConnection) => Promise<void>;

/**
 * Stands in for a tiktok-live-connector connection: tests decide how each
 * connect() ends and emit library-shaped (v3 protobuf) payloads. The outcomes
 * queue is shared by every connection a test's bridge creates.
 */
class FakeConnection implements TikTokConnection {
  private readonly handlers = new Map<string, ((data: unknown) => void)[]>();
  connectCalls = 0;
  disconnectCalls = 0;

  /** `outcomes`: what each connect() does, in order; once used up, connects succeed. */
  constructor(private readonly outcomes: ConnectOutcome[]) {}

  async connect(): Promise<void> {
    this.connectCalls++;
    await this.outcomes.shift()?.(this);
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls++;
  }

  on(event: TikTokEventName, handler: (data: unknown) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
  }

  emit(event: TikTokEventName, data: unknown = {}): void {
    for (const handler of this.handlers.get(event) ?? []) handler(data);
  }
}

const NOW = 1_766_000_000_000;
const USER_ID = '7123456789012345678';
const user = (id = USER_ID, nickname = 'Mèo Mun') => ({
  id,
  nickname,
  displayId: 'meomun',
  avatarThumb: { urlList: ['https://p16.tiktokcdn.com/a.jpg'] },
});
const gift = (overrides: Record<string, unknown> = {}, giftOverrides: Record<string, unknown> = {}) => ({
  giftId: '5655',
  repeatCount: 1,
  repeatEnd: 0,
  user: user(),
  gift: { id: '5655', name: 'Rose', diamondCount: 1, type: 1, ...giftOverrides },
  ...overrides,
});

const config: BridgeConfig = {
  reconnectDelaysSeconds: [5, 15, 30, 60],
  maxReconnectAttempts: 10,
  giftStreakTimeoutSeconds: 10,
};

function setup(overrides: Partial<BridgeConfig> = {}) {
  const connections: FakeConnection[] = [];
  const outcomes: ConnectOutcome[] = [];
  const bridge = new TikTokBridge({
    channel: 'meomun',
    config: { ...config, ...overrides },
    createConnection: () => {
      const created = new FakeConnection(outcomes);
      connections.push(created);
      return created;
    },
    now: () => NOW,
    log: (message) => logs.push(message),
  });
  const logs: string[] = [];
  const events: LiveEvent[] = [];
  const start = async () => {
    await bridge.start((event) => events.push(event));
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    bridge,
    events,
    logs,
    start,
    outcomes,
    /** The next `times` connects, on whichever connection, fail with `error`. */
    failNext(error: Error, times = 1) {
      for (let i = 0; i < times; i++) outcomes.push(() => Promise.reject(error));
    },
    /** Connects tried so far, over every connection. */
    connectCalls: () => connections.reduce((sum, c) => sum + c.connectCalls, 0),
    /** The latest connection the bridge created. */
    get connection() {
      const last = connections.at(-1);
      if (!last) throw new Error('not started');
      return last;
    },
    connections,
    /** Events other than connection status, which every test sees. */
    live: () => events.filter((e) => e.type !== 'connection'),
    statuses: () =>
      events.flatMap((e) => (e.type === 'connection' ? [{ status: e.status, attempt: e.attempt }] : [])),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('TikTokBridge: normalisation', () => {
  it('reports connected once the connection is up', async () => {
    const t = setup();
    await t.start();
    expect(t.events).toEqual([{ type: 'connection', status: 'connected', detail: '@meomun' }]);
  });

  it('turns a chat into a chat event keyed by the numeric user id', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('chat', { user: user(), content: '2' });
    expect(t.live()).toEqual([
      {
        type: 'chat',
        userId: USER_ID,
        nickname: 'Mèo Mun',
        avatar: 'https://p16.tiktokcdn.com/a.jpg',
        text: '2',
        ts: NOW,
      },
    ]);
  });

  it('falls back to the @handle when a viewer has no nickname', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('chat', { user: { id: USER_ID, nickname: '', displayId: 'meomun' }, content: 'A' });
    expect(t.live()).toMatchObject([{ type: 'chat', nickname: 'meomun', avatar: '' }]);
  });

  it('names a viewer with neither a nickname nor a handle after the end of their user id', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('chat', { user: { id: USER_ID }, content: 'A' });
    t.connection.emit('follow', { user: { id: '42', nickname: '', displayId: '' } });
    expect(t.live()).toMatchObject([
      { type: 'chat', userId: USER_ID, nickname: 'Khách 5678' },
      { type: 'follow', userId: '42', nickname: 'Khách 42' },
    ]);
  });

  it('turns like, follow, member and room user count into like, follow, room join and viewers', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('like', { user: user(), count: 15, total: '1200' });
    t.connection.emit('follow', { user: user() });
    t.connection.emit('member', { user: user(), memberCount: 30 });
    t.connection.emit('roomUser', { total: '342', totalUser: '9000' });
    t.connection.emit('streamEnd', { action: 3 });
    expect(t.live()).toEqual([
      { type: 'like', userId: USER_ID, count: 15, ts: NOW },
      { type: 'follow', userId: USER_ID, nickname: 'Mèo Mun', ts: NOW },
      { type: 'roomJoin', userId: USER_ID, nickname: 'Mèo Mun', ts: NOW },
      { type: 'viewers', count: 342, ts: NOW },
      { type: 'streamEnd', ts: NOW },
    ]);
  });

  it('handles numbers that arrive as strings and user ids that arrive as numbers', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('like', { user: { id: 42, nickname: 'n' }, count: '3' });
    t.connection.emit('roomUser', { total: 17 });
    t.connection.emit('gift', gift({ giftId: 5655, repeatCount: '4', repeatEnd: 1 }, { diamondCount: '1' }));
    expect(t.live()).toMatchObject([
      { type: 'like', userId: '42', count: 3 },
      { type: 'viewers', count: 17 },
      { type: 'gift', giftId: 5655, diamonds: 1, repeatCount: 4 },
    ]);
  });

  it('drops payloads it cannot read instead of passing them to the game', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('chat', { content: 'no user' });
    t.connection.emit('chat', { user: user('0'), content: 'anonymous' });
    t.connection.emit('like', { user: user(), count: 0 });
    t.connection.emit('roomUser', { total: 'many' });
    t.connection.emit('gift', { user: user(), repeatCount: 1, repeatEnd: 1 });
    expect(t.live()).toEqual([]);
  });

  it('emits only events that pass the LiveEvent schema', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('chat', { user: user(), content: 'B' });
    t.connection.emit('gift', gift({ repeatEnd: 1, repeatCount: 3 }));
    for (const event of t.events) expect(liveEventSchema.safeParse(event).success).toBe(true);
  });
});

describe('TikTokBridge: chat replayed on connect', () => {
  it('drops chat and gifts that arrive before the connection is up', async () => {
    const t = setup();
    t.outcomes.push(async (connection) => {
      // The library replays recent room history while connect() is still running.
      connection.emit('chat', { user: user(), content: 'old answer' });
      connection.emit('gift', gift({ repeatEnd: 1 }, { type: 2 }));
    });
    await t.start();
    t.connection.emit('chat', { user: user(), content: 'new answer' });
    expect(t.live()).toMatchObject([{ type: 'chat', text: 'new answer' }]);
  });
});

describe('TikTokBridge: gift streaks', () => {
  it('forwards a streak once, when repeatEnd arrives, with the final repeat count', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('gift', gift({ repeatCount: 1 }));
    t.connection.emit('gift', gift({ repeatCount: 2 }));
    t.connection.emit('gift', gift({ repeatCount: 5 }));
    expect(t.live()).toEqual([]);
    t.connection.emit('gift', gift({ repeatCount: 5, repeatEnd: 1 }));
    expect(t.live()).toEqual([
      {
        type: 'gift',
        userId: USER_ID,
        nickname: 'Mèo Mun',
        ts: NOW,
        giftId: 5655,
        giftName: 'Rose',
        diamonds: 1,
        repeatCount: 5,
        streakEnded: true,
      },
    ]);
    // Nothing is left open to be forwarded again later.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.live()).toHaveLength(1);
  });

  it('closes a streak itself with the last repeat count after 10 s without an update', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('gift', gift({ repeatCount: 1 }));
    await vi.advanceTimersByTimeAsync(9_000);
    t.connection.emit('gift', gift({ repeatCount: 3 }));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.live()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.live()).toMatchObject([{ type: 'gift', repeatCount: 3, streakEnded: true }]);
  });

  it('uses the configured streak timeout', async () => {
    const t = setup({ giftStreakTimeoutSeconds: 2 });
    await t.start();
    t.connection.emit('gift', gift({ repeatCount: 2 }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.live()).toMatchObject([{ type: 'gift', repeatCount: 2, streakEnded: true }]);
  });

  it('keeps streaks of different viewers and different gifts apart', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('gift', gift({ repeatCount: 2 }));
    t.connection.emit('gift', gift({ repeatCount: 7, user: user('99', 'Khác') }));
    t.connection.emit('gift', gift({ giftId: '5269', repeatCount: 4 }, { id: '5269', name: 'TikTok' }));
    t.connection.emit('gift', gift({ repeatCount: 7, repeatEnd: 1, user: user('99', 'Khác') }));
    t.connection.emit('gift', gift({ repeatCount: 3, repeatEnd: 1 }));
    expect(t.live()).toMatchObject([
      { userId: '99', giftId: 5655, repeatCount: 7 },
      { userId: USER_ID, giftId: 5655, repeatCount: 3 },
    ]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.live()).toHaveLength(3);
    expect(t.live()[2]).toMatchObject({ userId: USER_ID, giftId: 5269, giftName: 'TikTok', repeatCount: 4 });
  });

  it('passes a non-streak gift through at once', async () => {
    const t = setup();
    await t.start();
    t.connection.emit(
      'gift',
      gift({ giftId: '6064', repeatCount: 1, repeatEnd: 0 }, { id: '6064', name: 'Lion', diamondCount: 29999, type: 2 }),
    );
    expect(t.live()).toEqual([
      {
        type: 'gift',
        userId: USER_ID,
        nickname: 'Mèo Mun',
        ts: NOW,
        giftId: 6064,
        giftName: 'Lion',
        diamonds: 29999,
        repeatCount: 1,
        streakEnded: true,
      },
    ]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.live()).toHaveLength(1);
  });

  it('forwards the open streaks when the bridge stops', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('gift', gift({ repeatCount: 6 }));
    await t.bridge.stop();
    expect(t.live()).toMatchObject([{ type: 'gift', repeatCount: 6, streakEnded: true }]);
  });
});

describe('TikTokBridge: reconnect', () => {
  const dropped = new Error('socket closed');

  it('retries a failed connect after 5, 15, 30, 60, 60… seconds and gives up after 10 attempts', async () => {
    const t = setup();
    t.failNext(dropped, 11);
    await t.start();
    expect(t.statuses()).toEqual([{ status: 'reconnecting', attempt: 1 }]);

    const waits = [5, 15, 30, 60, 60, 60, 60, 60, 60, 60];
    for (const [i, seconds] of waits.entries()) {
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(t.connectCalls()).toBe(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(t.connectCalls()).toBe(i + 2);
    }
    expect(t.statuses().at(-1)).toEqual({ status: 'error', attempt: 10 });
    const last = t.events.at(-1);
    expect(last).toMatchObject({ type: 'connection', status: 'error', maxAttempts: 10 });
    expect(last?.type === 'connection' && last.detail).toMatch(/socket closed/);

    // Gave up: no more attempts, ever.
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(t.connectCalls()).toBe(11);
  });

  it('builds a fresh connection for every attempt and lets go of the failed one', async () => {
    const t = setup();
    t.failNext(dropped, 2);
    await t.start();
    await vi.advanceTimersByTimeAsync(5_000 + 15_000);
    expect(t.statuses().at(-1)?.status).toBe('connected');
    // The first connect and two retries, each on its own connection.
    expect(t.connections.map((c) => c.connectCalls)).toEqual([1, 1, 1]);
    expect(t.connections.map((c) => c.disconnectCalls)).toEqual([1, 1, 0]);

    // Only the live connection reaches the game.
    t.connections[0]?.emit('chat', { user: user(), content: 'stale' });
    t.connection.emit('chat', { user: user(), content: 'fresh' });
    expect(t.live()).toMatchObject([{ type: 'chat', text: 'fresh' }]);
  });

  it('builds a fresh connection to reconnect after an established one drops', async () => {
    const t = setup();
    await t.start();
    const dropped = t.connection;
    dropped.emit('disconnected', { code: 1006, reason: 'abnormal' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.connections).toHaveLength(2);
    expect(t.connection).not.toBe(dropped);
    expect(dropped.connectCalls).toBe(1);
    expect(t.statuses().at(-1)?.status).toBe('connected');
  });

  it('reports the attempt number and the limit while reconnecting', async () => {
    const t = setup();
    t.failNext(dropped, 2);
    await t.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.events).toEqual([
      { type: 'connection', status: 'reconnecting', attempt: 1, maxAttempts: 10, detail: 'socket closed' },
      { type: 'connection', status: 'reconnecting', attempt: 2, maxAttempts: 10, detail: 'socket closed' },
    ]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.statuses().at(-1)).toEqual({ status: 'connected', attempt: undefined });
  });

  it('follows the configured waits and attempt limit', async () => {
    const t = setup({ reconnectDelaysSeconds: [1, 2], maxReconnectAttempts: 3 });
    t.failNext(dropped, 4);
    await t.start();
    await vi.advanceTimersByTimeAsync(1_000 + 2_000 + 2_000);
    expect(t.connectCalls()).toBe(4);
    expect(t.statuses().map((s) => s.status)).toEqual(['reconnecting', 'reconnecting', 'reconnecting', 'error']);
  });

  it('reconnects with the same backoff when an established connection drops, and starts counting again once back', async () => {
    const t = setup();
    await t.start();
    t.failNext(dropped);
    t.connection.emit('disconnected', { code: 1006, reason: 'abnormal' });
    expect(t.statuses().at(-1)).toEqual({ status: 'reconnecting', attempt: 1 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.statuses().at(-1)).toEqual({ status: 'reconnecting', attempt: 2 });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.statuses().at(-1)?.status).toBe('connected');

    t.connection.emit('disconnected', { code: 1006, reason: 'abnormal' });
    expect(t.statuses().at(-1)).toEqual({ status: 'reconnecting', attempt: 1 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.connectCalls()).toBe(4);
  });

  it('reports the reason the library gives for a drop, or a plain one when it gives none it can read', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('disconnected', { code: 1006, reason: 'abnormal' });
    await vi.advanceTimersByTimeAsync(5_000);
    t.connection.emit('disconnected', { code: 1006, reason: Buffer.from('raw') });
    await vi.advanceTimersByTimeAsync(5_000);
    t.connection.emit('disconnected', undefined);
    const details = t.events.flatMap((e) => (e.type === 'connection' && e.status === 'reconnecting' ? [e.detail] : []));
    expect(details).toEqual(['abnormal', 'connection closed', 'connection closed']);
  });

  it('logs library errors with their info and message, without retrying on them', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('error', { info: 'Websocket message decoding failed', exception: new Error('bad frame') });
    t.connection.emit('error', 'not an object');
    expect(t.logs).toEqual([
      'tiktok-live-connector error: Websocket message decoding failed: bad frame',
      'tiktok-live-connector error: unknown error',
    ]);
    expect(t.statuses().map((s) => s.status)).toEqual(['connected']);
  });

  it('drops events from a connection that is down until it is back', async () => {
    const t = setup();
    await t.start();
    t.connection.emit('disconnected', { code: 1006 });
    t.connection.emit('chat', { user: user(), content: 'late' });
    expect(t.live()).toEqual([]);
  });

  it('reports a channel that is not live as its own status and retries on the same backoff', async () => {
    const t = setup();
    t.failNext(new ChannelNotLiveError('The requested user is not online'), 2);
    await t.start();
    expect(t.events).toEqual([
      { type: 'connection', status: 'notLive', attempt: 1, maxAttempts: 10, detail: 'The requested user is not online' },
    ]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.statuses().at(-1)).toEqual({ status: 'notLive', attempt: 2 });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.statuses().at(-1)?.status).toBe('connected');
  });

  it('stops retrying when stopped, and a new start connects afresh with a new connection', async () => {
    const t = setup({ maxReconnectAttempts: 1 });
    t.failNext(dropped, 2);
    await t.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.statuses().at(-1)?.status).toBe('error');

    await t.bridge.stop();
    expect(t.statuses().at(-1)?.status).toBe('disconnected');
    expect(t.connections.every((c) => c.disconnectCalls >= 1)).toBe(true);

    const before = t.connections.length;
    await t.start();
    expect(t.connections).toHaveLength(before + 1);
    expect(t.statuses().at(-1)?.status).toBe('connected');
  });

  it('does not reconnect after a stop, even when the library reports the closed socket', async () => {
    const t = setup();
    await t.start();
    const connection = t.connection;
    await t.bridge.stop();
    connection.emit('disconnected', { code: 1000 });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(connection.connectCalls).toBe(1);
    expect(t.statuses().map((s) => s.status)).toEqual(['connected', 'disconnected']);
  });
});

describe('TikTok connection: read-only', () => {
  it('never passes a session, cookies or an authenticated mode, and turns off the chat replay', () => {
    for (const options of [connectionOptions(''), connectionOptions('sign-key')]) {
      expect(options).not.toHaveProperty('session');
      expect(options).not.toHaveProperty('authenticateWs');
      expect(options).not.toHaveProperty('useMobile');
      expect(options).not.toHaveProperty('webClientOptions');
      expect(options).not.toHaveProperty('wsClientOptions');
      expect(options.processInitialData).toBe(false);
    }
  });

  it('passes the signing API key only when one is set', () => {
    expect(connectionOptions('')).not.toHaveProperty('apiKey');
    expect(connectionOptions('sign-key').apiKey).toBe('sign-key');
  });

  it('is the only module that imports tiktok-live-connector', () => {
    const src = join(import.meta.dirname, '../src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    const importers = files.filter((file) =>
      /from 'tiktok-live-connector/.test(readFileSync(join(src, file), 'utf8')),
    );
    expect(importers).toEqual(['bridge/tiktok.ts']);
  });
});
