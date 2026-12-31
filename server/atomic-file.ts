import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

function syncDirectory(path: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    /* directory sync is not supported on every filesystem */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Callers validate the destination and its parent before replacing a single file. */
export function atomicWriteBytes(path: string, bytes: Uint8Array, mode = 0o600): void {
  const directory = dirname(path);
  const temporary = join(directory, `.piko-${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx", mode);
  try {
    let offset = 0;
    while (offset < bytes.byteLength) offset += writeSync(fd, bytes, offset);
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    rmSync(temporary, { force: true });
    throw error;
  }
  closeSync(fd);
  try {
    renameSync(temporary, path);
    syncDirectory(directory);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
