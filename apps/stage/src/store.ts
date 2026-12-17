import type { GameSnapshot, LiveEvent, StageEvent, ToastKind } from '@miu/shared';
import type { SocketStatus } from '@miu/shared/ws-client';
import { vi } from '@miu/shared/i18n/vi';
import { create } from 'zustand';

const TOAST_MS = 4000;
const MAX_TOASTS = 4;
const MAX_DEBUG = 30;

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

interface StageState {
  socket: SocketStatus;
  snapshot: GameSnapshot | undefined;
  toasts: Toast[];
  debug: LiveEvent[];
  setSocket: (status: SocketStatus) => void;
  apply: (event: StageEvent) => void;
}

let nextToastId = 1;

export const useStage = create<StageState>((set, get) => {
  const pushToast = (kind: ToastKind, text: string) => {
    const toast = { id: nextToastId++, kind, text };
    set((s) => ({ toasts: [...s.toasts, toast].slice(-MAX_TOASTS) }));
    setTimeout(
      () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== toast.id) })),
      TOAST_MS,
    );
  };

  const patch = (fn: (snapshot: GameSnapshot) => GameSnapshot) => {
    const { snapshot } = get();
    if (snapshot) set({ snapshot: fn(snapshot) });
  };

  return {
    socket: 'connecting',
    snapshot: undefined,
    toasts: [],
    debug: [],
    setSocket: (socket) => set({ socket }),
    apply: (event) => {
      switch (event.type) {
        case 'state.snapshot':
          set({ snapshot: event.snapshot });
          break;
        case 'teams.updated':
          patch((s) => ({ ...s, teams: event.teams }));
          break;
        case 'viewers.updated':
          patch((s) => ({ ...s, viewers: event.count }));
          break;
        case 'bridge.status':
          patch((s) => ({ ...s, bridge: event.bridge }));
          break;
        case 'team.joined': {
          const cat = get().snapshot?.cats.find((c) => c.id === event.catId);
          const name = cat?.name ?? String(event.catId);
          const text = event.switched
            ? vi.toast.switched(event.nickname, name)
            : vi.toast.joined(event.nickname, name);
          pushToast('info', text);
          break;
        }
        case 'toast':
          pushToast(event.kind, event.text);
          break;
        case 'debug.event':
          set((s) => ({ debug: [event.event, ...s.debug].slice(0, MAX_DEBUG) }));
          break;
      }
    },
  };
});
