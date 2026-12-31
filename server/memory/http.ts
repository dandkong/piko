import { Type } from "typebox";
import { Compile } from "typebox/compile";
import type { MemoryWrite } from "../../shared/memory";
import type { AppRuntime } from "../runtime/types";
import { HttpError, json, readBody } from "../http";
import { MAX_MEMORY_REQUEST_BYTES, isRealDate } from "./store";

const writeSchema = Type.Object({
  content: Type.String(),
  baseRevision: Type.String({ minLength: 1, maxLength: 128 }),
}, { additionalProperties: false });
const writeValidator = Compile(writeSchema);

function methodNotAllowed(allowed: string): Response {
  const response = json({ error: `Method not allowed. Supported: ${allowed}.` }, 405);
  response.headers.set("Allow", allowed);
  return response;
}

async function readMemoryWrite(request: Request): Promise<MemoryWrite> {
  const bytes = await readBody(request, MAX_MEMORY_REQUEST_BYTES, "内容请求过大。");
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError("请求体不是有效 JSON。", 400);
  }
  if (!writeValidator.Check(body))
    throw new HttpError("请求字段或结构无效。", 400);
  return body as MemoryWrite;
}

function readBeforeParam(url: URL): string | undefined {
  const values = url.searchParams.getAll("before");
  if (!values.length) return undefined;
  if (values.length > 1) throw new HttpError("before 参数不能重复。", 400);
  const value = values[0]!;
  if (!isRealDate(value)) throw new HttpError("before 参数必须是有效日期（YYYY-MM-DD）。", 400);
  return value;
}

export async function memoryRequest(
  request: Request,
  runtime: AppRuntime,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/settings/about") {
    if (request.method === "GET") return json(await runtime.memory.readAbout());
    if (request.method === "PUT") return json(await runtime.memory.writeAbout(await readMemoryWrite(request)));
    return methodNotAllowed("GET, PUT");
  }

  if (path === "/api/settings/rules") {
    if (request.method === "GET") return json(await runtime.memory.readRules());
    if (request.method === "PUT") return json(await runtime.memory.writeRules(await readMemoryWrite(request)));
    return methodNotAllowed("GET, PUT");
  }

  const match = /^\/api\/assistants\/([^/]+)\/(memory|days)$/.exec(path);
  if (!match) return undefined;

  const id = match[1]!;
  const resource = match[2]!;

  if (resource === "memory") {
    if (request.method === "GET") return json(await runtime.memory.readAssistantMemory(id));
    if (request.method === "PUT")
      return json(await runtime.memory.writeAssistantMemory(id, await readMemoryWrite(request)));
    return methodNotAllowed("GET, PUT");
  }

  if (request.method === "GET")
    return json(await runtime.memory.readAssistantDays(id, readBeforeParam(url)));
  return methodNotAllowed("GET");
}
