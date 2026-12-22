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

  /** A seeded random source, so the simulation picks viewers and delays the same way every run. */
  function seeded(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
      return state / 2 ** 31;
    };
  }

  async function bridgeWithViewers(count: number) {
    vi.useFakeTimers();
    const events: LiveEvent[] = [];
    const bridge = new MockBridge(seeded(7));
    await bridge.start((e) => events.push(e));
    bridge.simulateViewers(count);
    vi.advanceTimersByTime(3000);
    events.length = 0;
    return { bridge, events };
  }

  const answersOf = (events: LiveEvent[]) =>
    events.flatMap((e) => (e.type === 'chat' ? [{ userId: e.userId, text: e.text }] : []));

  it('makes every simulated viewer answer a multiple-choice question once, some right, some wrong', async () => {
    const { bridge, events } = await bridgeWithViewers(5);

    bridge.simulateAnswers({ kind: 'multipleChoice', answer: 'B' }, 10_000);
    expect(answersOf(events)).toHaveLength(0);
    vi.advanceTimersByTime(10_000);

    const answers = answersOf(events);
    expect(new Set(answers.map((a) => a.userId)).size).toBe(5);
    expect(answers.every((a) => ['A', 'B', 'C', 'D'].includes(a.text))).toBe(true);
    // 60% of the viewers answer right.
    expect(answers.filter((a) => a.text === 'B')).toHaveLength(3);
  });

  it('makes simulated viewers guess a fill-in question, some right, some wrong', async () => {
    const { bridge, events } = await bridgeWithViewers(5);

    bridge.simulateAnswers({ kind: 'fillIn', answer: 'Con mèo' }, 10_000);
    vi.advanceTimersByTime(10_000);

    const answers = answersOf(events);
    expect(new Set(answers.map((a) => a.userId)).size).toBe(5);
    expect(answers.filter((a) => a.text === 'Con mèo')).toHaveLength(3);
  });

  it('answers within the given time, at different moments', async () => {
    const { bridge, events } = await bridgeWithViewers(5);

    bridge.simulateAnswers({ kind: 'multipleChoice', answer: 'A' }, 4_000);
    vi.advanceTimersByTime(3_999);

    expect(answersOf(events)).toHaveLength(5);
    const times = events.flatMap((e) => (e.type === 'chat' ? [e.ts] : []));
    expect(new Set(times).size).toBeGreaterThan(1);
  });
});
