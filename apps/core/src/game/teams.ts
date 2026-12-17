import { CAT_IDS, type CatId } from '@miu/shared';

export interface Membership {
  catId: CatId;
  /** How many times the player changed team in this session. */
  switches: number;
}

export type JoinResult =
  | { kind: 'joined'; membership: Membership }
  | { kind: 'switched'; membership: Membership }
  | { kind: 'unchanged' }
  | { kind: 'rejected'; reason: 'switch-limit' };

/** A chat message that is exactly `1`–`4` (surrounding spaces allowed) is a team command. */
export function parseTeamCommand(text: string): CatId | null {
  const trimmed = text.trim();
  return /^[1-4]$/.test(trimmed) ? (Number(trimmed) as CatId) : null;
}

export function joinTeam(
  current: Membership | undefined,
  catId: CatId,
  maxSwitches: number,
): JoinResult {
  if (!current) return { kind: 'joined', membership: { catId, switches: 0 } };
  if (current.catId === catId) return { kind: 'unchanged' };
  if (current.switches >= maxSwitches) return { kind: 'rejected', reason: 'switch-limit' };
  return { kind: 'switched', membership: { catId, switches: current.switches + 1 } };
}

export function countMembers(memberships: Iterable<Membership>): Record<CatId, number> {
  const counts: Record<CatId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const m of memberships) counts[m.catId] += 1;
  return counts;
}

/** Team with the fewest members; ties go to the lowest cat id. Used for auto-assignment. */
export function smallestTeam(counts: Record<CatId, number>): CatId {
  return CAT_IDS.reduce((best, id) => (counts[id] < counts[best] ? id : best));
}
