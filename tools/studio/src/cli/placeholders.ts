import { readCatManifest, ROOT_DIR } from '../manifest.js';
import { generatePlaceholders } from '../placeholders.js';

/** `pnpm studio:placeholders`: writes a placeholder clip for every clip in config/cats.json. */
try {
  const written = await generatePlaceholders({
    cats: readCatManifest(),
    rootDir: ROOT_DIR,
    onClip: (path) => console.log(`  wrote ${path}`),
  });
  console.log(`Generated ${written.length} placeholder clips.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
