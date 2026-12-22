import { resolve } from 'node:path';

/** The repo root: the config files and every clip and sound path are relative to it. */
export const ROOT_DIR = resolve(import.meta.dirname, '../../..');
