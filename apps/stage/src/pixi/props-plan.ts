import type { CatId } from '@miu/shared';
import type { PropView } from '../presenter';

/** What the props layer must change to match the presenter. */
export interface PropChanges {
  /** Cats whose prop goes away, in the order first shown: ended, replaced, or the cat is no longer given. */
  clear: CatId[];
  /** Props to show, in input order: new, or replacing one cleared. */
  show: { catId: CatId; prop: PropView }[];
}

/**
 * Compares the item each cat shows (`shown`) with the presenter's props
 * (`slots`): a prop of the same item stays, a different item replaces it, and a
 * cat with no prop, or missing from `slots`, has its prop cleared.
 */
export function propChanges(
  shown: ReadonlyMap<CatId, string>,
  slots: readonly { catId: CatId; prop: PropView | null }[],
): PropChanges {
  const wanted = new Map(slots.map((slot) => [slot.catId, slot.prop?.itemId ?? null]));
  return {
    clear: [...shown].filter(([catId, itemId]) => wanted.get(catId) !== itemId).map(([catId]) => catId),
    show: slots.flatMap(({ catId, prop }) => (prop && shown.get(catId) !== prop.itemId ? [{ catId, prop }] : [])),
  };
}
