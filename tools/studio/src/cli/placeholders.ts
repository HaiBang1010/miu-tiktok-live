import { readAudioConfig, readCatManifest, readGiftCatalog, readStageConfig } from '@miu/shared/config-files';
import { ROOT_DIR } from '../root-dir.js';
import { generateEffectPictures, generateItemPictures } from '../item-pictures.js';
import { generatePlaceholders } from '../placeholders.js';
import { generatePlaceholderSounds } from '../sounds.js';

/**
 * `pnpm studio:placeholders`: writes a placeholder clip for every clip in
 * config/cats.json (level-up clips as long as config/stage.json says), a
 * placeholder picture for every food, toy and grooming item in config/items.json,
 * the room-event effect pictures and a placeholder sound for every sound in config/audio.json.
 */
try {
  const log = (path: string) => console.log(`  wrote ${path}`);
  const clips = await generatePlaceholders({
    cats: readCatManifest(ROOT_DIR),
    rootDir: ROOT_DIR,
    levelUpClipSeconds: readStageConfig(ROOT_DIR).catClips.levelUpClipSeconds,
    onClip: log,
  });
  const pictures = await generateItemPictures({ items: readGiftCatalog(ROOT_DIR).items, rootDir: ROOT_DIR, onPicture: log });
  const effects = await generateEffectPictures({ rootDir: ROOT_DIR, onPicture: log });
  const sounds = await generatePlaceholderSounds({ audio: readAudioConfig(ROOT_DIR), rootDir: ROOT_DIR, onSound: log });
  console.log(
    `Generated ${clips.length} placeholder clips, ${pictures.length} placeholder item pictures, ${effects.length} placeholder effect pictures and ${sounds.length} placeholder sounds.`,
  );
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
