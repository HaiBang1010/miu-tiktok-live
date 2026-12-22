import { setup } from 'xstate';

/** Events the session machine accepts. Timers are delayed transitions driven by the injected clock. */
export type SessionMachineEvent = { type: 'START' } | { type: 'NEXT_ROUND' };

export interface SessionMachineOptions {
  answeringMs: number;
  revealMs: number;
  /** Length of `celebrate`: the round winner's dance. */
  celebrateMs: number;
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
}

/**
 * idle → lobby → answering → reveal → celebrate → intermission → answering …
 * `celebrate` is skipped when the round has no winner.
 * State names must match `SessionState` in @miu/shared.
 */
export function createSessionMachine(options: SessionMachineOptions) {
  return setup({
    types: { events: {} as SessionMachineEvent },
    actions: {
      openRound: () => options.openRound(),
      closeRound: () => options.closeRound(),
      celebrate: () => options.celebrate(),
      finishRound: () => options.finishRound(),
    },
    guards: {
      hasRoundWinner: () => options.hasRoundWinner(),
    },
    delays: {
      answerWindow: () => options.answeringMs,
      reveal: () => options.revealMs,
      celebration: () => options.celebrateMs,
    },
  }).createMachine({
    id: 'session',
    initial: 'idle',
    states: {
      idle: { on: { START: 'lobby' } },
      lobby: { on: { NEXT_ROUND: 'answering' } },
      answering: { entry: 'openRound', after: { answerWindow: 'reveal' } },
      reveal: {
        entry: 'closeRound',
        after: { reveal: [{ guard: 'hasRoundWinner', target: 'celebrate' }, { target: 'intermission' }] },
      },
      celebrate: { entry: 'celebrate', after: { celebration: 'intermission' } },
      intermission: { entry: 'finishRound', on: { NEXT_ROUND: 'answering' } },
    },
  });
}
