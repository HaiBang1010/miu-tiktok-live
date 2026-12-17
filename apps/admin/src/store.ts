import type { GameSnapshot, StageEvent } from '@miu/shared';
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
  const patch = (fn: (snapshot: GameSnapshot) => GameSnapshot) => {
    const { snapshot } = get();
    if (snapshot) set({ snapshot: fn(snapshot) });
  };

  return {
    socket: 'connecting',
    snapshot: undefined,
    log: [],
    setSocket: (socket) => set({ socket }),
    clearLog: () => set({ log: [] }),
    apply: (event, seq) => {
      switch (event.type) {
        case 'state.snapshot':
          set({ snapshot: event.snapshot });
          return;
        case 'teams.updated':
          patch((s) => ({ ...s, teams: event.teams }));
          break;
        case 'viewers.updated':
          patch((s) => ({ ...s, viewers: event.count }));
          break;
        case 'bridge.status':
          patch((s) => ({ ...s, bridge: event.bridge }));
          break;
        default:
          break;
      }
      set((s) => ({ log: [{ seq, at: Date.now(), event }, ...s.log].slice(0, MAX_LOG) }));
    },
  };
});
