/** Random source in [0, 1), injected so random game choices can be seeded in tests. */
export type Random = () => number;

export const systemRandom: Random = () => Math.random();
