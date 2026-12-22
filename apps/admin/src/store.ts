import { applyStageEvent, type GameSnapshot, type StageEvent } from '@miu/shared';
import type { SocketStatus } from '@miu/shared/ws-client';
import { create } from 'zustand';

const MAX_LOG = 200;

export interface LogEntry {
  seq: number;
  at: number;
  event: StageEvent;
}

interface AdminState {
  socket: SocketStatus;
  snapshot: GameSnapshot | undefined;
  log: LogEntry[];
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent, seq: number) => void;
  clearLog: () => void;
}

export const useAdmin = create<AdminState>((set, get) => {
  return {
    socket: 'connecting',
    snapshot: undefined,
    log: [],
    setSocket: (socket) => set({ socket }),
    clearLog: () => set({ log: [] }),
    apply: (event, seq) => {
      if (event.type === 'state.snapshot') {
        set({ snapshot: event.snapshot });
        return;
      }
      const { snapshot } = get();
      if (snapshot) set({ snapshot: applyStageEvent(snapshot, event) });
      set((s) => ({ log: [{ seq, at: Date.now(), event }, ...s.log].slice(0, MAX_LOG) }));
    },
  };
});
