import { Type } from "typebox";
import { Compile } from "typebox/compile";
import type { SettingsRuntime } from "../runtime/types";
import type { AssistantTelegramBots } from "../channels/telegram/assistant-bots";
import { HttpError, json, readBody, readObjectBody } from "../http";
import { SettingsRevisionConflictError, SettingsValidationError } from "./configuration";

const thinking = Type.Union([
  Type.Literal("off"), Type.Literal("minimal"), Type.Literal("low"), Type.Literal("medium"),
  Type.Literal("high"), Type.Literal("xhigh"), Type.Literal("max"),
]);
const modelSelection = Type.Object({
  provider: Type.String({ minLength: 1, maxLength: 120 }),
  model: Type.String({ minLength: 1, maxLength: 300 }),
  thinking: Type.Optional(thinking),
}, { additionalProperties: false });
const selection = Type.Union([Type.Null(), modelSelection]);
const saveSchema = Type.Object({
  baseRevision: Type.String({ minLength: 1, maxLength: 128 }),
  mainModel: selection,
  /** Null means follow main's model identity. */
  backgroundModel: selection,
  /** Null means also follow main's thinking strength. */
  backgroundThinking: Type.Union([Type.Null(), thinking]),
}, { additionalProperties: false });
const saveValidator = Compile(saveSchema);
const maxBodyBytes = 32_000;

function errorResponse(error: unknown) {
  if (error instanceof SettingsRevisionConflictError || error instanceof SettingsValidationError)
    return json({ error: error.message }, error.status);
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  return json({ error: "无法读取或保存模型设置，请重试。" }, 503);
}

/** Only the allowed user ID is global. Bot bindings belong to the individual assistants. */
export async function settingsRequest(
  request: Request,
  runtime: SettingsRuntime,
  telegram?: Pick<AssistantTelegramBots, "settings" | "setUserId">,
): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  if (path === "/api/settings/telegram") {
    if (!telegram) throw new HttpError("Telegram is unavailable.", 503);
    if (request.method === "GET") return json(telegram.settings());
    if (request.method !== "PUT") return json({ error: "Method not allowed." }, 405);
    const input = await readObjectBody(request, 1024);
    if (typeof input.userId !== "string" || typeof input.previousUserId !== "string" ||
        Object.keys(input).some(k => k !== "userId" && k !== "previousUserId"))
      throw new HttpError("Invalid Telegram settings.", 422);
    await telegram.setUserId(input.userId.trim(), input.previousUserId);
    return json(telegram.settings());
  }
  if (path !== "/api/settings") return undefined;
  if (request.method === "GET") {
    try { return json(await runtime.settings()); }
    catch (error) { return errorResponse(error); }
  }
  if (request.method !== "PUT") {
    const response = json({ error: "Settings supports GET and PUT." }, 405);
    response.headers.set("Allow", "GET, PUT");
    return response;
  }
  try {
    const bytes = await readBody(request, maxBodyBytes, "模型设置请求过大。");
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { return json({ error: "模型设置请求不是有效 JSON。" }, 400); }
    if (!saveValidator.Check(body)) return json({ error: "模型设置请求字段或结构无效。" }, 400);
    return json(await runtime.saveModelSettings(body as Parameters<SettingsRuntime["saveModelSettings"]>[0]));
  } catch (error) { return errorResponse(error); }
}
