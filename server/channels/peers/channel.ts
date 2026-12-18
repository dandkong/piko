import { createHash, timingSafeEqual } from "node:crypto";
import { HttpError, json, readBody, readJsonBody } from "../../http";
import type { PeerConfig, Peer } from "./config";

const CONTACTS = "/peer/v1/assistants";
const MESSAGES = "/peer/v1/messages";
const MAX_BYTES = 128_000;
export const ASSISTANT_MESSAGE_LIMIT = 16_000;
const messageId = /^[a-f0-9]{64}$/;
const assistantId = /^(?:piko|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });
export type PeerContact = { id: string; name: string; description: string };
export type RemoteMessage = { to: string; peer: string; messageId: string; text: string; sender: { id: string; name: string } };
export type PeerRuntime = { contacts(): Promise<PeerContact[]>; receive(message: RemoteMessage): Promise<void> };
export class PeerMessageRejected extends Error {}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const digest = (value: string) => createHash("sha256").update(value).digest();
export const remoteAddress = (peer: string, id: string) => `peer:${peer}:${id}`;
export const remoteContactName = (peer: string, name: string) => `${peer} · ${name}`;

/** Peer credentials are separate from app login credentials. */
export function createPeerHandler(config: PeerConfig | undefined, runtime: PeerRuntime) {
  const peers = config?.peers.map(peer => ({ peer, key: digest(peer.inboundToken) })) ?? [];
  return async (request: Request, path: string): Promise<Response | undefined> => {
    if (path !== CONTACTS && path !== MESSAGES) return;
    if (!config) return json({ error: "Not found." }, 404);
    const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/i)?.[1];
    const key = token && digest(token);
    const peer = key && peers.find(item => timingSafeEqual(key, item.key))?.peer;
    if (!peer) return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } });
    if (request.headers.has("origin")) return json({ error: "Browser requests are not accepted." }, 403);
    if (path === CONTACTS) {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
      return json({ contacts: await runtime.contacts() });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
      return json({ error: "Expected JSON." }, 415);
    let input: unknown;
    try { input = await readJsonBody(request, MAX_BYTES); }
    catch (err) { return json({ error: "Invalid message body." }, err instanceof HttpError ? err.status : 400); }
    if (!record(input) || typeof input.id !== "string" || !messageId.test(input.id) ||
      typeof input.to !== "string" || !assistantId.test(input.to) || !record(input.from) ||
      typeof input.from.id !== "string" || !assistantId.test(input.from.id) || typeof input.from.name !== "string" ||
      !input.from.name.trim() || input.from.name.length > 80 || /[\x00-\x1f\x7f]/.test(input.from.name) ||
      typeof input.text !== "string" || !input.text.trim() || input.text.length > ASSISTANT_MESSAGE_LIMIT)
      return json({ error: "Invalid message." }, 422);
    try {
      await runtime.receive({ to: input.to, peer: peer.name, messageId: input.id, text: input.text,
        sender: { id: remoteAddress(peer.name, input.from.id), name: remoteContactName(peer.name, input.from.name) } });
    } catch (error) {
      if (error instanceof PeerMessageRejected) return json({ error: error.message }, 409);
      // Admission may already have committed.
      return json({ error: "Delivery could not be confirmed." }, 503);
    }
    return json({ accepted: true, id: input.id });
  };
}

function fetchPeer(peer: Peer, path: string, signal: AbortSignal | undefined, data?: unknown) {
  const timeout = AbortSignal.timeout(5_000);
  return fetch(peer.origin + path, { method: data === undefined ? "GET" : "POST", redirect: "error",
    headers: { Authorization: `Bearer ${peer.outboundToken}`, ...(data === undefined ? {} : { "Content-Type": "application/json" }) },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
}
const responseJson = async (response: Response): Promise<unknown> => JSON.parse(utf8.decode(await readBody(response, 512_000)));
const definitelyRejected = new Set([400, 401, 403, 404, 405, 409, 413, 415, 422]);
const connectionFailures = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "ConnectionRefused"]);

export function createPeerClient(config: PeerConfig) {
  return {
    async discover(signal?: AbortSignal): Promise<{ contacts: PeerContact[]; unavailablePeers: string[] }> {
      const results = await Promise.all(config.peers.map(async peer => {
        try {
          const response = await fetchPeer(peer, CONTACTS, signal);
          if (!response.ok) await response.body?.cancel();
          else {
            const value = await responseJson(response);
            if (record(value) && Array.isArray(value.contacts)) return { contacts: value.contacts
              .filter(item => record(item) && typeof item.id === "string" && assistantId.test(item.id) &&
                typeof item.name === "string" && typeof item.description === "string")
              .map(item => ({ id: remoteAddress(peer.name, item.id), name: remoteContactName(peer.name, item.name.slice(0, 80)),
                description: item.description.slice(0, 500) })) };
          }
        } catch { signal?.throwIfAborted(); }
        return { unavailable: peer.name };
      }));
      return { contacts: results.flatMap(r => r.contacts ?? []), unavailablePeers: results.flatMap(r => r.unavailable ? [r.unavailable] : []) };
    },
    async send(to: string, from: PeerContact, text: string, id: string, signal?: AbortSignal) {
      const [, peerName, target] = /^peer:([a-z0-9][a-z0-9-]{0,31}):(.+)$/.exec(to) ?? [];
      const peer = config.peers.find(item => item.name === peerName);
      const rejected = { accepted: false as const, delivery: "not_delivered" as const, to };
      const unknown = { accepted: false as const, delivery: "unconfirmed" as const, to };
      if (!peer || !target || !assistantId.test(target)) return rejected;
      signal?.throwIfAborted();
      try {
        const response = await fetchPeer(peer, MESSAGES, signal, { id, to: target, text,
          from: { id: from.id, name: from.name.replace(/[\x00-\x1f\x7f]+/g, " ") } });
        if (!response.ok) {
          await response.body?.cancel();
          return definitelyRejected.has(response.status) ? rejected : unknown;
        }
        const value = await responseJson(response);
        if (record(value) && value.accepted === true && value.id === id) return { accepted: true as const, to };
      } catch (error) {
        const e = error as { code?: string; cause?: { code?: string } };
        if (connectionFailures.has(e.cause?.code ?? e.code ?? "")) return rejected;
      }
      return unknown;
    },
  };
}
