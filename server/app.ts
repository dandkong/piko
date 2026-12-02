import type { HealthResponse } from "../shared/chat";
import type { ServerConfig } from "./config";
import { ModelConfigurationError, RuntimeBusyError, StorageDeletionBlocked, type AppRuntime } from "./runtime/types";
import type { ConversationStore } from "./chat/conversations";
import type { ConversationStores } from "./chat/stores";
import { SideChatError } from "./runtime/side-chats";
import { AssistantTaskError } from "./domain/tasks";
import { HttpError, json, withCors } from "./http";
import type { createAuth } from "./auth";
import { taskRequest } from "./tasks/http";
import { postRequest } from "./posts/http";
import { PostError } from "./domain/posts";
import { chatRequest } from "./chat/http";
import { noticesStream } from "./chat/notices-stream";
import { sideChatRequest } from "./side-chats/http";
import { assistantRequest } from "./assistants/http";
import { AssistantError } from "./runtime/assistants";
import { attachmentRequest } from "./attachments/http";
import { sentAttachmentRequest } from "./attachments/sent-http";
import type { AttachmentStore } from "./attachments/store";
import { artifactRequest } from "./artifacts/http";
import { settingsRequest } from "./settings/http";
import type { ArtifactStore } from "./artifacts/store";
import type { WebHandler } from "./web";
import { logError, logInfo, logWarn } from "./logging";

export function createApp({
  config,
  runtime,
  conversations,
  chats,
  attachments,
  artifacts,
  web,
  auth,
}: {
  config: ServerConfig;
  runtime: AppRuntime;
  conversations: ConversationStore;
  chats: ConversationStores;
  attachments: AttachmentStore;
  artifacts: ArtifactStore;
  web?: WebHandler;
  auth: ReturnType<typeof createAuth>;
}) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const reply = (response: Response) => auth.allowedOrigin(request) ? withCors(request, response) : response;
    const startedAt = performance.now();
    const shouldLog = url.pathname.startsWith("/api") &&
      request.method !== "OPTIONS" && !url.pathname.endsWith("/events");
    const finish = (response: Response) => {
      const result = reply(response);
      if (shouldLog && (request.method !== "GET" || result.status >= 400)) {
        const fields = {
          method: request.method,
          route: url.pathname,
          status: result.status,
          durationMs: Math.round(performance.now() - startedAt),
        };
        if (result.status >= 500) logError("http.request.failed", fields);
        else if (result.status >= 400) logWarn("http.request.rejected", fields);
        else logInfo("http.request.completed", fields);
      }
      return result;
    };
    if (!auth.allowedOrigin(request)) return finish(json({ error: "Origin not allowed." }, 403));
    if (request.method === "OPTIONS")
      return finish(
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Accept, Content-Type, Authorization, X-Piko-Client",
          },
        }),
      );
    try {
      const authResponse = await auth.handle(request);
      if (authResponse) return finish(authResponse);
      if (request.method === "GET" && url.pathname === "/api/conversation-events") {
        // Initialize runtime before attaching the stream so ready follows registration.
        let listener: ((notice: import("../shared/conversation-notices").ConversationNotice) => void) | undefined;
        const pending: import("../shared/conversation-notices").ConversationNotice[] = [];
        const unsubscribe = await runtime.subscribeConversationNotices(notice => {
          if (listener) listener(notice); else pending.push(notice);
        });
        if (request.signal.aborted) unsubscribe();
        return finish(noticesStream(request, callback => {
          listener = callback;
          queueMicrotask(() => { for (const notice of pending.splice(0)) callback(notice); });
          return unsubscribe;
        }));
      }
      const response =
        (await postRequest(request, runtime, config.maxRequestBytes)) ??
        (await settingsRequest(request, runtime)) ??
        (await sideChatRequest(request, runtime, id => chats.forget(id))) ??
        (await assistantRequest(request, runtime, config.maxRequestBytes, id => chats.forgetAssistant(id))) ??
        (await attachmentRequest(request, attachments)) ??
        (await sentAttachmentRequest(request, attachments)) ??
        (await artifactRequest(request, artifacts)) ??
        (url.pathname === "/api/tasks" || url.pathname.startsWith("/api/tasks/")
          ? await taskRequest(request, runtime, config.maxRequestBytes)
          : undefined) ??
        (await chatRequest(
          request,
          chats,
          attachments,
          config.maxRequestBytes,
        ));
      if (response) return finish(response);
      if (request.method === "GET" && url.pathname === "/api/health")
        return finish(
          json({
            ok: true,
            app: "Piko",
            runtime: "Pi",
            modelReady: await runtime.isModelReady(),
            activeSessions: conversations.size,
          } satisfies HealthResponse),
        );
      if (url.pathname === "/api" || url.pathname.startsWith("/api/"))
        return finish(json({ error: "Not found." }, 404));
      return finish(
        web ? await web(request) : new Response("Piko API is running."),
      );
    } catch (error) {
      const status =
        error instanceof HttpError ||
        error instanceof AssistantTaskError || error instanceof PostError ||
        error instanceof SideChatError || error instanceof AssistantError || error instanceof ModelConfigurationError || error instanceof StorageDeletionBlocked
          ? error.status
          : error instanceof RuntimeBusyError
            ? 409
            : 503;
      const code = error instanceof ModelConfigurationError ? "model_unavailable"
        : error instanceof RuntimeBusyError ? "runtime_busy"
          : error instanceof PostError ? error.code
            : error instanceof StorageDeletionBlocked ? "deletion_blocked" : undefined;
      return finish(json({
        error: status >= 500 ? "服务暂时不可用，请稍后重试。" : error instanceof Error ? error.message : "请求未完成。",
        ...(code && { code }),
      }, status));
    }
  };
}
