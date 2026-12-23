import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAudioConfig, type AudioConfig } from './audio-config.js';
import { parseCatManifest, type CatManifestEntry } from './cat-manifest.js';
import { parseGiftsConfig, parseItemsConfig, type GiftCatalog } from './gift-config.js';
import { parseStageConfig, type StageConfig } from './stage-config.js';

/**
 * Node-only readers for the files in `config/`, shared by core and the studio
 * tools. The stage imports its config files at build time instead.
 */

/** Reads `config/<file>` under `rootDir` as JSON and validates it with `parse`. */
export function readConfigFile<T>(
  rootDir: string,
  file: string,
  parse: (input: unknown, source: string) => T,
): T {
  const path = join(rootDir, 'config', file);
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid config ${path}: ${(error as Error).message}`, { cause: error });
  }
  return parse(input, path);
}

/** Every cat in `config/cats.json`. */
export function readCatManifest(rootDir: string): CatManifestEntry[] {
  return readConfigFile(rootDir, 'cats.json', parseCatManifest).cats;
}

/** Music and SFX cues from `config/audio.json`. */
export function readAudioConfig(rootDir: string): AudioConfig {
  return readConfigFile(rootDir, 'audio.json', parseAudioConfig);
}

/** Overlay rules from `config/stage.json`. */
export function readStageConfig(rootDir: string): StageConfig {
  return readConfigFile(rootDir, 'stage.json', parseStageConfig);
}

/** The item catalog from `config/items.json` and the gift rules from `config/gifts.json`, checked against each other. */
export function readGiftCatalog(rootDir: string): GiftCatalog {
  const items = readConfigFile(rootDir, 'items.json', parseItemsConfig);
  const gifts = readConfigFile(rootDir, 'gifts.json', (input, source) => parseGiftsConfig(input, items, source));
  return { items: items.items, gifts };
}
