import type { AssistantModelPreferences, AssistantModelSettings, ModelSettingsSnapshot } from "../../../shared/settings";
import { SettingsRevisionConflictError, SettingsValidationError } from "../../settings/configuration";
import { modelPicker, sortedModels, type PickerDescription as Description, type View } from "./model-picker";
import { settingsAction, settingsHome } from "./settings-menu";
import type { ConversationStore } from "../../chat/conversations";
import { RuntimeBusyError, type ConversationRuntime, type SettingsRuntime } from "../../runtime/types";
import type { TelegramTransport } from "./api";
import { sameModel, selectionText } from "./command-format";
import { TELEGRAM_BUTTON_LABEL_LIMIT } from "./menu-policy";
import { singleLine } from "../../runtime/text";

type Address = { chatId: string; messageId: string };
export type TelegramCallback = Address & {
  callbackId: string; actorId: string; chatType: string; data: string; business?: boolean;
};
type AssistantModels = { read(): Promise<AssistantModelSettings>; save(patch: Partial<AssistantModelPreferences>): Promise<AssistantModelSettings> };
type Menu = Address & {
  token: string; createdAt: number; working: boolean; actions: Set<string>;
} & (AssistantMenu | SettingsMenu);
type AssistantMenu = { description: Description; kind: "models" | "thinking" };
type SettingsMenu = { kind: "settings"; snapshot: ModelSettingsSnapshot };
export class TelegramMenuError extends Error {}

function sortedSnapshot(snapshot: ModelSettingsSnapshot): ModelSettingsSnapshot {
  return { ...snapshot, availableModels: sortedModels(snapshot.availableModels) };
}

/** Ephemeral, source-bound menus. Issued indices keep referring to the same catalog snapshot. */
export class TelegramMenus {
  private readonly menus = new Map<string, Menu>();
  constructor(
    private readonly store: ConversationStore,
    private readonly runtime: Pick<ConversationRuntime, "describe">,
    private readonly api: TelegramTransport,
    private readonly assistant: AssistantModels,
    private readonly workspace: SettingsRuntime,
  ) {}

  private async describe(): Promise<Description> {
    const [description, settings] = await Promise.all([this.runtime.describe(), this.assistant.read()]);
    return { ...description, selection: settings.effective ?? undefined, preferences: settings.preferences, models: settings.availableModels };
  }

  async open(address: Address, kind: "models" | "thinking", description?: Description): Promise<void> {
    description ??= await this.describe();
    await this.send(address, { kind, description: { ...description, models: sortedModels(description.models) } });
  }

  async openSettings(address: Address): Promise<void> {
    await this.send(address, { kind: "settings", snapshot: sortedSnapshot(await this.workspace.settings()) });
  }

  private async send(address: Address, state: AssistantMenu | SettingsMenu) {
    const menu: Menu = { ...address, ...state, token: crypto.randomUUID().slice(0, 12), createdAt: Date.now(), working: false, actions: new Set() };
    const view = menu.kind === "settings" ? settingsHome(menu.token, menu.snapshot) : modelPicker(menu);
    menu.messageId = await this.api.send(address.chatId, view.text, false, view.buttons);
    menu.actions = new Set(view.buttons.flat().map(button => button.callbackData));
    this.menus.set(menu.token, menu); this.prune();
  }
  private prune(): void {
    for (const [token, menu] of this.menus) if (Date.now() - menu.createdAt > 15 * 60_000) this.menus.delete(token);
    while (this.menus.size > 64) this.menus.delete(this.menus.keys().next().value!);
  }
  private async edit(menu: Menu, view: View) {
    await this.api.edit(menu.chatId, menu.messageId, view.text, false, view.buttons);
    // A failed edit leaves the old keyboard usable, not a set of actions the user never saw.
    menu.actions = new Set(view.buttons.flat().map(button => button.callbackData));
  }
  private async handleSettings(menu: Menu & SettingsMenu, action: string, callbackId: string) {
    let saved = false;
    try {
      const next = settingsAction(menu.token, menu.snapshot, action);
      if ("buttons" in next) {
        await this.edit(menu, next);
        await this.api.answerCallback(callbackId);
        return;
      }
      const { snapshot, pendingConversations } = await this.workspace.saveModelSettings(next);
      saved = true;
      // Rotate the token with the snapshot so delayed clicks can't target a new catalog or revision.
      const token = crypto.randomUUID().slice(0, 12);
      await this.edit(menu, settingsHome(token, snapshot));
      this.menus.delete(menu.token);
      menu.token = token;
      menu.snapshot = sortedSnapshot(snapshot);
      this.menus.set(token, menu);
      await this.api.answerCallback(callbackId, pendingConversations
        ? "Saved. Some conversations will update later." : "Workspace settings saved.");
    } catch (error) {
      if (error instanceof SettingsRevisionConflictError)
        throw new TelegramMenuError("Settings changed elsewhere. Reopen /settings.");
      if (error instanceof SettingsValidationError)
        throw new TelegramMenuError("Invalid or unavailable model settings. Reopen /settings.");
      throw new TelegramMenuError(saved ? "Saved. Reopen /settings." : "Couldn't confirm. Reopen /settings.");
    }
  }

  async handle(callback: TelegramCallback): Promise<void> {
    this.prune();
    const match = /^p:([\da-f-]{12}):(.+)$/.exec(callback.data);
    const menu = match && this.menus.get(match[1]);
    if (!menu || menu.chatId !== callback.chatId || menu.messageId !== callback.messageId || !menu.actions.has(callback.data)) {
      await this.api.answerCallback(callback.callbackId, `Menu expired. Reopen ${menu ? "/" + menu.kind : "the command"}.`, false); return;
    }
    if (menu.working) { await this.api.answerCallback(callback.callbackId, "One moment…"); return; }
    menu.working = true;
    let applied = false;
    let deferred = false;
    let previousThinking: NonNullable<Description["selection"]>["thinking"];
    const action = match![2];
    try {
      if (menu.kind === "settings") return await this.handleSettings(menu, action, callback.callbackId);
      const setting = menu.kind === "thinking" ? "thinking" : "model";
      if (action === "home" || action.startsWith("provider:") || action.startsWith("providers:") || action.startsWith("models:")) {
        await this.api.answerCallback(callback.callbackId);
        // Refresh the current selection, but never reorder or replace an issued menu's indices.
        const current = await this.describe();
        menu.description = { ...menu.description, selection: current.selection, preferences: current.preferences };
        await this.edit(menu, modelPicker(menu, action));
        return;
      }
      const parts = action.split(":");
      const index = Number(parts[1]);
      const providersPage = parts[0] === "model" ? Number.parseInt(parts[3]!, 36) : 0;
      const description = await this.store.changeRuntime<Description>(async () => {
        const current = await this.describe();
        previousThinking = current.selection?.thinking;
        if (action === "default") {
          await this.assistant.save(setting === "model" ? { model: null } : { thinking: null });
        } else if (setting === "model") {
          const target = menu.description.models[index];
          const model = target && current.models.find(model => model.provider === target.provider && model.id === target.id);
          if (!model) throw new TelegramMenuError("Model unavailable. Reopen /models.");
          await this.assistant.save({ model: { provider: model.provider, model: model.id } });
        } else {
          if (!sameModel(current.selection, menu.description.selection)) throw new TelegramMenuError("Model changed. Reopen /thinking.");
          const selected = menu.description.selection!;
          const model = menu.description.models.find(model => model.provider === selected.provider && model.id === selected.model)!;
          const thinking = model.thinkingLevels[index];
          if (!current.models.find(model => sameModel({ provider: model.provider, model: model.id }, selected))?.thinkingLevels.includes(thinking))
            throw new TelegramMenuError("Thinking level unavailable. Reopen /thinking.");
          await this.assistant.save({ thinking });
        }
        applied = true;
        const active = await this.runtime.describe();
        const assistantSettings = await this.assistant.read();
        const selected = assistantSettings.effective;
        deferred = !!selected && (!sameModel(active.selection, selected) ||
          (active.selection?.thinking ?? "off") !== (selected.thinking ?? "off"));
        return { ...active, selection: selected ?? undefined, preferences: assistantSettings.preferences, models: assistantSettings.availableModels };
      });
      menu.description = { ...menu.description, selection: description.selection, preferences: description.preferences };
      const selected = description.selection;
      const model = description.models.find(model => sameModel({ provider: model.provider, model: model.id }, selected));
      const offerThinking = setting === "model" && (model?.thinkingLevels.length ?? 0) > 1;
      const timing = deferred ? " It will apply after the current reply." : "";
      if (menu.kind === "thinking") {
        const view = modelPicker(menu);
        await this.edit(menu, { ...view, text: deferred ? `${view.text}\n\nSaved.${timing}` : view.text });
        const level = selected?.thinking ?? "off";
        await this.api.answerCallback(callback.callbackId, action === "default"
          ? `Using default thinking (${level}).${timing}`
          : `Thinking set to ${level}.${timing}`);
      } else {
        const adjusted = previousThinking && selected?.thinking && previousThinking !== selected.thinking
          ? `\nThinking adjusted: ${previousThinking} → ${selected.thinking}.` : "";
        await this.edit(menu, { text: `${deferred ? `Model saved.${timing}` : "Selected model:"}\n${selectionText(description)}${adjusted}${offerThinking ? "\n\nUse /thinking to adjust its thinking level." : ""}`,
          buttons: [[{ text: "Back to providers", callbackData: `p:${menu.token}:providers:${providersPage.toString(36)}` }]] });
        const label = singleLine(model?.name ?? selected?.model ?? "none", TELEGRAM_BUTTON_LABEL_LIMIT) ?? "none";
        await this.api.answerCallback(callback.callbackId, action === "default"
          ? `Using default model (${label}).${timing}`
          : `Model set to ${label}.${timing}`);
      }
      if (offerThinking) await this.open(callback, "thinking", description);
    } catch (error) {
      if (error instanceof TelegramMenuError) throw error;
      if (error instanceof RuntimeBusyError) throw new TelegramMenuError("Piko is busy. Try again later.");
      if (applied) throw new TelegramMenuError("Updated. Check /status if needed.");
      // A transport/storage failure is not proof that nothing was persisted. Do not promise rollback.
      throw new TelegramMenuError(action === "home" || action.startsWith("provider:")
        ? "Couldn't refresh. Reopen /models."
        : "Couldn't confirm. Check /status.");
    } finally { menu.working = false; }
  }
}
