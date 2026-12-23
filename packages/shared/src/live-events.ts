import { z } from 'zod';

/**
 * Normalized events coming out of miu-bridge. Game code depends only on these,
 * never on the types of the underlying TikTok library.
 */

const userFields = {
  userId: z.string().min(1),
  nickname: z.string(),
  ts: z.number().int().nonnegative(),
};

export const chatEventSchema = z.object({
  type: z.literal('chat'),
  ...userFields,
  avatar: z.string(),
  text: z.string(),
});

export const giftEventSchema = z.object({
  type: z.literal('gift'),
  ...userFields,
  giftId: z.number().int(),
  giftName: z.string(),
  diamonds: z.number().int().nonnegative(),
  repeatCount: z.number().int().positive(),
  /** True once a gift streak is over; streaked gifts are processed only then. */
  streakEnded: z.boolean(),
});

export const likeEventSchema = z.object({
  type: z.literal('like'),
  userId: z.string().min(1),
  count: z.number().int().positive(),
  ts: z.number().int().nonnegative(),
});

export const followEventSchema = z.object({ type: z.literal('follow'), ...userFields });

/** A viewer entering the live room (glossary: room join). It does not make them a player. */
export const roomJoinEventSchema = z.object({ type: z.literal('roomJoin'), ...userFields });

export const viewersEventSchema = z.object({
  type: z.literal('viewers'),
  count: z.number().int().nonnegative(),
  ts: z.number().int().nonnegative(),
});

/**
 * Bridge connection status. `notLive`: the channel is not live, retries
 * follow. `reconnecting`: the connection failed or dropped, a retry follows.
 * `error`: the bridge gave up after its last attempt and waits for the host's
 * restart ("Kết nối lại").
 */
export const connectionStatusSchema = z.enum([
  'connected',
  'disconnected',
  'notLive',
  'reconnecting',
  'error',
]);

export const connectionEventSchema = z.object({
  type: z.literal('connection'),
  status: connectionStatusSchema,
  detail: z.string().optional(),
  /** The retry the bridge waits for (1-based), or the last one when it gave up. */
  attempt: z.number().int().positive().optional(),
  /** How many retries the bridge makes before it gives up. */
  maxAttempts: z.number().int().positive().optional(),
});

/**
 * The live stream itself has stopped (the host ended it on TikTok). It never
 * ends a session: core only warns the host to press End.
 */
export const streamEndEventSchema = z.object({
  type: z.literal('streamEnd'),
  ts: z.number().int().nonnegative(),
});

export const liveEventSchema = z.discriminatedUnion('type', [
  chatEventSchema,
  giftEventSchema,
  likeEventSchema,
  followEventSchema,
  roomJoinEventSchema,
  viewersEventSchema,
  connectionEventSchema,
  streamEndEventSchema,
]);

export type LiveEvent = z.infer<typeof liveEventSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type GiftEvent = z.infer<typeof giftEventSchema>;
export type ConnectionStatus = z.infer<typeof connectionStatusSchema>;
