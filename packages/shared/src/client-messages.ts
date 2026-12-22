import { z } from 'zod';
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
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ClientRole = Extract<ClientMessage, { type: 'hello' }>['role'];
