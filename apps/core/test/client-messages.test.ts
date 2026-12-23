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
