import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  McpAuthRequiredError, McpClient, McpConnectionClosedError, McpError, McpHttpError,
  McpInitializeRejectedError, McpSessionExpiredError, McpTimeoutError,
  STATELESS_PROTOCOL_VERSION, StdioTransport, StreamableHttpTransport, type Tool,
} from "@earendil-works/pi-mcp";
import { logInfo, logWarn, type LogFields } from "../../logging";
import type { McpServer } from "./config";

class McpEnvironmentError extends Error {}

const systemErrorCodes = new Set([
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH",
  "ENETUNREACH", "ENOENT", "EACCES", "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

// Remote response bodies, URLs, subprocess stderr and error messages can contain secrets.
function failureFields(error: unknown): LogFields {
  if (error instanceof McpEnvironmentError) return { reason: "missing_environment_variable" };
  if (error instanceof McpTimeoutError) return { reason: "timeout", timeoutMs: error.timeoutMs };
  if (error instanceof McpConnectionClosedError) return { reason: "connection_closed" };
  if (error instanceof McpInitializeRejectedError) {
    const discovery = failureFields(error.discoverError);
    return { ...discovery, reason: "initialize_rejected", discoveryReason: discovery.reason };
  }
  if (error instanceof McpHttpError) {
    const reason = error instanceof McpSessionExpiredError ? "session_expired"
      : error instanceof McpAuthRequiredError || error.status === 401 || error.status === 403 ? "authentication_rejected"
      : "http_error";
    return { reason, httpStatus: error.status };
  }
  if (error instanceof McpError) return { reason: "rpc_error", rpcCode: error.code };
  // Bun and Node can report socket and spawn errors directly or as a fetch error's cause.
  for (let cause = error, depth = 0; cause instanceof Error && depth < 3; cause = cause.cause, depth++) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code && systemErrorCodes.has(code)) return { reason: "system_error", systemCode: code };
  }
  return { reason: "unknown_error" };
}

function expand(value: string, env: Record<string, string | undefined>, field: string): string {
  if (value.startsWith("!")) throw new Error(`MCP ${field}: command substitution is not supported`);
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, key: string) => {
    if (env[key] === undefined) throw new McpEnvironmentError(`MCP ${field}: environment variable ${key} is missing`);
    return env[key]!;
  });
}
function homePath(value: string): string { return value === "~" ? homedir() : value.startsWith("~/") ? join(homedir(), value.slice(2)) : value; }

/** Owns MCP connections and their lifetime, independently of the Agent runtime. */
export class McpConnections {
  private readonly clients = new Map<string, McpClient>();
  private readonly openings = new Map<string, Promise<McpClient>>();
  private readonly instructions = new Map<string, string>();
  private closed = false;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private readonly servers: McpServer[], private readonly env: Record<string, string | undefined>,
    private readonly cwd: string, private readonly onTools: (server: McpServer, tools: Tool[]) => void) {}

  async start(): Promise<void> {
    await Promise.all(this.servers.filter(s => s.entry.config.enabled !== false).map(s => this.connect(s).catch(() => undefined)));
    this.timer = setInterval(() => {
      for (const server of this.servers) if (server.entry.config.enabled !== false && !this.clients.has(server.name))
        void this.connect(server).catch(() => undefined);
    }, 30_000);
    this.timer.unref();
  }
  instructionsFor(server: string): string | undefined { return this.instructions.get(server); }
  connect(server: McpServer): Promise<McpClient> {
    const current = this.clients.get(server.name);
    if (current?.connectionState === "connected") return Promise.resolve(current);
    const existing = this.openings.get(server.name);
    if (existing) return existing;
    const opening = this.open(server).finally(() => this.openings.delete(server.name));
    this.openings.set(server.name, opening);
    return opening;
  }
  private async open(server: McpServer): Promise<McpClient> {
    if (this.closed) throw new Error("MCP is shutting down");
    const { config } = server.entry;
    const client = new McpClient({ name: "piko", version: "0.1.0", requestTimeoutMs: (config.timeout ?? 60) * 1000, protocol: config.protocol });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();
    const connectTimeoutMs = Math.min((config.timeout ?? 60) * 1000, 10_000);
    const fields = { server: server.name, transport: server.entry.kind, requestedProtocol: config.protocol ?? "auto" };
    const connection = () => ({ ...fields, protocol: client.protocolVersion });
    const timing = () => ({ ...connection(), elapsedMs: Math.round(performance.now() - started) });
    let stage = "transport_setup";
    try {
      const transport = server.entry.kind === "stdio"
        ? new StdioTransport({ command: homePath(server.entry.config.command), args: server.entry.config.args?.map(homePath),
            cwd: resolve(this.cwd, homePath(server.entry.config.cwd ?? ".")), inheritEnv: false,
            env: { ...Object.fromEntries(Object.entries(this.env).filter((e): e is [string, string] => e[1] !== undefined)),
              ...Object.fromEntries(Object.entries(server.entry.config.env ?? {}).map(([key, value]) => [key, expand(value, this.env, `${server.name}.env.${key}`)])) }, stderr: "pipe" })
        : new StreamableHttpTransport({ url: server.entry.config.url,
            headers: Object.fromEntries(Object.entries(server.entry.config.headers ?? {}).map(([key, value]) => [key, expand(value, this.env, `${server.name}.headers.${key}`)])) });
      stage = "handshake";
      await Promise.race([client.connect(transport), new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new McpTimeoutError(connectTimeoutMs)), connectTimeoutMs);
      })]);
      if (timeout) clearTimeout(timeout);
      if (this.closed) throw new Error("MCP is shutting down");
      stage = "list_tools";
      const tools = await client.listTools();
      if (this.closed) throw new Error("MCP is shutting down");
      this.clients.set(server.name, client);
      if (client.instructions) this.instructions.set(server.name, client.instructions);
      else this.instructions.delete(server.name);
      client.onClose(() => {
        if (this.clients.get(server.name) !== client) return;
        this.clients.delete(server.name);
        if (!this.closed) logWarn("mcp.connection.closed", connection());
      });
      client.onNotification("notifications/tools/list_changed", () => {
        void client.listTools().then(tools => { if (!this.closed && this.clients.get(server.name) === client) this.onTools(server, tools); })
          .catch(error => {
            if (!this.closed && this.clients.get(server.name) === client)
              logWarn("mcp.tools.refresh_failed", { ...connection(), ...failureFields(error) });
          });
      });
      if (client.protocolVersion === STATELESS_PROTOCOL_VERSION && client.serverCapabilities?.tools?.listChanged) {
        const subscription = new AbortController();
        const deadline = setTimeout(() => subscription.abort(), Math.min((config.timeout ?? 60) * 1000, 10_000));
        client.onClose(() => subscription.abort());
        void client.listen({ toolsListChanged: true }, { signal: subscription.signal }).then(async listener => {
          clearTimeout(deadline);
          await listener.closed;
          if (!this.closed && this.clients.get(server.name) === client)
            logWarn("mcp.tools.subscription_closed", connection());
        }).catch(error => {
          if (!this.closed && this.clients.get(server.name) === client)
            logWarn("mcp.tools.subscription_failed", { ...connection(),
              ...(subscription.signal.aborted ? { reason: "timeout" } : failureFields(error)) });
        }).finally(() => clearTimeout(deadline));
      }
      stage = "publish_tools";
      this.onTools(server, tools);
      logInfo("mcp.connected", { ...timing(), tools: tools.length });
      return client;
    } catch (error) {
      if (timeout) clearTimeout(timeout);
      if (!this.closed) logWarn("mcp.connection.failed", { ...timing(), stage, ...failureFields(error) });
      await client.close().catch(() => undefined);
      throw error;
    }
  }
  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    await Promise.allSettled([...this.clients.values()].map(client => client.close()));
    await Promise.allSettled([...this.openings.values()]);
    await Promise.allSettled([...this.clients.values()].map(client => client.close()));
    this.clients.clear();
  }
}
