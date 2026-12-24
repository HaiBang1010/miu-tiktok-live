import type { GameSnapshot, SessionState, StageEvent } from './stage-events.js';

/** Session states during which the snapshot carries the current round. */
export const ROUND_STATES: readonly SessionState[] = ['answering', 'reveal', 'celebrate'];

/**
 * Applies one stage event to a client's copy of the snapshot, so stage and
 * admin stay equal to what core would send in a fresh `state.snapshot`.
 */
export function applyStageEvent(snapshot: GameSnapshot, event: StageEvent): GameSnapshot {
  switch (event.type) {
    case 'state.snapshot':
      return event.snapshot;
    case 'teams.updated':
      return { ...snapshot, teams: event.teams };
    case 'viewers.updated':
      return { ...snapshot, viewers: event.count };
    case 'bridge.status':
      return { ...snapshot, bridge: event.bridge };
    case 'session.state':
      return {
        ...snapshot,
        session: event.session,
        round: ROUND_STATES.includes(event.session.state) ? snapshot.round : null,
        sessionResult: event.session.state === 'summary' ? snapshot.sessionResult : null,
      };
    case 'session.result':
      return { ...snapshot, sessionResult: event.result };
    case 'round.opened':
      return { ...snapshot, round: event.round };
    case 'round.tick':
      if (snapshot.round?.roundId !== event.roundId) return snapshot;
      return { ...snapshot, round: { ...snapshot.round, answeredByTeam: event.answeredByTeam } };
    case 'round.closed':
      if (snapshot.round?.roundId !== event.roundId) return snapshot;
      return { ...snapshot, round: { ...snapshot.round, result: event.result } };
    case 'leaderboard':
      return { ...snapshot, leaderboard: event.leaderboard };
    case 'headKeepers.updated':
      return { ...snapshot, headKeepers: event.headKeepers };
    case 'cats.updated':
      return { ...snapshot, cats: event.cats };
    case 'cat.levelup':
      return {
        ...snapshot,
        cats: snapshot.cats.map((cat) => (cat.id === event.catId ? { ...cat, level: event.level } : cat)),
      };
    case 'cat.outfit':
      return {
        ...snapshot,
        cats: snapshot.cats.map((cat) => (cat.id === event.catId ? { ...cat, outfitId: event.outfitId } : cat)),
      };
    case 'cat.play':
      return {
        ...snapshot,
        cats: snapshot.cats.map((cat) =>
          cat.id === event.catId ? { ...cat, outfitId: event.outfitId } : cat,
        ),
        catPlay: { ...snapshot.catPlay, [event.catId]: event.state },
        catItems: { ...snapshot.catItems, [event.catId]: event.itemId },
      };
    case 'roomEvent.started':
      return { ...snapshot, roomEvent: event.roomEvent };
    case 'roomEvent.ended':
      return snapshot.roomEvent?.id === event.id ? { ...snapshot, roomEvent: null } : snapshot;
    case 'admin.warning':
      return {
        ...snapshot,
        warnings: [
          ...snapshot.warnings.filter((w) => w.kind !== event.warning.kind),
          event.warning,
        ],
      };
    case 'admin.warningCleared':
      return { ...snapshot, warnings: snapshot.warnings.filter((w) => w.kind !== event.kind) };
    case 'audio.settings':
      return { ...snapshot, audio: event.audio };
    case 'session.unfinished':
      return { ...snapshot, unfinishedSession: event.unfinished };
    case 'team.reminder':
    case 'player.score':
    case 'viewer.followed':
    case 'gift.received':
      // Transient overlay lines; a reconnecting client does not need them.
      return snapshot;
    default:
      return snapshot;
  }
}
