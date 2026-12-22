import {
  CAT_IDS,
  type BridgeMode,
  type BridgeView,
  type CatId,
  type GameSnapshot,
  type ChoiceLetter,
  type HostCommand,
  type LiveEvent,
  type RoundResultView,
  type RoundView,
  type SessionState,
  type SessionView,
  type StageEvent,
  type TeamView,
} from '@miu/shared';
import { createActor, type Actor } from 'xstate';
import { vi } from '@miu/shared/i18n/vi';
import type { Clock } from '../clock.js';
import type { CatConfig, GameConfig } from '../config.js';
import type { Sanitize } from '../moderation.js';
import type { Question, QuestionSource } from '../questions/index.js';
import type { GameStore } from '../store/index.js';
import { parseChoiceAnswer } from './answers.js';
import { createSessionMachine, type SessionMachineEvent } from './session-machine.js';
import { countMembers, joinTeam, parseTeamCommand, type Membership } from './teams.js';

export interface GameEngineDeps {
  game: GameConfig;
  cats: CatConfig[];
  bridgeMode: BridgeMode;
  sanitize: Sanitize;
  emit: (event: StageEvent) => void;
  /** Time and timers for the round phases; `systemClock` in production. */
  clock: Clock;
  /** Supplies the question for each new round. */
  questions: QuestionSource;
  /** Persistence for sessions and rounds. */
  store: GameStore;
}

interface Answer {
  userId: string;
  nickname: string;
  /** Team at the moment of answering; later switches don't move the points. */
  catId: CatId;
  letter: ChoiceLetter;
  points: number;
}

interface OpenRound {
  id: string;
  number: number;
  question: Question;
  endsAt: number;
  /** First answer per player, in the order core received them. */
  answers: Map<string, Answer>;
  revealed: boolean;
}

export type HostCommandResult = { ok: true } | { ok: false; error: string };

const HOST_COMMAND_EVENTS: Record<HostCommand['type'], SessionMachineEvent> = {
  startSession: { type: 'START' },
  nextRound: { type: 'NEXT_ROUND' },
};

/**
 * Single source of truth for the game. Receives normalized live events and
 * host commands, owns the session machine, and emits stage events.
 */
export class GameEngine {
  private readonly memberships = new Map<string, Membership>();
  private viewers = 0;
  private bridge: BridgeView;
  private readonly session: Actor<ReturnType<typeof createSessionMachine>>;
  private sessionState: SessionState = 'idle';
  private roundNumber = 0;
  /** Database id of the running session; null before Start. */
  private sessionId: number | null = null;
  private round: OpenRound | null = null;

  constructor(private readonly deps: GameEngineDeps) {
    this.bridge = { mode: deps.bridgeMode, status: 'disconnected' };
    const machine = createSessionMachine({
      answeringMs: deps.game.round.answeringSeconds * 1000,
      revealMs: deps.game.round.revealSeconds * 1000,
      openRound: () => this.openRound(),
      closeRound: () => this.closeRound(),
      finishRound: () => this.finishRound(),
    });
    this.session = createActor(machine, { clock: deps.clock });
    this.session.subscribe((snapshot) => {
      const state = snapshot.value as SessionState;
      if (state === this.sessionState) return;
      this.sessionState = state;
      this.deps.emit({ type: 'session.state', session: this.sessionView() });
    });
    this.session.start();
  }

  /** Applies a host command from the admin panel. */
  command(command: HostCommand): HostCommandResult {
    const event = HOST_COMMAND_EVENTS[command.type];
    if (!this.session.getSnapshot().can(event)) {
      return { ok: false, error: `${command.type} is not allowed in state ${this.sessionState}` };
    }
    this.session.send(event);
    if (command.type === 'startSession') {
      this.sessionId = this.deps.store.startSession(this.deps.clock.now());
    }
    return { ok: true };
  }

  handle(raw: LiveEvent): void {
    const event = this.sanitizeEvent(raw);
    this.deps.emit({ type: 'debug.event', event });

    switch (event.type) {
      case 'chat': {
        const catId = parseTeamCommand(event.text);
        if (catId) {
          this.join(event.userId, event.nickname, catId);
          break;
        }
        // Parse the raw text: masking must never change what counts as an answer.
        if (raw.type === 'chat') this.answer(event.userId, event.nickname, raw.text);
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
      session: this.sessionView(),
      round: this.round ? this.roundView(this.round) : null,
    };
  }

  private sessionView(): SessionView {
    return { state: this.sessionState, roundNumber: this.roundNumber };
  }

  private openRound(): void {
    if (this.sessionId === null) throw new Error('a round opened outside a session');
    const now = this.deps.clock.now();
    const pick = this.deps.questions.next();
    if (pick.reused) {
      const days = this.deps.game.questions.repeatWindowDays;
      this.deps.emit({
        type: 'admin.warning',
        warning: { kind: 'questionBankExhausted', text: vi.adminWarning.questionBankExhausted(days) },
      });
    }
    this.roundNumber += 1;
    this.deps.store.recordRound({
      sessionId: this.sessionId,
      number: this.roundNumber,
      questionId: pick.question.id,
      openedAt: now,
    });
    this.round = {
      id: `round-${this.roundNumber}`,
      number: this.roundNumber,
      question: pick.question,
      endsAt: now + this.deps.game.round.answeringSeconds * 1000,
      answers: new Map(),
      revealed: false,
    };
    this.deps.emit({ type: 'round.opened', round: this.roundView(this.round) });
  }

  /** Records a team member's first answer while the answer window is open. */
  private answer(userId: string, nickname: string, text: string): void {
    const round = this.round;
    if (this.session.getSnapshot().value !== 'answering' || !round || round.revealed) return;
    // Fill-in guesses are judged once fill-in rounds are playable.
    if (round.question.kind !== 'multipleChoice') return;
    const letter = parseChoiceAnswer(text);
    if (!letter) return;
    const membership = this.memberships.get(userId);
    if (!membership) return;
    if (round.answers.has(userId)) return;

    const correct = letter === round.question.answer;
    round.answers.set(userId, {
      userId,
      nickname,
      catId: membership.catId,
      letter,
      points: correct ? this.deps.game.scoring.correctPoints : 0,
    });
    this.deps.emit({
      type: 'round.tick',
      roundId: round.id,
      answeredByTeam: this.answeredByTeam(round),
    });
  }

  private closeRound(): void {
    const round = this.round;
    if (!round) return;
    round.revealed = true;
    this.deps.emit({ type: 'round.closed', roundId: round.id, result: this.roundResult(round) });
  }

  private finishRound(): void {
    this.round = null;
  }

  private roundResult(round: OpenRound): RoundResultView {
    const { answer } = round.question;
    return {
      answer,
      correctPlayers: [...round.answers.values()]
        .filter((a) => a.letter === answer)
        .map(({ userId, nickname, catId, points }) => ({ userId, nickname, catId, points })),
    };
  }

  private roundView(round: OpenRound): RoundView {
    const { question } = round;
    return {
      roundId: round.id,
      number: round.number,
      prompt: question.prompt,
      choices: question.kind === 'multipleChoice' ? [...question.choices] : null,
      endsAt: round.endsAt,
      answeredByTeam: this.answeredByTeam(round),
      result: round.revealed ? this.roundResult(round) : null,
    };
  }

  private answeredByTeam(round: OpenRound): Record<CatId, number> {
    const counts: Record<CatId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const answer of round.answers.values()) counts[answer.catId] += 1;
    return counts;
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
