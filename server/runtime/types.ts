import type { DailyPage, MemoryDocument, MemoryWrite } from "../../shared/memory";
import type { StoredAttachment } from "../attachments/store";
import type { SideChat } from "../../shared/side-chats";
import type { AssistantDraft, AssistantListItem, AssistantDetail } from "../../shared/assistants";
import type { ModelSettingsSnapshot, SaveModelSettings, SaveModelSettingsResult } from "../../shared/settings";
import type { AssistantMessageSender, ChatSendMode, ConversationResponse, ConversationActivity, HistoryPage, MessageEvent, SubmissionReceipt } from "../../shared/chat";
import type { CompactionEvent, CompactionResult, RuntimeDescription } from "../../shared/runtime";
import type { TaskExecutionDetail, AssistantTask, AssistantTaskCommand, AssistantTaskDetail, AssistantTaskReceipt } from "../../shared/tasks";
/** Runtime facts. Transport snapshots and channel-specific rendering instructions do not belong here. */
export type SessionEvent =
  | MessageEvent
  | { type: "tool"; activity: { callId: string; name: string; summary: string; status: "running" | "done" | "error"; durationMs?: number } }
  | { type: "run-start" }
  | { type: "run-end"; submissions: readonly SubmissionReceipt[] }
  | { type: "input-applied" }
  | { type: "activity"; activity: ConversationActivity }
  | { type: "invalidated" }
  | { type: "deleted" }
  | { type: "error"; message: string }
  | CompactionEvent;
/** A native compaction task was admitted; its lifecycle observer owns the terminal notification. */
export class CompactionExecutionError extends Error {}
export type InputSource = { channel: "app" } | { channel: "telegram"; botId: string; chatId: string }
  | AssistantMessageSource;
export type AssistantMessageSource = { channel: "delegation"; sender: AssistantMessageSender;
  fromConversationId?: number; remote?: { peer: string; fingerprint: string } };
export class RuntimeBusyError extends Error { constructor() { super("Stop the current reply before changing runtime configuration."); } }
export class StorageDeletionBlocked extends Error { readonly status = 409; }
export class ModelConfigurationError extends Error {
  readonly status = 409;
}
/** Only this boundary crosses into the native adapter. */
export interface ChatSession {
  readonly isStreaming: boolean;
  snapshot(options?: { limit: number }): Promise<ConversationResponse>;
  history(before?: string, limit?: number): Promise<HistoryPage>;
  submit(text: string, requestId: string, source?: InputSource, attachments?: readonly StoredAttachment[], whenBusy?: ChatSendMode): Promise<{ submission: SubmissionReceipt; duplicate: boolean }>;
  submission(requestId: string): Promise<SubmissionReceipt | undefined>;
  subscribe(listener: (event: SessionEvent) => void): () => void;
  abort(commandId?: string): Promise<boolean>;
  dispose(): Promise<void>;
}
export interface AssistantTasksRuntime {
  list(): Promise<AssistantTask[]>;
  detail(id: string, before?: string): Promise<AssistantTaskDetail>;
  command(command: AssistantTaskCommand): Promise<AssistantTaskReceipt>;
  result(id: string, executionId: string): Promise<TaskExecutionDetail>;
}
export type SubagentStatus = "working" | "interrupted" | "stopped" | "failed" | "finished";
export type SubagentListItem = { id: string; title: string; task: string; status: SubagentStatus };
export type SubagentDetail = { id: string; title: string; status: SubagentStatus; detail?: string; recentSteps: string[] };
export interface AssistantSubagentsRuntime {
  list(): Promise<SubagentListItem[]>;
  status(id: string): Promise<SubagentDetail | undefined>;
}
export type WorkspaceSkillDetail = {
  name: string;
  description: string;
  body: string;
  disableModelInvocation: boolean;
};
/** Conversation control and observation; the runtime owns each session's lifetime. */
export interface ConversationRuntime {
  createSession(conversationId?: string): Promise<ChatSession>;
  isModelReady(): Promise<boolean>;
  describe(conversationId?: string): Promise<RuntimeDescription>;
  compact(conversationId?: string): Promise<CompactionResult>;
  stop(commandId?: string, conversationId?: string): Promise<boolean>;
}
export interface TasksRuntimeAccess { tasks(): Promise<AssistantTasksRuntime>; }
export interface WorkspaceRuntimeAccess {
  subagents(conversationId?: string): Promise<AssistantSubagentsRuntime>;
  skill(name: string): Promise<WorkspaceSkillDetail | undefined>;
}
export interface SettingsRuntime {
  settings(): Promise<ModelSettingsSnapshot>;
  saveModelSettings(draft: SaveModelSettings): Promise<SaveModelSettingsResult>;
}
export interface MemoryRuntime {
  readAbout(): Promise<MemoryDocument>;
  writeAbout(write: MemoryWrite): Promise<MemoryDocument>;
  readRules(): Promise<MemoryDocument>;
  writeRules(write: MemoryWrite): Promise<MemoryDocument>;
  readAssistantMemory(id: string): Promise<MemoryDocument>;
  writeAssistantMemory(id: string, write: MemoryWrite): Promise<MemoryDocument>;
  readAssistantDays(id: string, before?: string): Promise<DailyPage>;
}
export interface SideChatsRuntime {
  sideChats: {
    list(): Promise<SideChat[]>;
    create(requestId: string): Promise<SideChat>;
    rename(id: string, title: string): Promise<SideChat>;
    generateTitle(id: string, requestIds?: readonly string[], signal?: AbortSignal, onlyIfEmpty?: boolean): Promise<SideChat>;
    remove(id: string): Promise<void>;
  };
}
export interface AssistantsRuntime {
  assistants: {
    list(): Promise<AssistantListItem[]>;
    detail(id: string): Promise<AssistantDetail>;
    create(requestId: string, draft: AssistantDraft): Promise<AssistantDetail>;
    update(id: string, draft: AssistantDraft, telegramBotToken?: string, modelPreferences?: unknown): Promise<AssistantDetail>;
    telegramBindings(): Promise<{ id: string; token: string }[]>;
    remove(id: string): Promise<void>;
    session(id: string): Promise<ChatSession>;
    compact(id: string): Promise<CompactionResult>;
    subagents(id: string): Promise<AssistantSubagentsRuntime>;
    describe(id: string): Promise<RuntimeDescription>;
    modelSettings(id: string): Promise<import("../../shared/settings").AssistantModelSettings>;
    saveModelSettings(id: string, patch: unknown): Promise<import("../../shared/settings").AssistantModelSettings>;
  };
}
/** The application composition root owns one runtime and its lifecycle. */
export interface AppRuntime extends ConversationRuntime, TasksRuntimeAccess,
  WorkspaceRuntimeAccess, SettingsRuntime, SideChatsRuntime, AssistantsRuntime {
  memory: MemoryRuntime;
  peerMessaging: import("../channels/peers/channel").PeerRuntime;
  appEvents(): Promise<import("../app-events/hub").AppEventSource>;
  dispose(): Promise<void>;
}
