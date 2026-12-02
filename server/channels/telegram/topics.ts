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
  missing?: boolean;
  rename(name?: string): Promise<void>;
};

type TopicObserver = { route: TopicRoute; detach: () => void };

/** Piko is authoritative. Only mutate Telegram topics whose identity Piko created and recorded. */
export class TelegramTopicSync {
  private readonly routes = new Map<number, TopicRoute>();
  // Keep observing the same conversation through a topic replacement, including its in-flight reply.
  private readonly observers = new Map<string, TopicObserver>();
  private readonly invalidations = new Map<TopicRoute, boolean>();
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
    for (const [route, missing] of this.invalidations) {
      await state.update(this.scope, route.assistantId, { kind: missing ? "deleted" : "unavailable", threadId: route.threadId });
      this.invalidations.delete(route);
    }
    const { assistants, links } = await state.snapshot(this.scope);
    if (this.closed) return;
    const desired = new Map(assistants.map(item => [item.id, item.name]));
    const conversationIds = new Map(assistants.map(item => [item.id, item.conversationId]));
    this.live ??= new Set(desired.keys());
    const active = new Map(links.flatMap(link => link.threadId !== undefined && !this.blocked.has(link.threadId) &&
      !link.deleting && !link.unavailable && desired.has(link.assistantId) ? [[link.threadId, link.assistantId] as const] : []));
    for (const [threadId, route] of this.routes) {
      if (active.get(threadId) !== route.assistantId) this.routes.delete(threadId);
    }
    for (const [assistantId, observer] of this.observers) {
      if (!desired.has(assistantId)) await this.drop(observer);
    }
    for (const [threadId, assistantId] of active) {
      if (this.closed) return;
      if (!this.routes.has(threadId)) {
        try { await this.attach(assistantId, threadId, conversationIds.get(assistantId)!, links.find(link => link.threadId === threadId)?.syncedName ?? desired.get(assistantId)!); }
        catch (error) { logWarn("telegram.topics.observe_failed", { telegramCode: telegramErrorCode(error) }); }
      }
    }
    for (const { assistantId, threadId, syncedName, deleting, unavailable } of links) {
      if (this.closed) return;
      if (threadId === undefined) continue; // Creation outcome unknown; don't risk another topic.
      const name = desired.get(assistantId);
      const remove = deleting || name === undefined;
      if (!remove && (unavailable || this.blocked.has(threadId) || name === syncedName)) continue;
      const route = this.routes.get(threadId);
      try {
        if (remove) await this.api.deleteTopic(this.scope.chatId, threadId);
        else if (route) await route.rename(name);
        else await this.api.renameTopic(this.scope.chatId, threadId, name);
      } catch (error) {
        if (isMissingTopic(error)) {
          if (!remove) {
            if (route) this.invalidate(route, true);
            else {
              await state.update(this.scope, assistantId, { kind: "deleted", threadId });
              this.dirty = true;
            }
          } else await state.update(this.scope, assistantId, { kind: "deleted", threadId });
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

  private invalidate(route: TopicRoute, missing: boolean) {
    if (this.closed || this.routes.get(route.threadId) !== route || this.blocked.has(route.threadId)) return;
    route.missing = missing;
    this.blocked.add(route.threadId);
    this.invalidations.set(route, missing);
    logWarn("telegram.topics.destination_unavailable", { threadId: route.threadId });
    this.kick();
  }

  private async attach(assistantId: string, threadId: number, conversationId: string, name: string) {
    const existing = this.observers.get(assistantId);
    const store = existing?.route.store ?? await this.stores.assistant(assistantId);
    if (this.closed || !this.live?.has(assistantId)) return;
    let route: TopicRoute;
    // A no-op rename can confirm the topic itself is gone after a streamed edit fails.
    // Order probes with regular renames so a probe cannot restore an earlier name.
    let syncedName = name;
    let mutations = Promise.resolve();
    const rename = (next?: string) => {
      const operation = mutations.then(async () => {
        await this.api.renameTopic(this.scope.chatId, threadId, next ?? syncedName);
        if (next !== undefined) syncedName = next;
      });
      mutations = operation.catch(() => {});
      return operation;
    };
    const api = this.api.inTopic(threadId, missing => this.invalidate(route, missing),
      () => this.route(threadId) === route,
      () => rename());
    let observer: TopicObserver;
    const output = existing?.route.output ?? new TelegramConversationOutput(api, this.scope.chatId, 800, () => true, {
      current: () => observer.route.api,
      isMissing: transport => observer.route.api === transport && !!observer.route.missing,
      replacement: async transport => {
        await this.worker;
        const next = observer.route;
        return next.api !== transport && this.route(next.threadId) === next ? next.api : undefined;
      },
    });
    route = { assistantId, conversationId, threadId, api, store, output, rename };
    this.routes.set(threadId, route);
    if (existing) { existing.route = route; return; }
    observer = { route, detach: () => {} };
    this.observers.set(assistantId, observer);
    try {
      observer.detach = await store.observeRuntime(event => {
        output.accept(event);
        if (event.type === "deleted") this.kick();
      });
    } catch (error) { await this.drop(observer); throw error; }
  }

  private async drop(observer: TopicObserver) {
    const { route, detach } = observer;
    this.routes.delete(route.threadId);
    this.observers.delete(route.assistantId);
    detach();
    await route.output.close(1000);
  }

  async close() {
    this.closed = true;
    clearInterval(this.retry);
    this.detach?.();
    await this.worker;
    await Promise.all([...this.observers.values()].map(observer => this.drop(observer)));
  }
}
