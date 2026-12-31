import { createHash, randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { AgentDoc, ROOT_CONVERSATION_ID, configure, defineDoc, defineDocFamily, type Agent, type ConversationId, type Harness, type Tx } from "@earendil-works/pi-durable";
import type { SqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite";
import { ASSISTANT_DESCRIPTION_LIMIT, DEFAULT_ASSISTANT_AVATAR, isAssistantAvatarId, ASSISTANT_INSTRUCTIONS_LIMIT, ASSISTANT_NAME_LIMIT, MAIN_ASSISTANT, type AssistantListItem, type AssistantDraft, type AssistantSummary, type AssistantDetail } from "../../shared/assistants";
import { stageTasksForDeletedOwner, TaskDefinitions } from "./tasks/documents";
import { readChatActivity } from "./chat-activity";
import { latestChatReply } from "./chat-reply";
import { assistantScope } from "./background";
import { ensureAgentMemory } from "../workspace";
import { setAgentResources, workspaceAgentResources } from "./agents/resources";
import type { StorageMaintenance } from "./storage-maintenance";
import type { WorkspaceModelConfig } from "./model-config";
import { applyAssistantModelPatch, readAssistantModelPatch, validateAssistantModelPatch } from "./assistant-models";

const MAIN_ASSISTANT_DESCRIPTION = "Main chat assistant. Messages sent here go to the main conversation.";

type AssistantPreferences = {
  telegramBotToken?: string;
  model?: NonNullable<import("../../shared/settings").AssistantModelPreferences["model"]>;
  thinking?: import("../../shared/runtime").ThinkingLevel;
};
export type AssistantRecord = AssistantSummary & AssistantPreferences & {
  conversationId: number;
  deleting?: boolean;
};
export const AssistantDefinitions = defineDoc<{ items: AssistantRecord[] }>({
  kind: "piko.assistants", version: 1, scope: "session",
  // The directory is current settings; replacing a Token must not keep older revisions.
  checkpointWhen: () => true, initial: () => ({ items: [] }),
});
export function createMainAssistantRecord(): AssistantRecord {
  return {
    id: MAIN_ASSISTANT.id,
    name: MAIN_ASSISTANT.name,
    description: MAIN_ASSISTANT_DESCRIPTION,
    avatarId: MAIN_ASSISTANT.avatarId,
    conversationId: Number(ROOT_CONVERSATION_ID),
  };
}
export const AssistantCreates = defineDocFamily<{ hash: string; id: string }, null>({
  kind: "piko.assistant-creates", version: 1, scope: "session", family: true,
  checkpointWhen: () => false, initial: () => ({ hash: "", id: "" }),
});
export class AssistantError extends Error {
  constructor(message: string, readonly status = 404) { super(message); }
}
export function validateAssistantDraft(value: unknown): AssistantDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AssistantError("Invalid assistant form.", 422);
  const input = value as Record<string, unknown>;
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > ASSISTANT_NAME_LIMIT ||
      typeof input.description !== "string" || input.description.length > ASSISTANT_DESCRIPTION_LIMIT ||
      typeof input.instructions !== "string" || input.instructions.length > ASSISTANT_INSTRUCTIONS_LIMIT ||
      (input.avatarId !== undefined && !isAssistantAvatarId(input.avatarId)))
    throw new AssistantError("Invalid assistant form.", 422);
  return { name: input.name, description: input.description, instructions: input.instructions, ...(input.avatarId === undefined ? {} : { avatarId: input.avatarId }) };
}
export async function requireAssistant(tx: Tx, id: string, includeDeleting = false): Promise<AssistantRecord> {
  const item = (await tx.doc(AssistantDefinitions)).items.find(item => item.id === id);
  if (!item || (!includeDeleting && item.deleting)) throw new AssistantError("Assistant not found.");
  return item;
}
export function assistantSummary(item: AssistantRecord): AssistantSummary {
  return { id: item.id, name: item.name, description: item.description, avatarId: item.avatarId ?? DEFAULT_ASSISTANT_AVATAR };
}
type AssistantPatch = Partial<AssistantDraft>;

/** Product directory and native conversation lifecycle. */
export class Assistants {
  private deletionLine: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly harness: Harness,
    private readonly workspace: string,
    private readonly rootAgent: () => Promise<Agent>,
    private readonly config: WorkspaceModelConfig,
    private readonly maintenance: StorageMaintenance,
    private readonly database: SqliteDatabase,
    private readonly session: (id: ConversationId, allowDeleting: boolean) => Promise<{ remove(operation: () => Promise<void>): Promise<void> }>,
    private readonly forget: (id: ConversationId) => Promise<void>,
    private readonly finishTaskDeletions: () => Promise<void>,
  ) {}
  async list(): Promise<AssistantListItem[]> {
    return this.harness.commit(async tx => {
      const items: { assistant: AssistantListItem; reply: bigint }[] = [];
      for (const item of (await tx.doc(AssistantDefinitions)).items) {
        const id = item.conversationId as ConversationId;
        const activity = item.deleting ? undefined : await readChatActivity(tx, id);
        const replyId = item.deleting ? null : await latestChatReply(this.database, id);
        items.push({ assistant: { ...assistantSummary(item), busy: !!(activity?.running || activity?.queued) },
          reply: replyId === null ? 0n : BigInt(replyId) });
      }
      // Entry IDs are session-wide. Equal keys (including no reply) keep directory order.
      return items.sort((a, b) => a.reply > b.reply ? -1 : a.reply < b.reply ? 1 : 0).map(item => item.assistant);
    }, ctx);
  }
  async detail(id: string): Promise<AssistantDetail> {
    return this.harness.commit(async tx => {
      const item = await requireAssistant(tx, id, true);
      const conversationId = item.conversationId as ConversationId;
      const agent = await tx.doc(AgentDoc, conversationId);
      return {
        ...assistantSummary(item),
        instructions: agent.instructions ?? "",
        telegramBotBound: !!item.telegramBotToken,
        taskCount: (await tx.doc(TaskDefinitions, ROOT_CONVERSATION_ID)).tasks.filter(task => task.ownerConversationId === conversationId).length,
      };
    }, ctx);
  }
  async create(requestId: string, input: unknown): Promise<AssistantDetail> {
    const draft = validateAssistantDraft(input);
    const hash = createHash("sha256").update(JSON.stringify(draft)).digest("hex");
    const root = await this.rootAgent();
    const defaultModel = this.config.defaultModel;
    return this.harness.commit(async tx => {
      const receipt = await tx.doc(AssistantCreates, requestId, null);
      if (receipt.id) {
        if (receipt.hash !== hash) throw new AssistantError("Request ID already used with different content.", 409);
        const item = await requireAssistant(tx, receipt.id);
        const agent = await tx.doc(AgentDoc, item.conversationId as ConversationId);
        return { ...assistantSummary(item), instructions: agent.instructions ?? "", telegramBotBound: !!item.telegramBotToken };
      }
      const conversation = await tx.createConversation({ ownership: { kind: "ownerless" } });
      await configure(tx, conversation.id, {
        cwd: this.workspace,
        ...(defaultModel
          ? { model: { provider: defaultModel.provider, modelId: defaultModel.model }, thinkingLevel: defaultModel.thinking ?? "off" }
          : { model: null, thinkingLevel: "off" }),
        ...assistantScope(root),
        instructions: draft.instructions,
      });
      const item: AssistantRecord = { id: randomUUID(), name: draft.name, description: draft.description, avatarId: draft.avatarId ?? DEFAULT_ASSISTANT_AVATAR, conversationId: Number(conversation.id) };
      ensureAgentMemory(this.workspace, item.id);
      await setAgentResources(tx, conversation.id, workspaceAgentResources(this.workspace, item.id));
      (await tx.doc(AssistantDefinitions)).items.push(item);
      receipt.id = item.id; receipt.hash = hash;
      return { ...assistantSummary(item), instructions: draft.instructions };
    }, ctx);
  }
  telegramBindings(): Promise<{ id: string; token: string }[]> {
    return this.harness.commit(async tx => (await tx.doc(AssistantDefinitions)).items.flatMap(item =>
      !item.deleting && item.telegramBotToken ? [{ id: item.id, token: item.telegramBotToken }] : []), ctx);
  }
  async updateRecord(id: string, input: unknown, telegramBotToken?: string, modelPreferences?: unknown): Promise<{ detail: AssistantDetail; modelChanged: boolean }> {
    const draft = validateAssistantDraft(input);
    return this.patchRecord(id, draft, telegramBotToken, modelPreferences);
  }
  patch(id: string, patch: AssistantPatch): Promise<AssistantDetail> {
    return this.patchRecord(id, patch).then(result => result.detail);
  }
  private async patchRecord(id: string, patch: AssistantPatch, telegramBotToken?: string, modelPreferences?: unknown): Promise<{ detail: AssistantDetail; modelChanged: boolean }> {
    if (!Object.keys(patch).length && telegramBotToken === undefined && modelPreferences === undefined)
      throw new AssistantError("Provide at least one setting to update.", 422);
    const modelPatch = modelPreferences === undefined ? undefined : readAssistantModelPatch(modelPreferences);
    if (modelPatch) await validateAssistantModelPatch(modelPatch, this.config);
    return this.harness.commit(async tx => {
      const item = await requireAssistant(tx, id);
      const conversationId = item.conversationId as ConversationId;
      const previous = (await tx.doc(AgentDoc, conversationId)).instructions ?? "";
      const draft = validateAssistantDraft({
        name: patch.name ?? item.name, description: patch.description ?? item.description,
        instructions: patch.instructions ?? previous, avatarId: patch.avatarId ?? item.avatarId,
      });
      item.name = draft.name;
      item.description = draft.description;
      if (draft.avatarId) item.avatarId = draft.avatarId;
      if (previous !== draft.instructions) await configure(tx, conversationId, { instructions: draft.instructions || null });
      if (telegramBotToken !== undefined) {
        if (telegramBotToken) item.telegramBotToken = telegramBotToken;
        else delete item.telegramBotToken;
      }
      const modelChanged = modelPatch ? applyAssistantModelPatch(item, modelPatch, this.config) : false;
      return {
        detail: {
          ...assistantSummary(item),
          instructions: draft.instructions,
          telegramBotBound: !!item.telegramBotToken,
          taskCount: (await tx.doc(TaskDefinitions, ROOT_CONVERSATION_ID)).tasks.filter(task => task.ownerConversationId === conversationId).length,
        },
        modelChanged,
      };
    }, ctx);
  }
  remove(id: string): Promise<void> {
    if (id === MAIN_ASSISTANT.id) return Promise.reject(new AssistantError("The main assistant cannot be deleted.", 403));
    const operation = this.deletionLine.catch(() => {}).then(async () => {
      const conversationId = await this.harness.commit(async tx =>
        (await requireAssistant(tx, id, true)).conversationId as ConversationId, ctx);
      const native = await this.harness.conversation(conversationId, ctx);
      // Open before closing admission; a prior deletion attempt may have disposed the cached session.
      const session = native ? await this.session(conversationId, true) : undefined;
      await this.harness.commit(async tx => {
        const item = await requireAssistant(tx, id, true);
        item.deleting = true;
        delete item.telegramBotToken;
      }, ctx);
      try {
        const purge = async () => { await this.maintenance.eraseAssistant(this.harness, conversationId); };
        if (session) await session.remove(purge); else await purge();
      } finally {
        await this.forget(conversationId);
      }
      await this.harness.commit(tx => stageTasksForDeletedOwner(tx, conversationId), ctx);
      await this.finishTaskDeletions();
      await this.maintenance.compact(this.harness);
      await this.harness.commit(async tx => {
        const directory = await tx.doc(AssistantDefinitions);
        directory.items = directory.items.filter(value => value.id !== id);
      }, ctx);
    });
    this.deletionLine = operation;
    return operation;
  }
  async recoverDeletions() {
    const ids = await this.harness.commit(async tx => (await tx.doc(AssistantDefinitions)).items.filter(item => item.deleting).map(item => item.id), ctx);
    for (const id of ids) await this.remove(id);
  }
  async close() { await this.deletionLine.catch(() => {}); }
}
