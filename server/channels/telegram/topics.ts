import { logWarn } from "../../logging";
import type { ConversationStores } from "../../chat/stores";
import type { ConversationStore } from "../../chat/conversations";
import type { TelegramTopicScope } from "../../runtime/telegram-topic-doc";
import type { TelegramTopicState } from "../../runtime/telegram-topics";
import { isDefiniteApiRejection, isMissingTopic, telegramErrorCode, type TelegramApi, type TelegramTransport } from "./api";
import { TelegramConversationOutput } from "./conversation-output";

export type TopicRoute = {
  assistantId: string;
  conversationId: string;
  threadId: number;
  store: ConversationStore;
  api: TelegramTransport;
  output: TelegramConversationOutput;
  detach: () => void;
};

/** Piko is authoritative. Only mutate Telegram topics whose identity Piko created and recorded. */
export class TelegramTopicSync {
  private readonly routes = new Map<number, TopicRoute>();
  private readonly blocked = new Set<number>();
  private closed = false;
  private dirty = false;
  private worker?: Promise<void>;
  private retry?: ReturnType<typeof setInterval>;
  private detach?: () => void;
  private state?: TelegramTopicState;
  private live?: ReadonlySet<string>;

  constructor(private readonly scope: TelegramTopicScope, private readonly openState: () => Promise<TelegramTopicState>,
    private readonly stores: Pick<ConversationStores, "assistant">,
    private readonly api: Pick<TelegramApi, "inTopic" | "createTopic" | "renameTopic" | "deleteTopic">) {}

  route(threadId: number) {
    const route = this.routes.get(threadId);
    return !this.closed && route && this.live?.has(route.assistantId) && !this.blocked.has(threadId) ? route : undefined;
  }

  async unlinked(threadId: number) {
    if (this.closed || this.blocked.has(threadId)) return;
    const api = this.api.inTopic(threadId, () => {});
    await api.send(this.scope.chatId, "This topic is not connected to an assistant. Piko manages assistant topics automatically.", false);
  }

  start() {
    this.kick();
    this.retry = setInterval(() => this.kick(), 60_000);
  }

  private kick() {
    if (this.closed) return;
    this.dirty = true;
    if (this.worker) return;
    this.worker = (async () => {
      while (this.dirty && !this.closed) {
        this.dirty = false;
        try { await this.reconcile(); }
        catch (error) { logWarn("telegram.topics.sync_failed", { telegramCode: telegramErrorCode(error) }); }
      }
    })().finally(() => {
      this.worker = undefined;
      if (this.dirty) this.kick();
    });
  }

  private async reconcile() {
    const state = this.state ??= await this.openState();
    if (this.closed) return;
    this.detach ??= state.watch(ids => {
      this.live = ids;
      this.kick();
    });
    const { assistants, links } = await state.snapshot(this.scope);
    if (this.closed) return;
    const desired = new Map(assistants.map(item => [item.id, item.name]));
    const conversationIds = new Map(assistants.map(item => [item.id, item.conversationId]));
    this.live ??= new Set(desired.keys());
    const active = new Map(links.flatMap(link => link.threadId !== undefined && !this.blocked.has(link.threadId) &&
      !link.deleting && !link.unavailable && desired.has(link.assistantId) ? [[link.threadId, link.assistantId] as const] : []));
    for (const [threadId, route] of this.routes) {
      if (active.get(threadId) !== route.assistantId) await this.drop(route);
    }
    for (const [threadId, assistantId] of active) {
      if (this.closed) return;
      if (!this.routes.has(threadId)) {
        try { await this.attach(state, assistantId, threadId, conversationIds.get(assistantId) ?? ""); }
        catch (error) { logWarn("telegram.topics.observe_failed", { telegramCode: telegramErrorCode(error) }); }
      }
    }
    for (const { assistantId, threadId, syncedName, deleting, unavailable } of links) {
      if (this.closed) return;
      if (threadId === undefined) continue; // Creation outcome unknown; don't risk another topic.
      const name = desired.get(assistantId);
      const remove = deleting || name === undefined;
      if (!remove && (unavailable || this.blocked.has(threadId) || name === syncedName)) continue;
      try {
        if (remove) await this.api.deleteTopic(this.scope.chatId, threadId);
        else await this.api.renameTopic(this.scope.chatId, threadId, name);
      } catch (error) {
        if (isMissingTopic(error)) {
          await state.update(this.scope, assistantId, { kind: remove ? "deleted" : "unavailable", threadId });
          if (!remove) {
            logWarn("telegram.topics.destination_unavailable", { threadId });
            this.dirty = true;
          }
        } else logWarn("telegram.topics.update_failed", { telegramCode: telegramErrorCode(error) });
        continue;
      }
      await state.update(this.scope, assistantId, remove ? { kind: "deleted", threadId } : { kind: "renamed", threadId, name });
    }
    const reserved = new Set(links.map(link => link.assistantId));
    for (const { id, name } of assistants) {
      if (this.closed) return;
      if (reserved.has(id) || !await state.reserve(this.scope, id)) continue;
      let threadId: number;
      try { threadId = await this.api.createTopic(this.scope.chatId, name); }
      catch (error) {
        const rejected = isDefiniteApiRejection(error);
        if (rejected) await state.update(this.scope, id, { kind: "rejected" });
        logWarn(rejected ? "telegram.topics.create_rejected" : "telegram.topics.create_uncertain", { telegramCode: telegramErrorCode(error) });
        // Avoid sending a batch against an unavailable or rate-limited API.
        return;
      }
      await state.update(this.scope, id, { kind: "created", threadId, name });
      this.dirty = true;
    }
  }

  private async attach(state: TelegramTopicState, assistantId: string, threadId: number, conversationId: string) {
    const store = await this.stores.assistant(assistantId);
    if (this.closed || !this.live?.has(assistantId)) return;
    let route: TopicRoute;
    const api = this.api.inTopic(threadId, () => {
      this.blocked.add(threadId);
      logWarn("telegram.topics.destination_unavailable", { threadId });
      this.kick();
      void state.update(this.scope, assistantId, { kind: "unavailable", threadId }).catch(error => {
        logWarn("telegram.topics.state_failed", { telegramCode: telegramErrorCode(error) });
      });
    }, () => this.route(threadId) === route);
    const output = new TelegramConversationOutput(api, this.scope.chatId, 800, () => true);
    route = { assistantId, conversationId, threadId, api, store, output, detach: () => {} };
    this.routes.set(threadId, route);
    try {
      route.detach = await store.observeRuntime(event => {
        output.accept(event);
        if (event.type === "deleted") this.kick();
      });
    } catch (error) { await this.drop(route); throw error; }
  }

  private async drop(route: TopicRoute) {
    this.routes.delete(route.threadId);
    route.detach();
    await route.output.close(1000);
  }

  async close() {
    this.closed = true;
    clearInterval(this.retry);
    this.detach?.();
    await this.worker;
    await Promise.all([...this.routes.values()].map(route => this.drop(route)));
  }
}
