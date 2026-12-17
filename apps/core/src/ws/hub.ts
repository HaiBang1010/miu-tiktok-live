import type { ClientRole, GameSnapshot, StageEnvelope, StageEvent } from '@miu/shared';
import type { WebSocket } from 'ws';

/**
 * Fans stage events out to every connected client. Each broadcast gets the next
 * `seq`; a snapshot carries the current `seq` so clients can detect gaps.
 */
export class StageHub {
  private seq = 0;
  private readonly clients = new Map<WebSocket, ClientRole | undefined>();

  constructor(private readonly getSnapshot: () => GameSnapshot) {}

  add(socket: WebSocket): void {
    this.clients.set(socket, undefined);
    socket.on('close', () => this.clients.delete(socket));
  }

  setRole(socket: WebSocket, role: ClientRole): void {
    if (this.clients.has(socket)) this.clients.set(socket, role);
  }

  roleOf(socket: WebSocket): ClientRole | undefined {
    return this.clients.get(socket);
  }

  get size(): number {
    return this.clients.size;
  }

  broadcast(event: StageEvent): void {
    this.seq += 1;
    const data = JSON.stringify({ seq: this.seq, event } satisfies StageEnvelope);
    for (const socket of this.clients.keys()) {
      if (socket.readyState === socket.OPEN) socket.send(data);
    }
  }

  sendSnapshot(socket: WebSocket): void {
    const envelope: StageEnvelope = {
      seq: this.seq,
      event: { type: 'state.snapshot', snapshot: this.getSnapshot() },
    };
    socket.send(JSON.stringify(envelope));
  }
}
