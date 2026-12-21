import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type ProcessIdentity = { bootId: string; startTicks: string };

function processStartTicks(pid: number): string | undefined {
  let stat: string;
  try { stat = readFileSync(`/proc/${pid}/stat`, "utf8"); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ESRCH") return undefined;
    throw error;
  }
  // The command name can contain spaces or parentheses. starttime is field 22.
  const end = stat.lastIndexOf(")");
  const ticks = end < 0 ? undefined : stat.slice(end + 1).trim().split(/\s+/)[19];
  if (!ticks || !/^\d+$/.test(ticks)) throw new Error("Cannot verify Piko backend process identity.");
  return ticks;
}

function currentIdentity(): ProcessIdentity | undefined {
  if (process.platform !== "linux") return undefined;
  const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  const startTicks = processStartTicks(process.pid);
  if (!bootId || !startTicks) throw new Error("Cannot determine Piko backend process identity.");
  return { bootId, startTicks };
}

/** The SQLite recovery contract requires one writer for a Piko state directory. */
export function acquireBackendLock(stateDir: string): () => void {
  const path = join(stateDir, "backend.lock");
  const token = crypto.randomUUID();
  const identity = currentIdentity();
  if (existsSync(path)) {
    let owner: { pid: number; identity?: ProcessIdentity };
    try { owner = JSON.parse(readFileSync(path, "utf8")); }
    catch { throw new Error("Invalid Piko backend lock. Verify no backend is running before removing it."); }
    if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new Error("Invalid Piko backend lock owner.");
    let alive = true;
    if (identity && owner.identity !== undefined) {
      const stored = owner.identity;
      if (!stored || typeof stored.bootId !== "string" || !stored.bootId ||
        typeof stored.startTicks !== "string" || !/^\d+$/.test(stored.startTicks))
        throw new Error("Invalid Piko backend lock identity.");
      alive = stored.bootId === identity.bootId && processStartTicks(owner.pid) === stored.startTicks;
    } else {
      // Old locks have no boot or process identity. Keep the conservative PID check.
      try { process.kill(owner.pid, 0); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") alive = false; }
    }
    if (alive) throw new Error(`Piko state is already owned by backend PID ${owner.pid}. Stop it before starting another backend.`);
    unlinkSync(path);
  }
  writeFileSync(path, JSON.stringify({ pid: process.pid, token, identity }), { flag: "wx", mode: 0o600 });
  return () => {
    if (existsSync(path) && JSON.parse(readFileSync(path, "utf8")).token === token) unlinkSync(path);
  };
}
