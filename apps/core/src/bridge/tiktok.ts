import { liveEventSchema, type GiftEvent, type LiveEvent } from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import {
  TikTokLiveConnection,
  UserOfflineError,
  type TikTokLiveConstructorConnectionOptions,
} from 'tiktok-live-connector';
import { z } from 'zod';
import type { BridgeConfig } from '../config.js';
import type { LiveBridge } from './types.js';

/**
 * The read-only TikTok LIVE bridge. This is the only module that imports
 * `tiktok-live-connector`; everything past it sees `LiveEvent` only.
 */

/** The library events the bridge listens to. */
export type TikTokEventName =
  | 'chat'
  | 'gift'
  | 'like'
  | 'follow'
  | 'member'
  | 'roomUser'
  | 'streamEnd'
  | 'disconnected'
  | 'error';

/**
 * The part of a library connection the bridge uses. Tests inject a fake; the
 * real one comes from `createTikTokConnection`. `connect()` rejects with
 * `ChannelNotLiveError` when the channel is not live.
 */
export interface TikTokConnection {
  connect(): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  on(event: TikTokEventName, handler: (data: unknown) => void): unknown;
}

/** The channel is not live right now; the bridge retries on its usual backoff. */
export class ChannelNotLiveError extends Error {
  override readonly name = 'ChannelNotLiveError';
}

/**
 * Options for the library connection. Read-only on purpose: never a session,
 * cookies, `authenticateWs` or `useMobile`, so no account is ever involved and
 * nothing is sent to the live. The chat the library would replay on connect is
 * turned off.
 */
export function connectionOptions(signApiKey: string): TikTokLiveConstructorConnectionOptions {
  return {
    processInitialData: false,
    fetchRoomInfoOnConnect: true,
    enableExtendedGiftInfo: false,
    ...(signApiKey ? { apiKey: signApiKey } : {}),
  };
}

/** A real, read-only connection to `channel`'s live. */
export function createTikTokConnection(channel: string, signApiKey: string): TikTokConnection {
  const connection = new TikTokLiveConnection(channel, connectionOptions(signApiKey));
  // The library's typed emitter wants a literal event name per call; the
  // payloads are validated with zod in the bridge, so `unknown` is enough here.
  const emitter = connection as unknown as {
    on(event: string, handler: (data: unknown) => void): unknown;
  };
  return {
    connect: () =>
      connection.connect().catch((error: unknown) => {
        if (error instanceof UserOfflineError) {
          throw new ChannelNotLiveError(error.message, { cause: error });
        }
        throw error;
      }),
    disconnect: () => connection.disconnect(),
    on: (event, handler) => emitter.on(event, handler),
  };
}

// ---------------------------------------------------------------------------
// Payloads: the v3 protobuf fields of tiktok-live-connector 2.x. int64 fields
// (user ids, counts) arrive as strings; anything unreadable is dropped.

/** A TikTok numeric id, kept as a string so 64-bit ids never lose precision. */
const numericId = z
  .union([z.string(), z.number(), z.bigint()])
  .transform((value) => String(value))
  .pipe(z.string().regex(/^[1-9]\d*$/));

const count = z
  .union([z.string().regex(/^\d+$/), z.number()])
  .transform(Number)
  .pipe(z.number().int().nonnegative());

const userSchema = z.object({
  id: numericId,
  nickname: z.string().optional(),
  displayId: z.string().optional(),
  avatarThumb: z.object({ urlList: z.array(z.string()).optional() }).optional(),
});
type TikTokUser = z.infer<typeof userSchema>;

const chatSchema = z.object({ user: userSchema, content: z.string() });
const likeSchema = z.object({ user: userSchema, count });
const userOnlySchema = z.object({ user: userSchema });
const roomUserSchema = z.object({ total: count });
const giftSchema = z.object({
  user: userSchema,
  giftId: numericId.optional(),
  repeatCount: count.optional(),
  repeatEnd: z.union([z.number(), z.boolean()]).optional(),
  gift: z.object({
    id: numericId.optional(),
    name: z.string(),
    diamondCount: count,
    /** 1: a streakable (combo) gift. */
    type: z.number().optional(),
  }),
});

/** Gift type of a streakable (combo) gift: it repeats until `repeatEnd`. */
const STREAKABLE_GIFT_TYPE = 1;

/** The library's `disconnected` payload: the WebSocket close code and reason. */
const disconnectedSchema = z.object({ reason: z.string() });
/** The library's `error` payload: what it was doing, and what went wrong. */
const libraryErrorSchema = z.object({ info: z.string().optional(), exception: z.unknown() });

/** Digits of the user id that name a viewer with neither a nickname nor a handle. */
const UNNAMED_VIEWER_ID_DIGITS = 4;

const viewer = (user: TikTokUser) => ({
  userId: user.id,
  nickname: user.nickname || user.displayId || vi.unnamedViewer(user.id.slice(-UNNAMED_VIEWER_ID_DIGITS)),
});

// ---------------------------------------------------------------------------

export interface TikTokBridgeOptions {
  /** The channel read, for status details. */
  channel: string;
  config: BridgeConfig;
  /** Builds a new library connection for each start. */
  createConnection: () => TikTokConnection;
  now?: () => number;
  log?: (message: string) => void;
}

interface OpenStreak {
  event: GiftEvent;
  timer: ReturnType<typeof setTimeout>;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error ?? 'connection closed');

/** The wait before retry `attempt` (1-based); the last configured wait repeats. */
function reconnectDelaySeconds(delays: BridgeConfig['reconnectDelaysSeconds'], attempt: number): number {
  return delays[Math.min(attempt, delays.length) - 1] ?? delays[0];
}

/**
 * Reads one channel's live, read-only. It drops everything that arrives while
 * the connection is not up (the library's replay of recent chat on connect),
 * forwards each gift streak once when it ends (or after a quiet timeout), and
 * reconnects on a growing backoff up to a limit, reporting every step as a
 * `connection` event.
 */
export class TikTokBridge implements LiveBridge {
  readonly mode = 'tiktok' as const;
  private onEvent: ((event: LiveEvent) => void) | undefined;
  private connection: TikTokConnection | undefined;
  private connected = false;
  /** Retries since the connection was last up. */
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly streaks = new Map<string, OpenStreak>();
  private readonly now: () => number;
  private readonly log: (message: string) => void;

  constructor(private readonly options: TikTokBridgeOptions) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (() => {});
  }

  /** Starts connecting in the background; progress arrives as connection events. */
  async start(onEvent: (event: LiveEvent) => void): Promise<void> {
    this.onEvent = onEvent;
    this.attempt = 0;
    this.open();
  }

  async stop(): Promise<void> {
    const connection = this.connection;
    this.connection = undefined;
    this.connected = false;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    for (const key of [...this.streaks.keys()]) this.closeStreak(key);
    if (connection) await this.release(connection);
    this.emit({ type: 'connection', status: 'disconnected', detail: this.channelDetail() });
    this.onEvent = undefined;
  }

  private channelDetail(): string {
    return `@${this.options.channel}`;
  }

  /**
   * Builds a new library connection and connects it. Every attempt gets its
   * own: a library connection is not reused once its connect failed or its
   * socket closed.
   */
  private open(): void {
    const connection = this.options.createConnection();
    this.connection = connection;
    this.listen(connection);
    void this.connect(connection);
  }

  /** Lets go of a connection the bridge no longer uses. */
  private async release(connection: TikTokConnection): Promise<void> {
    try {
      await connection.disconnect();
    } catch (error) {
      this.log(`disconnect failed: ${messageOf(error)}`);
    }
  }

  private async connect(connection: TikTokConnection): Promise<void> {
    try {
      await connection.connect();
    } catch (error) {
      if (connection !== this.connection) return;
      this.retry(error);
      return;
    }
    if (connection !== this.connection) return;
    this.connected = true;
    this.attempt = 0;
    this.emit({ type: 'connection', status: 'connected', detail: this.channelDetail() });
  }

  /** Schedules the next attempt on a fresh connection, or gives up after the last one. */
  private retry(error: unknown): void {
    const { reconnectDelaysSeconds: delays, maxReconnectAttempts: maxAttempts } = this.options.config;
    const detail = messageOf(error);
    if (this.attempt >= maxAttempts) {
      this.emit({
        type: 'connection',
        status: 'error',
        attempt: this.attempt,
        maxAttempts,
        detail: `gave up after ${maxAttempts} attempts: ${detail}`,
      });
      return;
    }
    this.attempt++;
    const status = error instanceof ChannelNotLiveError ? 'notLive' : 'reconnecting';
    this.emit({ type: 'connection', status, attempt: this.attempt, maxAttempts, detail });
    const failed = this.connection;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (!failed || failed !== this.connection) return;
      void this.release(failed);
      this.open();
    }, reconnectDelaySeconds(delays, this.attempt) * 1000);
  }

  private listen(connection: TikTokConnection): void {
    const on = (event: TikTokEventName, handle: (data: unknown) => void) =>
      connection.on(event, (data) => {
        // Only the current, established connection reaches the game: this
        // drops the chat the library replays while connect() still runs.
        if (connection !== this.connection || !this.connected) return;
        handle(data);
      });

    on('chat', (data) => {
      const chat = this.read(chatSchema, 'chat', data);
      if (!chat) return;
      const avatar = chat.user.avatarThumb?.urlList?.[0] ?? '';
      this.emitLive({ type: 'chat', ...viewer(chat.user), avatar, text: chat.content, ts: this.now() });
    });
    on('like', (data) => {
      const like = this.read(likeSchema, 'like', data);
      if (like) this.emitLive({ type: 'like', userId: like.user.id, count: like.count, ts: this.now() });
    });
    on('follow', (data) => {
      const follow = this.read(userOnlySchema, 'follow', data);
      if (follow) this.emitLive({ type: 'follow', ...viewer(follow.user), ts: this.now() });
    });
    on('member', (data) => {
      const member = this.read(userOnlySchema, 'member', data);
      if (member) this.emitLive({ type: 'roomJoin', ...viewer(member.user), ts: this.now() });
    });
    on('roomUser', (data) => {
      const room = this.read(roomUserSchema, 'roomUser', data);
      if (room) this.emitLive({ type: 'viewers', count: room.total, ts: this.now() });
    });
    on('streamEnd', () => this.emitLive({ type: 'streamEnd', ts: this.now() }));
    on('gift', (data) => this.gift(data));

    // Not filtered like the events above: a drop must be seen while connected.
    connection.on('disconnected', (data) => {
      if (connection !== this.connection || !this.connected) return;
      this.connected = false;
      const reason = disconnectedSchema.safeParse(data).data?.reason;
      this.retry(new Error(reason || 'connection closed'));
    });
    // The library reports failed connects both here and by rejecting connect();
    // the rejection drives the retries, so this only logs.
    connection.on('error', (data) => {
      const parsed = libraryErrorSchema.safeParse(data);
      const text = parsed.success
        ? [parsed.data.info, parsed.data.exception === undefined ? '' : messageOf(parsed.data.exception)]
            .filter(Boolean)
            .join(': ')
        : 'unknown error';
      this.log(`tiktok-live-connector error: ${text}`);
    });
  }

  private gift(data: unknown): void {
    const message = this.read(giftSchema, 'gift', data);
    if (!message) return;
    const giftId = message.giftId ?? message.gift.id;
    if (!giftId) {
      this.log('dropped a gift without a gift id');
      return;
    }
    const event: GiftEvent = {
      type: 'gift',
      ...viewer(message.user),
      ts: this.now(),
      giftId: Number(giftId),
      giftName: message.gift.name,
      diamonds: message.gift.diamondCount,
      repeatCount: Math.max(1, message.repeatCount ?? 1),
      streakEnded: true,
    };
    if (message.gift.type !== STREAKABLE_GIFT_TYPE) {
      this.emitLive(event);
      return;
    }

    const key = `${event.userId}:${event.giftId}`;
    const open = this.streaks.get(key);
    if (open) clearTimeout(open.timer);
    if (message.repeatEnd === 1 || message.repeatEnd === true) {
      this.streaks.delete(key);
      this.emitLive(event);
      return;
    }
    // In progress: keep the latest count and close it ourselves if its end never comes.
    const timer = setTimeout(() => this.closeStreak(key), this.options.config.giftStreakTimeoutSeconds * 1000);
    this.streaks.set(key, { event: { ...event, streakEnded: false }, timer });
  }

  /** Forwards an open streak with its last repeat count. */
  private closeStreak(key: string): void {
    const open = this.streaks.get(key);
    if (!open) return;
    clearTimeout(open.timer);
    this.streaks.delete(key);
    this.emitLive({ ...open.event, streakEnded: true });
  }

  private read<T>(schema: z.ZodType<T>, name: string, data: unknown): T | undefined {
    const parsed = schema.safeParse(data);
    if (parsed.success) return parsed.data;
    this.log(`dropped an unreadable ${name} event: ${parsed.error.issues[0]?.message ?? ''}`);
    return undefined;
  }

  /** Emits a normalised event after checking it against the LiveEvent schema. */
  private emitLive(event: LiveEvent): void {
    const parsed = liveEventSchema.safeParse(event);
    if (!parsed.success) {
      this.log(`dropped an invalid ${event.type} event: ${parsed.error.issues[0]?.message ?? ''}`);
      return;
    }
    this.emit(parsed.data);
  }

  private emit(event: LiveEvent): void {
    this.onEvent?.(event);
  }
}
