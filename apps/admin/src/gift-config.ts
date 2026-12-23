import { parseGiftsConfig, parseItemsConfig, type KnownGift } from '@miu/shared';
import gifts from '../../../config/gifts.json';
import items from '../../../config/items.json';

/** The configured gifts the simulator offers, validated when admin loads. */
export const knownGifts: KnownGift[] = parseGiftsConfig(
  gifts,
  parseItemsConfig(items, 'config/items.json'),
  'config/gifts.json',
).knownGifts;
