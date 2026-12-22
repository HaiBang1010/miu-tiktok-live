import {
  CAT_IDS,
  type BridgeMode,
  type BridgeView,
  type CatId,
  type GameSnapshot,
  type LiveEvent,
  type StageEvent,
  type TeamView,
} from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import type { Clock } from '../clock.js';
import type { CatConfig, GameConfig } from '../config.js';
import type { Sanitize } from '../moderation.js';
import { countMembers, joinTeam, parseTeamCommand, type Membership } from './teams.js';

export interface GameEngineDeps {
  game: GameConfig;
  cats: CatConfig[];
  bridgeMode: BridgeMode;
  sanitize: Sanitize;
  emit: (event: StageEvent) => void;
  /** Time and timers for the round phases; `systemClock` in production. */
  clock: Clock;
}

/**
 * Single source of truth for the game. Receives normalized live events,
 * updates state and emits stage events. Week 1 scope: teams, viewers,
 * bridge status, follow toasts and a debug feed. Rounds and scoring come next.
 */
export class GameEngine {
  private readonly memberships = new Map<string, Membership>();
  private viewers = 0;
  private bridge: BridgeView;

  constructor(private readonly deps: GameEngineDeps) {
    this.bridge = { mode: deps.bridgeMode, status: 'disconnected' };
  }

  handle(raw: LiveEvent): void {
    const event = this.sanitizeEvent(raw);
    this.deps.emit({ type: 'debug.event', event });

    switch (event.type) {
      case 'chat': {
        const catId = parseTeamCommand(event.text);
        if (catId) this.join(event.userId, event.nickname, catId);
        break;
      }
      case 'follow':
        this.deps.emit({ type: 'toast', kind: 'follow', text: vi.toast.follow(event.nickname) });
        break;
      case 'viewers':
        this.viewers = event.count;
        this.deps.emit({ type: 'viewers.updated', count: event.count });
        break;
      case 'connection':
        this.bridge = { ...this.bridge, status: event.status, detail: event.detail };
        this.deps.emit({ type: 'bridge.status', bridge: this.bridge });
        break;
      case 'gift':
      case 'like':
      case 'roomJoin':
        // Handled in later milestones (gifts → items, likes → petting).
        break;
    }
  }

  snapshot(): GameSnapshot {
    return {
      cats: this.deps.cats.map(({ id, name, color }) => ({ id, name, color })),
      teams: this.teams(),
      viewers: this.viewers,
      bridge: this.bridge,
    };
  }

  private join(userId: string, nickname: string, catId: CatId): void {
    const result = joinTeam(
      this.memberships.get(userId),
      catId,
      this.deps.game.teams.maxSwitchesPerSession,
    );
    if (result.kind !== 'joined' && result.kind !== 'switched') return;

    this.memberships.set(userId, result.membership);
    const switched = result.kind === 'switched';
    this.deps.emit({ type: 'team.joined', userId, nickname, catId, switched });
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
  }

  private teams(): TeamView[] {
    const counts = countMembers(this.memberships.values());
    return CAT_IDS.map((catId) => ({ catId, members: counts[catId] }));
  }

  private sanitizeEvent(event: LiveEvent): LiveEvent {
    const { sanitize } = this.deps;
    switch (event.type) {
      case 'chat':
        return { ...event, nickname: sanitize(event.nickname), text: sanitize(event.text) };
      case 'gift':
      case 'follow':
      case 'roomJoin':
        return { ...event, nickname: sanitize(event.nickname) };
      default:
        return event;
    }
  }
}
