import { checkClips, checkPictures, checkSummary } from '../check.js';
import { readCatManifest, readGiftCatalog, readStageConfig } from '@miu/shared/config-files';
import { ROOT_DIR } from '../root-dir.js';

/**
 * `pnpm studio:check`: confirms every clip in config/cats.json exists at 720×720
 * and 30fps, every level-up clip lasts `catClips.levelUpClipSeconds`, and every
 * food, toy and grooming item in config/items.json and every room-event effect
 * picture has its 512×512 PNG with an alpha channel.
 */
try {
  const clips = await checkClips({
    cats: readCatManifest(ROOT_DIR),
    rootDir: ROOT_DIR,
    levelUpClipSeconds: readStageConfig(ROOT_DIR).catClips.levelUpClipSeconds,
  });
  const pictures = await checkPictures({ items: readGiftCatalog(ROOT_DIR).items, rootDir: ROOT_DIR });
  const summary = checkSummary({ clips, pictures });
  const print = summary.exitCode === 0 ? console.log : console.error;
  for (const line of summary.lines) print(line);
  process.exitCode = summary.exitCode;
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
