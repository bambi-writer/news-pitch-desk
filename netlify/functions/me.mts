// GET /api/me (Garnet). Any signed-in person. Answers the caller's own role and nothing else:
//   {role:"user"}                          → the app shows "No access yet"
//   {role:"super_admin", needsTotp:true}   → aal1 admin: the app asks for the 6-digit code (no data yet)
//   {role:"super_admin", needsTotp:false}  → aal2 admin
// Doc 11 §3e: the only endpoint that answers a plain `user` or an aal1 super_admin. No getUser() here (REV-5).
// Two-step status for the More row comes from the browser's mfa.listFactors(), the same call the setup screens use.
import { getStore } from "@netlify/blobs";
import { requireAuth, authFailureResponse } from "./_lib/supabase-auth.mts";
import { json, methodNotAllowed, requestIdOf } from "./_lib/http.mts";

export const config = { path: "/api/me" };

type Deps = { store?: any; authDeps?: any };

export function makeHandler(deps: Deps = {}) {
  return async (req: Request, context: any): Promise<Response> => {
    const requestId = requestIdOf(context);
    let auth;
    try {
      const store = deps.store ?? getStore({ name: "sessions", consistency: "strong" });
      auth = await requireAuth(req, context, { need: "any", allowAal1: true, store, deps: deps.authDeps });
    } catch (e) { return authFailureResponse(e, requestId, { diagnose: true }); } // TEMPORARY DIAGNOSTIC (remove after login incident)
    if (req.method !== "GET") return methodNotAllowed(["GET"], requestId); // after auth (ROLE-19)
    await auth.markSeen();
    if (auth.role === "super_admin") return json(200, { role: "super_admin", needsTotp: auth.aal !== "aal2" });
    return json(200, { role: "user" });
  };
}

export default makeHandler();
