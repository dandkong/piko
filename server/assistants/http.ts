import { isRequestId } from "../../shared/chat";
import type { AppRuntime } from "../runtime/types";
import { validateAssistantDraft } from "../runtime/assistants";
import { json, readObjectBody } from "../http";

export async function assistantRequest(
  request: Request,
  runtime: AppRuntime,
  maxBytes: number,
  forget: (id: string) => Promise<void>,
): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const match = /^\/api\/assistants\/([^/]+)$/.exec(path);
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
    if (request.method === "GET") return json(await runtime.assistants.detail(id));
    if (request.method === "PATCH") {
      const draft = validateAssistantDraft(await readObjectBody(request, maxBytes));
      return json(await runtime.assistants.update(id, draft));
    }
    if (request.method === "DELETE") {
      await runtime.assistants.remove(id);
      await forget(id);
      return new Response(null, { status: 204 });
    }
  }
  return json({ error: "Not found." }, 404);
}
