import { MAIN_ASSISTANT } from "../../shared/assistants";
import { isRequestId } from "../../shared/chat";
import type { AppRuntime } from "../runtime/types";
import { validateAssistantDraft } from "../runtime/assistants";
import type { AssistantTelegramBots } from "../channels/telegram/assistant-bots";
import { HttpError, json, readObjectBody } from "../http";

export async function assistantRequest(
  request: Request,
  runtime: AppRuntime,
  maxBytes: number,
  forget: (id: string) => Promise<void>,
  telegram?: AssistantTelegramBots,
): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const match = /^\/api\/assistants\/([^/]+)(\/model)?$/.exec(path);
  if (path !== "/api/assistants" && !match) return undefined;
  if (!match) {
    if (request.method === "GET") return json(await runtime.assistants.list());
    if (request.method === "POST") {
      const input = await readObjectBody(request, maxBytes);
      if (!isRequestId(input.requestId)) return json({ error: "A requestId is required." }, 422);
      const { requestId, ...draft } = input;
      return json(await runtime.assistants.create(requestId, validateAssistantDraft(draft)), 201);
    }
  } else {
    const id = match[1]!;
    if (match[2]) {
      if (request.method === "GET") return json(await runtime.assistants.modelSettings(id));
      if (request.method === "PATCH")
        return json(await runtime.assistants.saveModelSettings(id, await readObjectBody(request, maxBytes)));
      return json({ error: "Not found." }, 404);
    }
    const detail = (value: Awaited<ReturnType<AppRuntime["assistants"]["detail"]>>) =>
      json({ ...value, telegramBotUsername: telegram?.username(id) });
    if (request.method === "GET") return detail(await runtime.assistants.detail(id));
    if (request.method === "PATCH") {
      const { telegramBotToken, modelPreferences, ...input } = await readObjectBody(request, maxBytes);
      if (telegramBotToken !== undefined && !telegram) throw new HttpError("Telegram is unavailable.", 503);
      const draft = validateAssistantDraft(input);
      const save = (token?: string) => runtime.assistants.update(id, draft, token, modelPreferences);
      return detail(await (telegram && telegramBotToken !== undefined ? telegram.update(id, telegramBotToken, save) : save()));
    }
    if (request.method === "DELETE") {
      if (id === MAIN_ASSISTANT.id) throw new HttpError("The default assistant cannot be deleted.", 409);
      const remove = () => runtime.assistants.remove(id);
      await (telegram ? telegram.remove(id, remove) : remove());
      await forget(id);
      return new Response(null, { status: 204 });
    }
  }
  return json({ error: "Not found." }, 404);
}
