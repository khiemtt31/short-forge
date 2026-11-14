import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getPublicEnv } from "@/lib/env";
import {
  authenticateCompanion,
  companionAuthResponse,
} from "@/lib/companion/auth";
import { companionResource, isAllowedMcpOrigin } from "@/lib/companion/policy";
import { createCompanionServer } from "@/lib/companion/server";
import { createCompanionServices } from "@/lib/companion/services";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const env = getPublicEnv();
  const appUrl = env?.appUrl || "http://localhost:3000";
  if (!isAllowedMcpOrigin(request.headers.get("origin"), appUrl))
    return Response.json(
      { error: "Origin not allowed." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  let identity;
  try {
    identity = await authenticateCompanion(request);
  } catch (error) {
    return companionAuthResponse(error, appUrl);
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 512 * 1024,
  });
  let server;
  try {
    server = createCompanionServer(createCompanionServices(identity));
  } catch {
    return Response.json(
      {
        error:
          "The companion server is not fully configured. Check the server-only Supabase key and migrations.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, {
      authInfo: {
        token: identity.token,
        clientId: identity.clientId,
        scopes: identity.scopes,
        expiresAt: identity.expiresAt,
        resource: new URL(companionResource(appUrl)),
        extra: { userId: identity.user.id },
      },
    });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  } catch {
    return Response.json(
      {
        error:
          "The companion request could not be completed. Reconnect and try again.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    // JSON-only, stateless requests are complete before disposal; no warm-instance user state.
    await server.close();
  }
}

export function GET(): Response {
  // Production notifications are delivered through the web app, not an unbounded MCP SSE stream.
  return new Response(null, {
    status: 405,
    headers: { Allow: "POST", "Cache-Control": "no-store" },
  });
}

export const DELETE = GET;
