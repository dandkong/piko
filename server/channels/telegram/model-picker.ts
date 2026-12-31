import type { AssistantModelPreferences } from "../../../shared/settings";
import type { RuntimeDescription } from "../../../shared/runtime";
import type { TelegramKeyboard } from "./api";
import { sameModel, selectionText } from "./command-format";
import { TELEGRAM_BUTTON_LABEL_LIMIT, TELEGRAM_MENU_PAGE_SIZE } from "./menu-policy";
import { singleLine } from "../../runtime/text";

export type PickerDescription = Pick<RuntimeDescription, "selection" | "models"> & { preferences: AssistantModelPreferences };
export type View = { text: string; buttons: TelegramKeyboard };
export const sortedModels = (models: RuntimeDescription["models"]) => [...models].sort((a, b) =>
  a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
const rows = (buttons: TelegramKeyboard[number], columns: number): TelegramKeyboard =>
  Array.from({ length: Math.ceil(buttons.length / columns) }, (_, i) => buttons.slice(i * columns, (i + 1) * columns));

/** Keep provider, page and model indices relative to the catalog sent with this menu. */
export function modelPicker(
  { kind, description, token, field, allowDefault = true }: {
    kind: "models" | "thinking"; description: PickerDescription; token: string; field?: string; allowDefault?: boolean;
  },
  navigation = "home",
): View {
  const prefix = field ? `p:${token}:${field}` : `p:${token}`;
  const data = (action: string) => `${prefix}:${action}`;
  const [route, index, page, origin] = navigation.split(":");
  const providers = [...new Set(description.models.map(model => model.provider))].sort();
  const provider = route === "provider" || route === "models" ? providers[Number(index)] : undefined;
  const requestedPage = route === "models" ? parseInt(page!, 36) : route === "providers" ? parseInt(index!, 36) : 0;
  const providersPage = route === "models" ? parseInt(origin!, 36) : route === "provider" ? parseInt(page!, 36) : 0;
  let text: string, buttons: TelegramKeyboard;
  if (kind === "thinking") {
    const selected = description.selection;
    const model = description.models.find(item => item.provider === selected?.provider && item.id === selected?.model);
    text = `${selectionText(description)}\n\nChoose thinking level:`;
    const levels = model?.thinkingLevels ?? [];
    buttons = levels.length <= 1 ? [] : rows(levels.map((level, index) => ({
      text: `${level}${level === description.preferences.thinking ? " ✓" : ""}`, callbackData: data(`think:${index}`),
    })), 3);
    if (!model) text = `${selectionText(description)}\n\nChoose a model${field ? "" : " with /models"} first.`;
    else if (levels.length <= 1) text = `${selectionText(description)}\n\nCurrent model does not support adjustable thinking levels.`;
  } else if (provider !== undefined) {
    const providerIndex = providers.indexOf(provider);
    const models = description.models.flatMap((model, index) => model.provider !== provider ? [] : [{ model, index }]);
    const pages = Math.max(1, Math.ceil(models.length / TELEGRAM_MENU_PAGE_SIZE));
    const page = Math.min(Math.max(requestedPage, 0), pages - 1);
    const visible = models.slice(page * TELEGRAM_MENU_PAGE_SIZE, (page + 1) * TELEGRAM_MENU_PAGE_SIZE);
    text = `${selectionText(description)}\n\nChoose a model from ${singleLine(provider, TELEGRAM_BUTTON_LABEL_LIMIT) ?? provider}:${pages > 1 ? `\nPage ${page + 1}/${pages}` : ""}`;
    buttons = rows(visible.map(({ model, index }) => ({
      text: singleLine(`${model.name}${sameModel(description.preferences.model ?? undefined, { provider: model.provider, model: model.id }) ? " ✓" : ""}`, TELEGRAM_BUTTON_LABEL_LIMIT) ?? "Model",
      callbackData: data(`model:${index}:${page.toString(36)}:${providersPage.toString(36)}`),
    })), 2);
    if (pages > 1) {
      const navigation: TelegramKeyboard[number] = [];
      if (page > 0) navigation.push({ text: "‹ Previous", callbackData: data(`models:${providerIndex}:${(page - 1).toString(36)}:${providersPage.toString(36)}`) });
      if (page < pages - 1) navigation.push({ text: "Next ›", callbackData: data(`models:${providerIndex}:${(page + 1).toString(36)}:${providersPage.toString(36)}`) });
      buttons.push(navigation);
    }
    buttons.push([{ text: "Back to providers", callbackData: data(`providers:${providersPage.toString(36)}`) }]);
  } else {
    const pages = Math.max(1, Math.ceil(providers.length / TELEGRAM_MENU_PAGE_SIZE));
    const page = Math.min(Math.max(requestedPage, 0), pages - 1);
    const visible = providers.slice(page * TELEGRAM_MENU_PAGE_SIZE, (page + 1) * TELEGRAM_MENU_PAGE_SIZE);
    text = `${selectionText(description)}\n\nChoose a provider:${pages > 1 ? `\nPage ${page + 1}/${pages}` : ""}`;
    buttons = rows(visible.map((name, offset) => {
      const index = page * TELEGRAM_MENU_PAGE_SIZE + offset;
      const count = description.models.filter(model => model.provider === name).length;
      return {
        text: singleLine(`${name} (${count})`, TELEGRAM_BUTTON_LABEL_LIMIT) ?? "Provider",
        callbackData: data(`provider:${index}:${page.toString(36)}`),
      };
    }), 2);
    if (pages > 1) {
      const navigation: TelegramKeyboard[number] = [];
      if (page > 0) navigation.push({ text: "‹ Previous", callbackData: data(`providers:${(page - 1).toString(36)}`) });
      if (page < pages - 1) navigation.push({ text: "Next ›", callbackData: data(`providers:${(page + 1).toString(36)}`) });
      buttons.push(navigation);
    }
    if (!providers.length) text = "No available models. Check your model configuration and credentials, then restart Piko.";
  }
  const preferences = description.preferences;
  if (allowDefault && (kind === "thinking" || provider === undefined)) {
    const follows = (kind === "thinking" ? preferences.thinking : preferences.model) === null;
    buttons.unshift([{ text: `Use default${follows ? " ✓" : ""}`, callbackData: data("default") }]);
  }
  if (preferences.thinking && description.selection && preferences.thinking !== description.selection.thinking)
    text = `${text}\nSaved thinking level: ${preferences.thinking} (not supported by this model).`;
  return { text, buttons };
}
