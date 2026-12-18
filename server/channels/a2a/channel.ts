import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { json, readBody, readJsonBody } from "../../http";
import type { A2AConfig, A2APeer } from "./config";

const CARD_PATH = "/.well-known/agent-card.json";
const RPC_PATH = "/a2a/v1";
const ROUTING = "https://piko.dev/a2a/assistant-routing/v1";
const MAX_BYTES = 128_000;
export const ASSISTANT_MESSAGE_LIMIT = 16_000;
const safeId = /^[A-Za-z0-9._:-]{1,128}$/;
const assistantId = /^(?:piko|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });
export type A2AContact = { id: string; name: string; description: string };
export type RemoteMessage = { to: string; peer: string; messageId: string; contextId: string; text: string; sender: { id: string; name: string } };
export type A2ARuntime = { contacts(): Promise<A2AContact[]>; receive(message: RemoteMessage): Promise<void> };
export class A2ARejected extends Error {}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const digest = (value: string) => createHash("sha256").update(value).digest();
const hash = (value: unknown) => digest(JSON.stringify(value)).toString("hex");
export const remoteAddress = (peer: string, id: string) => `a2a:${peer}:${id}`;
export const remoteContactName = (peer: string, name: string) => `${peer} · ${name}`;

function card(config: A2AConfig, contacts: A2AContact[]) {
  return {
    name: "Piko", description: "Contact the assistants on this Piko instance.", version: "1.0.0",
    supportedInterfaces: [{ url: config.origin + RPC_PATH, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false, pushNotifications: false, extensions: [{ uri: ROUTING, description: "Piko assistant sender and recipient routing." }] },
    securitySchemes: { peer: { httpAuthSecurityScheme: { scheme: "bearer" } } },
    securityRequirements: [{ schemes: { peer: { list: [] } } }],
    defaultInputModes: ["text/plain"], defaultOutputModes: ["text/plain"],
    skills: contacts.map(({ id, name, description }) => ({ id, name, description: description || name, tags: ["assistant"] })),
  };
}

/** Only the A2A routes consume peer credentials; they do not grant access to the app API. */
export function createA2AHandler(config: A2AConfig | undefined, runtime: A2ARuntime) {
  const peers = config?.peers.map(peer => ({ peer, key: digest(peer.inboundToken) })) ?? [];
  return async (request: Request, path: string): Promise<Response | undefined> => {
    if (path !== CARD_PATH && path !== RPC_PATH) return;
    if (!config) return json({ error: "Not found." }, 404);
    const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/i)?.[1];
    const key = token && digest(token);
    const peer = key && peers.find(item => timingSafeEqual(key, item.key))?.peer;
    if (!peer) return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } });
    if (request.headers.has("origin")) return json({ error: "Browser requests are not accepted." }, 403);
    if (path === CARD_PATH) {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
      return json(card(config, await runtime.contacts()));
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    if (!/^application\/(?:json|a2a\+json)(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
      return json({ error: "Expected JSON." }, 415);
    let id: string | number | null = null;
    const error = (code: number, message: string) => json({ jsonrpc: "2.0", id, error: { code, message } });
    let input: unknown;
    try { input = await readJsonBody(request, MAX_BYTES); }
    catch (err) { return (err as { status?: number }).status === 413 ? json({ error: "Message too large." }, 413) : error(-32700, "Invalid JSON."); }
    if (!record(input) || input.jsonrpc !== "2.0" || typeof input.method !== "string" ||
      !(typeof input.id === "string" && safeId.test(input.id)) && !(typeof input.id === "number" && Number.isSafeInteger(input.id)))
      return error(-32600, "Invalid request.");
    id = input.id as string | number;
    const version = request.headers.get("a2a-version");
    if (version && version !== "1.0") return error(-32009, "Unsupported A2A version.");
    if (input.method !== "SendMessage") return error(-32601, "Method not supported.");
    const params = input.params;
    if (!record(params) || params.tenant !== undefined || !record(params.message)) return error(-32602, "Invalid SendMessage parameters.");
    const message = params.message;
    const route = record(message.metadata) ? message.metadata[ROUTING] : undefined;
    if (message.role !== "ROLE_USER" || typeof message.messageId !== "string" || !safeId.test(message.messageId) || message.taskId !== undefined ||
      (message.contextId !== undefined && (typeof message.contextId !== "string" || !safeId.test(message.contextId))) ||
      !Array.isArray(message.parts) || message.parts.length < 1 || message.parts.length > 16 ||
      !message.parts.every(part => record(part) && typeof part.text === "string" && part.raw === undefined && part.url === undefined && part.data === undefined))
      return error(-32602, "Expected a text message without a task ID.");
    const text = message.parts.map(part => part.text as string).join("\n").trim();
    if (!text || text.length > ASSISTANT_MESSAGE_LIMIT) return error(-32602, "Invalid message length.");
    if (route !== undefined && (!record(route) || typeof route.to !== "string" || !assistantId.test(route.to) ||
      typeof route.from !== "string" || !assistantId.test(route.from) || typeof route.name !== "string" ||
      !route.name.trim() || route.name.length > 80 || /[\x00-\x1f\x7f]/.test(route.name))) return error(-32602, "Invalid assistant routing.");
    const target = (route as { to: string } | undefined)?.to ?? "piko";
    const sender = route as { from: string; name: string } | undefined;
    const contextId = typeof message.contextId === "string" ? message.contextId : hash([peer.name, sender?.from ?? "piko", target]);
    try {
      await runtime.receive({ to: target, peer: peer.name, messageId: message.messageId, contextId, text,
        sender: { id: remoteAddress(peer.name, sender?.from ?? "piko"), name: remoteContactName(peer.name, sender?.name ?? "Piko") } });
    } catch (e) {
      if (e instanceof A2ARejected) return error(-32602, e.message);
      // Admission may already have committed. Do not claim definite non-delivery.
      return json({ error: "Delivery could not be confirmed." }, 503);
    }
    return json({ jsonrpc: "2.0", id, result: { message: {
      messageId: hash([peer.name, message.messageId]), role: "ROLE_AGENT", contextId, parts: [{ text: "Accepted" }],
    } } });
  };
}

async function fetchPeer(peer: A2APeer, path: string, signal: AbortSignal | undefined, data?: unknown) {
  return fetch(peer.origin + path, { method: data === undefined ? "GET" : "POST", redirect: "error",
    headers: { Authorization: `Bearer ${peer.outboundToken}`, "A2A-Version": "1.0", ...(data === undefined ? {} : { "Content-Type": "application/json", "A2A-Extensions": ROUTING }) },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
}
const responseJson = async (response: Response): Promise<unknown> => JSON.parse(utf8.decode(await readBody(response, 512_000)));

export function createA2AClient(config: A2AConfig) {
  async function send(to: string, from: A2AContact, text: string, messageId: string, signal?: AbortSignal, retryToken?: string) {
    const [, peerName, target] = /^a2a:([a-z0-9][a-z0-9-]{0,31}):(.+)$/.exec(to) ?? [];
    const peer = config.peers.find(item => item.name === peerName);
    if (!peer || !target || !assistantId.test(target)) return { accepted: false as const, delivery: "not_delivered", to };
    const retryMac = createHmac("sha256", peer.outboundToken)
      .update(JSON.stringify(["piko-a2a-retry-v1", config.origin, peer.origin, from.id, to, text, messageId])).digest("hex");
    const expectedToken = `${messageId}.${retryMac}`;
    if (retryToken && !timingSafeEqual(digest(retryToken), digest(expectedToken)))
      throw new Error("Retry must use the token, recipient and text from an unconfirmed send by this assistant.");
    const notDelivered = () => ({ accepted: false as const, delivery: "not_delivered", to });
    const unconfirmed = () => ({ accepted: false as const, delivery: "unconfirmed", to, retryToken: expectedToken });
    signal?.throwIfAborted();
    // The same pair of assistants shares a context in both directions. It never selects a local conversation.
    const contextId = hash([`${config.origin}/${from.id}`, `${peer.origin}/${target}`].sort());
    try {
      const response = await fetchPeer(peer, RPC_PATH, signal, { jsonrpc: "2.0", id: messageId, method: "SendMessage", params: { message: {
        messageId, contextId, role: "ROLE_USER", parts: [{ text }], extensions: [ROUTING], metadata: { [ROUTING]: { from: from.id, name: from.name.replace(/[\x00-\x1f\x7f]+/g, " "), to: target } },
      } } });
      if (!response.ok) {
        await response.body?.cancel();
        return [400, 401, 403, 404, 405, 413, 415].includes(response.status) ? notDelivered() : unconfirmed();
      }
      const value = await responseJson(response);
      if (record(value) && value.jsonrpc === "2.0" && value.id === messageId) {
        if (record(value.error) && [-32700, -32600, -32601, -32602, -32009].includes(Number(value.error.code)))
          return notDelivered();
        if (record(value.result) && record(value.result.message) && value.result.message.role === "ROLE_AGENT" &&
          value.result.message.contextId === contextId && typeof value.result.message.messageId === "string" &&
          Array.isArray(value.result.message.parts) && value.result.message.parts.some(part => record(part) && part.text === "Accepted"))
          return { accepted: true as const, to };
      }
    } catch (error) {
      const e = error as { code?: string; cause?: { code?: string } };
      if (["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "ConnectionRefused"].includes(e.cause?.code ?? e.code ?? ""))
        return notDelivered();
    }
    return unconfirmed();
  }
  return {
    async discover(signal?: AbortSignal): Promise<{ contacts: A2AContact[]; unavailable: string[] }> {
      const results = await Promise.all(config.peers.map(async peer => {
        try {
          const response = await fetchPeer(peer, CARD_PATH, signal);
          if (!response.ok) { await response.body?.cancel(); return { unavailable: peer.name }; }
          const value = await responseJson(response);
          if (!record(value) || !Array.isArray(value.supportedInterfaces) || !value.supportedInterfaces.some(item => record(item) &&
            item.url === peer.origin + RPC_PATH && item.protocolBinding === "JSONRPC" && item.protocolVersion === "1.0") || !Array.isArray(value.skills))
            return { unavailable: peer.name };
          return { contacts: value.skills.filter(item => record(item) && typeof item.id === "string" && assistantId.test(item.id) &&
            typeof item.name === "string" && typeof item.description === "string").map(item => ({
              id: remoteAddress(peer.name, item.id), name: remoteContactName(peer.name, item.name.slice(0, 80)), description: item.description.slice(0, 500),
            })) };
        } catch { return { unavailable: peer.name }; }
      }));
      return { contacts: results.flatMap(r => r.contacts ?? []), unavailable: results.flatMap(r => r.unavailable ? [r.unavailable] : []) };
    },
    send,
    retry(to: string, from: A2AContact, text: string, retryToken: string, signal?: AbortSignal) {
      const match = /^([A-Za-z0-9_:-]{1,128})\.[a-f0-9]{64}$/.exec(retryToken);
      if (!match?.[1]) throw new Error("Invalid retry token.");
      return send(to, from, text, match[1], signal, retryToken);
    },
  };
}
