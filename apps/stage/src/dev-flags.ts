/**
 * Dev aids switched on by query parameters. The live URL (`/stage` on core)
 * carries none of them, so viewers never see guides, the debug panel or a
 * missing background.
 */
export interface DevFlags {
  /** `?guides=1`: draw the zones TikTok covers and the zone outlines. */
  guides: boolean;
  /** `?debug=1`: show the live event debug panel. */
  debug: boolean;
  /** `?transparent=1`: drop the stage background. */
  transparent: boolean;
}

export function readDevFlags(search: string): DevFlags {
  const params = new URLSearchParams(search);
  const on = (name: string) => params.get(name) === '1';
  return { guides: on('guides'), debug: on('debug'), transparent: on('transparent') };
}
