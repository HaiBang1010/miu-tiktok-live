import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_OUTFIT_ID, expectedClips, type CatManifestEntry, type ExpectedClip } from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { CLIP_FPS, CLIP_SIZE, PLACEHOLDER_SECONDS } from './clip-standard.js';
import { ffmpegPath, runTool, type FfmpegBinaries } from './ffmpeg.js';
import { lighten, parseHexColor, renderPlaceholderArt } from './placeholder-art.js';

export interface PlaceholderOptions extends FfmpegBinaries {
  cats: readonly CatManifestEntry[];
  /** Folder the manifest's clip paths are relative to (the repo root). */
  rootDir: string;
  /** Square frame size in pixels; the clip standard by default. */
  size?: number;
  fps?: number;
  /** Length of every looping-state clip; each state's placeholder length by default. */
  durationSeconds?: number;
  /** Length of the level-up clips: `catClips.levelUpClipSeconds` from config/stage.json. */
  levelUpClipSeconds: number;
  /** Called after each clip is written, with its manifest path. */
  onClip?: (path: string) => void;
}

/**
 * Overlay position of the cat circle over time `t` for each state, as ffmpeg
 * expressions. Every motion completes whole cycles within the clip so loops are seamless.
 */
function motion(state: ExpectedClip['state'], frame: number, seconds: number) {
  const centerX = '(W-w)/2';
  const centerY = '(H-h)/2';
  const cycle = (count: number) => `(2*PI*t*${count}/${seconds})`;
  switch (state) {
    case 'idle': // a slow float, like breathing
      return { x: centerX, y: `${centerY}+${frame * 0.02}*sin${cycle(2)}` };
    case 'dance': {
      // quick bounces with a side-to-side sway
      const bounces = 2 * Math.max(1, Math.round(seconds));
      return {
        x: `${centerX}+${frame * 0.06}*sin${cycle(bounces / 2)}`,
        y: `${centerY}-${frame * 0.1}*abs(sin(PI*t*${bounces}/${seconds}))`,
      };
    }
    case 'sad': // droops down, then slowly recovers
      return { x: centerX, y: `${centerY}+${frame * 0.12}*sin(PI*t/${seconds})` };
    case 'eat': // dips its head to the bowl a few times
      return { x: centerX, y: `${centerY}+${frame * 0.05}*abs(sin${cycle(4)})` };
    case 'play': // hops from side to side
      return { x: `${centerX}+${frame * 0.1}*sin${cycle(2)}`, y: `${centerY}-${frame * 0.05}*abs(sin${cycle(4)})` };
    case 'groom': // sways gently while it is brushed
      return { x: `${centerX}+${frame * 0.03}*sin${cycle(3)}`, y: centerY };
    case 'levelUp': // stands still while the glow spreads behind it
      return { x: centerX, y: centerY };
  }
}

/** A soft white ring that spreads outwards and fades over the clip, drawn small and scaled up. */
function glowFilter(frame: number, fps: number, seconds: number): string {
  const small = Math.max(32, Math.round(frame / 4));
  const half = small / 2;
  const radius = `(0.3+0.9*T/${seconds})`;
  const alpha = `255*max(0,1-abs(hypot(X-${half},Y-${half})/${half}-${radius})/0.18)*max(0,1-T/${seconds})`;
  return (
    `color=c=white:s=${small}x${small}:r=${fps}:d=${seconds},format=rgba,` +
    `geq=r=255:g=245:b=200:a='${alpha}',scale=${frame}:${frame}`
  );
}

async function renderClip(
  clip: ExpectedClip,
  cat: CatManifestEntry,
  options: Required<Pick<PlaceholderOptions, 'rootDir' | 'size' | 'fps'>> & PlaceholderOptions,
  workDir: string,
): Promise<void> {
  const { size, fps } = options;
  const seconds =
    clip.state === 'levelUp'
      ? options.levelUpClipSeconds
      : (options.durationSeconds ?? PLACEHOLDER_SECONDS[clip.state]);
  const teamColor = parseHexColor(cat.color);
  // Each outfit's clips wear its border colours as a ring; unlocked outfits also say their level.
  const outfit = cat.outfits.find((o) => o.id === clip.outfitId);
  const border = outfit ? [outfit.border].flat() : [];
  const art = renderPlaceholderArt({
    size: Math.round(size * 0.62),
    color: lighten(teamColor, 0.55),
    name: cat.name,
    label: vi.placeholderClip[clip.state],
    ring: border.map(parseHexColor),
    outfitLabel:
      outfit && outfit.id !== DEFAULT_OUTFIT_ID ? vi.placeholderClip.outfit(outfit.unlockLevel) : undefined,
  });
  const artFile = join(workDir, `${cat.id}-${clip.outfitId ?? 'all'}-${clip.state}.rgba`);
  writeFileSync(artFile, art.rgba);

  const background = `color=c=${cat.color.replace('#', '0x')}:s=${size}x${size}:r=${fps}:d=${seconds}`;
  const { x, y } = motion(clip.state, size, seconds);
  const filters = [
    `[1:v]loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB)[cat]`,
    clip.state === 'levelUp'
      ? `${glowFilter(size, fps, seconds)}[glow];[0:v][glow]overlay=0:0:shortest=1[bg]`
      : '[0:v]null[bg]',
    `[bg][cat]overlay=x='${x}':y='${y}':shortest=1,format=yuv420p[out]`,
  ];

  const output = join(options.rootDir, clip.path);
  mkdirSync(dirname(output), { recursive: true });
  await runTool(ffmpegPath(options), [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', background],
    ...['-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${art.size}x${art.size}`],
    ...['-i', artFile],
    ...['-filter_complex', filters.join(';'), '-map', '[out]'],
    ...['-frames:v', String(Math.round(seconds * fps)), '-r', String(fps)],
    ...['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-deadline', 'realtime', '-cpu-used', '8'],
    ...['-row-mt', '1', '-an', output],
  ]);
}

/**
 * Generates a placeholder clip for every clip the manifest expects, writing
 * each at its manifest path under `rootDir`. Returns the paths written, in manifest order.
 */
export async function generatePlaceholders(options: PlaceholderOptions): Promise<string[]> {
  const resolved = { ...options, size: options.size ?? CLIP_SIZE, fps: options.fps ?? CLIP_FPS };
  const catsById = new Map(options.cats.map((cat) => [cat.id, cat]));
  const workDir = mkdtempSync(join(tmpdir(), 'miu-studio-art-'));
  const written: string[] = [];
  try {
    for (const clip of expectedClips(options.cats)) {
      const cat = catsById.get(clip.catId);
      if (!cat) continue;
      await renderClip(clip, cat, resolved, workDir);
      written.push(clip.path);
      options.onClip?.(clip.path);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return written;
}
