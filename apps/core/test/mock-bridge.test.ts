import { clientMessageSchema, type GiftsConfig, type LiveEvent } from '@miu/shared';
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

  it('sends a gift from a giver who first comments their team number, as one finished streak', async () => {
    const events: LiveEvent[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => events.push(e));
    events.length = 0;

    bridge.simulateGift({ giftId: 5655, giftName: 'Rose', diamonds: 1 }, 5, 3);

    expect(events).toEqual([
      expect.objectContaining({ type: 'chat', userId: 'mock-giver-3', text: '3' }),
      expect.objectContaining({
        type: 'gift',
        userId: 'mock-giver-3',
        giftId: 5655,
        giftName: 'Rose',
        diamonds: 1,
        repeatCount: 5,
        streakEnded: true,
      }),
    ]);
  });

  it('sends a gift from a giver without a team without any team comment', async () => {
    const events: LiveEvent[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => events.push(e));
    events.length = 0;

    bridge.simulateGift({ giftId: 0, giftName: 'Mystery', diamonds: 40 }, 1, null);

    expect(events).toEqual([
      expect.objectContaining({ type: 'gift', userId: 'mock-giver-none', giftId: 0, diamonds: 40 }),
    ]);
  });

  const rainRules: GiftsConfig = {
    knownGifts: [
      { giftId: 5655, name: 'Rose', diamonds: 1, itemId: 'food-kibble' },
      { giftId: 7168, name: 'Money Gun', diamonds: 500, itemId: 'grooming-spa' },
    ],
    unknownGiftCategory: 'food',
    tierBands: [
      { tier: 1, minDiamonds: 1, maxDiamonds: 19 },
      { tier: 2, minDiamonds: 20, maxDiamonds: 999 },
    ],
    roomEventMinDiamonds: 1000,
  };

  it('makes a gift rain: many new fake viewers each join a team and send one random gift at once', async () => {
    const events: LiveEvent[] = [];
    const bridge = new MockBridge(seeded(3));
    await bridge.start((e) => events.push(e));
    events.length = 0;

    bridge.simulateGiftRain(40, rainRules);

    const gifts = events.filter((e) => e.type === 'gift');
    expect(gifts).toHaveLength(40);
    expect(new Set(gifts.map((g) => g.userId)).size).toBe(40);
    expect(gifts.every((g) => g.streakEnded && g.repeatCount >= 1)).toBe(true);
    // Configured gifts and unknown ones (id 0), with no time between them.
    expect(new Set(gifts.map((g) => g.giftId))).toEqual(new Set([5655, 7168, 0]));
    // Configured gifts at their configured price.
    expect(gifts.find((g) => g.giftId === 7168)).toMatchObject({ giftName: 'Money Gun', diamonds: 500 });
    // Unknown gifts at the bottom of each tier band or at the room-event threshold.
    const unknownDiamonds = new Set(gifts.filter((g) => g.giftId === 0).map((g) => g.diamonds));
    expect([...unknownDiamonds].every((d) => [1, 20, 1000].includes(d))).toBe(true);
    expect(unknownDiamonds.size).toBeGreaterThan(1);
    // Each giver comments a team number just before their gift.
    for (const gift of gifts) {
      const comment = events[events.indexOf(gift) - 1];
      expect(comment).toMatchObject({ type: 'chat', userId: gift.userId, text: expect.stringMatching(/^[1-4]$/) });
    }
    expect(events.filter((e) => e.type === 'viewers').at(-1)).toMatchObject({ count: 40 });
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
