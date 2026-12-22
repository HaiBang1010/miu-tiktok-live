import type { SfxCue, StageEvent } from '@miu/shared';
import type { SocketStatus } from '@miu/shared/ws-client';
import { create } from 'zustand';
import { audioConfig } from './audio-config';
import { stageConfig } from './config';
import { createStagePresenter, type PresenterState } from './presenter';

export const presenter = createStagePresenter(
  stageConfig.toasts,
  audioConfig,
  stageConfig.catClips,
  stageConfig.content,
);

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
  /** The time the overlay is drawn at; the presenter owns no clock of its own. */
  now: number;
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent) => void;
  tick: () => void;
}

export const useStage = create<StageState>((set, get) => ({
  socket: 'connecting',
  presenter: presenter.initial,
  now: Date.now(),
  setSocket: (socket) => set({ socket }),
  apply: (event) => {
    const now = Date.now();
    set({ presenter: fireCues(presenter.receive(get().presenter, event, now), now), now });
  },
  tick: () => {
    const now = Date.now();
    set({ presenter: fireCues(get().presenter, now), now });
  },
}));

/** Starts the overlay's redraw clock. */
export function startClock(): void {
  setInterval(useStage.getState().tick, TICK_MS);
}
