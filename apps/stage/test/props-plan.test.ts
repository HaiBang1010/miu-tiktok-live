import type { CatId } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { propChanges } from '../src/pixi/props-plan.js';

const prop = (itemId: string) => ({ itemId, url: `/assets/items/${itemId}.png` });
const shown = (entries: [CatId, string][]) => new Map<CatId, string>(entries);

describe('propChanges', () => {
  it('shows a new prop and keeps one already shown', () => {
    expect(
      propChanges(shown([[1, 'food-kibble']]), [
        { catId: 1, prop: prop('food-kibble') },
        { catId: 2, prop: prop('toy-yarn') },
      ]),
    ).toEqual({ clear: [], show: [{ catId: 2, prop: prop('toy-yarn') }] });
  });

  it('replaces a prop whose item changed, and clears one the presenter stopped showing', () => {
    expect(
      propChanges(
        shown([
          [1, 'food-kibble'],
          [2, 'toy-yarn'],
        ]),
        [
          { catId: 1, prop: prop('food-pate') },
          { catId: 2, prop: null },
        ],
      ),
    ).toEqual({ clear: [1, 2], show: [{ catId: 1, prop: prop('food-pate') }] });
  });

  it('clears the prop of a cat missing from the input', () => {
    expect(
      propChanges(
        shown([
          [1, 'food-kibble'],
          [3, 'grooming-spa'],
        ]),
        [{ catId: 1, prop: prop('food-kibble') }],
      ),
    ).toEqual({ clear: [3], show: [] });
  });
});
