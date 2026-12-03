import { logWarn } from "../../logging";
import type { ConversationStores } from "../../chat/stores";
import type { ConversationStore } from "../../chat/conversations";
import type { TelegramTopicScope } from "../../runtime/telegram-topic-doc";
import type { TelegramTopicConversation, TelegramTopicState } from "../../runtime/telegram-topics";
import { isDefiniteApiRejection, isMissingTopic, telegramErrorCode, type TelegramApi, type TelegramTransport } from "./api";
import { TelegramConversationOutput } from "./conversation-output";
import { UNLINKED_TOPIC } from "./command-format";

export type TopicRoute = {
  conversationId: number;
  assistantId?: string;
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
  private readonly observers = new Map<number, TopicObserver>();
  private readonly invalidations = new Map<TopicRoute, boolean>();
  private readonly blocked = new Set<number>();
  private closed = false;
  private dirty = false;
  private worker?: Promise<void>;
  private retry?: ReturnType<typeof setInterval>;
  private detach?: () => void;
  private state?: TelegramTopicState;
  private live?: ReadonlySet<number>;

  constructor(private readonly scope: TelegramTopicScope, private readonly openState: () => Promise<TelegramTopicState>,
    private readonly stores: Pick<ConversationStores, "main" | "assistant">,
    private readonly api: Pick<TelegramApi, "inTopic" | "createTopic" | "renameTopic" | "deleteTopic">) {}

  route(threadId: number) {
    const route = this.routes.get(threadId);
    return !this.closed && route && this.live?.has(route.conversationId) && !this.blocked.has(threadId) ? route : undefined;
  }

  async unlinked(threadId: number) {
    if (this.closed || this.blocked.has(threadId)) return;
    const api = this.api.inTopic(threadId, () => {});
    await api.send(this.scope.chatId, UNLINKED_TOPIC, false);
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
      await state.update(this.scope, route.conversationId, { kind: missing ? "deleted" : "unavailable", threadId: route.threadId });
      this.invalidations.delete(route);
    }
    const { conversations, links } = await state.snapshot(this.scope);
    if (this.closed) return;
    const desired = new Map(conversations.map(item => [item.conversationId, item]));
    this.live ??= new Set(desired.keys());
    const active = new Map(links.flatMap(link => link.threadId !== undefined && !this.blocked.has(link.threadId) &&
      !link.deleting && !link.unavailable && desired.has(link.conversationId) ? [[link.threadId, link] as const] : []));
    for (const [threadId, route] of this.routes) {
      if (active.get(threadId)?.conversationId !== route.conversationId) this.routes.delete(threadId);
    }
    for (const [conversationId, observer] of this.observers) {
      if (!desired.has(conversationId)) await this.drop(observer);
    }
    for (const [threadId, link] of active) {
      if (this.closed) return;
      if (!this.routes.has(threadId)) {
        const target = desired.get(link.conversationId)!;
        try { await this.attach(target, threadId, link.syncedName ?? target.name); }
        catch (error) { logWarn("telegram.topics.observe_failed", { telegramCode: telegramErrorCode(error) }); }
      }
    }
    for (const { conversationId, threadId, syncedName, deleting, unavailable } of links) {
      if (this.closed) return;
      if (threadId === undefined) continue; // Creation outcome unknown; don't risk another topic.
      const name = desired.get(conversationId)?.name;
      const remove = deleting || name === undefined;
      if (!remove && (unavailable || this.blocked.has(threadId) || name === syncedName)) continue;
      const route = this.routes.get(threadId);
      try {
        if (remove) await this.api.deleteTopic(this.scope.chatId, threadId);
        else if (route) await route.rename(name);
        else await this.api.renameTopic(this.scope.chatId, threadId, name);
      } catch (error) {
        if (isMissingTopic(error)) {
          if (!remove && route) this.invalidate(route, true);
          else {
            await state.update(this.scope, conversationId, { kind: "deleted", threadId });
            if (!remove) this.dirty = true;
          }
        } else logWarn("telegram.topics.update_failed", { telegramCode: telegramErrorCode(error) });
        continue;
      }
      await state.update(this.scope, conversationId, remove ? { kind: "deleted", threadId } : { kind: "renamed", threadId, name });
    }
    const reserved = new Set(links.map(link => link.conversationId));
    for (const { conversationId, name } of conversations) {
      if (this.closed) return;
      if (reserved.has(conversationId) || !await state.reserve(this.scope, conversationId)) continue;
      let threadId: number;
      try { threadId = await this.api.createTopic(this.scope.chatId, name); }
      catch (error) {
        const rejected = isDefiniteApiRejection(error);
        if (rejected) await state.update(this.scope, conversationId, { kind: "rejected" });
        logWarn(rejected ? "telegram.topics.create_rejected" : "telegram.topics.create_uncertain", { telegramCode: telegramErrorCode(error) });
        // Avoid sending a batch against an unavailable or rate-limited API.
        return;
      }
      await state.update(this.scope, conversationId, { kind: "created", threadId, name });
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

  private async attach(target: TelegramTopicConversation, threadId: number, name: string) {
    const { conversationId } = target;
    const existing = this.observers.get(conversationId);
    const store = existing?.route.store ?? await this.storeFor(target);
    if (this.closed || !this.live?.has(conversationId)) return;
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
    route = { conversationId, threadId, api, store, output, rename,
      ...(target.kind === "assistant" && { assistantId: target.assistantId }) };
    this.routes.set(threadId, route);
    if (existing) { existing.route = route; return; }
    observer = { route, detach: () => {} };
    this.observers.set(conversationId, observer);
    try {
      observer.detach = await store.observeRuntime(event => {
        output.accept(event);
        if (event.type === "deleted") this.kick();
      });
    } catch (error) { await this.drop(observer); throw error; }
  }

  private async storeFor(target: TelegramTopicConversation): Promise<ConversationStore> {
    switch (target.kind) {
      case "main": return this.stores.main;
      case "assistant": return this.stores.assistant(target.assistantId);
    }
  }

  private async drop(observer: TopicObserver) {
    const { route, detach } = observer;
    this.routes.delete(route.threadId);
    this.observers.delete(route.conversationId);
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
