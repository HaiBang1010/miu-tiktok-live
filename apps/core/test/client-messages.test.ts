import { clientMessageSchema } from '@miu/shared';
import { describe, expect, it } from 'vitest';

describe('client messages: audio', () => {
  const hostCommand = (command: unknown) => ({ type: 'host.command', command });

  it.each([
    ['music off', hostCommand({ type: 'setMusic', enabled: false })],
    ['silent master volume', hostCommand({ type: 'setMasterVolume', volume: 0 })],
    ['full master volume', hostCommand({ type: 'setMasterVolume', volume: 1 })],
    ['an audio block report', { type: 'stage.audioBlocked' }],
    ['an audio resumed report', { type: 'stage.audioResumed' }],
  ])('accepts %s', (_name, message) => {
    expect(clientMessageSchema.safeParse(message).success).toBe(true);
  });

  it.each([
    ['a master volume above 1', hostCommand({ type: 'setMasterVolume', volume: 1.5 })],
    ['a negative master volume', hostCommand({ type: 'setMasterVolume', volume: -0.1 })],
    ['a master volume that is not a number', hostCommand({ type: 'setMasterVolume', volume: '0.5' })],
    ['a music switch that is not a boolean', hostCommand({ type: 'setMusic', enabled: 'off' })],
    ['an unknown audio report', { type: 'stage.audioMuted' }],
  ])('rejects %s', (_name, message) => {
    expect(clientMessageSchema.safeParse(message).success).toBe(false);
  });
});

describe('client messages: gift simulator', () => {
  const simulateGift = (overrides: Record<string, unknown> = {}) => ({
    type: 'admin.simulateGift',
    gift: { giftId: 5655, giftName: 'Rose', diamonds: 1 },
    repeatCount: 5,
    catId: 2,
    ...overrides,
  });

  it.each([
    ['a configured gift from a giver in a team', simulateGift()],
    ['an unknown gift from a giver without a team', simulateGift({ gift: { giftId: 0, giftName: 'Mystery', diamonds: 3000 }, catId: null })],
  ])('accepts %s', (_name, message) => {
    expect(clientMessageSchema.safeParse(message).success).toBe(true);
  });

  it.each([
    ['a repeat count of 0', simulateGift({ repeatCount: 0 })],
    ['a team that does not exist', simulateGift({ catId: 5 })],
    ['negative diamonds', simulateGift({ gift: { giftId: 0, giftName: 'Mystery', diamonds: -1 } })],
    ['a gift without a name', simulateGift({ gift: { giftId: 0, giftName: '', diamonds: 1 } })],
  ])('rejects %s', (_name, message) => {
    expect(clientMessageSchema.safeParse(message).success).toBe(false);
  });
});

describe('client messages: gift rain', () => {
  it('accepts a gift rain of 1 to 200 fake viewers', () => {
    for (const count of [1, 30, 200]) {
      expect(clientMessageSchema.safeParse({ type: 'admin.simulateGiftRain', count }).success).toBe(true);
    }
  });

  it.each([0, 201, 2.5])('rejects a gift rain of %s fake viewers', (count) => {
    expect(clientMessageSchema.safeParse({ type: 'admin.simulateGiftRain', count }).success).toBe(false);
  });
});

describe('client messages: bridge', () => {
  it('accepts the host command that restarts the bridge ("Kết nối lại")', () => {
    expect(
      clientMessageSchema.safeParse({ type: 'host.command', command: { type: 'restartBridge' } }).success,
    ).toBe(true);
  });

  it('rejects an unknown bridge command', () => {
    expect(
      clientMessageSchema.safeParse({ type: 'host.command', command: { type: 'reconnectBridge' } }).success,
    ).toBe(false);
  });
});
