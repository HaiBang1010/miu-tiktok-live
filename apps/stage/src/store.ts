import type { SfxCue, StageEvent } from '@miu/shared';
import type { SocketStatus } from '@miu/shared/ws-client';
import { create } from 'zustand';
import { audioConfig } from './audio-config';
import { stageConfig } from './config';
import { items } from './items';
import { createStagePresenter, type PresenterState, type StageView } from './presenter';

const presenter = createStagePresenter(stageConfig, audioConfig, items);

/** How often the overlay redraws for countdowns and toast expiry. */
const TICK_MS = 250;

/** Receives the SFX cues the presenter fires; set by `onCues`. */
let cueListener: (cues: SfxCue[]) => void = () => {};

/** Sends every SFX cue the presenter fires to `listener` (the audio player). */
export function onCues(listener: (cues: SfxCue[]) => void): void {
  cueListener = listener;
}

/** Takes the cues due at `now` out of the presenter state and hands them to the listener. */
function fireCues(state: PresenterState, now: number): PresenterState {
  const taken = presenter.takeCues(state, now);
  if (taken.cues.length > 0) cueListener(taken.cues);
  return taken.state;
}

interface StageState {
  socket: SocketStatus;
  presenter: PresenterState;
  /**
   * What the overlay draws: the presenter's output at the time of the last event
   * or tick (the presenter owns no clock of its own), computed once per change.
   */
  view: StageView;
  /** The time `view` was presented at: the Pixi layers draw at the same time. */
  viewAt: number;
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent) => void;
  tick: () => void;
}

/** Fires the cues due at `now`, then stores the presenter state with the view it presents. */
function presentAt(state: PresenterState, now: number): Pick<StageState, 'presenter' | 'view' | 'viewAt'> {
  const next = fireCues(state, now);
  return { presenter: next, view: presenter.present(next, now), viewAt: now };
}

const startedAt = Date.now();

export const useStage = create<StageState>((set, get) => ({
  socket: 'connecting',
  presenter: presenter.initial,
  view: presenter.present(presenter.initial, startedAt),
  viewAt: startedAt,
  setSocket: (socket) => set({ socket }),
  apply: (event) => {
    const now = Date.now();
    set(presentAt(presenter.receive(get().presenter, event, now), now));
  },
  tick: () => set(presentAt(get().presenter, Date.now())),
}));

/** Starts the overlay's redraw clock. */
export function startClock(): void {
  setInterval(useStage.getState().tick, TICK_MS);
}
