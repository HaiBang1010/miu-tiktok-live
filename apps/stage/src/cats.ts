import type { CatId, CatView } from '@miu/shared';

/** A cat's display name, or its id when the snapshot has no such cat. */
export function catName(cats: readonly CatView[], catId: CatId): string {
  return cats.find((c) => c.id === catId)?.name ?? String(catId);
}
