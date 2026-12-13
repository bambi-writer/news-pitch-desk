// Small helpers shared by Jade's data endpoints. Owner: Jade.
import { withAuth, type RequireAuthOpts } from "./supabase-auth.mts";
import { authAuditSink } from "./audit.mts";
import { errorResponse, requestIdOf, withApiHeaders } from "./http.mts";

export interface BaseDeps { stores: any; authDeps?: any; now?: () => Date; env?: Record<string, string | undefined> }

/** Every data endpoint: Bearer token, super_admin, aal2, Origin guard (requireAuth). Handler errors become a generic 500 with a request id. */
export function guarded<D extends BaseDeps>(route: string, deps: D, handler: (req: Request, context: any, auth: any, rid: string) => Promise<Response> | Response) {
  const wrapped = withAuth(async (req, context, auth) => {
    const rid = requestIdOf(context);
    try { return withApiHeaders(await handler(req, context, auth, rid)); }
    catch (e: any) {
      console.warn(JSON.stringify({ at: route, rid, error: String(e?.name ?? "Error").slice(0, 40) })); // never the message: it could carry upstream text
      return errorResponse(500, "server_error", { requestId: rid });
    }
  }, { need: "super_admin", store: () => deps.stores.sessions, deps: deps.authDeps, audit: authAuditSink(deps.stores.audit, { route }) } satisfies Omit<RequireAuthOpts, "store"> & { store: () => any });
  return async (req: Request, context: any) => withApiHeaders(await wrapped(req, context));
}

export const STORY_ID = /^[a-f0-9]{32}$/;
export const roster = async (store: any) => (await store.getWithMetadata("roster", { type: "json" }))?.data?.records ?? [];
