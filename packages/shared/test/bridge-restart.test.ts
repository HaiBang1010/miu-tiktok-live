import { describe, expect, it } from 'vitest';
import { canRestartBridge, type ConnectionStatus } from '../src/index.js';

describe('canRestartBridge ("Kết nối lại")', () => {
  it.each<[ConnectionStatus, boolean]>([
    // Gave up after the last attempt: only the host can try again.
    ['error', true],
    // Stopped, so nothing is retrying.
    ['disconnected', true],
    // Up: nothing to restart.
    ['connected', false],
    // Still retrying on its own: a restart would reset the attempt count and get round the cap.
    ['reconnecting', false],
    ['notLive', false],
  ])('a bridge that is %s can be restarted: %s', (status, allowed) => {
    expect(canRestartBridge({ mode: 'tiktok', status })).toBe(allowed);
  });
});
