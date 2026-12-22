import { describe, expect, it } from 'vitest';
import { parseStageConfig } from '@miu/shared';
import shipped from '../../../config/stage.json';

describe('stage config', () => {
  it('loads the shipped config/stage.json: three toasts at once, about three seconds each', () => {
    expect(parseStageConfig(shipped).toasts).toEqual({ maxVisible: 3, seconds: 3 });
  });

  it('plays a level-up clip for as long as the 4-second placeholder clip', () => {
    expect(parseStageConfig(shipped).catClips).toEqual({ levelUpClipSeconds: 4 });
  });

  it.each([
    ['a missing toasts section', { ...shipped, toasts: undefined }],
    ['no visible toasts', { ...shipped, toasts: { maxVisible: 0, seconds: 3 } }],
    ['a fractional toast cap', { ...shipped, toasts: { maxVisible: 2.5, seconds: 3 } }],
    ['a zero toast time', { ...shipped, toasts: { maxVisible: 3, seconds: 0 } }],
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
      nicknameMaxChars: 16,
      largePromptMaxChars: 44,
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
  ])('rejects %s', (_name, input) => {
    expect(() => parseStageConfig(input)).toThrow(/Invalid config stage\.json/);
  });
});
