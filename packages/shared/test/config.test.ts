import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseCatManifest } from '../src/cat-manifest.js';
import { readAudioConfig, readCatManifest, readConfigFile, readStageConfig } from '../src/config-files.js';
import { parseConfig } from '../src/parse-config.js';
import { z } from 'zod';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');

describe('cat manifest', () => {
  const cat = (id: number) => ({
    id,
    name: `Cat ${id}`,
    color: '#123456',
    outfits: [{ id: 'default', tier: 0 }],
    states: ['idle', 'dance', 'sad'],
    levelup: `assets/cats/${id}/levelup.webm`,
  });
  const manifest = { cats: [cat(1), cat(2), cat(3), cat(4)] };

  it('loads the shipped config/cats.json in the design doc shape', () => {
    const cats = readCatManifest(ROOT_DIR);
    expect(cats.map((c) => c.id)).toEqual([1, 2, 3, 4]);
    for (const c of cats) {
      expect(c.outfits).toEqual([{ id: 'default', tier: 0 }]);
      expect(c.states).toEqual(['idle', 'dance', 'sad']);
      expect(c.levelup).toBe(`assets/cats/${c.id}/levelup.webm`);
    }
  });

  it('accepts a valid manifest', () => {
    expect(parseCatManifest(manifest).cats).toHaveLength(4);
  });

  it.each([
    ['a cat without outfits', { ...cat(1), outfits: [] }, 'outfits'],
    ['a cat without the default outfit', { ...cat(1), outfits: [{ id: 'hoodie', tier: 1 }] }, 'default'],
    ['a default outfit above tier 0', { ...cat(1), outfits: [{ id: 'default', tier: 1 }] }, 'default'],
    ['an outfit id that is not a folder-safe slug', { ...cat(1), outfits: [{ id: 'default', tier: 0 }, { id: 'Áo hoodie', tier: 1 }] }, 'outfits'],
    ['a duplicated outfit', { ...cat(1), outfits: [{ id: 'default', tier: 0 }, { id: 'default', tier: 0 }] }, 'outfits'],
    ['an unknown state', { ...cat(1), states: ['idle', 'fly'] }, 'states'],
    ['a duplicated state', { ...cat(1), states: ['idle', 'idle'] }, 'states'],
    ['a cat without the idle state', { ...cat(1), states: ['dance', 'sad'] }, 'idle'],
    ['a level-up clip off the clip path convention', { ...cat(1), levelup: 'clips/levelup.webm' }, 'levelup'],
    ['a bad team colour', { ...cat(1), color: 'orange' }, 'color'],
  ])('rejects %s with an error naming the problem', (_case, broken, key) => {
    expect(() => parseCatManifest({ cats: [broken, cat(2), cat(3), cat(4)] }, 'cats.json')).toThrow(
      new RegExp(`Invalid config cats\\.json[\\s\\S]*${key}`),
    );
  });

  it('rejects a manifest without exactly four distinct cats', () => {
    expect(() => parseCatManifest({ cats: [cat(1), cat(2), cat(3)] })).toThrow(/Invalid config/);
    expect(() => parseCatManifest({ cats: [cat(1), cat(2), cat(3), cat(3)] })).toThrow(/unique/);
  });
});


describe('config files', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  /** A repo root whose config folder holds `files`. */
  function rootWith(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'miu-config-'));
    dirs.push(root);
    mkdirSync(join(root, 'config'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'config', name), text);
    return root;
  }
  const schema = z.object({ seconds: z.number().positive() });
  const parse = (input: unknown, source: string) => parseConfig(schema, input, source);

  it('reads the shipped audio config and overlay config', () => {
    expect(readAudioConfig(ROOT_DIR).defaults).toEqual({ musicOn: true, masterVolume: 1 });
    expect(readStageConfig(ROOT_DIR).catClips.levelUpClipSeconds).toBe(4);
  });

  it('reads and validates a config file from the config folder', () => {
    const root = rootWith({ 'x.json': '{ "seconds": 3 }' });
    expect(readConfigFile(root, 'x.json', parse)).toEqual({ seconds: 3 });
  });

  it('names the file and every invalid key when validation fails', () => {
    const root = rootWith({ 'x.json': '{ "seconds": -1 }' });
    expect(() => readConfigFile(root, 'x.json', parse)).toThrow(/Invalid config .*config\/x\.json:\n[\s\S]*seconds/);
  });

  it('names the file when it is not JSON', () => {
    const root = rootWith({ 'x.json': '{ seconds: ' });
    expect(() => readConfigFile(root, 'x.json', parse)).toThrow(/Invalid config .*x\.json: /);
  });
});
