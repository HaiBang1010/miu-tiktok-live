import { z } from 'zod';
import { parseConfig } from './parse-config.js';

const px = z.number().int().nonnegative();
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'expected a #rrggbb colour');

/** A rectangle on the stage, in stage units from the top-left corner. */
const rectSchema = z.object({ x: px, y: px, width: px.positive(), height: px.positive() });
export type StageRect = z.infer<typeof rectSchema>;

const layoutSchema = z.object({
  /** The fixed stage size in stage units (px); the overlay scales it to the window. */
  stage: z.object({ width: px.positive(), height: px.positive() }),
  /** How far TikTok's own interface reaches in from each edge of the stage. */
  safeArea: z.object({ top: px, right: px, bottom: px, left: px }),
  /** Fixed zones, all inside the safe area and never overlapping. */
  zones: z.object({
    /** Game name, round counter and the AI label. */
    header: rectSchema,
    /** Whatever the session is doing: joining, question, result, leaderboard, summary. */
    content: rectSchema,
    /** The toast strip along the bottom of the content zone. */
    toastStrip: rectSchema,
    /** The 2×2 grid of cat tiles; nothing is ever drawn over it. */
    catGrid: rectSchema,
  }),
  /** Space between the cat tiles in the grid. */
  catTileGap: px,
  /** The placeholder gradient the stage draws behind everything (`?transparent=1` drops it). */
  background: z.object({
    from: hexColor,
    to: hexColor,
    /** CSS gradient angle in degrees; 180 runs top to bottom. */
    angle: z.number().min(0).max(360),
  }),
}).superRefine((layout, ctx) => {
  const { stage, safeArea, zones, catTileGap } = layout;
  const safe = {
    left: safeArea.left,
    top: safeArea.top,
    right: stage.width - safeArea.right,
    bottom: stage.height - safeArea.bottom,
  };
  const entries = Object.entries(zones);
  for (const [name, z] of entries) {
    if (z.x < safe.left || z.y < safe.top || z.x + z.width > safe.right || z.y + z.height > safe.bottom) {
      ctx.addIssue({
        code: 'custom',
        path: ['zones', name],
        message: `${name} must lie inside the safe area (x ${safe.left}–${safe.right}, y ${safe.top}–${safe.bottom})`,
      });
    }
  }
  for (const [i, [nameA, a]] of entries.entries()) {
    for (const [nameB, b] of entries.slice(i + 1)) {
      if (overlaps(a, b)) {
        ctx.addIssue({
          code: 'custom',
          path: ['zones', nameB],
          message: `${nameA} and ${nameB} overlap`,
        });
      }
    }
  }
  if (catTileGap >= zones.catGrid.width || catTileGap >= zones.catGrid.height) {
    ctx.addIssue({
      code: 'custom',
      path: ['catTileGap'],
      message: 'catTileGap leaves no room for the 2×2 cat tiles',
    });
  }
});

function overlaps(a: StageRect, b: StageRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Overlay rules from `config/stage.json`. */
const stageConfigSchema = z.object({
  toasts: z.object({
    /** Toasts on screen at once; the rest wait in a queue. */
    maxVisible: z.number().int().positive(),
    /** How long each toast stays on screen. */
    seconds: z.number().positive(),
    /**
     * Toasts waiting for a slot. When a new toast would go past it, the oldest
     * waiting gift or follow toast is dropped; level-up, team join and other
     * toasts are never dropped, so the queue may then grow past it.
     */
    maxQueued: z.number().int().nonnegative(),
  }),
  /** What the content zone shows and how it keeps text readable. */
  content: z.object({
    /**
     * The waiting screen (idle, lobby) and the summary each have two pages,
     * their own and the head keepers ("Sen chính tuần này"); the page switches
     * every this many seconds, starting on their own page.
     */
    pageSeconds: z.number().positive(),
    /** Longer nicknames are cut to this many characters plus "…". */
    nicknameMaxChars: z.number().int().positive(),
    /**
     * A question up to this many characters is drawn at the large size (56px):
     * two 56px lines of 19 characters in the 688px question text box, so the
     * choices and hint still fit below. A longer one is drawn at the small size
     * (44px), within three lines; core rejects anything longer at load
     * (`questions.maxPromptLength` in game.json).
     */
    largePromptMaxChars: z.number().int().positive(),
    /** The ring countdown pulses during the last this many seconds. */
    urgentSeconds: z.number().int().nonnegative(),
    /** Fastest correct players named at reveal. */
    fastestPlayers: z.number().int().positive(),
    /** Top players on the intermission leaderboard. */
    leaderboardPlayers: z.number().int().positive(),
    /** Top players on the session summary. */
    summaryPlayers: z.number().int().positive(),
  }),
  catClips: z.object({
    /** How long a level-up clip plays before the cat returns to its play state; match the clip's length. */
    levelUpClipSeconds: z.number().positive(),
  }),
  /** The item picture a cat tile shows in its clip square's bottom-right corner while a care action plays. */
  props: z.object({
    /** Side of the square the picture is drawn in. */
    size: z.number().int().positive(),
    /** Gap between the picture and the clip square's bottom and right edges. */
    margin: z.number().int().nonnegative(),
    /** How long the picture takes to pop in (grow to full size) when the care action starts. */
    popInMs: z.number().int().nonnegative(),
  }),
  layout: layoutSchema,
});
export type StageConfig = z.infer<typeof stageConfigSchema>;
export type StageLayout = StageConfig['layout'];

/** Validates the overlay config; throws a readable error naming every invalid key. */
export function parseStageConfig(input: unknown, source = 'stage.json'): StageConfig {
  return parseConfig(stageConfigSchema, input, source);
}
