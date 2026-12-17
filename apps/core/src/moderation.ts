/**
 * Banned-word masking for any user text shown on the overlay (nicknames, chat).
 * Matching ignores case and Vietnamese diacritics and respects word boundaries,
 * so "đm" also catches "ĐM" and "dm", but not the same letters inside a longer word.
 */

function foldChar(char: string): string {
  return char
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function fold(text: string): string {
  return Array.from(text, foldChar).join('');
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function createSanitizer(bannedWords: readonly string[]) {
  const needles = bannedWords.map(fold).filter((w) => w.length > 0);

  return function sanitize(text: string): string {
    if (needles.length === 0 || text.length === 0) return text;

    // Fold char by char and remember which original char each folded char came from.
    const chars = Array.from(text);
    let folded = '';
    const origin: number[] = [];
    chars.forEach((char, index) => {
      const f = foldChar(char);
      folded += f;
      // One entry per UTF-16 unit, because indexOf below works in UTF-16 units (emoji = 2).
      for (let unit = 0; unit < f.length; unit++) origin.push(index);
    });

    const masked = new Set<number>();
    for (const needle of needles) {
      let from = 0;
      for (;;) {
        const at = folded.indexOf(needle, from);
        if (at === -1) break;
        const end = at + needle.length;
        const before = folded[at - 1];
        const after = folded[end];
        const isWord =
          (before === undefined || !LETTER_OR_DIGIT.test(before)) &&
          (after === undefined || !LETTER_OR_DIGIT.test(after));
        if (isWord) {
          for (let i = at; i < end; i++) masked.add(origin[i] ?? -1);
        }
        from = at + 1;
      }
    }

    if (masked.size === 0) return text;
    return chars.map((char, index) => (masked.has(index) ? '*' : char)).join('');
  };
}

export type Sanitize = ReturnType<typeof createSanitizer>;
