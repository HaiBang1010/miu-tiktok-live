import { assign, setup, type SnapshotFrom } from 'xstate';
import type { SessionState } from '@miu/shared';

/** Events the session machine accepts. Timers are delayed transitions driven by the injected clock. */
export type SessionMachineEvent =
  | { type: 'START' }
  | { type: 'NEXT_ROUND' }
  | { type: 'SET_AUTO_ADVANCE'; enabled: boolean }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'END' }
  /**
   * After a restart: carry on with a session left unfinished, already restored
   * from its last checkpoint, in the lobby (no round stored yet) or in
   * intermission, or end it at once (`summary`).
   */
  | { type: 'RECOVER'; into: 'lobby' | 'intermission' | 'summary' };

export interface SessionMachineOptions {
  answeringMs: number;
  revealMs: number;
  /** Length of `celebrate`: the round winner's dance. */
  celebrateMs: number;
  /** Length of one intermission; may differ each time. */
  intermissionMs: () => number;
  /** How long `summary` shows the session result before returning to `idle`. */
  summaryMs: number;
  /** Auto-advance when the machine starts. */
  autoAdvance: boolean;
  /** Current time, used to work out how much of a phase is left when it is paused. */
  now: () => number;
  /** Entry of `answering`: pick a question and open the answer window. */
  openRound: () => void;
  /** Entry of `reveal`: lock answers and reveal the correct answer. */
  closeRound: () => void;
  /** Whether the closed round has a round winner; `celebrate` is skipped otherwise. */
  hasRoundWinner: () => boolean;
  /** Entry of `celebrate`: the round winner's cat dances. */
  celebrate: () => void;
  /** Entry of `intermission`: the round is over. */
  finishRound: () => void;
  /** Resume: the paused phase continues with `remainingMs` left. */
  resumed: (remainingMs: number) => void;
  /** Entry of `summary`: discard any unfinished round and publish the session result. */
  endSession: () => void;
  /** Exit of `summary`: forget the finished session's teams and scores. */
  resetSession: () => void;
}

interface SessionContext {
  autoAdvance: boolean;
  /** Time left in the current phase, as of `runningSince` (or of the pause). */
  remainingMs: number;
  /** When the current phase last started or resumed running. */
  runningSince: number;
}

/**
 * idle → lobby → answering → reveal → celebrate → intermission → answering …
 *
 * `celebrate` is skipped when the round has no winner. Intermission moves on
 * by itself after its time when auto-advance is on; Next round always works.
 * Every phase from `lobby` to `intermission` can be paused (its `paused`
 * substate keeps the phase and the time left in it) and ended, which goes to
 * `summary` and then back to `idle`. After a restart, `RECOVER` takes `idle`
 * straight back into a session left unfinished. Top-level state names must match
 * `SessionState` in @miu/shared.
 */
export function createSessionMachine(options: SessionMachineOptions) {
  const machineSetup = setup({
    types: { context: {} as SessionContext, events: {} as SessionMachineEvent },
    actions: {
      openRound: () => options.openRound(),
      closeRound: () => options.closeRound(),
      celebrate: () => options.celebrate(),
      finishRound: () => options.finishRound(),
      endSession: () => options.endSession(),
      resetSession: () => options.resetSession(),
      resumed: ({ context }) => options.resumed(context.remainingMs),
      markRunning: assign({ runningSince: () => options.now() }),
      saveRemaining: assign({
        remainingMs: ({ context }) =>
          Math.max(0, context.remainingMs - (options.now() - context.runningSince)),
      }),
      setAutoAdvance: assign({
        autoAdvance: ({ context, event }) =>
          event.type === 'SET_AUTO_ADVANCE' ? event.enabled : context.autoAdvance,
      }),
      startAnswering: assign({ remainingMs: () => options.answeringMs }),
      startReveal: assign({ remainingMs: () => options.revealMs }),
      startCelebrate: assign({ remainingMs: () => options.celebrateMs }),
      startIntermission: assign({ remainingMs: () => options.intermissionMs() }),
    },
    guards: {
      hasRoundWinner: () => options.hasRoundWinner(),
      autoAdvance: ({ context }) => context.autoAdvance,
      recoverInto: ({ event }, into: 'intermission' | 'summary') =>
        event.type === 'RECOVER' && event.into === into,
    },
    delays: {
      remaining: ({ context }) => context.remainingMs,
      summary: () => options.summaryMs,
    },
  });

  /** `running` counts the phase's time down; `paused` freezes it. */
  const pause = { PAUSE: { target: 'paused', actions: 'saveRemaining' } } as const;
  const paused = {
    tags: ['paused'],
    on: { RESUME: { target: 'running', actions: 'resumed' } },
  } as const;
  const toSummary = { END: '#session.summary' } as const;

  return machineSetup.createMachine({
    id: 'session',
    initial: 'idle',
    context: { autoAdvance: options.autoAdvance, remainingMs: 0, runningSince: 0 },
    on: { SET_AUTO_ADVANCE: { actions: 'setAutoAdvance' } },
    states: {
      idle: {
        on: {
          START: 'lobby',
          RECOVER: [
            { guard: { type: 'recoverInto', params: 'summary' }, target: 'summary' },
            { guard: { type: 'recoverInto', params: 'intermission' }, target: 'intermission' },
            { target: 'lobby' },
          ],
        },
      },
      lobby: {
        initial: 'running',
        on: toSummary,
        states: {
          running: { entry: 'markRunning', on: { ...pause, NEXT_ROUND: '#session.answering' } },
          paused,
        },
      },
      answering: {
        entry: ['startAnswering', 'openRound'],
        initial: 'running',
        on: toSummary,
        states: {
          running: { entry: 'markRunning', on: pause, after: { remaining: '#session.reveal' } },
          paused,
        },
      },
      reveal: {
        entry: ['startReveal', 'closeRound'],
        initial: 'running',
        on: toSummary,
        states: {
          running: {
            entry: 'markRunning',
            on: pause,
            after: {
              remaining: [
                { guard: 'hasRoundWinner', target: '#session.celebrate' },
                { target: '#session.intermission' },
              ],
            },
          },
          paused,
        },
      },
      celebrate: {
        entry: ['startCelebrate', 'celebrate'],
        initial: 'running',
        on: toSummary,
        states: {
          running: { entry: 'markRunning', on: pause, after: { remaining: '#session.intermission' } },
          paused,
        },
      },
      intermission: {
        entry: ['startIntermission', 'finishRound'],
        initial: 'running',
        on: toSummary,
        states: {
          running: {
            entry: 'markRunning',
            on: {
              ...pause,
              NEXT_ROUND: '#session.answering',
              // Restart the countdown so turning auto-advance on gives a full intermission.
              SET_AUTO_ADVANCE: {
                target: 'running',
                reenter: true,
                actions: ['setAutoAdvance', 'startIntermission'],
              },
            },
            after: { remaining: { guard: 'autoAdvance', target: '#session.answering' } },
          },
          paused,
        },
      },
      summary: {
        entry: 'endSession',
        exit: 'resetSession',
        after: { summary: 'idle' },
      },
    },
  });
}

export type SessionMachineSnapshot = SnapshotFrom<ReturnType<typeof createSessionMachine>>;

/** The phase and flags of a machine snapshot, as clients see them. */
export function describeSession(snapshot: SessionMachineSnapshot): {
  state: SessionState;
  paused: boolean;
  autoAdvance: boolean;
} {
  const { value } = snapshot;
  const state = (typeof value === 'string' ? value : Object.keys(value)[0]) as SessionState;
  return { state, paused: snapshot.hasTag('paused'), autoAdvance: snapshot.context.autoAdvance };
}

/** Whether the answer window is open and running (not paused). */
export function isAcceptingAnswers(snapshot: SessionMachineSnapshot): boolean {
  return snapshot.matches({ answering: 'running' });
}
