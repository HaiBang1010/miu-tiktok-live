import type { StageEvent } from '@miu/shared';
import type { SocketStatus } from '@miu/shared/ws-client';
import { create } from 'zustand';
import { stageConfig } from './config';
import { createStagePresenter, type PresenterState } from './presenter';

export const presenter = createStagePresenter(stageConfig.toasts, stageConfig.content);

/** How often the overlay redraws for countdowns and toast expiry. */
const TICK_MS = 250;

interface StageState {
  socket: SocketStatus;
  presenter: PresenterState;
  /** The time the overlay is drawn at; the presenter owns no clock of its own. */
  now: number;
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent) => void;
  tick: () => void;
}

export const useStage = create<StageState>((set) => ({
  socket: 'connecting',
  presenter: presenter.initial,
  now: Date.now(),
  setSocket: (socket) => set({ socket }),
  apply: (event) => {
    const now = Date.now();
    set((s) => ({ presenter: presenter.receive(s.presenter, event, now), now }));
  },
  tick: () => set({ now: Date.now() }),
}));

/** Starts the overlay's redraw clock. */
export function startClock(): void {
  setInterval(useStage.getState().tick, TICK_MS);
}
