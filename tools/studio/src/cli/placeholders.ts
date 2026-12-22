import { readAudioConfig, readCatManifest } from '@miu/shared/config-files';
import { ROOT_DIR } from '../root-dir.js';
import { generatePlaceholders } from '../placeholders.js';
import { generatePlaceholderSounds } from '../sounds.js';

/**
 * `pnpm studio:placeholders`: writes a placeholder clip for every clip in
 * config/cats.json and a placeholder sound for every sound in config/audio.json.
 */
try {
  const log = (path: string) => console.log(`  wrote ${path}`);
  const clips = await generatePlaceholders({ cats: readCatManifest(ROOT_DIR), rootDir: ROOT_DIR, onClip: log });
  const sounds = await generatePlaceholderSounds({ audio: readAudioConfig(ROOT_DIR), rootDir: ROOT_DIR, onSound: log });
  console.log(`Generated ${clips.length} placeholder clips and ${sounds.length} placeholder sounds.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
