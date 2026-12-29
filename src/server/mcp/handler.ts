import "server-only";
import { rateLimit } from "@/server/rate-limit";
import { resolveApiToken } from "@/server/services/api-tokens";
import { callTool, listTools } from "./tools";

/**
 * Model Context Protocol over Streamable HTTP, stateless: every request is a
 * single JSON-RPC message answered with a JSON body. Enough for tool use,
 * which is all Nutmeg offers.
 */

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

type RpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

function rpcError(id: RpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser clients send none
  try {
    const allowed = new URL(
      process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    );
    return new URL(origin).host === allowed.host;
  } catch {
    return false;
  }
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  if (!originAllowed(request))
    return json(rpcError(null, -32000, "Origin not allowed"), 403);

  const auth = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? "";
  const resolved = bearer ? await resolveApiToken(bearer) : null;
  if (!resolved) {
    return json(
      rpcError(
        null,
        -32001,
        "Unauthorized. Send a Nutmeg API token as a Bearer token.",
      ),
      401,
      {
        "www-authenticate": 'Bearer realm="nutmeg"',
      },
    );
  }
  if (!rateLimit(`mcp:${resolved.tokenId}`, 120, 60_000)) {
    return json(
      rpcError(null, -32002, "Rate limit exceeded. Slow down."),
      429,
      { "retry-after": "30" },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }

  const messages = Array.isArray(body) ? body : [body];
  if (messages.length === 0 || messages.length > 20) {
    return json(rpcError(null, -32600, "Invalid request"), 400);
  }

  const responses: unknown[] = [];
  for (const raw of messages) {
    const msg = (raw ?? {}) as RpcRequest;
    const isNotification = msg.id === undefined;
    if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      if (!isNotification)
        responses.push(rpcError(msg.id, -32600, "Invalid request"));
      continue;
    }

    switch (msg.method) {
      case "initialize": {
        const asked = String(msg.params?.protocolVersion ?? "");
        responses.push({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "nutmeg", version: "1.0.0" },
            instructions: `Nutmeg workspace "${resolved.ctx.workspace.name}". Use names (not ids) for projects, statuses, types and people.`,
          },
        });
        break;
      }
      case "ping":
        responses.push({ jsonrpc: "2.0", id: msg.id, result: {} });
        break;
      case "tools/list":
        responses.push({
          jsonrpc: "2.0",
          id: msg.id,
          result: { tools: listTools(resolved.scope) },
        });
        break;
      case "tools/call": {
        const name = String(msg.params?.name ?? "");
        const result = await callTool(
          {
            ctx: resolved.ctx,
            scope: resolved.scope,
            tokenName: resolved.tokenName,
          },
          name,
          msg.params?.arguments,
        );
        responses.push(
          result
            ? {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  content: [{ type: "text", text: result.text }],
                  isError: result.isError,
                },
              }
            : rpcError(msg.id, -32602, `Unknown tool: ${name}`),
        );
        break;
      }
      default:
        if (!isNotification)
          responses.push(
            rpcError(msg.id, -32601, `Method not found: ${msg.method}`),
          );
    }
  }

  if (responses.length === 0) return new Response(null, { status: 202 });
  return json(Array.isArray(body) ? responses : responses[0]);
}
