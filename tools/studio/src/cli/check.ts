import { checkClips } from '../check.js';
import { readCatManifest } from '@miu/shared/config-files';
import { ROOT_DIR } from '../root-dir.js';

/** `pnpm studio:check`: confirms every clip in config/cats.json exists at 720×720 and 30fps. */
try {
  const report = await checkClips({ cats: readCatManifest(ROOT_DIR), rootDir: ROOT_DIR });
  for (const failure of report.failures) {
    console.error(`  ✗ ${failure.path}: ${failure.problem} (${failure.detail})`);
  }
  if (report.failures.length > 0) {
    console.error(`${report.failures.length} problem(s) in ${report.checked} clips.`);
    process.exitCode = 1;
  } else {
    console.log(`All ${report.checked} clips pass.`);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
