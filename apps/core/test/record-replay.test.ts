import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LiveEvent } from '@miu/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockBridge } from '../src/bridge/mock.js';
import { openRecordingFile, parseRecording, recordEvents } from '../src/bridge/recording.js';

const chat = (text: string, ts = 1): LiveEvent => ({
  type: 'chat',
  userId: 'u1',
  nickname: 'Mèo Mun',
  avatar: '',
  text,
  ts,
});

describe('recording', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('forwards every event and writes it with its arrival time as one JSON line', () => {
    const received: LiveEvent[] = [];
    const lines: string[] = [];
    let now = 1000;
    const onEvent = recordEvents((e) => received.push(e), { write: (line) => lines.push(line), now: () => now });

    onEvent(chat('1'));
    now = 1250;
    onEvent({ type: 'viewers', count: 12, ts: 2 });

    expect(received).toEqual([chat('1'), { type: 'viewers', count: 12, ts: 2 }]);
    expect(lines).toEqual([
      `${JSON.stringify({ at: 1000, event: chat('1') })}\n`,
      `${JSON.stringify({ at: 1250, event: { type: 'viewers', count: 12, ts: 2 } })}\n`,
    ]);
  });

  it('reads back what it wrote', () => {
    const lines: string[] = [];
    let now = 1000;
    const onEvent = recordEvents(() => {}, { write: (line) => lines.push(line), now: () => now });
    onEvent(chat('1'));
    now = 3000;
    onEvent({ type: 'streamEnd', ts: 9 });

    expect(parseRecording(lines.join(''))).toEqual({
      entries: [
        { at: 1000, event: chat('1') },
        { at: 3000, event: { type: 'streamEnd', ts: 9 } },
      ],
      problems: [],
    });
  });

  it('reports a malformed line by its line number and keeps the rest', () => {
    const text = [
      JSON.stringify({ at: 1000, event: chat('1') }),
      '{not json',
      JSON.stringify({ at: 1100, event: { type: 'chat', userId: '', nickname: 'x' } }),
      '',
      JSON.stringify({ at: 1200, event: chat('2') }),
    ].join('\n');

    const { entries, problems } = parseRecording(text);

    expect(entries).toEqual([
      { at: 1000, event: chat('1') },
      { at: 1200, event: chat('2') },
    ]);
    expect(problems.map((p) => p.line)).toEqual([2, 3]);
  });
});

describe('recording file', () => {
  it('is created in the given folder, named by its start time, and holds the recorded events', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'miu-rec-')), 'recordings');
    const file = openRecordingFile(dir, { now: () => Date.UTC(2026, 11, 23, 20, 5, 9) });
    const onEvent = recordEvents(() => {}, file.sink);
    onEvent(chat('1'));
    onEvent(chat('2'));
    await file.close();

    expect(readdirSync(dir)).toEqual(['live-2026-12-23T20-05-09.jsonl']);
    expect(file.path).toBe(join(dir, 'live-2026-12-23T20-05-09.jsonl'));
    const { entries, problems } = parseRecording(readFileSync(file.path, 'utf8'));
    expect(entries.map((e) => e.event)).toEqual([chat('1'), chat('2')]);
    expect(problems).toEqual([]);
  });
});

describe('replay through the mock bridge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const NOW = 1_766_000_000_000;
  /** Recorded long ago: 0 ms, +500 ms, +3000 ms. */
  const recording = [
    { at: 5000, event: chat('1', 5000) },
    { at: 5500, event: chat('2', 5500) },
    { at: 8000, event: chat('3', 8000) },
  ];

  async function replayed(speed: number) {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const texts: string[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => {
      if (e.type === 'chat') texts.push(e.text);
    });
    bridge.replay(recording, speed);
    return { texts, bridge };
  }

  it('keeps the recorded spacing at 1x', async () => {
    const { texts } = await replayed(1);
    expect(texts).toEqual(['1']);
    vi.advanceTimersByTime(499);
    expect(texts).toEqual(['1']);
    vi.advanceTimersByTime(1);
    expect(texts).toEqual(['1', '2']);
    vi.advanceTimersByTime(2499);
    expect(texts).toEqual(['1', '2']);
    vi.advanceTimersByTime(1);
    expect(texts).toEqual(['1', '2', '3']);
  });

  it('keeps the recorded spacing at 5x, five times faster', async () => {
    const { texts } = await replayed(5);
    expect(texts).toEqual(['1']);
    vi.advanceTimersByTime(99);
    expect(texts).toEqual(['1']);
    vi.advanceTimersByTime(1);
    expect(texts).toEqual(['1', '2']);
    vi.advanceTimersByTime(499);
    expect(texts).toEqual(['1', '2']);
    vi.advanceTimersByTime(1);
    expect(texts).toEqual(['1', '2', '3']);
  });

  it('stamps replayed events with the replay time and skips recorded connection events', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const events: LiveEvent[] = [];
    const bridge = new MockBridge();
    await bridge.start((e) => events.push(e));
    events.length = 0;

    bridge.replay(
      [
        { at: 5000, event: { type: 'connection', status: 'reconnecting', attempt: 1 } },
        { at: 5000, event: chat('1', 5000) },
        { at: 6000, event: { type: 'like', userId: 'u1', count: 3, ts: 6000 } },
      ],
      1,
    );
    vi.advanceTimersByTime(1000);

    expect(events).toEqual([chat('1', NOW), { type: 'like', userId: 'u1', count: 3, ts: NOW + 1000 }]);
  });

  it('stops replaying when the bridge stops', async () => {
    const { texts, bridge } = await replayed(1);
    await bridge.stop();
    vi.advanceTimersByTime(5000);
    expect(texts).toEqual(['1']);
  });
});
