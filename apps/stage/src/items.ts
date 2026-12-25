import { parseItemsConfig } from '@miu/shared';
import raw from '../../../config/items.json';

/** The item catalog, validated when the stage loads; the buffet effect draws the food pictures. */
export const items = parseItemsConfig(raw, 'config/items.json').items;
