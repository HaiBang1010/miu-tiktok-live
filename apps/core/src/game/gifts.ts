import type { GiftCatalog, Item } from '@miu/shared';

/** A gift streak that has ended: what decides its item. */
export interface FinishedGift {
  giftId: number;
  /** Diamonds per gift. */
  diamonds: number;
  repeatCount: number;
}

/**
 * The item a finished gift streak becomes. A streak totalling the room-event
 * threshold or more (diamonds × repeat count) is a room event, picked in
 * rotation by `roomEventTurn` (how many room events came before). Below it, a
 * known gift gets its configured item, and an unknown gift gets the
 * unknown-gift category's item at the tier band of its streak total (a total
 * below the first band counts as the first band).
 */
export function resolveGift(gift: FinishedGift, catalog: GiftCatalog, roomEventTurn: number): Item {
  const { items, gifts } = catalog;
  const total = gift.diamonds * gift.repeatCount;

  if (total >= gifts.roomEventMinDiamonds) {
    const roomEvents = items.filter((item) => item.category === 'roomEvent');
    return pick(roomEvents[roomEventTurn % roomEvents.length], 'room event');
  }

  const known = gifts.knownGifts.find((g) => g.giftId === gift.giftId);
  if (known) return pick(items.find((item) => item.id === known.itemId), `item ${known.itemId}`);

  const band = gifts.tierBands.find((b) => total <= b.maxDiamonds) ?? gifts.tierBands.at(-1);
  const tier = band?.tier ?? 1;
  return pick(
    items.find((item) => item.category === gifts.unknownGiftCategory && item.tier === tier),
    `${gifts.unknownGiftCategory} item of tier ${tier}`,
  );
}

/** The validated catalog guarantees every lookup above finds its item. */
function pick(item: Item | undefined, what: string): Item {
  if (!item) throw new Error(`the gift catalog has no ${what}`);
  return item;
}
