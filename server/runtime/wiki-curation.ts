import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { configure, defineDoc, defineExtension, defineTask, InboxDoc, LiveDoc, ROOT_CONVERSATION_ID,
  type Agent, type ConversationId, type Harness, type TaskId, type TaskRuntime, type Tx } from "@earendil-works/pi-durable";
import { buildWikiCurationPrompt } from "../domain/wiki-curation";
import { agentMemoryPaths } from "../workspace";
import { logWarn } from "../logging";
import { backgroundAgent, type BackgroundSelection } from "./background";
import { chatHighWater, collectChatBatch } from "./chat-batch";
import { AssistantDefinitions } from "./assistants";
import type { CodingExtension } from "./coding-tools";
import { NO_AGENT_RESOURCES, setAgentResources } from "./agents/resources";
import { MEMORY_CURATION_MIN_USER_MESSAGES, memoryCurationIsDue, type CurationInput, type CurationResult } from "./memory-curation";

export const WIKI_CURATION_KIND = "piko.wiki-curation";
type Source = { cursor: number; observedThrough: number; idleSince: number | null; retryAfter: number | null };
export const WikiCurationDoc = defineDoc<{
  conversationId: ConversationId | null;
  sources: Record<string, Source>;
  activeTaskId: TaskId | null;
  blocked: boolean;
}>({
  kind: "piko.workspace-wiki-curation", version: 1, scope: "session",
  checkpointWhen: () => false,
  initial: () => ({ conversationId: null, sources: {}, activeTaskId: null, blocked: false }),
});
type WikiInput = CurationInput & { sourceId: ConversationId };
type Checkpoint = { phase: "curation"; writing?: boolean };
type Runtime = TaskRuntime<WikiInput, Checkpoint, CurationResult, object>;
type Bindings = (id: ConversationId) => ReadonlyMap<number, string>;
const INSTRUCTIONS = "You are Piko's shared Wiki curator. Organize assigned batches into the workspace wiki/. Read existing pages before updates. Only edit wiki/; the workspace is not a security sandbox.";
const POLL_MS = 15_000;
const RETRY_MS = 30 * 60_000;

async function sources(tx: Tx) {
  const directory = await tx.doc(AssistantDefinitions);
  return [{ id: ROOT_CONVERSATION_ID, name: "Piko (main chat)", assistantId: undefined },
    ...directory.items.filter(item => !item.deleting).map(item => ({ id: item.conversationId as ConversationId, name: item.name, assistantId: item.id }))];
}

/** Approximate per-conversation policy; Durable triggers relative to the model window. */
export function wikiCompaction(window: number) {
  const reserve = Math.max(Math.min(8192, Math.floor(window / 4)), window - 90_000);
  return { enabled: true, reserveTokens: reserve, keepRecentTokens: Math.min(20_000, Math.floor(window / 4)),
    backgroundTokens: Math.min(10_000, Math.floor(window / 8)) };
}

export function createWikiCurationExtension(options: { workspace: string; bindings: Bindings;
  background: () => Promise<BackgroundSelection | undefined>; mainAgent: () => Promise<Agent>; coding: CodingExtension }) {
  const stop = async (runtime: Runtime, id: TaskId, sourceId: ConversationId, status: "failed" | "aborted", ctx: typeof context, uncertain: boolean) => {
    await runtime.commit(async tx => {
      const state = await tx.doc(WikiCurationDoc);
      const active = state.activeTaskId === id;
      if (active) {
        state.activeTaskId = null;
        const source = state.sources[sourceId];
        if (uncertain) state.blocked = true;
        else if (source) source.retryAfter = runtime.now() + RETRY_MS;
      }
      return status === "failed"
        ? { status: "terminal", outcome: { status: "failed", error: { message: uncertain ? "Wiki review stopped; its file writes may be incomplete." : "Wiki review failed before writing." } } } as const
        : { status: "terminal", outcome: { status: "aborted", reason: "Wiki review interrupted." } } as const;
    }, ctx);
    if (status === "failed" || uncertain) logWarn("wiki.curation.stopped");
  };
  const task = defineTask<WikiInput, Checkpoint, CurationResult>({
    name: WIKI_CURATION_KIND, version: 1, initial: () => ({ phase: "curation" }),
    phases: { curation: async (record, runtime, ctx) => {
      let uncertain = record.state.checkpoint.writing === true;
      try {
        if (uncertain) throw new Error("Do not resume a Wiki task that may already have written files.");
        const input = record.input;
        let collected: { source: Awaited<ReturnType<typeof sources>>[number]; batch: Awaited<ReturnType<typeof collectChatBatch>> } | undefined;
        await runtime.commit(async tx => {
          const state = await tx.doc(WikiCurationDoc);
          if (state.activeTaskId !== record.id || state.conversationId !== record.conversationId) throw new Error("Wiki task is not current.");
          const source = (await sources(tx)).find(item => item.id === input.sourceId);
          if (!source) return undefined;
          const batch = await collectChatBatch(tx, { owner: source.id, from: input.fromEntryId, through: input.throughEntryId,
            timezone: input.timezone, bindings: options.bindings(source.id), now: input.requestedAt });
          collected = { source, batch };
        }, ctx);
        if (collected?.batch.messages.length) {
          const model = backgroundAgent(await options.background(), await options.mainAgent());
          if (!model.model) throw new Error("No model configured for Wiki review.");
          const resolved = runtime.models.getModel(model.model.provider, model.model.modelId);
          if (!resolved) throw new Error("Wiki review model is unavailable.");
          await mkdir(join(options.workspace, "wiki"), { recursive: true });
          await runtime.commit(async tx => {
            await configure(tx, record.conversationId, { ...model, model: model.model!, extensions: [options.coding],
              tools: options.coding.tools ?? [], modelTools: null, cwd: options.workspace, instructions: INSTRUCTIONS,
              compaction: wikiCompaction(resolved.contextWindow) });
            return { status: "running", checkpoint: { phase: "curation", writing: true } } as const;
          }, ctx);
          const worker = await runtime.conversation(record.conversationId, ctx);
          if (!worker) throw new Error("Wiki conversation unavailable.");
          const paths = agentMemoryPaths(options.workspace, collected.source.assistantId);
          const prompt = buildWikiCurationPrompt(collected.batch.messages, { name: collected.source.name, ...paths });
          uncertain = true;
          const submission = await worker.submit({ type: "input", content: prompt,
            requestId: `piko:wiki-curation:${record.id}`, whenBusy: "reject" }, ctx);
          const settled = await submission.wait(ctx);
          if (settled.status !== "done" || settled.type !== "input") throw new Error("Wiki review did not complete.");
        }
        await runtime.commit(async tx => {
          const state = await tx.doc(WikiCurationDoc);
          const source = state.sources[input.sourceId];
          if (state.activeTaskId !== record.id || (source && source.cursor !== input.fromEntryId)) throw new Error("Wiki cursor changed.");
          if (source) {
            source.cursor = input.throughEntryId;
            source.retryAfter = null;
          }
          state.activeTaskId = null;
          return { status: "terminal", outcome: { status: "completed", result: { reviewedThrough: input.throughEntryId } } } as const;
        }, ctx);
      } catch {
        if (!runtime.signal.aborted) await stop(runtime, record.id, record.input.sourceId, "failed", ctx, uncertain);
      }
    } },
    abort: async (record, runtime, ctx) => {
      await stop(runtime, record.id, record.input.sourceId, "aborted", ctx, record.state.checkpoint.writing === true);
    },
  });
  return { task, extension: defineExtension({ name: "piko-wiki-curation", tasks: [task] }) };
}

export class WikiCurationService {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private closing = false;
  private readonly timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  constructor(private readonly harness: Harness, private readonly task: ReturnType<typeof createWikiCurationExtension>["task"],
    private readonly bindings: Bindings, private readonly now = Date.now) {}

  async start() {
    await this.harness.commit(async tx => {
      const state = await tx.doc(WikiCurationDoc);
      if (state.conversationId !== null) return;
      for (const { id } of await sources(tx)) {
        const highWater = await chatHighWater(tx, id);
        state.sources[id] = { cursor: highWater, observedThrough: highWater, idleSince: null, retryAfter: null };
      }
      const worker = await tx.createConversation({ ownership: { kind: "ownerless" } });
      await setAgentResources(tx, worker.id, NO_AGENT_RESOURCES);
      state.conversationId = worker.id;
    }, context);
    if (this.closing || this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(() => logWarn("wiki.curation.schedule.failed")); }, POLL_MS);
    this.timer.unref();
  }

  async close() {
    this.closing = true;
    clearInterval(this.timer);
    this.timer = undefined;
    await this.pending?.catch(() => undefined);
  }

  tick() {
    if (this.closing) return Promise.resolve();
    return this.pending ??= this.schedule().finally(() => { this.pending = undefined; });
  }

  private async schedule() {
    await this.harness.commit(async tx => {
      const state = await tx.doc(WikiCurationDoc);
      if (this.closing || state.blocked || state.conversationId === null) return;
      if (state.activeTaskId !== null) {
        const active = await tx.task(state.activeTaskId);
        if (!active || active.state.status === "terminal") {
          // A worker vanished without recording a safe outcome. Do not replay possible file changes.
          state.activeTaskId = null;
          state.blocked = true;
        }
        return;
      }
      const now = this.now();
      const current = await sources(tx);
      const ids = new Set(current.map(item => String(item.id)));
      for (const id of Object.keys(state.sources)) if (!ids.has(id)) delete state.sources[id];
      const ready: { id: ConversationId; source: Source }[] = [];
      for (const { id } of current) {
        const source = state.sources[id] ??= { cursor: 0, observedThrough: 0, idleSince: null, retryAfter: null };
        const highWater = await chatHighWater(tx, id);
        const live = await tx.doc(LiveDoc, id);
        const inbox = await tx.doc(InboxDoc, id);
        const busy = !!live.run || inbox.items.some(item => item.mode !== "write");
        if (highWater > source.observedThrough) {
          source.observedThrough = highWater;
          source.idleSince = now;
          source.retryAfter = null;
        }
        if (busy) {
          if (highWater > source.cursor) source.idleSince = now;
          continue;
        }
        if (highWater > source.cursor && memoryCurationIsDue(source.idleSince, now, false, source.retryAfter)) ready.push({ id, source });
      }
      ready.sort((a, b) => a.source.cursor - b.source.cursor);
      for (const { id, source } of ready) {
        const batch = await collectChatBatch(tx, { owner: id, from: source.cursor, through: source.observedThrough,
          timezone: this.timezone, bindings: this.bindings(id), now });
        if (!batch.messages.length) {
          source.cursor = source.observedThrough;
          source.idleSince = null;
          continue;
        }
        if (batch.userMessageCount < MEMORY_CURATION_MIN_USER_MESSAGES && !batch.budgetReached) {
          source.idleSince = null; // Try again when this source has new entries.
          continue;
        }
        if (this.closing) return;
        state.activeTaskId = await tx.createTask(this.task, { sourceId: id, fromEntryId: source.cursor,
          throughEntryId: batch.throughEntryId, timezone: this.timezone, requestedAt: now },
        { ownership: { kind: "conversation" }, conversationId: state.conversationId, background: true });
        return;
      }
    }, context);
  }
}
