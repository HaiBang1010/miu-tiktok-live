import { giftRainUnknownDiamonds, isRoomEvent, parseGiftsConfig, parseItemsConfig, UNKNOWN_GIFT_ID } from '@miu/shared';
import { readGiftCatalog } from '@miu/shared/config-files';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../src/config.js';
import { resolveGift } from '../src/game/gifts.js';

const items = {
  items: [
    { id: 'food-1', category: 'food', tier: 1, name: 'hạt khô' },
    { id: 'food-2', category: 'food', tier: 2, name: 'pate' },
    { id: 'food-3', category: 'food', tier: 3, name: 'cá hồi' },
    { id: 'food-4', category: 'food', tier: 4, name: 'mâm hải sản' },
    { id: 'toy-1', category: 'toy', tier: 1, name: 'cuộn len' },
    { id: 'toy-2', category: 'toy', tier: 2, name: 'cần câu lông' },
    { id: 'toy-3', category: 'toy', tier: 3, name: 'hộp carton' },
    { id: 'toy-4', category: 'toy', tier: 4, name: 'tháp cào móng' },
    { id: 'grooming-1', category: 'grooming', tier: 1, name: 'vuốt ve' },
    { id: 'grooming-2', category: 'grooming', tier: 2, name: 'chải lông' },
    { id: 'grooming-3', category: 'grooming', tier: 3, name: 'tắm bọt' },
    { id: 'grooming-4', category: 'grooming', tier: 4, name: 'spa' },
    { id: 'room-1', category: 'roomEvent', name: 'Mưa cá', effect: 'fishRain' },
  ],
};

const bands = [
  { tier: 1, minDiamonds: 1, maxDiamonds: 9 },
  { tier: 2, minDiamonds: 10, maxDiamonds: 99 },
  { tier: 3, minDiamonds: 100, maxDiamonds: 499 },
  { tier: 4, minDiamonds: 500, maxDiamonds: 2999 },
];

const gifts = {
  knownGifts: [{ giftId: 5655, name: 'Rose', diamonds: 1, itemId: 'food-1' }],
  unknownGiftCategory: 'food',
  tierBands: bands,
  roomEventMinDiamonds: 3000,
};

describe('items config', () => {
  it('accepts food, toy and grooming items in tiers 1–4 and room events without a tier', () => {
    const parsed = parseItemsConfig(items);
    expect(parsed.items).toHaveLength(13);
    expect(parsed.items.at(-1)).toEqual({ id: 'room-1', category: 'roomEvent', name: 'Mưa cá', effect: 'fishRain' });
  });

  it.each([
    ['a duplicate item id', { items: [...items.items, { ...items.items[0] }] }, 'unique'],
    [
      'a tier outside 1–4',
      { items: [...items.items, { id: 'food-5', category: 'food', tier: 5, name: 'x' }] },
      'tier',
    ],
    [
      'two items for one category and tier',
      { items: [...items.items, { id: 'food-1b', category: 'food', tier: 1, name: 'x' }] },
      'one item per category and tier',
    ],
    [
      'a missing tier',
      { items: items.items.filter((i) => i.id !== 'toy-3') },
      'one item per category and tier',
    ],
    ['no room event', { items: items.items.filter((i) => i.category !== 'roomEvent') }, 'room event'],
    [
      'a room event without an effect',
      { items: [...items.items, { id: 'room-2', category: 'roomEvent', name: 'x' }] },
      'effect',
    ],
    [
      'a room event with an unknown effect',
      { items: [...items.items, { id: 'room-2', category: 'roomEvent', name: 'x', effect: 'fireworks' }] },
      'effect',
    ],
    [
      'an unknown category',
      { items: [...items.items, { id: 'hat-1', category: 'outfit', tier: 1, name: 'x' }] },
      'category',
    ],
  ])('rejects %s', (_name, input, message) => {
    expect(() => parseItemsConfig(input, 'items.json')).toThrow(
      new RegExp(`Invalid config items\\.json[\\s\\S]*${message}`),
    );
  });
});

describe('gifts config', () => {
  const catalog = parseItemsConfig(items);

  it('accepts known gifts, contiguous diamond bands and the room-event threshold', () => {
    expect(parseGiftsConfig(gifts, catalog)).toEqual(gifts);
  });

  it.each([
    [
      'a known gift mapped to an unknown item id',
      { ...gifts, knownGifts: [{ giftId: 5655, name: 'Rose', diamonds: 1, itemId: 'cake' }] },
      'unknown item id "cake"',
    ],
    [
      'a known gift listed twice',
      { ...gifts, knownGifts: [...gifts.knownGifts, ...gifts.knownGifts] },
      'gift ids must be unique',
    ],
    [
      'overlapping bands',
      { ...gifts, tierBands: [bands[0], { ...bands[1], minDiamonds: 9 }, bands[2], bands[3]] },
      'contiguous',
    ],
    [
      'a gap between bands',
      { ...gifts, tierBands: [bands[0], { ...bands[1], minDiamonds: 11 }, bands[2], bands[3]] },
      'contiguous',
    ],
    [
      'a band ending away from the room-event threshold',
      { ...gifts, roomEventMinDiamonds: 5000 },
      'room-event threshold',
    ],
    [
      'a band whose minimum exceeds its maximum',
      { ...gifts, tierBands: [{ tier: 1, minDiamonds: 9, maxDiamonds: 1 }] },
      'minDiamonds',
    ],
    ['unknown gifts counted as a room event', { ...gifts, unknownGiftCategory: 'roomEvent' }, 'unknownGiftCategory'],
  ])('rejects %s', (_name, input, message) => {
    expect(() => parseGiftsConfig(input, catalog, 'gifts.json')).toThrow(
      new RegExp(`Invalid config gifts\\.json[\\s\\S]*${message}`),
    );
  });

  it('loads the shipped config/items.json and config/gifts.json', () => {
    const shipped = readGiftCatalog(ROOT_DIR);
    expect(shipped.items.filter((i) => i.category === 'roomEvent').map((i) => i.name)).toEqual([
      'Mưa cá',
      'Tiệc buffet',
      'Disco',
    ]);
    expect(shipped.items.flatMap((i) => (i.category === 'roomEvent' ? [i.effect] : []))).toEqual([
      'fishRain',
      'buffet',
      'disco',
    ]);
    expect(shipped.rules.tierBands).toEqual(bands);
    expect(shipped.rules.roomEventMinDiamonds).toBe(3000);
    expect(shipped.rules.unknownGiftCategory).toBe('food');
  });

  it('lets the admin gift simulator reach every food, toy and grooming item in the shipped config', () => {
    const shipped = readGiftCatalog(ROOT_DIR);
    // What the simulator can send: each known gift once, and unknown gifts at each tier band.
    const sent = [
      ...shipped.rules.knownGifts.map((g) => ({ giftId: g.giftId, diamonds: g.diamonds, repeatCount: 1 })),
      ...giftRainUnknownDiamonds(shipped.rules).map((diamonds) => ({ giftId: UNKNOWN_GIFT_ID, diamonds, repeatCount: 1 })),
    ];
    const reached = new Set(sent.map((gift) => resolveGift(gift, shipped, 0).id));
    const careItems = shipped.items.filter((i) => !isRoomEvent(i)).map((i) => i.id);
    expect(careItems.filter((id) => !reached.has(id))).toEqual([]);
  });
});
