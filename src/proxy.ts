import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";

export async function proxy(request: NextRequest) {
  const env = getPublicEnv();
  if (
    !env ||
    !request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"))
  )
    return NextResponse.next();
  let response = NextResponse.next({ request });
  const client = createServerClient(env.supabaseUrl, env.publishableKey, {
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: env.appUrl.startsWith("https:"),
      path: "/",
    },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        for (const { name, value } of values) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of values)
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: "lax",
            secure: env.appUrl.startsWith("https:"),
            path: "/",
          });
      },
    },
  });
  await client.auth.getUser();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/api/workspace/:path*",
    "/api/assets/:path*",
    "/api/runs/:path*",
    "/api/notifications/:path*",
    "/api/auth/:path*",
    "/api/companion/:path*",
    "/api/resources/:path*",
    "/api/ai/:path*",
    "/connect/:path*",
  ],
};
