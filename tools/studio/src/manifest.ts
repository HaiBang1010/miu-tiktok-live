import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { catManifestSchema, type CatManifestEntry } from '@miu/shared';
import { z } from 'zod';

export const ROOT_DIR = resolve(import.meta.dirname, '../../..');

/** Reads and validates `config/cats.json`; throws a readable error naming every invalid key. */
export function readCatManifest(rootDir = ROOT_DIR): CatManifestEntry[] {
  const path = join(rootDir, 'config', 'cats.json');
  const parsed = catManifestSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    throw new Error(`Invalid config ${path}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data.cats;
}
