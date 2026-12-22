import type { LiveEvent, StageEvent } from '@miu/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/clock.js';
import type { CatConfig, GameConfig } from '../src/config.js';
import { GameEngine } from '../src/game/engine.js';
import { createSanitizer } from '../src/moderation.js';

const cats: CatConfig[] = [
  { id: 1, name: 'Cat 1', color: '#111111' },
  { id: 2, name: 'Cat 2', color: '#222222' },
  { id: 3, name: 'Cat 3', color: '#333333' },
  { id: 4, name: 'Cat 4', color: '#444444' },
];

const game = {
  teams: { maxSwitchesPerSession: 1 },
} as GameConfig;

function setup() {
  const events: StageEvent[] = [];
  const engine = new GameEngine({
    game,
    cats,
    bridgeMode: 'mock',
    sanitize: createSanitizer(['badname']),
    emit: (e) => events.push(e),
    clock: systemClock,
  });
  const chat = (userId: string, text: string, nickname = userId): LiveEvent => ({
    type: 'chat',
    userId,
    nickname,
    avatar: '',
    text,
    ts: 0,
  });
  const ofType = <T extends StageEvent['type']>(type: T) =>
    events.filter((e): e is Extract<StageEvent, { type: T }> => e.type === type);
  return { engine, events, chat, ofType };
}

describe('GameEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits every live event to the debug feed', () => {
    const { engine, ofType } = setup();
    engine.handle({ type: 'like', userId: 'u1', count: 5, ts: 0 });
    expect(ofType('debug.event')).toHaveLength(1);
  });

  it('joins teams from chat commands and tracks counts', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u2', '1'));
    engine.handle(chat('u3', '3'));
    engine.handle(chat('u4', 'hello'));

    expect(ofType('team.joined')).toHaveLength(3);
    expect(engine.snapshot().teams).toEqual([
      { catId: 1, members: 2 },
      { catId: 2, members: 0 },
      { catId: 3, members: 1 },
      { catId: 4, members: 0 },
    ]);
  });

  it('allows one switch per session, then ignores further switches', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u1', '2'));
    engine.handle(chat('u1', '3'));

    const joins = ofType('team.joined');
    expect(joins.map((j) => [j.catId, j.switched])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(engine.snapshot().teams.find((t) => t.catId === 2)?.members).toBe(1);
  });

  it('sanitizes nicknames before emitting them', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '2', 'badname'));
    expect(ofType('team.joined')[0]?.nickname).toBe('*******');
  });

  it('tracks viewers and bridge status in the snapshot', () => {
    const { engine } = setup();
    engine.handle({ type: 'viewers', count: 42, ts: 0 });
    engine.handle({ type: 'connection', status: 'connected' });
    const snapshot = engine.snapshot();
    expect(snapshot.viewers).toBe(42);
    expect(snapshot.bridge).toMatchObject({ mode: 'mock', status: 'connected' });
  });
});
