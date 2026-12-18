import { Type, type Static } from "typebox";
import { object } from "../../config/schema";

const envName = Type.String({ pattern: "^PIKO_[A-Z0-9_]+$" });
const peerName = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,31}$" });
export const peerMessagingSchema = object({
  enabled: Type.Boolean(),
  peers: Type.Optional(Type.Record(peerName, object({
    url: Type.String(), inboundTokenEnv: envName, outboundTokenEnv: envName,
  }))),
});
export type Peer = { name: string; origin: string; inboundToken: string; outboundToken: string };
export type PeerConfig = { peers: readonly Peer[] };

export function resolvePeerConfig(settings: Static<typeof peerMessagingSchema>, env: Record<string, string | undefined>): PeerConfig | undefined {
  if (!settings.enabled) return;
  const origin = (value: string | undefined, field: string) => {
    let url: URL;
    try { url = new URL(value ?? ""); } catch { throw new Error(`Peer messaging ${field} must be an HTTP(S) origin.`); }
    if (!/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.username || url.password || url.search || url.hash)
      throw new Error(`Peer messaging ${field} must be an HTTP(S) origin, with no credentials, path, query or fragment.`);
    return url.origin;
  };
  const tokens = new Set<string>();
  const getToken = (key: string) => {
    const token = env[key];
    if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new Error(`Peer messaging ${key} requires an independent bearer secret (32–256 URL-safe characters).`);
    if (tokens.has(token) || token === env.PIKO_ACCESS_KEY) throw new Error(`Peer messaging ${key} must not reuse another credential.`);
    tokens.add(token);
    return token;
  };
  const origins = new Set<string>();
  const peers = Object.entries(settings.peers ?? {}).map(([name, peer]) => {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) throw new Error("Invalid Peer messaging peer name.");
    const target = origin(peer.url, `peers.${name}.url`);
    if (origins.has(target)) throw new Error("Peer messaging peer origins must be distinct.");
    origins.add(target);
    return { name, origin: target, inboundToken: getToken(peer.inboundTokenEnv), outboundToken: getToken(peer.outboundTokenEnv) };
  });
  if (!peers.length || peers.length > 16) throw new Error("Peer messaging requires between 1 and 16 configured peers.");
  return { peers };
}
