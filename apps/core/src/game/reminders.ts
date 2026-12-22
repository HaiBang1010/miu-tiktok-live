/** Most nicknames a reminder line names; the rest are counted. */
export const REMINDER_MAX_NAMES = 3;

export interface Reminder {
  nicknames: string[];
  others: number;
}

/**
 * Collects viewers without a team who tried to answer, so the overlay can
 * remind them to comment 1–4: one grouped line per round, and each player
 * at most once per session.
 */
export class TeamReminders {
  private readonly reminded = new Set<string>();
  private pending = new Map<string, string>();

  /** Queues a reminder for this round, unless the player was already reminded this session. */
  queue(userId: string, nickname: string): void {
    if (this.reminded.has(userId)) return;
    this.pending.set(userId, nickname);
  }

  /**
   * Builds this round's reminder line and marks everyone on it as reminded.
   * Players who joined a team since queuing are dropped. Null when nobody is left.
   */
  flush(hasTeam: (userId: string) => boolean): Reminder | null {
    const players = [...this.pending].filter(([userId]) => !hasTeam(userId));
    this.pending = new Map();
    if (players.length === 0) return null;

    for (const [userId] of players) this.reminded.add(userId);
    const nicknames = players.slice(0, REMINDER_MAX_NAMES).map(([, nickname]) => nickname);
    return { nicknames, others: players.length - nicknames.length };
  }
}
