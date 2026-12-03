import { resolve } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  configure,
  Harness,
  ROOT_CONVERSATION_ID,
  InboxDoc,
  LiveDoc,
  type ConversationId,
  type Registry,
} from "@earendil-works/pi-durable";
import { ensureAgentMemory, type WorkspacePaths } from "../workspace";
import { TaskFiles } from "../task-files";
import { openRuntimeStorage } from "./storage";
import { runtimePaths } from "./config/paths";
import { Recovery } from "./conversation-docs";
import { prepareRestart } from "./subagents/recovery";
import { subagentIds } from "./subagents/queries";
import { assistantScope, sideChatScope } from "./background";
import { AssistantDefinitions } from "./assistants";
import { initializeTaskAgent, markTaskInterrupted } from "./tasks/agent";
import { initializeDelegation } from "./subagents/delegations";
import { setAgentResources, workspaceAgentResources } from "./agents/resources";
import {
  requireAvailableModel,
  type WorkspaceModelConfig,
} from "./model-config";
import { sideChats } from "./side-chats";
import { WorkspaceExecutionEnv } from "./execution-env";
import { logError, logInfo } from "../logging";
import { WikiCurationDoc } from "./wiki-curation";

/** Finish no-replay recovery and policy refresh before any caller can resume the Harness. */
export async function openRuntime(
  paths: WorkspacePaths,
  config: WorkspaceModelConfig,
  registry: Registry,
) {
  const { storage, database, persisted, maintenance } = await openRuntimeStorage(runtimePaths(paths.home).sessions);
  let harness: Harness;
  try {
    harness = await Harness.open(
      storage,
      {
        models: config.models,
        registry,
        env: ({ cwd }) =>
          new WorkspaceExecutionEnv(
            cwd ?? paths.workspace,
            runtimePaths(paths.home).tmp,
            paths.home,
          ),
        settings: {
          ...config.harnessSettings,
          toolExecution: "sequential",
          steeringMode: "all",
        },
        onReport: () => logError("durable.report.failed"),
      },
      ctx,
    );
  } catch (error) {
    await storage.close(ctx);
    throw error;
  }
  try {
    await maintenance.recover(harness);
    const existing = await harness.conversation(ROOT_CONVERSATION_ID, ctx);
    if (persisted && !existing)
      throw new Error("Durable root conversation is missing.");
    const preferred = config.main;
    const selected = preferred ? await requireAvailableModel(config.models, preferred) : undefined;
    const root =
      existing ??
      (await harness.root(ctx, {
        agent: {
          cwd: paths.workspace,
          ...(selected && {
            model: { provider: selected.provider, modelId: selected.id },
          }),
          thinkingLevel: preferred?.thinking ?? "off",
        },
      }));
    if (
      existing &&
      resolve((await root.agent(ctx)).cwd ?? paths.workspace) !==
        resolve(paths.workspace)
    )
      throw new Error(
        "The configured workspace differs from the saved conversation.",
      );
    if (selected) {
      const agent = await root.agent(ctx);
      if (agent.model?.provider !== selected.provider || agent.model.modelId !== selected.id || agent.thinkingLevel !== (preferred?.thinking ?? "off"))
        await root.configure(
          {
            model: { provider: selected.provider, modelId: selected.id },
            thinkingLevel: preferred?.thinking ?? "off",
          },
          ctx,
        );
    }
    const chats = await harness.commit((tx) => sideChats(tx), ctx);
    const assistants = await harness.commit(async tx => {
      const directory = await tx.doc(AssistantDefinitions);
      const present = [];
      for (const item of directory.items) {
        if (await tx.conversation(item.conversationId as ConversationId)) present.push({ ...item });
        else if (!item.deleting) throw new Error("Assistant conversation is missing.");
      }
      directory.items = present;
      return present.map(item => ({ ...item }));
    }, ctx);
    const chatIds = [
      ROOT_CONVERSATION_ID,
      ...chats.map((chat) => Number(chat.id) as ConversationId),
      ...assistants.map((item) => item.conversationId as ConversationId),
    ];
    const interrupted: ConversationId[] = [];
    for (const id of chatIds) {
      const live = await harness.snapshot(LiveDoc, id, ctx);
      const inbox = await harness.snapshot(InboxDoc, id, ctx);
      if (live?.run || inbox?.items.some((item) => item.mode !== "write"))
        interrupted.push(id);
    }
    // Apply the no-replay policy before enabling any scheduler or input.
    const wiki = await harness.snapshot(WikiCurationDoc, ROOT_CONVERSATION_ID, ctx);
    const recoveryIds = wiki?.conversationId === undefined ? chatIds : [...chatIds, wiki.conversationId as ConversationId];
    const recovery = await prepareRestart(harness, recoveryIds);
    for (const id of recovery.interruptedIds)
      if (!interrupted.includes(id)) interrupted.push(id);
    for (const assistant of assistants) if (!assistant.deleting) ensureAgentMemory(paths.workspace, assistant.id);
    const rootAgent = await root.agent(ctx);
    await harness.commit(async (tx) => {
      const files = new TaskFiles(paths.workspace);
      for (const owner of chatIds) {
        const assistant = assistants.find(item => item.conversationId === owner);
        if (!assistant?.deleting) await setAgentResources(tx, owner, workspaceAgentResources(paths.workspace, assistant?.id));
        for (const id of await subagentIds(tx, owner)) {
          if (!(await initializeTaskAgent(tx, id, files))) await initializeDelegation(tx, id);
        }
      }
      for (const id of recovery.interruptedChildren) await markTaskInterrupted(tx, id);
      // Backend AgentDocs remain worker-owned. Main/side chat models above are global-policy projections.
      // Refresh side tools and metadata without changing chat history.
      for (const chat of chats)
        await configure(tx, Number(chat.id) as ConversationId, {
          cwd: paths.workspace,
          ...(preferred && selected && {
            model: { provider: selected.provider, modelId: selected.id },
            thinkingLevel: preferred.thinking ?? "off",
          }),
          ...sideChatScope(rootAgent),
          instructions: null,
        });
      for (const item of assistants) {
        const id = item.conversationId as ConversationId;
        await configure(tx, id, {
          cwd: paths.workspace,
          ...(preferred && selected && {
            model: { provider: selected.provider, modelId: selected.id },
            thinkingLevel: preferred.thinking ?? "off",
          }),
          ...assistantScope(rootAgent),
        });
      }
      for (const id of interrupted) {
        (await tx.doc(Recovery, id)).interruption =
          "The previous work was interrupted by a server restart. Please resend if needed.";
        await tx.appendEntry(id, {
          kind: "piko.interrupted",
          model: [
            {
              role: "user",
              content:
                "The previous work was interrupted. Saved messages are history. Do not resume or repeat tools automatically; act only on new requests.",
              timestamp: Date.now(),
            },
          ],
        });
      }
    }, ctx);
    logInfo("runtime.recovery.completed", {
      conversationCount: chatIds.length,
      interruptedConversationCount: interrupted.length,
      interruptedChildCount: recovery.interruptedChildren.length,
    });
    return { storage, database, harness, maintenance };
  } catch (error) {
    await harness.close(ctx);
    throw error;
  }
}
