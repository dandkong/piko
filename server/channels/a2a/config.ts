import { Type, type Static } from "typebox";
import { object } from "../../config/schema";

const envName = Type.String({ pattern: "^PIKO_A2A_[A-Z0-9_]+$" });
const peerName = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,31}$" });
export const a2aSettingsSchema = object({
  enabled: Type.Boolean(),
  publicUrl: Type.Optional(Type.String()),
  peers: Type.Optional(Type.Record(peerName, object({
    url: Type.String(), inboundTokenEnv: envName, outboundTokenEnv: envName,
  }))),
});
export type A2APeer = { name: string; origin: string; inboundToken: string; outboundToken: string };
export type A2AConfig = { origin: string; peers: readonly A2APeer[] };

export function resolveA2AConfig(settings: Static<typeof a2aSettingsSchema>, env: Record<string, string | undefined>): A2AConfig | undefined {
  if (!settings.enabled) return;
  const origin = (value: string | undefined, field: string) => {
    let url: URL;
    try { url = new URL(value ?? ""); } catch { throw new Error(`A2A ${field} must be an HTTP(S) origin.`); }
    if (!/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.username || url.password || url.search || url.hash)
      throw new Error(`A2A ${field} must be an HTTP(S) origin, with no credentials, path, query or fragment.`);
    return url.origin;
  };
  const own = origin(settings.publicUrl, "publicUrl");
  const tokens = new Set<string>();
  const getToken = (key: string) => {
    const token = env[key];
    if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new Error(`A2A ${key} requires an independent bearer secret (32–256 URL-safe characters).`);
    if (tokens.has(token) || token === env.PIKO_ACCESS_KEY) throw new Error(`A2A ${key} must not reuse another credential.`);
    tokens.add(token);
    return token;
  };
  const origins = new Set([own]);
  const peers = Object.entries(settings.peers ?? {}).map(([name, peer]) => {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) throw new Error("Invalid A2A peer name.");
    const target = origin(peer.url, `peers.${name}.url`);
    if (origins.has(target)) throw new Error("A2A peer origins must be distinct and cannot point to this instance.");
    origins.add(target);
    return { name, origin: target, inboundToken: getToken(peer.inboundTokenEnv), outboundToken: getToken(peer.outboundTokenEnv) };
  });
  if (!peers.length || peers.length > 16) throw new Error("A2A requires between 1 and 16 configured peers.");
  return { origin: own, peers };
}
