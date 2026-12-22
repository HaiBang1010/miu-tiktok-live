import { describe, expect, it } from 'vitest';
import { loadConfig, parseGameConfig, readGameConfig } from '../src/config.js';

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
