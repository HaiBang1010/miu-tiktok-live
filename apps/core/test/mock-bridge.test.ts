import { clientMessageSchema, type LiveEvent } from '@miu/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockBridge } from '../src/bridge/mock.js';

describe('MockBridge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports connected on start and disconnected on stop', async () => {
    const events: LiveEvent[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => events.push(e));
    await bridge.stop();
    expect(events.map((e) => e.type === 'connection' && e.status)).toEqual([
      'connected',
      'disconnected',
    ]);
  });

  it('simulates a stream end sent from the admin simulate panel', async () => {
    const events: LiveEvent[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => events.push(e));

    const message = clientMessageSchema.parse({
      type: 'admin.simulate',
      event: { type: 'streamEnd', ts: 5 },
    });
    if (message.type === 'admin.simulate') bridge.inject(message.event);

    expect(events.at(-1)).toEqual({ type: 'streamEnd', ts: 5 });
  });

  it('simulates viewers that each join the room, then comment a team number', async () => {
    vi.useFakeTimers();
    const events: LiveEvent[] = [];
    const bridge = new MockBridge(() => 0.6); // team 3, delay 1800 ms
    await bridge.start((e) => events.push(e));

    bridge.simulateViewers(3);
    expect(events.filter((e) => e.type === 'roomJoin')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'chat')).toHaveLength(0);

    vi.advanceTimersByTime(3000);
    const chats = events.filter((e) => e.type === 'chat');
    expect(chats).toHaveLength(3);
    expect(chats.every((e) => e.text === '3')).toBe(true);
    expect(new Set(chats.map((e) => e.userId)).size).toBe(3);
  });
});
