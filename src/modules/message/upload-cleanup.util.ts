import * as fs from 'fs';
import * as path from 'path';

/** Delete plain files in `dir` not modified for `maxAgeMs`. Returns how many were removed. Never throws. */
export async function sweepOldFiles(dir: string, maxAgeMs: number, nowMs: number = Date.now()): Promise<number> {
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const stat = await fs.promises.stat(file);
      if (stat.isFile() && nowMs - stat.mtimeMs > maxAgeMs) {
        await fs.promises.unlink(file);
        removed++;
      }
    } catch {
      // A file that vanished or is locked is skipped; the next sweep tries again.
    }
  }
  return removed;
}