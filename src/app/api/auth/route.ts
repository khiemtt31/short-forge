import { getPublicEnv, requireServerEnv } from "@/lib/env";
import { requireOwner } from "@/lib/server/auth";
import { errorResponse, HttpError, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export async function GET() {
  if (!getPublicEnv()) return json({ configured: false, user: null });
  try {
    try {
      requireServerEnv();
    } catch {
      return json({
        configured: false,
        user: null,
        error: "Configure OWNER_EMAIL with one or more approved Google accounts to enable your private workspace.",
      });
    }
    const { user } = await requireOwner();
    return json({
      configured: true,
      user: { id: user.id, email: user.email! },
    });
  } catch (error) {
    if (error instanceof HttpError && error.status === 401)
      return json({ configured: true, user: null });
    return errorResponse(error);
  }
}
