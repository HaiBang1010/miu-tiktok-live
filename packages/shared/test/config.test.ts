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
  const states = ['idle', 'dance', 'sad'];
  /** The default outfit also has the care clips; other outfits borrow them. */
  const defaultStates = [...states, 'eat', 'play', 'groom'];
  const outfit = (id: string, unlockLevel: number, border: string | string[] = '#123456') => ({
    id,
    unlockLevel,
    border,
    states: id === 'default' ? defaultStates : states,
  });
  const outfits = [
    outfit('default', 1),
    outfit('outfit-a', 2, '#38BDF8'),
    outfit('outfit-b', 4, '#A855F7'),
    outfit('outfit-c', 7, ['#F59E0B', '#EC4899', '#8B5CF6']),
  ];
  const cat = (id: number) => ({
    id,
    name: `Cat ${id}`,
    color: '#123456',
    outfits,
    levelup: `assets/cats/${id}/levelup.webm`,
  });
  const manifest = { cats: [cat(1), cat(2), cat(3), cat(4)] };

  it('loads the shipped config/cats.json: four outfits per cat, unlocking at levels 1, 2, 4 and 7', () => {
    const cats = readCatManifest(ROOT_DIR);
    expect(cats.map((c) => c.id)).toEqual([1, 2, 3, 4]);
    for (const c of cats) {
      expect(c.outfits.map((o) => [o.id, o.unlockLevel])).toEqual([
        ['default', 1],
        ['outfit-a', 2],
        ['outfit-b', 4],
        ['outfit-c', 7],
      ]);
      for (const o of c.outfits) expect(o.states).toEqual(expect.arrayContaining(['idle', 'dance', 'sad']));
      expect(c.outfits[0]?.states).toEqual(expect.arrayContaining(['eat', 'play', 'groom']));
      // The default outfit keeps the team colour; the highest one has a gradient border.
      expect(c.outfits[0]?.border).toBe(c.color);
      expect(Array.isArray(c.outfits[3]?.border)).toBe(true);
      expect(c.levelup).toBe(`assets/cats/${c.id}/levelup.webm`);
    }
  });

  it('accepts a valid manifest with solid and gradient borders', () => {
    const parsed = parseCatManifest(manifest);
    expect(parsed.cats).toHaveLength(4);
    expect(parsed.cats[0]?.outfits.map((o) => o.border)).toEqual([
      '#123456',
      '#38BDF8',
      '#A855F7',
      ['#F59E0B', '#EC4899', '#8B5CF6'],
    ]);
  });

  it('accepts more outfits for higher levels', () => {
    const more = { ...cat(1), outfits: [...outfits, outfit('outfit-d', 10)] };
    expect(parseCatManifest({ cats: [more, cat(2), cat(3), cat(4)] }).cats[0]?.outfits).toHaveLength(5);
  });

  const withStates = (s: string[]) => [outfits[0], { ...outfit('outfit-a', 2), states: s }];

  it.each([
    ['a cat without outfits', { ...cat(1), outfits: [] }, 'outfits'],
    ['a cat without the default outfit', { ...cat(1), outfits: [outfit('hoodie', 1)] }, 'default'],
    ['a default outfit above level 1', { ...cat(1), outfits: [outfit('default', 2)] }, 'default'],
    ['an outfit unlocking below level 1', { ...cat(1), outfits: [outfit('default', 1), outfit('outfit-a', 0)] }, 'unlockLevel'],
    ['outfits not in increasing unlock level', { ...cat(1), outfits: [outfit('default', 1), outfit('outfit-b', 4), outfit('outfit-a', 2)] }, 'unlockLevel'],
    ['two outfits unlocking at the same level', { ...cat(1), outfits: [outfit('default', 1), outfit('outfit-a', 2), outfit('outfit-b', 2)] }, 'unlockLevel'],
    ['an outfit id that is not a folder-safe slug', { ...cat(1), outfits: [outfit('default', 1), outfit('Áo hoodie', 2)] }, 'outfits'],
    ['a duplicated outfit', { ...cat(1), outfits: [outfit('default', 1), outfit('default', 2)] }, 'outfits'],
    ['an outfit without a sad clip', { ...cat(1), outfits: withStates(['idle', 'dance']) }, 'sad'],
    ['an outfit without an idle clip', { ...cat(1), outfits: withStates(['dance', 'sad']) }, 'idle'],
    ['a default outfit without an eating clip', { ...cat(1), outfits: [{ ...outfit('default', 1), states: ['idle', 'dance', 'sad', 'play', 'groom'] }] }, 'eat'],
    ['a default outfit without care clips', { ...cat(1), outfits: [{ ...outfit('default', 1), states }] }, 'groom'],
    ['an unknown state', { ...cat(1), outfits: withStates(['idle', 'dance', 'sad', 'fly']) }, 'states'],
    ['a duplicated state', { ...cat(1), outfits: withStates(['idle', 'dance', 'sad', 'sad']) }, 'states'],
    ['a border that is not a colour', { ...cat(1), outfits: [outfit('default', 1, 'gold')] }, 'border'],
    ['a gradient border with one colour', { ...cat(1), outfits: [outfit('default', 1, ['#123456'])] }, 'border'],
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
