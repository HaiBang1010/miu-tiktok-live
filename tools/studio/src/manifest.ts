import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseCatManifest, type CatManifestEntry } from '@miu/shared';

export const ROOT_DIR = resolve(import.meta.dirname, '../../..');

/** Reads and validates `config/cats.json`; throws a readable error naming every invalid key. */
export function readCatManifest(rootDir = ROOT_DIR): CatManifestEntry[] {
  const path = join(rootDir, 'config', 'cats.json');
  return parseCatManifest(JSON.parse(readFileSync(path, 'utf8')), path).cats;
}
