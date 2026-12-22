import { z } from 'zod';
import type { CatId } from './stage-events.js';

/**
 * The cat manifest (`config/cats.json`): every cat, its outfits and the clip
 * states it has. It is the single source for the placeholder generator, the
 * clip checker and the stage's clip lookup, so clip paths are only ever built
 * by the helpers in this file.
 */

/** Looping clip states each outfit has a clip for. `happy` arrives with care actions. */
export const CAT_CLIP_STATES = ['idle', 'dance', 'sad'] as const;
export type CatClipState = (typeof CAT_CLIP_STATES)[number];

/** The outfit every cat starts in. */
export const DEFAULT_OUTFIT_ID = 'default';

/** Folder that holds every cat clip, relative to the repo root (and to the served URL root). */
export const CAT_CLIPS_DIR = 'assets/cats';

/** Clip of one cat in one outfit performing one state: `assets/cats/<catId>/<outfitId>/<state>.webm`. */
export function catClipPath(catId: CatId, outfitId: string, state: CatClipState): string {
  return `${CAT_CLIPS_DIR}/${catId}/${outfitId}/${state}.webm`;
}

/** The level-up clip, one per cat whatever its outfit: `assets/cats/<catId>/levelup.webm`. */
export function levelupClipPath(catId: CatId): string {
  return `${CAT_CLIPS_DIR}/${catId}/levelup.webm`;
}

/** URL a clip is served at by core (and proxied by the dev stage): its path from the root. */
export function clipUrl(path: string): string {
  return `/${path}`;
}

const uniqueBy = <T>(items: readonly T[], key: (item: T) => unknown) =>
  new Set(items.map(key)).size === items.length;

const outfitSchema = z.object({
  /** Folder name of the outfit's clips, so it must be a lower-case slug. */
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'outfit ids are lower-case slugs like "ao-hoodie"'),
  /** Gift tier that unlocks the outfit; 0 for the default outfit. */
  tier: z.number().int().min(0).max(3),
});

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
        (outfits) => outfits.some((o) => o.id === DEFAULT_OUTFIT_ID && o.tier === 0),
        `outfits must include "${DEFAULT_OUTFIT_ID}" at tier 0`,
      ),
    states: z
      .array(z.enum(CAT_CLIP_STATES))
      .refine((states) => uniqueBy(states, (s) => s), 'states must be unique')
      .refine((states) => states.includes('idle'), 'states must include "idle"'),
    levelup: z.string(),
  })
  .refine((cat) => cat.levelup === levelupClipPath(cat.id), {
    path: ['levelup'],
    message: 'levelup must follow the clip path convention "assets/cats/<catId>/levelup.webm"',
  });
export type CatManifestEntry = z.infer<typeof catEntrySchema>;

export const catManifestSchema = z.object({
  cats: z
    .array(catEntrySchema)
    .length(4)
    .refine((cats) => uniqueBy(cats, (c) => c.id), 'cat ids must be unique'),
});
export type CatManifest = z.infer<typeof catManifestSchema>;

/** Validates the cat manifest; throws a readable error naming every invalid key. */
export function parseCatManifest(input: unknown, source = 'cats.json'): CatManifest {
  const parsed = catManifestSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid config ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

/** One clip the manifest expects to exist. */
export interface ExpectedClip {
  catId: CatId;
  /** `null` for the level-up clip, which is shared by every outfit. */
  outfitId: string | null;
  state: CatClipState | 'levelup';
  /** Path relative to the repo root; also the served URL path without its leading `/`. */
  path: string;
}

/** Every clip the given cats need: one per outfit and state, plus one level-up clip per cat. */
export function expectedClips(cats: readonly CatManifestEntry[]): ExpectedClip[] {
  return cats.flatMap((cat) => [
    ...cat.outfits.flatMap((outfit) =>
      cat.states.map((state) => ({
        catId: cat.id,
        outfitId: outfit.id,
        state,
        path: catClipPath(cat.id, outfit.id, state),
      })),
    ),
    { catId: cat.id, outfitId: null, state: 'levelup' as const, path: levelupClipPath(cat.id) },
  ]);
}
