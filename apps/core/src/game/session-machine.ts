import { setup } from 'xstate';

/** Events the session machine accepts. Timers are delayed transitions driven by the injected clock. */
export type SessionMachineEvent = { type: 'START' } | { type: 'NEXT_ROUND' };

export interface SessionMachineOptions {
  answeringMs: number;
  revealMs: number;
  /** Entry of `answering`: pick a question and open the answer window. */
  openRound: () => void;
  /** Entry of `reveal`: lock answers and reveal the correct answer. */
  closeRound: () => void;
  /** Entry of `intermission`: the round is over. */
  finishRound: () => void;
}

/**
 * idle → lobby → answering → reveal → celebrate → intermission → answering …
 * `celebrate` passes straight through until round winners exist.
 * State names must match `SessionState` in @miu/shared.
 */
export function createSessionMachine(options: SessionMachineOptions) {
  return setup({
    types: { events: {} as SessionMachineEvent },
    actions: {
      openRound: () => options.openRound(),
      closeRound: () => options.closeRound(),
      finishRound: () => options.finishRound(),
    },
    delays: {
      answerWindow: () => options.answeringMs,
      reveal: () => options.revealMs,
    },
  }).createMachine({
    id: 'session',
    initial: 'idle',
    states: {
      idle: { on: { START: 'lobby' } },
      lobby: { on: { NEXT_ROUND: 'answering' } },
      answering: { entry: 'openRound', after: { answerWindow: 'reveal' } },
      reveal: { entry: 'closeRound', after: { reveal: 'celebrate' } },
      celebrate: { always: 'intermission' },
      intermission: { entry: 'finishRound', on: { NEXT_ROUND: 'answering' } },
    },
  });
}
