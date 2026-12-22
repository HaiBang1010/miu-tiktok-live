/**
 * Character counting as viewers see it: text is NFC-normalised and split into
 * user-perceived characters (grapheme clusters), so a Vietnamese letter with
 * its diacritics, or an emoji built from several code points, counts once.
 * Core's question length check and the stage's text sizing and nickname
 * truncation all count this way.
 */

const graphemeSegmenter = new Intl.Segmenter('vi', { granularity: 'grapheme' });

function graphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text.normalize('NFC')), (s) => s.segment);
}

/** How many characters the text shows on screen. */
export function displayLength(text: string): number {
  return graphemes(text).length;
}

/** Cuts text longer than `max` characters to `max` characters plus "…"; shorter text is kept as is. */
export function truncateDisplay(text: string, max: number): string {
  const chars = graphemes(text);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text;
}
