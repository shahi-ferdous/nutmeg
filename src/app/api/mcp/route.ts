import { handleMcpRequest } from "@/server/mcp/handler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleMcpRequest(request);
}

/** Stateless server: there is no server-initiated stream to open. */
export function GET() {
  return new Response("Use POST", { status: 405, headers: { allow: "POST" } });
}
