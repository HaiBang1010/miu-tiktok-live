import { applyStageEvent, type GameSnapshot, type LiveEvent, type StageEvent, type ToastKind } from '@miu/shared';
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


  return {
    socket: 'connecting',
    snapshot: undefined,
    toasts: [],
    debug: [],
    setSocket: (socket) => set({ socket }),
    apply: (event) => {
      const { snapshot } = get();
      if (event.type === 'state.snapshot') set({ snapshot: event.snapshot });
      else if (snapshot) set({ snapshot: applyStageEvent(snapshot, event) });

      switch (event.type) {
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
        case 'cat.levelup': {
          const cat = get().snapshot?.cats.find((c) => c.id === event.catId);
          pushToast('info', vi.toast.levelUp(cat?.name ?? String(event.catId), event.level));
          break;
        }
        case 'team.reminder':
          pushToast('info', vi.teamReminder(event.nicknames, event.others));
          break;
        case 'player.score': {
          const cat = get().snapshot?.cats.find((c) => c.id === event.catId);
          const name = cat?.name ?? String(event.catId);
          pushToast('info', vi.scoreCard(event.nickname, name, event.points, event.rank));
          break;
        }
        case 'debug.event':
          set((s) => ({ debug: [event.event, ...s.debug].slice(0, MAX_DEBUG) }));
          break;
      }
    },
  };
});
