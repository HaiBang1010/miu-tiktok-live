import type { Env } from '../config.js';
import { MockBridge } from './mock.js';
import type { LiveBridge } from './types.js';

export function createBridge(env: Env): LiveBridge {
  switch (env.BRIDGE_MODE) {
    case 'mock':
      return new MockBridge();
    case 'tiktok':
      throw new Error(
        'BRIDGE_MODE=tiktok is not implemented yet (planned for week 4). Use BRIDGE_MODE=mock.',
      );
  }
}

export { MockBridge } from './mock.js';
export type { LiveBridge } from './types.js';
