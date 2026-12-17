import type { ClientMessage, ClientRole } from './client-messages.js';
import type { StageEnvelope, StageEvent } from './stage-events.js';

export type SocketStatus = 'connecting' | 'open' | 'closed';

export interface CoreSocketOptions {
  url: string;
  role: ClientRole;
  onEvent: (event: StageEvent, seq: number) => void;
  onStatus?: (status: SocketStatus) => void;
}

export interface CoreSocket {
  send: (message: ClientMessage) => void;
  close: () => void;
}

const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 5000;

/**
 * Browser WebSocket client for stage and admin. Reconnects with backoff and
 * requests a fresh snapshot whenever it detects a gap in `seq`.
 */
export function connectCore(options: CoreSocketOptions): CoreSocket {
  let socket: WebSocket | undefined;
  let lastSeq: number | undefined;
  let retryMs = RECONNECT_MIN_MS;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let closedByUser = false;

  const send = (message: ClientMessage) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const open = () => {
    options.onStatus?.('connecting');
    socket = new WebSocket(options.url);

    socket.addEventListener('open', () => {
      retryMs = RECONNECT_MIN_MS;
      lastSeq = undefined;
      options.onStatus?.('open');
      send({ type: 'hello', role: options.role });
    });

    socket.addEventListener('message', (message) => {
      let envelope: StageEnvelope;
      try {
        envelope = JSON.parse(String(message.data)) as StageEnvelope;
      } catch {
        return;
      }
      const { seq, event } = envelope;

      if (event.type === 'state.snapshot') {
        lastSeq = seq;
        options.onEvent(event, seq);
        return;
      }
      // Ignore events until the first snapshot arrives; it already includes them.
      if (lastSeq === undefined || seq <= lastSeq) return;
      if (seq !== lastSeq + 1) {
        lastSeq = undefined;
        send({ type: 'snapshot.request' });
        return;
      }
      lastSeq = seq;
      options.onEvent(event, seq);
    });

    socket.addEventListener('close', () => {
      options.onStatus?.('closed');
      if (closedByUser) return;
      retryTimer = setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, RECONNECT_MAX_MS);
    });
  };

  open();

  return {
    send,
    close: () => {
      closedByUser = true;
      clearTimeout(retryTimer);
      socket?.close();
    },
  };
}

/** WebSocket URL on the same host as the page (works behind the Vite proxy and at /stage). */
export function defaultCoreUrl(path = '/ws'): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${path}`;
}
