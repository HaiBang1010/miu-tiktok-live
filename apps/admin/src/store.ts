import {
  applyStageEvent,
  type AdminWarning,
  type AdminWarningKind,
  type GameSnapshot,
  type StageEvent,
} from '@miu/shared';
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
  /** Open host warnings, one per kind, newest first; kept until dismissed. */
  warnings: AdminWarning[];
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent, seq: number) => void;
  clearLog: () => void;
  dismissWarning: (kind: AdminWarningKind) => void;
}

export const useAdmin = create<AdminState>((set, get) => {
  return {
    socket: 'connecting',
    snapshot: undefined,
    log: [],
    warnings: [],
    setSocket: (socket) => set({ socket }),
    dismissWarning: (kind) => set((s) => ({ warnings: s.warnings.filter((w) => w.kind !== kind) })),
    clearLog: () => set({ log: [] }),
    apply: (event, seq) => {
      if (event.type === 'state.snapshot') {
        set({ snapshot: event.snapshot });
        return;
      }
      if (event.type === 'admin.warning') {
        const { warning } = event;
        set((s) => ({ warnings: [warning, ...s.warnings.filter((w) => w.kind !== warning.kind)] }));
      }
      const { snapshot } = get();
      if (snapshot) set({ snapshot: applyStageEvent(snapshot, event) });
      set((s) => ({ log: [{ seq, at: Date.now(), event }, ...s.log].slice(0, MAX_LOG) }));
    },
  };
});
