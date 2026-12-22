import { describe, expect, it } from 'vitest';
import { comebackTeams, pointsForCorrectAnswer, roundScores } from '../src/game/scoring.js';

const scoring = { correctPoints: 10, speedBonus: [5, 3, 2] };

describe('pointsForCorrectAnswer', () => {
  it.each([
    { rank: 0, points: 15 },
    { rank: 1, points: 13 },
    { rank: 2, points: 12 },
    { rank: 3, points: 10 },
    { rank: 40, points: 10 },
  ])('the correct answer at arrival rank $rank earns $points', ({ rank, points }) => {
    expect(pointsForCorrectAnswer(rank, scoring)).toBe(points);
  });

  it('gives no bonus when the config has none', () => {
    expect(pointsForCorrectAnswer(0, { correctPoints: 10, speedBonus: [] })).toBe(10);
  });
});

const noTeam = { points: 0, activeTeamMembers: 0 };

describe('roundScores', () => {
  it.each([
    { label: '30 points over 9 active team members', team: { points: 30, activeTeamMembers: 9 }, score: 10 },
    { label: '10 points over 1 active team member', team: { points: 10, activeTeamMembers: 1 }, score: 10 },
    { label: '35 points over 9 active team members', team: { points: 35, activeTeamMembers: 9 }, score: 11.67 },
    { label: '10 points over 3 active team members', team: { points: 10, activeTeamMembers: 3 }, score: 5.77 },
    { label: 'no points', team: { points: 0, activeTeamMembers: 4 }, score: 0 },
    { label: 'points but no active team members', team: { points: 15, activeTeamMembers: 0 }, score: 15 },
  ])('divides by the square root of active team members: $label → $score', ({ team, score }) => {
    const scores = roundScores({ 1: team, 2: noTeam, 3: noTeam, 4: noTeam }, [], 1.2);
    expect(scores[1]).toBe(score);
  });

  it('never divides by zero', () => {
    expect(roundScores({ 1: noTeam, 2: noTeam, 3: noTeam, 4: noTeam }, [], 1.2)).toEqual({
      1: 0,
      2: 0,
      3: 0,
      4: 0,
    });
  });

  it('multiplies the round score of every comeback team', () => {
    const scores = roundScores(
      {
        1: { points: 15, activeTeamMembers: 1 },
        2: { points: 10, activeTeamMembers: 4 },
        3: { points: 13, activeTeamMembers: 1 },
        4: { points: 0, activeTeamMembers: 2 },
      },
      [2, 4],
      1.2,
    );
    expect(scores).toEqual({ 1: 15, 2: 6, 3: 13, 4: 0 });
  });
});

describe('comebackTeams', () => {
  it.each([
    { label: 'one team last', session: { 1: 10, 2: 0, 3: 5, 4: 3 }, teams: [2] },
    { label: 'two teams tied for last', session: { 1: 10, 2: 0, 3: 5, 4: 0 }, teams: [2, 4] },
    { label: 'three teams tied for last', session: { 1: 0, 2: 0, 3: 0, 4: 5 }, teams: [1, 2, 3] },
    { label: 'all four tied at zero', session: { 1: 0, 2: 0, 3: 0, 4: 0 }, teams: [] },
    { label: 'all four tied above zero', session: { 1: 7, 2: 7, 3: 7, 4: 7 }, teams: [] },
  ])('$label → $teams', ({ session, teams }) => {
    expect(comebackTeams(session)).toEqual(teams);
  });
});
