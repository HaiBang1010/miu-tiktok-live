import { z } from 'zod';
import { parseConfig } from './parse-config.js';
import type { CatId } from './stage-events.js';

/**
 * The cat manifest (`config/cats.json`): every cat, its outfits, the level
 * each outfit unlocks at and the clip states each outfit has. It is the single
 * source for the placeholder generator, the clip checker and the stage's clip
 * lookup, so clip paths are only ever built by the helpers in this file.
 */

/** Care actions a cat performs when it receives an item: eating, playing, grooming. */
export const CARE_CLIP_STATES = ['eat', 'play', 'groom'] as const;
export type CareClipState = (typeof CARE_CLIP_STATES)[number];

/** Looping clip states an outfit can have a clip for. */
export const CAT_CLIP_STATES = ['idle', 'dance', 'sad', ...CARE_CLIP_STATES] as const;
export type CatClipState = (typeof CAT_CLIP_STATES)[number];

/** Clip states every outfit must have; for any other state the stage borrows the default outfit's clip. */
export const REQUIRED_OUTFIT_STATES: readonly CatClipState[] = ['idle', 'dance', 'sad'];

/** Clip states the default outfit must also have, so every other outfit can borrow them. */
export const REQUIRED_DEFAULT_OUTFIT_STATES: readonly CatClipState[] = [
  ...REQUIRED_OUTFIT_STATES,
  ...CARE_CLIP_STATES,
];

/** The outfit every cat starts in, unlocked at level 1. */
export const DEFAULT_OUTFIT_ID = 'default';

/** Folder that holds every cat clip, relative to the repo root (and to the served URL root). */
export const CAT_CLIPS_DIR = 'assets/cats';

/** Clip of one cat in one outfit performing one state: `assets/cats/<catId>/<outfitId>/<state>.webm`. */
export function catClipPath(catId: CatId, outfitId: string, state: CatClipState): string {
  return `${CAT_CLIPS_DIR}/${catId}/${outfitId}/${state}.webm`;
}

/** The level-up clip, one per cat whatever its outfit: `assets/cats/<catId>/levelup.webm`. */
export function levelUpClipPath(catId: CatId): string {
  return `${CAT_CLIPS_DIR}/${catId}/levelup.webm`;
}

/** URL a clip is served at by core (and proxied by the dev stage): its path from the root. */
export function clipUrl(path: string): string {
  return `/${path}`;
}

const uniqueBy = <T>(items: readonly T[], key: (item: T) => unknown) =>
  new Set(items.map(key)).size === items.length;

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'colours are hex colours like "#F59E0B"');

/** The cat tile's border in an outfit: one colour, or the stops of a gradient. */
const outfitBorderSchema = z.union([hexColorSchema, z.array(hexColorSchema).min(2)]);
export type OutfitBorder = z.infer<typeof outfitBorderSchema>;

const outfitSchema = z.object({
  /** Folder name of the outfit's clips, so it must be a lower-case slug. */
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'outfit ids are lower-case slugs like "ao-hoodie"'),
  /** The cat level from which the cat wears this outfit; 1 for the default outfit. */
  unlockLevel: z.number().int().min(1),
  border: outfitBorderSchema,
  /** Clip states the outfit has a clip for. */
  states: z
    .array(z.enum(CAT_CLIP_STATES))
    .refine((states) => uniqueBy(states, (s) => s), 'states must be unique')
    .refine(
      (states) => REQUIRED_OUTFIT_STATES.every((s) => states.includes(s)),
      `states must include ${REQUIRED_OUTFIT_STATES.map((s) => `"${s}"`).join(', ')}`,
    ),
});
export type CatOutfit = z.infer<typeof outfitSchema>;

const catEntrySchema = z
  .object({
    id: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    name: z.string().min(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be a hex colour like "#F59E0B"'),
    outfits: z
      .array(outfitSchema)
      .min(1)
      .refine((outfits) => uniqueBy(outfits, (o) => o.id), 'outfit ids must be unique')
      .refine(
        (outfits) => outfits[0]?.id === DEFAULT_OUTFIT_ID && outfits[0].unlockLevel === 1,
        `outfits must start with "${DEFAULT_OUTFIT_ID}" at unlockLevel 1`,
      )
      .refine(
        (outfits) => outfits.every((o, i) => i === 0 || o.unlockLevel > (outfits[i - 1]?.unlockLevel ?? 0)),
        'outfits must be listed by strictly increasing unlockLevel',
      )
      .refine(
        (outfits) =>
          outfits[0]?.id !== DEFAULT_OUTFIT_ID ||
          REQUIRED_DEFAULT_OUTFIT_STATES.every((s) => outfits[0]?.states.includes(s)),
        `the "${DEFAULT_OUTFIT_ID}" outfit's states must include ${REQUIRED_DEFAULT_OUTFIT_STATES.map((s) => `"${s}"`).join(', ')}`,
      ),
    levelup: z.string(),
  })
  .refine((cat) => cat.levelup === levelUpClipPath(cat.id), {
    path: ['levelup'],
    message: 'levelup must follow the clip path convention "assets/cats/<catId>/levelup.webm"',
  });
export type CatManifestEntry = z.infer<typeof catEntrySchema>;

const catManifestSchema = z.object({
  cats: z
    .array(catEntrySchema)
    .length(4)
    .refine((cats) => uniqueBy(cats, (c) => c.id), 'cat ids must be unique'),
});
export type CatManifest = z.infer<typeof catManifestSchema>;

/** Validates the cat manifest; throws a readable error naming every invalid key. */
export function parseCatManifest(input: unknown, source = 'cats.json'): CatManifest {
  return parseConfig(catManifestSchema, input, source);
}

/** One clip the manifest expects to exist. */
export interface ExpectedClip {
  catId: CatId;
  /** `null` for the level-up clip, which is shared by every outfit. */
  outfitId: string | null;
  state: CatClipState | 'levelUp';
  /** Path relative to the repo root; also the served URL path without its leading `/`. */
  path: string;
}

/** Every clip the given cats need: one per outfit and state it lists, plus one level-up clip per cat. */
export function expectedClips(cats: readonly CatManifestEntry[]): ExpectedClip[] {
  return cats.flatMap((cat) => [
    ...cat.outfits.flatMap((outfit) =>
      outfit.states.map((state) => ({
        catId: cat.id,
        outfitId: outfit.id,
        state,
        path: catClipPath(cat.id, outfit.id, state),
      })),
    ),
    { catId: cat.id, outfitId: null, state: 'levelUp' as const, path: levelUpClipPath(cat.id) },
  ]);
}
