import { describe, expect, it } from 'vitest';
import {
  loadConfig,
  parseBridgeConfig,
  parseEnv,
  parseGameConfig,
  readBridgeConfig,
  readGameConfig,
} from '../src/config.js';

/** The week 1 rule keys, with the answer window already named after the `answering` state. */
const minimal = {
  teams: { maxSwitchesPerSession: 1 },
  round: {
    answeringSeconds: 20,
    revealSeconds: 4,
    intermissionSeconds: [10, 15],
    autoAdvance: true,
  },
  scoring: { correctPoints: 10, speedBonus: [5, 3, 2], comebackMultiplier: 1.2 },
  progression: { levelBase: 500, levelExponent: 1.5, sessionWinnerBonus: 0.2 },
  commands: { scoreCooldownSeconds: 30, menuCooldownSeconds: 60 },
  care: { maxQueuedActions: 5, actionSeconds: 4 },
};

describe('game config', () => {
  it('loads the shipped config/game.json with the week 2 rules from the design doc', () => {
    const game = readGameConfig();
    expect(game.round.answeringSeconds).toBe(20);
    expect(game.teams.activeTeamMemberWindowSeconds).toBe(180);
    expect(game.session.checkpointIntervalRounds).toBe(3);
    expect(game.round.fillInMaxGuesses).toBe(3);
    expect(game.questions.repeatWindowDays).toBe(7);
    expect(game.progression.weeklyResetUtcOffsetHours).toBe(7);
    expect(game.round.celebrateSeconds).toBe(6);
    expect(game.round.fillInTypoMinLength).toBe(6);
  });

  it('defaults the celebration to the length of a dance clip', () => {
    expect(parseGameConfig(minimal).round.celebrateSeconds).toBe(6);
    expect(
      parseGameConfig({ ...minimal, round: { ...minimal.round, celebrateSeconds: 8 } }).round
        .celebrateSeconds,
    ).toBe(8);
  });

  it('fills in defaults for the week 2 keys when they are omitted', () => {
    const game = parseGameConfig(minimal);
    expect(game.teams.activeTeamMemberWindowSeconds).toBe(180);
    expect(game.session.checkpointIntervalRounds).toBe(3);
    expect(game.round.fillInMaxGuesses).toBe(3);
    expect(game.round.fillInTypoMinLength).toBe(6);
    expect(game.questions.repeatWindowDays).toBe(7);
    expect(game.progression.weeklyResetUtcOffsetHours).toBe(7);
  });

  it('accepts explicit values for the week 2 keys', () => {
    const game = parseGameConfig({
      ...minimal,
      teams: { maxSwitchesPerSession: 1, activeTeamMemberWindowSeconds: 120 },
      round: { ...minimal.round, fillInMaxGuesses: 2, fillInTypoMinLength: 8 },
      session: { checkpointIntervalRounds: 5 },
      questions: { repeatWindowDays: 14 },
      progression: { ...minimal.progression, weeklyResetUtcOffsetHours: 0 },
    });
    expect(game.teams.activeTeamMemberWindowSeconds).toBe(120);
    expect(game.round.fillInMaxGuesses).toBe(2);
    expect(game.round.fillInTypoMinLength).toBe(8);
    expect(game.session.checkpointIntervalRounds).toBe(5);
    expect(game.questions.repeatWindowDays).toBe(14);
    expect(game.progression.weeklyResetUtcOffsetHours).toBe(0);
  });

  it.each([
    ['teams', { maxSwitchesPerSession: 1, activeTeamMemberWindowSeconds: 0 }, 'activeTeamMemberWindowSeconds'],
    ['round', { ...minimal.round, fillInMaxGuesses: 0 }, 'fillInMaxGuesses'],
    ['round', { ...minimal.round, fillInTypoMinLength: 0 }, 'fillInTypoMinLength'],
    ['round', { ...minimal.round, celebrateSeconds: 0 }, 'celebrateSeconds'],
    ['session', { checkpointIntervalRounds: 1.5 }, 'checkpointIntervalRounds'],
    ['questions', { repeatWindowDays: -1 }, 'repeatWindowDays'],
    ['questions', { maxPromptLength: 0 }, 'maxPromptLength'],
    ['questions', { maxPromptLength: 90.5 }, 'maxPromptLength'],
    ['progression', { ...minimal.progression, weeklyResetUtcOffsetHours: 15 }, 'weeklyResetUtcOffsetHours'],
    ['care', { maxQueuedActions: 0 }, 'maxQueuedActions'],
    ['care', { maxQueuedActions: 2.5 }, 'maxQueuedActions'],
    ['care', { actionSeconds: 0 }, 'actionSeconds'],
  ])('rejects an invalid %s value with an error naming the key', (group, value, key) => {
    expect(() => parseGameConfig({ ...minimal, [group]: value }, 'game.json')).toThrow(
      new RegExp(`Invalid config game\\.json[\\s\\S]*${key}`),
    );
  });

  it('caps a question prompt at 75 characters: three 44px lines of 25 characters in the 688px question text box', () => {
    expect(readGameConfig().questions.maxPromptLength).toBe(75);
    expect(parseGameConfig(minimal).questions.maxPromptLength).toBe(75);
    expect(
      parseGameConfig({ ...minimal, questions: { maxPromptLength: 120 } }).questions.maxPromptLength,
    ).toBe(120);
  });

  it('queues at most 5 care actions per cat, each playing for 4 s, in the shipped config', () => {
    expect(readGameConfig().care).toEqual({ maxQueuedActions: 5, actionSeconds: 4 });
    expect(parseGameConfig({ ...minimal, care: { maxQueuedActions: 3, actionSeconds: 2.5 } }).care).toEqual({
      maxQueuedActions: 3,
      actionSeconds: 2.5,
    });
  });

  it.each([
    ['the care section', { care: undefined }, 'care'],
    ['the care queue size', { care: { actionSeconds: 4 } }, 'maxQueuedActions'],
    ['the care action length', { care: { maxQueuedActions: 5 } }, 'actionSeconds'],
  ])('rejects a config without %s: the rule lives in game.json only', (_name, override, key) => {
    expect(() => parseGameConfig({ ...minimal, ...override }, 'game.json')).toThrow(
      new RegExp(`Invalid config game\\.json[\\s\\S]*${key}`),
    );
  });

  it('rejects the old questionSeconds key, naming the answeringSeconds it replaces', () => {
    const { answeringSeconds: _removed, ...round } = minimal.round;
    expect(() =>
      parseGameConfig({ ...minimal, round: { ...round, questionSeconds: 20 } }, 'game.json'),
    ).toThrow(/answeringSeconds/);
  });
});

describe('app config', () => {
  it('loads every config file core needs, the cat manifest and audio defaults included', () => {
    const config = loadConfig();
    expect(config.cats.map((c) => c.id)).toEqual([1, 2, 3, 4]);
    expect(config.audio.defaults).toEqual({ musicOn: true, masterVolume: 1 });
    expect(config.bannedWords).toBeInstanceOf(Array);
  });
});

describe('env', () => {
  it('defaults to the mock bridge, which needs no channel', () => {
    const env = parseEnv({});
    expect(env.BRIDGE_MODE).toBe('mock');
    expect(env.TIKTOK_USERNAME).toBe('');
    expect(env.SIGN_API_KEY).toBe('');
  });

  it('requires TIKTOK_USERNAME in tiktok mode', () => {
    expect(() => parseEnv({ BRIDGE_MODE: 'tiktok' })).toThrow(/TIKTOK_USERNAME/);
    expect(() => parseEnv({ BRIDGE_MODE: 'tiktok', TIKTOK_USERNAME: '  ' })).toThrow(/TIKTOK_USERNAME/);
  });

  it('reads the channel without a leading @, and the signing key as optional', () => {
    expect(parseEnv({ BRIDGE_MODE: 'tiktok', TIKTOK_USERNAME: '@miu.arena' }).TIKTOK_USERNAME).toBe(
      'miu.arena',
    );
    const keyed = parseEnv({ BRIDGE_MODE: 'tiktok', TIKTOK_USERNAME: 'miu', SIGN_API_KEY: 'k-123' });
    expect(keyed.SIGN_API_KEY).toBe('k-123');
  });

  it('records and replays nothing by default', () => {
    const env = parseEnv({});
    expect(env.RECORD_LIVE).toBe(false);
    expect(env.REPLAY_FILE).toBe('');
    expect(env.REPLAY_SPEED).toBe(1);
  });

  it('rejects recording while replaying, which would record the replayed events again', () => {
    expect(() => parseEnv({ RECORD_LIVE: '1', REPLAY_FILE: 'data/recordings/a.jsonl' })).toThrow(
      /RECORD_LIVE[\s\S]*REPLAY_FILE/,
    );
    expect(parseEnv({ RECORD_LIVE: '0', REPLAY_FILE: 'data/recordings/a.jsonl' }).REPLAY_FILE).toBe(
      'data/recordings/a.jsonl',
    );
  });

  it('reads the record flag, the replay file and the replay speed', () => {
    expect(parseEnv({ RECORD_LIVE: '1' }).RECORD_LIVE).toBe(true);
    expect(parseEnv({ RECORD_LIVE: 'true' }).RECORD_LIVE).toBe(true);
    expect(parseEnv({ RECORD_LIVE: '0' }).RECORD_LIVE).toBe(false);
    const replay = parseEnv({ REPLAY_FILE: ' data/recordings/a.jsonl ', REPLAY_SPEED: '5' });
    expect(replay.REPLAY_FILE).toBe('data/recordings/a.jsonl');
    expect(replay.REPLAY_SPEED).toBe(5);
  });

  it('rejects an unknown record flag, a speed that is not positive, and a replay outside mock mode', () => {
    expect(() => parseEnv({ RECORD_LIVE: 'yes please' })).toThrow(/RECORD_LIVE/);
    expect(() => parseEnv({ REPLAY_SPEED: '0' })).toThrow(/REPLAY_SPEED/);
    expect(() => parseEnv({ REPLAY_SPEED: 'fast' })).toThrow(/REPLAY_SPEED/);
    expect(() =>
      parseEnv({ BRIDGE_MODE: 'tiktok', TIKTOK_USERNAME: 'miu', REPLAY_FILE: 'data/recordings/a.jsonl' }),
    ).toThrow(/REPLAY_FILE/);
  });
});

describe('bridge config', () => {
  it('loads the shipped config/bridge.json: retries after 5, 15, 30, 60 s, 10 attempts, 10 s streak timeout', () => {
    const bridge = readBridgeConfig();
    expect(bridge.reconnectDelaysSeconds).toEqual([5, 15, 30, 60]);
    expect(bridge.maxReconnectAttempts).toBe(10);
    expect(bridge.giftStreakTimeoutSeconds).toBe(10);
  });

  const valid = { reconnectDelaysSeconds: [5, 15, 30, 60], maxReconnectAttempts: 10, giftStreakTimeoutSeconds: 10 };

  it.each(['reconnectDelaysSeconds', 'maxReconnectAttempts', 'giftStreakTimeoutSeconds'])(
    'rejects a config without %s: the rule lives in bridge.json only',
    (key) => {
      expect(() => parseBridgeConfig({ ...valid, [key]: undefined }, 'bridge.json')).toThrow(
        new RegExp(`Invalid config bridge\\.json[\\s\\S]*${key}`),
      );
    },
  );

  it.each([
    [{ reconnectDelaysSeconds: [] }, 'reconnectDelaysSeconds'],
    [{ reconnectDelaysSeconds: [5, -1] }, 'reconnectDelaysSeconds'],
    [{ maxReconnectAttempts: 0 }, 'maxReconnectAttempts'],
    [{ maxReconnectAttempts: 2.5 }, 'maxReconnectAttempts'],
    [{ giftStreakTimeoutSeconds: 0 }, 'giftStreakTimeoutSeconds'],
  ])('rejects an invalid value with an error naming the key (%o)', (override, key) => {
    expect(() => parseBridgeConfig({ ...valid, ...override }, 'bridge.json')).toThrow(
      new RegExp(`Invalid config bridge\\.json[\\s\\S]*${key}`),
    );
  });
});
