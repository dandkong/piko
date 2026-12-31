import { MAIN_ASSISTANT } from "../../shared/assistants";
import type { ChatSession, ConversationRuntime } from "../runtime/types";
import { ConversationStore } from "./conversations";

/** One output publication line per user-visible conversation; never includes internal children. */
export class ConversationStores {
  readonly main: ConversationStore;
  private readonly sides = new Map<string, ConversationStore>();
  private readonly assistants = new Map<string, ConversationStore>();
  constructor(private readonly runtime: Pick<ConversationRuntime, "createSession"> & { assistants?: { session(id: string): Promise<ChatSession> } }) { this.main = new ConversationStore(runtime); }
  async side(id: string) {
    // Validate even for cached stores: only user side chats may be addressed by this route.
    await this.runtime.createSession(id);
    let store = this.sides.get(id);
    if (!store) { store = new ConversationStore(this.runtime, id); this.sides.set(id, store); }
    return store;
  }
  async assistant(id: string) {
    if (id === MAIN_ASSISTANT.id) {
      await this.main.get();
      return this.main;
    }
    const access = this.runtime.assistants;
    if (!access) throw new Error("Assistant runtime unavailable.");
    // Check the public ID on every request, including when observation is cached.
    await access.session(id);
    let store = this.assistants.get(id);
    if (!store) {
      store = new ConversationStore({ createSession: () => access.session(id) });
      this.assistants.set(id, store);
    }
    return store;
  }
  async forgetAssistant(id: string) {
    if (id === MAIN_ASSISTANT.id) return;
    const store = this.assistants.get(id);
    this.assistants.delete(id);
    await store?.close();
  }
  async forget(id: string) {
    const store = this.sides.get(id);
    this.sides.delete(id);
    await store?.close();
  }
  async close() {
    await Promise.allSettled([this.main, ...this.sides.values(), ...this.assistants.values()].map(store => store.close()));
    this.sides.clear();
    this.assistants.clear();
  }
}
