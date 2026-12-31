import { createHash } from "node:crypto";
import { assistantContacts, contactProfile } from "./assistant-contacts";
import { PeerMessageRejected, createPeerClient, type RemoteMessage } from "../channels/peers/channel";
import type { PeerConfig } from "../channels/peers/config";
import { PeerAlreadyAccepted } from "./peer-admission";
import { ASSISTANT_DELEGATION_REQUEST_PREFIX } from "./input-origin";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { getSupportedThinkingLevels, type ModelThinkingLevel, type Models } from "@earendil-works/pi-ai";
import {
  createRegistry,
  ROOT_CONVERSATION_ID,
  type Harness,
  type ConversationId,
  type Storage,
} from "@earendil-works/pi-durable";
import type { WorkspacePaths } from "../workspace";
import { compatibleThinking } from "../../shared/thinking";
import type { ModelSelection } from "../../shared/runtime";
import type { AssistantSubagentsRuntime, AppRuntime } from "./types";
import { ModelConfigurationError, RuntimeBusyError } from "./types";
import { DurableChatSession } from "./conversation-session";
import { createSubagentRuntime } from "./subagents/runtime";
import { delegationStatus, listDelegations } from "./subagents/delegations";
import { createSubagentTools } from "./subagents/tools";
import { DurableAssistantTasks } from "./tasks/service";
import { prepareTaskAgent } from "./tasks/agent";
import { TaskFiles } from "../task-files";
import { createTaskTools } from "./tasks/tools";
import { createWorkspaceResources, loadWorkspaceSkill } from "./resources";
import { createAssistantTools } from "./assistant-tools";
import {
  loadWorkspaceModels,
  availableBackground,
  type WorkspaceModelConfig,
} from "./model-config";
import { readConfigEnvironment } from "../config/files";
import { readApplicationSettings, type ApplicationSettings } from "../config";
import { createWebTools } from "./web-tools";
import {
  createMemoryCurationExtension,
  MemoryCurationService,
} from "./memory-curation";
import { createPikoCodingTools } from "./coding-tools";
import { createWikiCurationExtension, WikiCurationService } from "./wiki-curation";
import { createSessionSearchTools } from "./session-search-tools";
import { SideChatError, requireSideChat } from "./side-chats";
import { SideChats } from "./side-chat-service";
import { Assistants, AssistantDefinitions, AssistantError, requireAssistant } from "./assistants";
import { AppEventHub } from "../app-events/hub";
import { ConversationNotices } from "./conversation-notices";
import { openRuntime } from "./bootstrap";
import { settingsSnapshot } from "./settings";
import { applyAssistantModelPatch, assistantModelSettings, readAssistantModelPatch, validateAssistantModelPatch } from "./assistant-models";
import { ModelSettingsStore, SettingsValidationError } from "../settings/configuration";
import type { SaveModelSettings } from "../../shared/settings";
import type { ModelProfile } from "../config/schema";
import { StorageRetentionService } from "./storage-retention";
import { AttachmentStore } from "../attachments/store";
import { createSentAttachmentTools } from "./sent-attachments";
import { join } from "node:path";
import { createToolSearchExtension } from "@earendil-works/pi-durable/tool-search";
import { McpManager } from "./mcp/extension";
import { readMcpConfig } from "../tools/mcp/config";
import { WorkspaceMemoryStore } from "../memory/store";

/** One owner for storage, scheduler and root-only services; per-chat controllers never close it. */
class PikoRuntime {
  private storage!: Storage;
  private database!: Awaited<ReturnType<typeof openRuntime>>["database"];
  sideChats!: SideChats;
  assistants!: Assistants;
  readonly events = new AppEventHub();
  private notices!: ConversationNotices;
  private harness!: Harness;
  private config!: WorkspaceModelConfig;
  private applicationSettings!: ApplicationSettings;
  private env: Record<string, string | undefined> = {};
  private readonly settingsStore: ModelSettingsStore;
  private searchConfigured = false;
  private tasks!: DurableAssistantTasks;
  private memoryTask!: ReturnType<typeof createMemoryCurationExtension>["task"];
  private readonly memorySessions = new Map<ConversationId, DurableChatSession>();
  private wiki?: WikiCurationService;
  private retention?: StorageRetentionService;
  private mcp?: McpManager;
  private main!: DurableChatSession;
  private readonly sessions = new Map<
    ConversationId,
    Promise<DurableChatSession>
  >();
  private closing = false;
  private closed?: Promise<void>;
  constructor(
    private readonly paths: WorkspacePaths,
    private readonly models?: Models,
    private readonly peerMessaging?: PeerConfig,
  ) { this.settingsStore = new ModelSettingsStore(paths.home); }

  async init() {
    const settings = (this.applicationSettings = readApplicationSettings(this.paths.home));
    const env = (this.env = readConfigEnvironment(this.paths.home));
    const config = (this.config = await loadWorkspaceModels({
      home: this.paths.home,
      settings,
      env,
      models: this.models,
    }));
    const coding = await createPikoCodingTools();
    const background = async () => {
      const profile = config.background;
      if (!profile) throw new Error("No main model is selected; choose one in Settings before starting background work.");
      return availableBackground(config.models, profile);
    };
    const children = createSubagentRuntime({
      storage: () => this.storage,
      prepareInput: (child, context) => prepareTaskAgent(this.harness, child, new TaskFiles(this.paths.workspace), context),
      acceptReport: async (id, operation) => {
        if (this.closing) return false;
        try {
          return await (await this.session(id)).receiveReport(operation);
        } catch (error) {
          // A permanently archived/missing owner consumes the report without waking it.
          if (error instanceof SideChatError || error instanceof AssistantError) return true;
          throw error;
        }
      },
    });
    const bindings = (owner: ConversationId) => this.memorySessions.get(owner)?.bindings ?? new Map();
    const memory = createMemoryCurationExtension({
      workspace: this.paths.workspace,
      bindings,
      background,
      coding,
    });
    this.memoryTask = memory.task;
    const wiki = createWikiCurationExtension({ workspace: this.paths.workspace, bindings,
      mainAgent: () => this.main.native.agent(ctx), background, coding });
    const web = createWebTools(env, { settings: settings.tools });
    const sessionSearch = createSessionSearchTools(() => this.storage);
    this.searchConfigured = web.searchConfigured;
    const registry = createRegistry();
    for (const extension of [
      coding,
      createToolSearchExtension(),
      createWorkspaceResources(this.paths),
      createAssistantTools(() => this.assistants, id => this.session(id), this.peerMessaging && createPeerClient(this.peerMessaging)),
      web.extension,
      children.extension,
      createSubagentTools(children, background),
      createTaskTools(() => this.tasks),
      memory.extension,
      memory.guard,
      wiki.extension,
      sessionSearch,
      createSentAttachmentTools(new AttachmentStore(join(this.paths.state, "attachments"))),
    ])
      registry.install(extension);
    this.mcp = new McpManager(readMcpConfig(this.paths.home), env, this.paths.workspace, registry);
    let opened: Awaited<ReturnType<typeof openRuntime>>;
    try {
      await this.mcp.start();
      opened = await openRuntime(this.paths, config, registry);
    } catch (error) {
      await this.mcp.close();
      throw error;
    }
    this.storage = opened.storage;
    this.database = opened.database;
    const harness = (this.harness = opened.harness);
    this.sideChats = new SideChats(
      harness,
      this.paths.workspace,
      opened.maintenance,
      this.database,
      config.models,
      (id) => this.session(id),
      async id => {
        const opening = this.sessions.get(id);
        if (opening && (await opening).closed && this.sessions.get(id) === opening) this.sessions.delete(id);
      },
      () => this.main.native.agent(ctx),
      () => this.config.defaultModel,
    );
    this.assistants = new Assistants(harness, this.paths.workspace, () => this.main.native.agent(ctx), config, opened.maintenance, this.database,
      (id, allowDeleting) => this.session(id, allowDeleting),
      async id => {
        const opening = this.sessions.get(id);
        if (opening && (await opening).closed && this.sessions.get(id) === opening) {
          this.sessions.delete(id);
          this.memorySessions.delete(id);
        }
      }, () => this.tasks.recoverDeletions());
    try {
      this.notices = new ConversationNotices(harness, this.events.publish);
      await this.notices.start();
      this.main = await this.session();
      this.tasks = new DurableAssistantTasks(
        harness,
        this.paths.workspace,
        children,
        async owner => {
          const session = await this.session(owner);
          if (!session.canReport) throw new RuntimeBusyError();
          await session.ensureReady();
          return session.native.agent(ctx);
        },
        opened.maintenance,
        background,
      );
      this.wiki = new WikiCurationService(harness, wiki.task, bindings);
      await this.tasks.recoverDeletions();
      harness.resume();
      await this.assistants.recoverDeletions();
      this.tasks.start();
      const activeAssistants = await harness.commit(async tx =>
        (await tx.doc(AssistantDefinitions)).items
          .filter(item => !item.deleting && item.conversationId !== Number(ROOT_CONVERSATION_ID))
          .map(item => item.conversationId as ConversationId),
      ctx);
      for (const id of activeAssistants) {
        try { await this.session(id); }
        catch (error) { if (!(error instanceof AssistantError && (error.status === 404 || error.status === 409))) throw error; }
      }
      await this.wiki.start();
      this.retention = new StorageRetentionService(harness, opened.maintenance);
      await this.retention.start();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async session(id = ROOT_CONVERSATION_ID, allowDeleting = false): Promise<DurableChatSession> {
    if (this.closing) throw new Error("Piko is shutting down.");
    const assistant = await this.harness.commit(async tx => {
      const assistant = (await tx.doc(AssistantDefinitions)).items.find(item => item.conversationId === id);
      if (assistant) {
        if (assistant.deleting && !allowDeleting) throw new AssistantError("Assistant is being deleted.", 409);
      } else if (id === ROOT_CONVERSATION_ID) {
        throw new AssistantError("Main assistant is missing from directory.");
      } else {
        await requireSideChat(tx, String(id));
      }
      return assistant ? { id: assistant.id, deleting: assistant.deleting === true } : undefined;
    }, ctx);
    let opening = this.sessions.get(id);
    if (!opening) {
      opening = (async () => {
        const conversation = await this.harness.conversation(id, ctx);
        if (!conversation) throw new SideChatError("Conversation not found.");
        const value = new DurableChatSession(
          this.paths,
          this.harness,
          this.storage,
          this.database,
          conversation,
          this.config,
          this.searchConfigured,
          async () => {
            if (this.closing) throw new Error("Piko is shutting down.");
            if (id !== ROOT_CONVERSATION_ID)
              await this.harness.commit(async (tx) => {
                const assistant = (await tx.doc(AssistantDefinitions)).items.find(item => item.conversationId === id);
                if (assistant) {
                  if (assistant.deleting) throw new AssistantError("Assistant is being deleted.", 409);
                } else if ((await requireSideChat(tx, String(id))).metadata.archivedAt !== null)
                  throw new SideChatError("This side chat is archived.", 409);
              }, ctx);
          },
          assistant ? async () => (await this.assistantModelSettings(assistant.id)).effective ?? undefined : undefined,
        );
        try {
          await value.init();
          if (assistant && !assistant.deleting) {
            const memory = new MemoryCurationService(this.harness, this.memoryTask, () => value.bindings, undefined, id);
            value.attachMemory(memory);
            this.memorySessions.set(id, value);
            await memory.start();
          }
          return value;
        } catch (error) {
          this.memorySessions.delete(id);
          await value.dispose();
          throw error;
        }
      })();
      this.sessions.set(id, opening);
      void opening.catch(() => {
        this.sessions.delete(id);
      });
    }
    return opening;
  }
  async sideSession(value: string) {
    const { id } = await this.harness.commit(
      (tx) => requireSideChat(tx, value),
      ctx,
    );
    return this.session(id);
  }
  async peerContacts() {
    return this.harness.commit(async tx => assistantContacts((await tx.doc(AssistantDefinitions)).items).map(contactProfile), ctx);
  }
  async receivePeerMessage(message: RemoteMessage) {
    let target: DurableChatSession;
    try { target = await this.assistantSession(message.to); }
    catch (error) { if (error instanceof AssistantError) throw new PeerMessageRejected("Assistant not found."); throw error; }
    const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
    try {
      await target.submitAssistantMessage(message.text, `${ASSISTANT_DELEGATION_REQUEST_PREFIX}peer-v1:${hash([message.peer, message.messageId])}`, {
        channel: "delegation", sender: message.sender, remote: { peer: message.peer,
          fingerprint: hash([message.to, message.sender.id, message.text]) },
      });
    } catch (error) {
      if (error instanceof PeerAlreadyAccepted) return;
      if (error instanceof ModelConfigurationError || error instanceof AssistantError) throw new PeerMessageRejected("Target assistant is not available.");
      throw error;
    }
  }
  async assistantSession(value: string): Promise<DurableChatSession> {
    const id = await this.harness.commit(async tx => (await requireAssistant(tx, value)).conversationId as ConversationId, ctx);
    return this.session(id);
  }
  async assistantSubagents(id: string) {
    const owner = await this.harness.commit(async tx => (await requireAssistant(tx, id)).conversationId, ctx);
    return this.subagentsService(String(owner));
  }
  async requireActiveAssistant(id: string): Promise<void> {
    await this.harness.commit(tx => requireAssistant(tx, id, false), ctx);
  }
  tasksService() {
    return this.tasks;
  }
  subagentsService(conversationId?: string): AssistantSubagentsRuntime {
    const owner = conversationId === undefined ? ROOT_CONVERSATION_ID : Number(conversationId) as ConversationId;
    return {
      list: () => this.harness.commit(tx => listDelegations(tx, owner), ctx),
      status: id => this.harness.commit(tx => delegationStatus(tx, owner, id), ctx),
    };
  }
  skill(name: string) {
    return loadWorkspaceSkill(this.paths, name);
  }
  async settings() {
    return settingsSnapshot(await this.main.native.agent(ctx), this.config, await this.settingsStore.snapshot());
  }
  async assistantModelSettings(id: string) {
    const preferences = await this.harness.commit(async tx => {
      const { model, thinking } = await requireAssistant(tx, id);
      return { model: model && { provider: model.provider, model: model.model }, thinking };
    }, ctx);
    return assistantModelSettings(this.config, preferences);
  }
  async updateAssistant(id: string, draft: unknown, token?: string, modelPreferences?: unknown) {
    const { detail, modelChanged } = await this.assistants.updateRecord(id, draft, token, modelPreferences);
    if (modelPreferences !== undefined) await this.syncAssistantModel(id, modelChanged);
    return detail;
  }
  async saveAssistantModelSettings(id: string, input: unknown) {
    const patch = readAssistantModelPatch(input);
    await validateAssistantModelPatch(patch, this.config);
    const changed = await this.harness.commit(async tx => {
      const item = await requireAssistant(tx, id);
      return applyAssistantModelPatch(item, patch, this.config);
    }, ctx);
    return this.syncAssistantModel(id, changed);
  }
  private async syncAssistantModel(id: string, changed: boolean) {
    const result = await this.assistantModelSettings(id);
    const session = await this.assistantSession(id);
    // A busy conversation keeps its current model. Fresh admissions resolve settings again.
    if (!session.isStreaming && result.effective) await session.syncConfiguredModel().catch(error => {
      if (!(error instanceof RuntimeBusyError) && !(error instanceof ModelConfigurationError)) throw error;
    });
    if (changed) this.events.publish({ type: "models-changed" });
    return result;
  }
  private async validateSettingsSelection(selection: ModelSelection | null) {
    if (!selection) return;
    const model = this.config.models.getModel(selection.provider, selection.model);
    if (!model)
      throw new SettingsValidationError("该模型不在部署配置的模型目录中，请检查 models.json。");
    const available = (await this.config.models.getAvailable(selection.provider)).some(item => item.id === selection.model);
    if (!available)
      throw new SettingsValidationError(`模型 ${selection.provider}/${selection.model} 当前不可用，请检查部署配置中的模型凭据。`);
    const thinking = selection.thinking ?? "off";
    if (!getSupportedThinkingLevels(model).includes(thinking as ModelThinkingLevel))
      throw new SettingsValidationError(`模型 ${selection.provider}/${selection.model} 不支持思考强度 ${thinking}。`);
  }
  async saveModelSettings(request: SaveModelSettings) {
    const normalize = (selection: ModelSelection): ModelSelection => {
      const model = this.config.models.getModel(selection.provider, selection.model);
      return model ? { ...selection, thinking: compatibleThinking(getSupportedThinkingLevels(model), selection.thinking) } : selection;
    };
    const mainModel = request.mainModel && normalize(request.mainModel);
    const backgroundModel = request.backgroundModel && normalize(request.backgroundModel);
    const backgroundThinking = !backgroundModel && mainModel && request.backgroundThinking !== null
      ? normalize({ ...mainModel, thinking: request.backgroundThinking }).thinking ?? null : null;
    const draft: SaveModelSettings = { ...request, mainModel, backgroundModel, backgroundThinking };
    const previous = await this.settingsStore.snapshot();
    const mainChanged = JSON.stringify(previous.mainModel) !== JSON.stringify(draft.mainModel);
    const { changed } = await this.settingsStore.save(draft, async candidate => {
      await this.validateSettingsSelection(candidate.mainModel);
      await this.validateSettingsSelection(candidate.backgroundModel);
      if (!candidate.backgroundModel && candidate.mainModel && candidate.backgroundThinking)
        await this.validateSettingsSelection({ ...candidate.mainModel, thinking: candidate.backgroundThinking });
    });
    const main = draft.mainModel ? {
      provider: draft.mainModel.provider,
      model: draft.mainModel.model,
      thinking: draft.mainModel.thinking ?? "off",
    } satisfies ModelProfile : undefined;
    const backgroundOverride = draft.backgroundModel ? {
      provider: draft.backgroundModel.provider,
      model: draft.backgroundModel.model,
      thinking: draft.backgroundModel.thinking ?? "off",
    } satisfies ModelProfile : undefined;
    this.applicationSettings.agent.profiles.default = main;
    this.applicationSettings.agent.profiles.background = backgroundOverride;
    this.applicationSettings.agent.profiles.backgroundThinking = backgroundOverride
      ? undefined : draft.backgroundThinking ?? undefined;
    this.config.defaultModel = main;
    this.config.background = backgroundOverride ?? (main ? {
      ...main,
      thinking: draft.backgroundThinking ?? main.thinking,
    } : undefined);

    let pendingConversations = 0;
    if (mainChanged && main) {
      for (const opening of this.sessions.values()) {
        try {
          const session = await opening;
          if (session.closed) continue;
          await session.syncConfiguredModel();
        } catch {
          pendingConversations++;
        }
      }
    }
    if (changed) this.events.publish({ type: "models-changed" });
    return {
      snapshot: await this.settings(),
      pendingConversations: mainChanged ? pendingConversations : 0,
    };
  }
  close(): Promise<void> {
    if (this.closed) return this.closed;
    this.closing = true;
    this.closed = (async () => {
      for (const session of this.memorySessions.values()) session.stopMemory();
      await this.wiki?.close();
      try {
        await this.retention?.close();
        await this.sideChats?.close();
        await this.assistants?.close();
        this.notices?.close();
        this.events.close();
        await this.tasks?.close();
        await Promise.allSettled(
          [...this.sessions.values()].map(async (value) =>
            (await value).dispose(),
          ),
        );
      } finally {
        try { await this.harness?.close(ctx); }
        finally { await this.mcp?.close(); }
      }
    })();
    return this.closed;
  }
}

export function createPiRuntime(
  paths: WorkspacePaths,
  options: { models?: Models; peerMessaging?: PeerConfig } = {},
): AppRuntime {
  const memoryStore = new WorkspaceMemoryStore(paths.workspace);
  let opening: Promise<PikoRuntime> | undefined;
  let closing: Promise<void> | undefined;
  async function get() {
    if (closing) throw new Error("Piko is shutting down.");
    return (opening ??= (async () => {
      const runtime = new PikoRuntime(paths, options.models, options.peerMessaging);
      await runtime.init();
      return runtime;
    })().catch((error) => {
      opening = undefined;
      throw error;
    }));
  }
  const session = async (id?: string) => {
    const runtime = await get();
    if (
      id !== undefined &&
      (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
    )
      throw new SideChatError("Side chat not found.");
    return id === undefined ? runtime.session() : runtime.sideSession(id);
  };
  return {
    peerMessaging: { contacts: async () => (await get()).peerContacts(), receive: async message => (await get()).receivePeerMessage(message) },
    appEvents: async () => (await get()).events,
    tasks: async () => (await get()).tasksService(),
    subagents: async conversationId => (await get()).subagentsService(conversationId),
    skill: async name => (await get()).skill(name),
    assistants: {
      list: async () => (await get()).assistants.list(),
      detail: async id => (await get()).assistants.detail(id),
      create: async (requestId, draft) => (await get()).assistants.create(requestId, draft),
      update: async (id, draft, token, modelPreferences) => (await get()).updateAssistant(id, draft, token, modelPreferences),
      telegramBindings: async () => (await get()).assistants.telegramBindings(),
      remove: async id => (await get()).assistants.remove(id),
      session: async id => (await get()).assistantSession(id),
      compact: async id => (await (await get()).assistantSession(id)).compact(),
      subagents: async id => (await get()).assistantSubagents(id),
      modelSettings: async id => (await get()).assistantModelSettings(id),
      saveModelSettings: async (id, patch) => (await get()).saveAssistantModelSettings(id, patch),
      describe: async id => (await (await get()).assistantSession(id)).describe(),
    },
    sideChats: {
      list: async () => (await get()).sideChats.list(),
      create: async requestId => (await get()).sideChats.create(requestId),
      rename: async (id, title) => (await get()).sideChats.rename(id, title),
      generateTitle: async (id, requestIds, signal, onlyIfEmpty) =>
        (await get()).sideChats.generateTitle(id, requestIds, signal, onlyIfEmpty),
      remove: async id => (await get()).sideChats.remove(id),
    },
    isModelReady: async () => (await session()).modelReady(),
    settings: async () => (await get()).settings(),
    saveModelSettings: async draft => (await get()).saveModelSettings(draft),
    memory: {
      readAbout: () => memoryStore.readAbout(),
      writeAbout: write => memoryStore.writeAbout(write),
      readRules: () => memoryStore.readRules(),
      writeRules: write => memoryStore.writeRules(write),
      readAssistantMemory: async id => {
        await (await get()).requireActiveAssistant(id);
        return memoryStore.readAssistantMemory(id);
      },
      writeAssistantMemory: async (id, write) => {
        await (await get()).requireActiveAssistant(id);
        return memoryStore.writeAssistantMemory(id, write);
      },
      readAssistantDays: async (id, before) => {
        await (await get()).requireActiveAssistant(id);
        return memoryStore.readAssistantDays(id, before);
      },
    },
    createSession: session,
    describe: async (id) => (await session(id)).describe(),
    compact: async (id) => (await session(id)).compact(),
    stop: async (commandId, id) => (await session(id)).abort(commandId),
    dispose: () =>
      (closing ??= (async () => {
        if (opening) await (await opening).close();
      })()),
  };
}
