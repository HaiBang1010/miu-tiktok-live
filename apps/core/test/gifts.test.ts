import { parseGiftsConfig, parseItemsConfig, type GiftCatalog } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { resolveGift } from '../src/game/gifts.js';

const items = parseItemsConfig({
  items: [
    { id: 'kibble', category: 'food', tier: 1, name: 'hạt khô' },
    { id: 'pate', category: 'food', tier: 2, name: 'pate' },
    { id: 'salmon', category: 'food', tier: 3, name: 'cá hồi' },
    { id: 'platter', category: 'food', tier: 4, name: 'mâm hải sản' },
    { id: 'yarn', category: 'toy', tier: 1, name: 'cuộn len' },
    { id: 'wand', category: 'toy', tier: 2, name: 'cần câu lông' },
    { id: 'box', category: 'toy', tier: 3, name: 'hộp carton' },
    { id: 'tower', category: 'toy', tier: 4, name: 'tháp cào móng' },
    { id: 'petting', category: 'grooming', tier: 1, name: 'vuốt ve' },
    { id: 'brushing', category: 'grooming', tier: 2, name: 'chải lông' },
    { id: 'bath', category: 'grooming', tier: 3, name: 'tắm bọt' },
    { id: 'spa', category: 'grooming', tier: 4, name: 'spa' },
    { id: 'fish-rain', category: 'roomEvent', name: 'Mưa cá', effect: 'fishRain' },
    { id: 'buffet', category: 'roomEvent', name: 'Tiệc buffet', effect: 'buffet' },
    { id: 'disco', category: 'roomEvent', name: 'Disco', effect: 'disco' },
  ],
});

const catalog: GiftCatalog = {
  items: items.items,
  rules: parseGiftsConfig(
    {
      knownGifts: [
        { giftId: 5655, name: 'Rose', diamonds: 1, itemId: 'kibble' },
        { giftId: 5487, name: 'Finger Heart', diamonds: 5, itemId: 'yarn' },
        { giftId: 7168, name: 'Money Gun', diamonds: 500, itemId: 'spa' },
      ],
      unknownGiftCategory: 'food',
      tierBands: [
        { tier: 1, minDiamonds: 1, maxDiamonds: 9 },
        { tier: 2, minDiamonds: 10, maxDiamonds: 99 },
        { tier: 3, minDiamonds: 100, maxDiamonds: 499 },
        { tier: 4, minDiamonds: 500, maxDiamonds: 2999 },
      ],
      roomEventMinDiamonds: 3000,
    },
    items,
  ),
};

const UNKNOWN = 999;

describe('resolveGift', () => {
  it.each([
    ['a Rose', 5655, 1, 1, 'kibble'],
    ['a Finger Heart streak of 10', 5487, 5, 10, 'yarn'],
    ['a Money Gun', 7168, 500, 1, 'spa'],
    // A known gift keeps its item whatever its streak total below the threshold.
    ['a Money Gun streak of 5 (2,500 diamonds)', 7168, 500, 5, 'spa'],
  ])('gives the configured item for %s', (_name, giftId, diamonds, repeatCount, itemId) => {
    expect(resolveGift({ giftId, diamonds, repeatCount }, catalog, 0).id).toBe(itemId);
  });

  it.each([
    [0, 1, 'kibble'],
    [1, 1, 'kibble'],
    [9, 1, 'kibble'],
    [10, 1, 'pate'],
    [99, 1, 'pate'],
    [100, 1, 'salmon'],
    [499, 1, 'salmon'],
    [500, 1, 'platter'],
    [2999, 1, 'platter'],
    // The band follows the streak total: diamonds × repeat count.
    [3, 3, 'kibble'],
    [3, 4, 'pate'],
    [50, 10, 'platter'],
  ])('gives an unknown gift of %i diamonds × %i the food item of its tier band', (diamonds, repeatCount, itemId) => {
    expect(resolveGift({ giftId: UNKNOWN, diamonds, repeatCount }, catalog, 0)).toMatchObject({
      id: itemId,
      category: 'food',
    });
  });

  it.each([
    ['an unknown gift at the threshold', UNKNOWN, 3000, 1],
    ['an unknown gift above the threshold', UNKNOWN, 34999, 1],
    ['an unknown gift streak reaching the threshold', UNKNOWN, 1000, 3],
    ['a known gift streak reaching the threshold', 7168, 500, 6],
    ['a Rose streak of 3,000', 5655, 1, 3000],
  ])('makes %s a room event', (_name, giftId, diamonds, repeatCount) => {
    expect(resolveGift({ giftId, diamonds, repeatCount }, catalog, 0)).toEqual({
      id: 'fish-rain',
      category: 'roomEvent',
      name: 'Mưa cá',
      effect: 'fishRain',
    });
  });

  it('rotates through the room events, starting over after the last', () => {
    const roomEvent = (turn: number) =>
      resolveGift({ giftId: UNKNOWN, diamonds: 5000, repeatCount: 1 }, catalog, turn).id;
    expect([0, 1, 2, 3, 4].map(roomEvent)).toEqual(['fish-rain', 'buffet', 'disco', 'fish-rain', 'buffet']);
  });

  it('gives a gift under the threshold the same item whatever the room-event turn', () => {
    expect(resolveGift({ giftId: UNKNOWN, diamonds: 10, repeatCount: 1 }, catalog, 2).id).toBe('pate');
  });
});
