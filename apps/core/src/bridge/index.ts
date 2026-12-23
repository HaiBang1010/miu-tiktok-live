import type { BridgeConfig, Env } from '../config.js';
import { MockBridge } from './mock.js';
import { createTikTokConnection, TikTokBridge } from './tiktok.js';
import type { LiveBridge } from './types.js';

export function createBridge(
  env: Env,
  bridgeConfig: BridgeConfig,
  log: (message: string) => void = () => {},
): LiveBridge {
  switch (env.BRIDGE_MODE) {
    case 'mock':
      return new MockBridge();
    case 'tiktok':
      return new TikTokBridge({
        channel: env.TIKTOK_USERNAME,
        config: bridgeConfig,
        createConnection: () => createTikTokConnection(env.TIKTOK_USERNAME, env.SIGN_API_KEY),
        log,
      });
  }
}

export { MockBridge } from './mock.js';
export type { LiveBridge } from './types.js';
