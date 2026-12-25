import { describe, expect, it } from 'vitest';
import { parseStageConfig } from '@miu/shared';
import shipped from '../../../config/stage.json';
import game from '../../../config/game.json';

describe('stage config', () => {
  it('loads the shipped config/stage.json: three toasts at once, about three seconds each, six waiting', () => {
    expect(parseStageConfig(shipped).toasts).toEqual({ maxVisible: 3, seconds: 3, maxQueued: 6 });
  });

  it('plays a level-up clip for as long as the 4-second placeholder clip', () => {
    expect(parseStageConfig(shipped).catClips).toEqual({ levelUpClipSeconds: 4 });
  });

  it("pops a 96px item picture into the clip square's bottom-right corner, 8px in, from 40% size over a quarter second", () => {
    expect(parseStageConfig(shipped).props).toEqual({ size: 96, margin: 8, popInMs: 250, popInFrom: 0.4 });
  });

  it('fades room-event effects in and out, rains 26 pictures and sweeps 5 disco beams once every 6 seconds', () => {
    const { effects } = parseStageConfig(shipped);
    expect(effects.fadeMs).toBe(400);
    expect(effects.particles).toEqual({
      count: 26,
      size: { min: 90, max: 150 },
      speed: { min: 260, max: 460 },
      staggerMs: 1600,
    });
    expect(effects.disco).toMatchObject({ beams: 5, sweepSeconds: 6, hueSeconds: 9 });
  });

  const props = shipped.props;
  const effects = shipped.effects;
  const particles = effects.particles;
  const disco = effects.disco;

  it.each([
    ['a missing props section', { ...shipped, props: undefined }],
    ['a zero prop size', { ...shipped, props: { ...props, size: 0 } }],
    ['a negative prop margin', { ...shipped, props: { ...props, margin: -1 } }],
    ['a missing prop pop-in time', { ...shipped, props: { size: 96, margin: 8, popInFrom: 0.4 } }],
    ['a prop popping in from above full size', { ...shipped, props: { ...props, popInFrom: 1.5 } }],
    ['a missing effects section', { ...shipped, effects: undefined }],
    ['a negative effect fade', { ...shipped, effects: { ...effects, fadeMs: -1 } }],
    ['no effect particles', { ...shipped, effects: { ...effects, particles: { ...particles, count: 0 } } }],
    [
      'a particle size range upside down',
      { ...shipped, effects: { ...effects, particles: { ...particles, size: { min: 150, max: 90 } } } },
    ],
    [
      'a particle speed range upside down',
      { ...shipped, effects: { ...effects, particles: { ...particles, speed: { min: 460, max: 260 } } } },
    ],
    ['no disco beams', { ...shipped, effects: { ...effects, disco: { ...disco, beams: 0 } } }],
    [
      'a disco sweep fast enough to flash',
      { ...shipped, effects: { ...effects, disco: { ...disco, sweepSeconds: 0.5 } } },
    ],
    ['a disco beam without layers', { ...shipped, effects: { ...effects, disco: { ...disco, beamLayers: [] } } }],
    [
      'a disco beam layer brighter than opaque',
      { ...shipped, effects: { ...effects, disco: { ...disco, beamLayers: [{ halfWidth: 0.2, alpha: 2 }] } } },
    ],
    ['a missing toasts section', { ...shipped, toasts: undefined }],
    ['no visible toasts', { ...shipped, toasts: { maxVisible: 0, seconds: 3, maxQueued: 6 } }],
    ['a fractional toast cap', { ...shipped, toasts: { maxVisible: 2.5, seconds: 3, maxQueued: 6 } }],
    ['a zero toast time', { ...shipped, toasts: { maxVisible: 3, seconds: 0, maxQueued: 6 } }],
    ['a missing toast queue cap', { ...shipped, toasts: { maxVisible: 3, seconds: 3 } }],
    ['a negative toast queue cap', { ...shipped, toasts: { maxVisible: 3, seconds: 3, maxQueued: -1 } }],
    ['a missing catClips section', { ...shipped, catClips: undefined }],
    ['a zero level-up clip time', { ...shipped, catClips: { levelUpClipSeconds: 0 } }],
  ])('rejects %s', (_name, input) => {
    expect(() => parseStageConfig(input)).toThrow(/Invalid config stage\.json/);
  });
});

describe('stage config: layout', () => {
  const { layout } = parseStageConfig(shipped);

  it('keeps the 1080×1920 stage with the safe area TikTok leaves uncovered', () => {
    expect(layout.stage).toEqual({ width: 1080, height: 1920 });
    expect(layout.safeArea).toEqual({ top: 160, right: 160, bottom: 480, left: 48 });
  });
});

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

describe('stage config: shipped zones', () => {
  const { layout } = parseStageConfig(shipped);
  const zones = Object.entries(layout.zones) as [string, Rect][];

  it.each(zones)('puts the %s zone inside the safe area', (_name, zone) => {
    expect(zone.x).toBeGreaterThanOrEqual(48);
    expect(zone.y).toBeGreaterThanOrEqual(160);
    expect(zone.x + zone.width).toBeLessThanOrEqual(1080 - 160);
    expect(zone.y + zone.height).toBeLessThanOrEqual(1920 - 480);
  });

  it('never lets two zones overlap', () => {
    for (const [i, [nameA, a]] of zones.entries()) {
      for (const [nameB, b] of zones.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `${nameA} overlaps ${nameB}`).toBe(true);
      }
    }
  });

  it('stacks header, content, toast strip and cat tiles from top to bottom', () => {
    const { header, content, toastStrip, catGrid } = layout.zones;
    expect(header.y).toBeLessThan(content.y);
    expect(content.y).toBeLessThan(toastStrip.y);
    expect(toastStrip.y).toBeLessThan(catGrid.y);
  });

  it('fits a 2×2 grid of cat tiles about 428×300 each', () => {
    const { catGrid, catTileGap } = { catGrid: layout.zones.catGrid, catTileGap: layout.catTileGap };
    expect((catGrid.width - catTileGap) / 2).toBe(428);
    expect((catGrid.height - catTileGap) / 2).toBe(300);
  });
});

describe('stage config: broken layouts', () => {
  const withZone = (name: string, zone: Partial<Rect>) => ({
    ...shipped,
    layout: {
      ...shipped.layout,
      zones: {
        ...shipped.layout.zones,
        [name]: { ...shipped.layout.zones[name as keyof typeof shipped.layout.zones], ...zone },
      },
    },
  });

  it.each([
    ['a header reaching into the top margin', withZone('header', { y: 100 }), /header.*safe area/],
    ['a zone under the right-side buttons', withZone('content', { width: 900 }), /content.*safe area/],
    ['cat tiles in the comment area', withZone('catGrid', { height: 700 }), /catGrid.*safe area/],
    ['a zone left of the left margin', withZone('toastStrip', { x: 0 }), /toastStrip.*safe area/],
    ['a toast strip over the content', withZone('toastStrip', { y: 600 }), /content.*toastStrip.*overlap/],
    ['content over the cat tiles', withZone('content', { height: 600 }), /content.*catGrid.*overlap/],
  ])('rejects %s', (_name, input, message) => {
    expect(() => parseStageConfig(input)).toThrow(/Invalid config stage\.json/);
    expect(() => parseStageConfig(input)).toThrow(message);
  });

  it('rejects a cat tile gap that leaves no room for the tiles', () => {
    const input = { ...shipped, layout: { ...shipped.layout, catTileGap: 900 } };
    expect(() => parseStageConfig(input)).toThrow(/catTileGap/);
  });
});

describe('stage config: background', () => {
  it('ships a placeholder gradient background', () => {
    const { background } = parseStageConfig(shipped).layout;
    expect(background.from).toMatch(/^#[0-9a-f]{6}$/i);
    expect(background.to).toMatch(/^#[0-9a-f]{6}$/i);
    expect(background.angle).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ['a colour that is not hex', { from: 'red', to: '#000000', angle: 180 }],
    ['a missing end colour', { from: '#000000', angle: 180 }],
    ['an angle past a full turn', { from: '#000000', to: '#000000', angle: 400 }],
  ])('rejects %s', (_name, background) => {
    const input = { ...shipped, layout: { ...shipped.layout, background } };
    expect(() => parseStageConfig(input)).toThrow(/background/);
  });
});

describe('stage config: content zone', () => {
  it('loads the shipped readability rules and how many players each view lists', () => {
    expect(parseStageConfig(shipped).content).toEqual({
      pageSeconds: 8,
      nicknameMaxChars: 16,
      largePromptMaxChars: 38,
      urgentSeconds: 5,
      fastestPlayers: 3,
      leaderboardPlayers: 5,
      summaryPlayers: 3,
    });
  });

  it.each([
    ['a missing content section', { ...shipped, content: undefined }],
    ['a zero nickname length', { ...shipped, content: { ...shipped.content, nicknameMaxChars: 0 } }],
    ['a fractional player count', { ...shipped, content: { ...shipped.content, fastestPlayers: 1.5 } }],
    ['a missing page time', { ...shipped, content: { ...shipped.content, pageSeconds: undefined } }],
    ['a zero page time', { ...shipped, content: { ...shipped.content, pageSeconds: 0 } }],
  ])('rejects %s', (_name, input) => {
    expect(() => parseStageConfig(input)).toThrow(/Invalid config stage\.json/);
  });
});

describe('stage config: question size', () => {
  // The question's text box while answering: the content zone minus the panel's
  // 24px side padding and the 136px kept free for the ring countdown (styles.css).
  const textBoxWidth = shipped.layout.zones.content.width - 2 * 24 - 136;
  // Budget per character at the heavy (800) question weight, word-wrap slack
  // included: 0.625em. Heavy system-ui Vietnamese text measures about 0.49em;
  // Be Vietnam Pro is wider.
  const charsPerLine = (fontPx: number) => Math.floor(textBoxWidth / (fontPx * 0.625));

  it('leaves a 688px text box beside the ring countdown', () => {
    expect(textBoxWidth).toBe(688);
  });

  it('rejects at load any question longer than three lines at the small size (44px)', () => {
    expect(charsPerLine(44)).toBe(25);
    expect(game.questions.maxPromptLength).toBe(3 * charsPerLine(44));
  });

  it('draws a question at the large size (56px) only while it fits two lines, so the choices and hint still fit below', () => {
    expect(charsPerLine(56)).toBe(19);
    expect(parseStageConfig(shipped).content.largePromptMaxChars).toBe(2 * charsPerLine(56));
    expect(parseStageConfig(shipped).content.largePromptMaxChars).toBeLessThan(
      game.questions.maxPromptLength,
    );
  });
});
