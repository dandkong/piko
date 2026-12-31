import { createHash } from "node:crypto";
import { atomicWriteBytes } from "../atomic-file";
import { lstat, mkdir, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { DailyPage, MemoryDocument, MemoryWrite } from "../../shared/memory";
import { agentMemoryPaths, isValidAssistantMemoryId, isWithin } from "../workspace";

export const MISSING_MEMORY_REVISION = "missing";
export const MAX_MEMORY_FILE_BYTES = 1024 * 1024;
export const MAX_MEMORY_REQUEST_BYTES = 2 * 1024 * 1024;
export const DAILY_PAGE_MAX_DAYS = 10;
export const DAILY_PAGE_MAX_BYTES = 256 * 1024;

const DAY_FILE_RE = /^(\d{4}-\d{2}-\d{2})\.md$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export class MemoryError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function isRealDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function memoryRevision(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function lockKey(path: string): string {
  const resolved = resolve(path);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/**
 * Canonicalizes the lock key across Windows 8.3 short names, casing, and parent symlinks
 * without following a symlink at the leaf itself.
 */
export async function canonicalMemoryPath(path: string): Promise<string> {
  const resolved = resolve(path);
  const tail = [basename(resolved)];
  let current = dirname(resolved);
  while (true) {
    try {
      const real = await realpath(current);
      const joined = join(real, ...tail.reverse());
      return process.platform === "win32" ? joined.toLowerCase() : joined;
    } catch {
      const parent = dirname(current);
      if (parent === current) break;
      tail.push(basename(current));
      current = parent;
    }
  }
  return lockKey(resolved);
}

const fileLocks = new Map<string, Promise<unknown>>();

/** Process-wide per-file FIFO mutex shared by HTTP handlers and background memory curation. */
export async function withMemoryFileLock<T>(
  path: string,
  work: (canonicalKey: string) => Promise<T>,
): Promise<T> {
  const key = await canonicalMemoryPath(path);
  const previous = fileLocks.get(key) ?? Promise.resolve();
  const task = previous.catch(() => {}).then(() => work(key));
  const settled = task.then(() => undefined, () => undefined);
  fileLocks.set(key, settled);
  void settled.then(() => {
    if (fileLocks.get(key) === settled) fileLocks.delete(key);
  });
  return task;
}

/** Tracks the raw file revision each active curation conversation last read or wrote. */
export class MemoryReviewGuard {
  private readonly observed = new Map<string, Map<string, string>>();

  private key(conversationId: number | string): string {
    return String(conversationId);
  }

  recordObserved(conversationId: number | string, path: string, revision: string): void {
    const ownerKey = this.key(conversationId);
    let files = this.observed.get(ownerKey);
    if (!files) {
      files = new Map<string, string>();
      this.observed.set(ownerKey, files);
    }
    files.set(lockKey(path), revision);
  }

  assertObserved(conversationId: number | string, path: string, currentRevision: string): void {
    const expected = this.observed.get(this.key(conversationId))?.get(lockKey(path));
    if (expected === undefined)
      throw new Error("Read this memory file before modifying it.");
    if (expected !== currentRevision)
      throw new Error("Memory file changed concurrently; read it again before modifying.");
  }

  clear(conversationId: number | string): void {
    this.observed.delete(this.key(conversationId));
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

function decodeStrictUtf8(bytes: Uint8Array): string {
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    throw new MemoryError("Memory file must be valid UTF-8.", 422);
  }
}

async function assertCanonicalRegularFile(root: string, path: string): Promise<{ size: number; mode: number } | undefined> {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
  if (info.isSymbolicLink() || !info.isFile())
    throw new MemoryError("Memory file must be a regular file.", 409);
  const canonical = await realpath(path);
  if (canonical !== path || !isWithin(root, canonical))
    throw new MemoryError("Invalid memory file path.", 409);
  return { size: info.size, mode: info.mode & 0o777 };
}

async function assertCanonicalDirectory(root: string, path: string, create: boolean): Promise<boolean> {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (!isMissing(error)) throw error;
    if (!create) return false;
    await mkdir(path, { recursive: false });
    info = await lstat(path);
  }
  if (info.isSymbolicLink() || !info.isDirectory())
    throw new MemoryError("Memory directory must be a regular directory.", 409);
  const canonical = await realpath(path);
  if (canonical !== path || !isWithin(root, canonical))
    throw new MemoryError("Invalid memory directory path.", 409);
  return true;
}

/** Read raw file revision for concurrency checks; caller should hold `withMemoryFileLock(path)`. */
export async function readMemoryRevision(path: string): Promise<string> {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (isMissing(error)) return MISSING_MEMORY_REVISION;
    throw error;
  }
  if (info.isSymbolicLink() || !info.isFile())
    throw new Error("Memory files must be regular files.");
  const bytes = new Uint8Array(await readFile(path));
  return memoryRevision(bytes);
}

/** Direct, database-free access to Piko's fixed Markdown guidance and memory files. */
export class WorkspaceMemoryStore {
  private readonly workspace: string;

  constructor(workspace: string) {
    this.workspace = resolve(workspace);
  }

  private async workspaceRoot() {
    const root = await realpath(this.workspace);
    if (!(await lstat(root)).isDirectory()) throw new MemoryError("Workspace directory is unavailable.", 503);
    return root;
  }

  private async resolveRootFile(name: "USER.md" | "AGENTS.md"): Promise<{ root: string; path: string }> {
    const root = await this.workspaceRoot();
    return { root, path: join(root, name) };
  }

  private async assistantPaths(assistantId: string) {
    if (!isValidAssistantMemoryId(assistantId)) throw new MemoryError("Assistant not found.", 404);
    const root = await this.workspaceRoot();
    const paths = agentMemoryPaths(root, assistantId);
    const parents = [dirname(paths.directory), paths.directory];
    for (const dir of parents) {
      if (!await assertCanonicalDirectory(root, dir, false)) return { root, paths, parents, exists: false };
    }
    return { root, paths, parents, exists: true };
  }

  private async readDocumentAt(root: string, path: string): Promise<MemoryDocument> {
    return withMemoryFileLock(path, async () => {
      const info = await assertCanonicalRegularFile(root, path);
      if (!info) return { content: "", revision: MISSING_MEMORY_REVISION };
      if (info.size > MAX_MEMORY_FILE_BYTES)
        throw new MemoryError("Memory file is too large.", 413);
      const bytes = new Uint8Array(await readFile(path));
      if (bytes.byteLength > MAX_MEMORY_FILE_BYTES)
        throw new MemoryError("Memory file is too large.", 413);
      return {
        content: decodeStrictUtf8(bytes),
        revision: memoryRevision(bytes),
      };
    });
  }

  private async writeDocumentAt(
    root: string,
    path: string,
    write: MemoryWrite,
    ensureParents: readonly string[] = [],
  ): Promise<MemoryDocument> {
    const nextBytes = Buffer.from(write.content, "utf8");
    if (nextBytes.byteLength > MAX_MEMORY_FILE_BYTES)
      throw new MemoryError("Memory content is too large.", 413);
    return withMemoryFileLock(path, async () => {
      let parentsExist = true;
      for (const dir of ensureParents) {
        if (!(await assertCanonicalDirectory(root, dir, false))) {
          parentsExist = false;
          break;
        }
      }
      const info = parentsExist ? await assertCanonicalRegularFile(root, path) : undefined;
      let currentRevision: string;
      if (!info) {
        currentRevision = MISSING_MEMORY_REVISION;
      } else {
        if (info.size > MAX_MEMORY_FILE_BYTES)
          throw new MemoryError("Memory file is too large.", 413);
        const currentBytes = new Uint8Array(await readFile(path));
        currentRevision = memoryRevision(currentBytes);
      }
      if (write.baseRevision !== currentRevision)
        throw new MemoryError("内容已被其他操作修改，请重新加载后再保存。", 409);

      const nextRevision = memoryRevision(nextBytes);
      if (info && currentRevision === nextRevision)
        return { content: write.content, revision: currentRevision };

      for (const dir of ensureParents) await assertCanonicalDirectory(root, dir, true);
      const parentCanonical = await realpath(dirname(path));
      if (parentCanonical !== dirname(path) || !isWithin(root, parentCanonical))
        throw new MemoryError("Invalid memory directory path.", 409);
      atomicWriteBytes(path, nextBytes, info ? info.mode || 0o600 : 0o600);
      return { content: write.content, revision: nextRevision };
    });
  }

  async readAbout(): Promise<MemoryDocument> {
    const { root, path } = await this.resolveRootFile("USER.md");
    return this.readDocumentAt(root, path);
  }

  async writeAbout(write: MemoryWrite): Promise<MemoryDocument> {
    const { root, path } = await this.resolveRootFile("USER.md");
    return this.writeDocumentAt(root, path, write);
  }

  async readRules(): Promise<MemoryDocument> {
    const { root, path } = await this.resolveRootFile("AGENTS.md");
    return this.readDocumentAt(root, path);
  }

  async writeRules(write: MemoryWrite): Promise<MemoryDocument> {
    const { root, path } = await this.resolveRootFile("AGENTS.md");
    return this.writeDocumentAt(root, path, write);
  }

  async readAssistantMemory(assistantId: string): Promise<MemoryDocument> {
    const target = await this.assistantPaths(assistantId);
    if (!target.exists) return { content: "", revision: MISSING_MEMORY_REVISION };
    return this.readDocumentAt(target.root, target.paths.memory);
  }

  async writeAssistantMemory(assistantId: string, write: MemoryWrite): Promise<MemoryDocument> {
    const target = await this.assistantPaths(assistantId);
    return this.writeDocumentAt(target.root, target.paths.memory, write, target.parents);
  }

  async readAssistantDays(assistantId: string, before?: string): Promise<DailyPage> {
    if (before !== undefined && !isRealDate(before))
      throw new MemoryError("Invalid before date.", 400);
    const { root, paths, exists } = await this.assistantPaths(assistantId);
    if (!exists || !await assertCanonicalDirectory(root, paths.events, false)) return { items: [] };
    const events = { dir: paths.events };

    let entries;
    try {
      entries = await readdir(events.dir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return { items: [] };
      throw error;
    }

    const candidates: { date: string; path: string }[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const match = DAY_FILE_RE.exec(entry.name);
      if (!match) continue;
      const date = match[1]!;
      if (!isRealDate(date)) continue;
      if (before !== undefined && date >= before) continue;
      candidates.push({ date, path: join(events.dir, entry.name) });
    }
    candidates.sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

    const items: DailyPage["items"] = [];
    let totalBytes = 0;
    let hasMore = false;

    for (const candidate of candidates) {
      const info = await this.inspectDayFile(events.dir, candidate.path);
      if (!info) continue;
      if (items.length >= DAILY_PAGE_MAX_DAYS) {
        hasMore = true;
        break;
      }
      if (info.size > MAX_MEMORY_FILE_BYTES)
        throw new MemoryError("Daily note file is too large.", 413);
      if (items.length > 0 && totalBytes + info.size > DAILY_PAGE_MAX_BYTES) {
        hasMore = true;
        break;
      }
      const result = await withMemoryFileLock(candidate.path, async () => {
        const current = await this.inspectDayFile(events.dir, candidate.path);
        if (!current) return undefined;
        if (current.size > MAX_MEMORY_FILE_BYTES)
          throw new MemoryError("Daily note file is too large.", 413);
        const bytes = new Uint8Array(await readFile(candidate.path));
        if (bytes.byteLength > MAX_MEMORY_FILE_BYTES)
          throw new MemoryError("Daily note file is too large.", 413);
        if (items.length > 0 && totalBytes + bytes.byteLength > DAILY_PAGE_MAX_BYTES)
          return { overflow: true as const };
        return { overflow: false as const, bytes };
      });
      if (!result) continue;
      if (result.overflow) {
        hasMore = true;
        break;
      }
      items.push({ date: candidate.date, content: decodeStrictUtf8(result.bytes) });
      totalBytes += result.bytes.byteLength;
    }

    if (hasMore && items.length > 0)
      return { items, nextBefore: items[items.length - 1]!.date };
    return { items };
  }

  private async inspectDayFile(eventsDir: string, path: string): Promise<{ size: number } | undefined> {
    let info;
    try {
      info = await lstat(path);
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
    if (info.isSymbolicLink() || !info.isFile()) return undefined;
    const canonical = await realpath(path);
    if (canonical !== path || !isWithin(eventsDir, canonical)) return undefined;
    return { size: info.size };
  }
}
