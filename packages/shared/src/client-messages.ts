import { z } from 'zod';
import { catIdSchema } from './cat-manifest.js';
import { UNKNOWN_GIFT_ID, type KnownGift } from './gift-config.js';
import { liveEventSchema } from './live-events.js';

/**
 * Commands the host sends from the admin panel to drive the session. Unlike
 * `admin.simulate*`, they work with every bridge mode.
 */
export const hostCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('startSession') }),
  z.object({ type: z.literal('nextRound') }),
  z.object({ type: z.literal('setAutoAdvance'), enabled: z.boolean() }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('endSession') }),
  /**
   * Answers the prompt core raises on startup for a session that was never
   * ended: resume it from its last checkpoint, or end it and save its EXP.
   */
  z.object({ type: z.literal('resolveUnfinishedSession'), choice: z.enum(['resume', 'end']) }),
  /** Background music on or off; SFX keep playing either way. */
  z.object({ type: z.literal('setMusic'), enabled: z.boolean() }),
  /** Master volume, 0–1: multiplies the music's and every SFX cue's own volume. */
  z.object({ type: z.literal('setMasterVolume'), volume: z.number().min(0).max(1) }),
  /**
   * "Kết nối lại": stops and restarts the bridge once it gave up reconnecting.
   * Core handles it outside the session, in every state, and refuses it while
   * the bridge still retries on its own (`canRestartBridge`).
   */
  z.object({ type: z.literal('restartBridge') }),
]);
export type HostCommand = z.infer<typeof hostCommandSchema>;

/** Messages stage and admin send to core over WebSocket. */
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), role: z.enum(['stage', 'admin']) }),
  z.object({ type: z.literal('snapshot.request') }),
  /** Admin only: a host command (start session, next round, ...). */
  z.object({ type: z.literal('host.command'), command: hostCommandSchema }),
  /** Admin only, mock bridge only: inject one fake live event. */
  z.object({ type: z.literal('admin.simulate'), event: liveEventSchema }),
  /** Admin only, mock bridge only: spawn fake viewers that join random teams. */
  z.object({
    type: z.literal('admin.simulateViewers'),
    count: z.number().int().min(1).max(500),
  }),
  /**
   * Admin only, mock bridge only: the fake viewers answer the open question,
   * some right and some wrong, before the answer window closes.
   */
  z.object({ type: z.literal('admin.simulateAnswers') }),
  /**
   * Admin only, mock bridge only: one finished gift streak of `repeatCount`
   * gifts. `catId` picks a fake giver in that team (who comments the team
   * number first); null picks a fake giver without a team. An unknown gift
   * uses an id no config lists, such as 0.
   */
  z.object({
    type: z.literal('admin.simulateGift'),
    gift: z.object({
      giftId: z.number().int().nonnegative(),
      giftName: z.string().min(1),
      diamonds: z.number().int().nonnegative(),
    }),
    repeatCount: z.number().int().positive(),
    catId: catIdSchema.nullable(),
  }),
  /**
   * Admin only, mock bridge only ("Mưa quà"): `count` new fake viewers each
   * join a random team and send one random gift, configured or unknown, at once.
   */
  z.object({
    type: z.literal('admin.simulateGiftRain'),
    count: z.number().int().min(1).max(200),
  }),
  /** Stage only: the browser refused to play the overlay's audio (autoplay policy). */
  z.object({ type: z.literal('stage.audioBlocked') }),
  /** Stage only: the overlay's audio plays again after a block. */
  z.object({ type: z.literal('stage.audioResumed') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ClientRole = Extract<ClientMessage, { type: 'hello' }>['role'];
export type SimulatedGift = Extract<ClientMessage, { type: 'admin.simulateGift' }>['gift'];

/** Name the simulator gives a gift no config lists. */
export const UNKNOWN_GIFT_NAME = 'Unknown gift';

/** A configured gift as the simulator sends it, at its configured price. */
export function simulatedGift({ giftId, name, diamonds }: KnownGift): SimulatedGift {
  return { giftId, giftName: name, diamonds };
}

/** A gift no config lists, worth `diamonds` each, so core tiers it by diamonds. */
export function unknownSimulatedGift(diamonds: number): SimulatedGift {
  return { giftId: UNKNOWN_GIFT_ID, giftName: UNKNOWN_GIFT_NAME, diamonds };
}
