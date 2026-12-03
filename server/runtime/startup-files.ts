import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

/** Run only after acquiring the backend lock and before starting any runtime work. */
export async function clearRuntimeTemp(state: string): Promise<void> {
  const directory = join(state, "tmp");
  // rm does not traverse a directory symlink, and recreating the directory avoids retaining one.
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true, mode: 0o700 });
}
