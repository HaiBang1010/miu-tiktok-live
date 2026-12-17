import type { BridgeMode, LiveEvent } from '@miu/shared';

/**
 * A source of live events. Adapters translate their library's events into
 * `LiveEvent` so the game never depends on a specific TikTok library.
 */
export interface LiveBridge {
  readonly mode: BridgeMode;
  start(onEvent: (event: LiveEvent) => void): Promise<void>;
  stop(): Promise<void>;
}
