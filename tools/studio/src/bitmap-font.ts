/**
 * A tiny 5×7 upper-case bitmap font, so placeholder clips can carry text
 * without an ffmpeg built with `drawtext` (Homebrew's ffmpeg has no freetype).
 * Vietnamese diacritics are drawn from the Unicode combining marks after NFD
 * decomposition, so "Miu Xám" renders as "MIU XÁM".
 */

const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
/** Rows kept above a glyph for up to two stacked marks, and below it for a dot. */
const ABOVE = 7;
const BELOW = 2;
/** Height of one line of text in font units. */
export const LINE_HEIGHT = ABOVE + GLYPH_HEIGHT + BELOW;

const GLYPHS: Record<string, string> = {
  A: '.###. #...# #...# ##### #...# #...# #...#',
  B: '####. #...# #...# ####. #...# #...# ####.',
  C: '.###. #...# #.... #.... #.... #...# .###.',
  D: '####. #...# #...# #...# #...# #...# ####.',
  Đ: '####. .#..# .#..# ###.# .#..# .#..# ####.',
  E: '##### #.... #.... ####. #.... #.... #####',
  F: '##### #.... #.... ####. #.... #.... #....',
  G: '.###. #...# #.... #.### #...# #...# .###.',
  H: '#...# #...# #...# ##### #...# #...# #...#',
  I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
  J: '..### ...#. ...#. ...#. #..#. #..#. .##..',
  K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
  L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
  N: '#...# ##..# #.#.# #..## #...# #...# #...#',
  O: '.###. #...# #...# #...# #...# #...# .###.',
  P: '####. #...# #...# ####. #.... #.... #....',
  Q: '.###. #...# #...# #...# #.#.# #..#. .##.#',
  R: '####. #...# #...# ####. #.#.. #..#. #...#',
  S: '.#### #.... #.... .###. ....# ....# ####.',
  T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.',
  V: '#...# #...# #...# #...# #...# .#.#. ..#..',
  W: '#...# #...# #...# #.#.# #.#.# #.#.# .#.#.',
  X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
  Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
  Z: '##### ....# ...#. ..#.. .#... #.... #####',
  '0': '.###. #...# #..## #.#.# ##..# #...# .###.',
  '1': '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
  '2': '.###. #...# ....# ...#. ..#.. .#... #####',
  '3': '####. ....# ....# .###. ....# ....# ####.',
  '4': '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
  '5': '##### #.... ####. ....# ....# #...# .###.',
  '6': '.###. #.... #.... ####. #...# #...# .###.',
  '7': '##### ....# ...#. ..#.. .#... .#... .#...',
  '8': '.###. #...# #...# .###. #...# #...# .###.',
  '9': '.###. #...# #...# .#### ....# ....# .###.',
  ' ': '..... ..... ..... ..... ..... ..... .....',
  '-': '..... ..... ..... .###. ..... ..... .....',
  '.': '..... ..... ..... ..... ..... .##.. .##..',
  '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..',
  '?': '.###. #...# ....# ...#. ..#.. ..... ..#..',
};

/** Combining marks drawn above the glyph (stacked when there are two). */
const MARKS_ABOVE: Record<string, string> = {
  '\u0301': '...#. ..#..', // acute
  '\u0300': '.#... ..#..', // grave
  '\u0309': '.##.. ...#. ..#..', // hook above
  '\u0303': '.##.# #.##.', // tilde
  '\u0302': '..#.. .#.#.', // circumflex
  '\u0306': '#...# .###.', // breve
};
const DOT_BELOW = '\u0323';
const HORN = '\u031B';

function bitmap(rows: string): boolean[][] {
  return rows.split(' ').map((row) => [...row].map((c) => c === '#'));
}

/** Letters and marks of `text` the font cannot draw (they would show as "?"), each listed once. */
export function unsupportedChars(text: string): string[] {
  const missing = new Set<string>();
  for (const char of text.normalize('NFD').toUpperCase()) {
    const known = /\p{M}/u.test(char)
      ? char in MARKS_ABOVE || char === DOT_BELOW || char === HORN
      : char in GLYPHS;
    if (!known) missing.add(char);
  }
  return [...missing];
}

export interface TextBitmap {
  width: number;
  height: number;
  /** `pixels[y][x]` is true where the text is inked. */
  pixels: boolean[][];
}

/** Renders one line of text in font units (one unit per pixel). */
export function renderText(text: string): TextBitmap {
  // Split into base letters, each with the combining marks that follow it.
  const letters: { base: string; marks: string[] }[] = [];
  for (const char of text.normalize('NFD').toUpperCase()) {
    if (/\p{M}/u.test(char)) letters.at(-1)?.marks.push(char);
    else letters.push({ base: char, marks: [] });
  }

  const width = Math.max(0, letters.length * (GLYPH_WIDTH + 1) - 1);
  const pixels = Array.from({ length: LINE_HEIGHT }, () => new Array<boolean>(width).fill(false));
  const ink = (x: number, y: number) => {
    const row = pixels[y];
    if (row && x >= 0 && x < width) row[x] = true;
  };
  const draw = (rows: boolean[][], left: number, top: number) =>
    rows.forEach((row, y) => row.forEach((on, x) => on && ink(left + x, top + y)));

  letters.forEach(({ base, marks }, i) => {
    const left = i * (GLYPH_WIDTH + 1);
    draw(bitmap(GLYPHS[base] ?? GLYPHS['?'] ?? ''), left, ABOVE);
    let top = ABOVE - 1;
    for (const mark of marks) {
      if (mark === DOT_BELOW) {
        ink(left + 2, ABOVE + GLYPH_HEIGHT + 1);
      } else if (mark === HORN) {
        ink(left + GLYPH_WIDTH, ABOVE);
        ink(left + GLYPH_WIDTH, ABOVE - 1);
      } else {
        const rows = MARKS_ABOVE[mark];
        if (!rows) continue;
        const shape = bitmap(rows);
        top -= shape.length;
        draw(shape, left, top);
        top -= 1;
      }
    }
  });

  return { width, height: LINE_HEIGHT, pixels };
}
