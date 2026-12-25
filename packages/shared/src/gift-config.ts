import { z } from 'zod';
import { parseConfig } from './parse-config.js';
import { SLUG_PATTERN, uniqueBy } from './schema-helpers.js';

/**
 * The item catalog (`config/items.json`) and the gift rules (`config/gifts.json`).
 * A finished gift streak becomes one item for the giver's cat; see the gift
 * resolution in core. Item names are shown to viewers, so they are Vietnamese.
 */

/** Item categories that become a care action for one cat. */
export const CARE_CATEGORIES = ['food', 'toy', 'grooming'] as const;
export type CareCategory = (typeof CARE_CATEGORIES)[number];

/** Tiers of the care items, smallest gift first. */
export const ITEM_TIERS = [1, 2, 3, 4] as const;
const tierSchema = z.literal(ITEM_TIERS);

/** A gift id no config lists (configured ids are positive), so core treats the gift as unknown. */
export const UNKNOWN_GIFT_ID = 0;

const itemIdSchema = z.string().regex(SLUG_PATTERN, 'item ids are lower-case slugs like "food-salmon"');

const careItemSchema = z.object({
  id: itemIdSchema,
  category: z.enum(CARE_CATEGORIES),
  tier: tierSchema,
  /** Shown to viewers in the gift toast. */
  name: z.string().min(1),
});

/**
 * The background effects a room event can play behind the panels and cat
 * tiles while the four cats dance: falling fish, confetti with food rising,
 * slow sweeping disco lights. Each room event picks one in `config/items.json`.
 */
export const ROOM_EFFECTS = ['fishRain', 'buffet', 'disco'] as const;
export type RoomEffect = (typeof ROOM_EFFECTS)[number];

/** An item that makes all four cats react together; room events have no tier. */
const roomEventItemSchema = z.object({
  id: itemIdSchema,
  category: z.literal('roomEvent'),
  name: z.string().min(1),
  /** The background effect played while the cats dance. */
  effect: z.enum(ROOM_EFFECTS),
});

/** A room-event item: all four cats dance while its effect plays. */
export type RoomEventItem = z.infer<typeof roomEventItemSchema>;

const itemSchema = z.discriminatedUnion('category', [careItemSchema, roomEventItemSchema]);
export type Item = z.infer<typeof itemSchema>;

/** Folder of the item pictures, relative to the repo root (and to the served URL root). */
export const ITEM_PICTURES_DIR = 'assets/items';

/**
 * The picture of a food, toy or grooming item, shown next to the cat while its
 * care action plays: a 512×512 PNG with transparency named by the item id,
 * `assets/items/<itemId>.png`. Served by core at the same path from the root.
 */
export function itemPicturePath(itemId: string): string {
  return `${ITEM_PICTURES_DIR}/${itemId}.png`;
}

/** Folder of the room-event effect pictures, relative to the repo root (and to the served URL root). */
export const EFFECT_PICTURES_DIR = 'assets/effects';

/**
 * The pictures each room-event effect draws from `assets/effects/` (named by
 * what they show); the buffet also uses the food item pictures. Disco draws
 * shapes only. Every picture listed here is required by the clip checker.
 */
export const ROOM_EFFECT_PICTURES = {
  fishRain: ['fish'],
  buffet: ['confetti'],
  disco: [],
} as const satisfies Record<RoomEffect, readonly string[]>;

/** The name of a room-event effect picture, e.g. `fish`. */
export type EffectPicture = (typeof ROOM_EFFECT_PICTURES)[RoomEffect][number];

/** Every effect picture, each once: what `assets/effects/` must hold. */
export const EFFECT_PICTURES: readonly EffectPicture[] = [
  ...new Set<EffectPicture>(Object.values(ROOM_EFFECT_PICTURES).flat()),
];

/** A room-event effect picture: a 512×512 PNG with transparency, `assets/effects/<name>.png`. */
export function effectPicturePath(name: EffectPicture): string {
  return `${EFFECT_PICTURES_DIR}/${name}.png`;
}

/** Whether an item is a room event (all four cats react) rather than a care item for one cat. */
export function isRoomEvent(item: Item): item is RoomEventItem {
  return item.category === 'roomEvent';
}

const itemsConfigSchema = z.object({
  items: z
    .array(itemSchema)
    .refine((items) => uniqueBy(items, (i) => i.id), 'item ids must be unique')
    .refine(
      (items) =>
        CARE_CATEGORIES.every((category) =>
          ITEM_TIERS.every(
            (tier) => items.filter((i) => i.category === category && i.tier === tier).length === 1,
          ),
        ),
      'food, toy and grooming need exactly one item per category and tier (1–4)',
    )
    .refine((items) => items.some((i) => i.category === 'roomEvent'), 'at least one room event is needed'),
});
export type ItemsConfig = z.infer<typeof itemsConfigSchema>;

/** Validates the item catalog; throws a readable error naming every invalid key. */
export function parseItemsConfig(input: unknown, source = 'items.json'): ItemsConfig {
  return parseConfig(itemsConfigSchema, input, source);
}

const knownGiftSchema = z.object({
  /** TikTok's gift id. Positive, so the simulator's `UNKNOWN_GIFT_ID` is always an unknown gift. */
  giftId: z.number().int().positive(),
  /** TikTok's gift name, for the host and the admin simulator. */
  name: z.string().min(1),
  /** Diamonds per gift as TikTok prices it; the admin simulator sends this. Live gifts carry their own. */
  diamonds: z.number().int().positive(),
  itemId: itemIdSchema,
});
export type KnownGift = z.infer<typeof knownGiftSchema>;

/** Unknown gifts whose streak totals fall in `[minDiamonds, maxDiamonds]` get an item of `tier`. */
const tierBandSchema = z
  .object({
    tier: tierSchema,
    minDiamonds: z.number().int().positive(),
    maxDiamonds: z.number().int().positive(),
  })
  .refine((band) => band.minDiamonds <= band.maxDiamonds, {
    path: ['minDiamonds'],
    message: 'minDiamonds must not exceed maxDiamonds',
  });

const giftsConfigSchema = (itemIds: ReadonlySet<string>) =>
  z
    .object({
      knownGifts: z
        .array(knownGiftSchema)
        .refine((gifts) => uniqueBy(gifts, (g) => g.giftId), 'known gift ids must be unique')
        .superRefine((gifts, ctx) => {
          gifts.forEach((gift, i) => {
            if (!itemIds.has(gift.itemId)) {
              ctx.addIssue({
                code: 'custom',
                path: [i, 'itemId'],
                message: `unknown item id "${gift.itemId}"`,
              });
            }
          });
        }),
      /** The care category an unknown gift becomes, at the tier of its streak's diamonds. */
      unknownGiftCategory: z.enum(CARE_CATEGORIES),
      /** Diamond bands by streak total (diamonds × repeat count), lowest first. */
      tierBands: z
        .array(tierBandSchema)
        .min(1)
        .refine(
          (bands) => bands.every((band, i) => i === 0 || band.minDiamonds === (bands[i - 1]?.maxDiamonds ?? 0) + 1),
          'tier bands must be contiguous: each starts one diamond after the previous ends',
        ),
      /** A streak totalling this many diamonds or more is a room event. */
      roomEventMinDiamonds: z.number().int().positive(),
    })
    .refine((config) => (config.tierBands.at(-1)?.maxDiamonds ?? 0) + 1 === config.roomEventMinDiamonds, {
      path: ['tierBands'],
      message: 'the last tier band must end one diamond below the room-event threshold',
    });
export type GiftsConfig = z.infer<ReturnType<typeof giftsConfigSchema>>;

/** Validates the gift rules against the item catalog; throws a readable error naming every invalid key. */
export function parseGiftsConfig(input: unknown, items: ItemsConfig, source = 'gifts.json'): GiftsConfig {
  return parseConfig(giftsConfigSchema(new Set(items.items.map((i) => i.id))), input, source);
}

/** Everything gift resolution needs: the items and the gift rules. */
export interface GiftCatalog {
  items: Item[];
  rules: GiftsConfig;
}

/**
 * Diamonds per gift of the unknown gifts in a gift rain: the bottom of each
 * tier band and the room-event threshold, so a rain reaches every tier.
 */
export function giftRainUnknownDiamonds(rules: GiftsConfig): number[] {
  return [...rules.tierBands.map((band) => band.minDiamonds), rules.roomEventMinDiamonds];
}
