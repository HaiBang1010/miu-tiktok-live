import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAudioConfig, parseCatManifest, type AudioConfig, type CatManifestEntry } from '@miu/shared';

export const ROOT_DIR = resolve(import.meta.dirname, '../../..');

/** Reads and validates `config/cats.json`; throws a readable error naming every invalid key. */
export function readCatManifest(rootDir = ROOT_DIR): CatManifestEntry[] {
  const path = join(rootDir, 'config', 'cats.json');
  return parseCatManifest(JSON.parse(readFileSync(path, 'utf8')), path).cats;
}

/** Reads and validates `config/audio.json`; throws a readable error naming every invalid key. */
export function readAudioConfig(rootDir = ROOT_DIR): AudioConfig {
  const path = join(rootDir, 'config', 'audio.json');
  return parseAudioConfig(JSON.parse(readFileSync(path, 'utf8')), path);
}
