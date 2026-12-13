// POST /api/experts/import · POST /api/reporters/import   (super_admin, aal2, Origin guard via requireAuth)
// CSV text only (Content-Type text/csv or text/plain), <= 1 MB measured on the bytes read, strict UTF-8, one import in flight.
// Faculty email/phone live only in the `experts` Blobs store. Reporter contact columns are dropped. Responses and audit carry counts and row codes only.
import { guarded, type BaseDeps } from "./_lib/api-common.mts";
import { errorResponse, json, methodNotAllowed } from "./_lib/http.mts";
import { liveStores, siteConfig } from "./_lib/news-runtime.mts";
import { REJECT_MESSAGES, decodeUtf8, validateExperts, validateReporters, CsvError, MAX_BYTES } from "./_lib/csv.mts";
import { writeAudit } from "./_lib/audit.mts";

export const config = { path: ["/api/experts/import", "/api/reporters/import"] };

export interface ImportDeps extends BaseDeps { beatIds: string[] }
const LOCK_TTL_MS = 60_000;

async function readCapped(req: Request): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function makeImport(deps: ImportDeps) {
  const now = () => (deps.now ?? (() => new Date()))();
  return guarded("import", deps, async (req, _ctx, auth, rid) => {
    if (req.method !== "POST") return methodNotAllowed(["POST"], rid);
    const path = new URL(req.url).pathname.replace(/\/+$/, "");
    const kind = path === "/api/experts/import" ? "experts" : path === "/api/reporters/import" ? "reporters" : null;
    if (!kind) return errorResponse(404, "not_found", { requestId: rid });
    const ct = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (ct !== "text/csv" && ct !== "text/plain") return errorResponse(415, "bad_type", { requestId: rid, message: "Upload a .csv file (save Excel as CSV)." });
    const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";

    // one in flight: a short lock in `runs`, taken over only when stale
    const lockKey = `import-lock/${kind}`;
    const t = now().getTime();
    if (!dryRun) {
      const cur = await deps.stores.runs.getWithMetadata(lockKey, { type: "json", consistency: "strong" });
      const w = cur
        ? (t - (cur.data?.at ?? 0) > LOCK_TTL_MS ? await deps.stores.runs.setJSON(lockKey, { at: t }, { onlyIfMatch: cur.etag }) : { modified: false })
        : await deps.stores.runs.setJSON(lockKey, { at: t }, { onlyIfNew: true });
      if (!w?.modified) return errorResponse(409, "import_running", { requestId: rid, message: "An import is already running. Wait a moment, then try again." });
    }
    try {
      const bytes = await readCapped(req);
      if (!bytes) return errorResponse(413, "too_large", { requestId: rid, message: "That file is larger than 1 MB." });
      let r: any;
      try {
        const text = decodeUtf8(bytes);
        r = kind === "experts" ? validateExperts(text, { beatIds: deps.beatIds }) : validateReporters(text, { beatIds: deps.beatIds });
      } catch (e) {
        if (e instanceof CsvError) return errorResponse(400, "bad_file", { requestId: rid, message: e.message });
        throw e;
      }
      if (!dryRun && r.records.length) {
        // atomic replace: one blob holds the whole list
        const store = kind === "experts" ? deps.stores.experts : deps.stores.reporters;
        await store.setJSON(kind === "experts" ? "roster" : "imported", { records: r.records, importedAt: now().toISOString(), count: r.records.length }, {});
        await writeAudit(deps.stores.audit, { event: "import", outcome: "ok", slot: kind, count: r.records.length, actor: { userId: auth.userId, role: auth.role } });
      }
      return json(200, {
        imported: dryRun ? 0 : r.records.length, valid: r.records.length, dryRun, rejected: r.rejected.slice(0, 200).map((x: any) => ({ ...x, message: REJECT_MESSAGES[x.code] ?? "This row was skipped." })), rejectedCount: r.rejected.length,
        unknownColumns: r.unknownColumns,
        ...(kind === "reporters" && r.contactColumnsDropped ? { note: "Contact columns were not imported." } : {}),
        ...(r.records.length === 0 ? { note: "Nothing was saved because no row was valid. Your current list is unchanged." } : {}),
      });
    } finally {
      if (!dryRun) await deps.stores.runs.setJSON(lockKey, { at: 0 }, {}).catch(() => {});
    }
  });
}

export default (req: Request, context: any) => makeImport({ stores: liveStores(), beatIds: siteConfig.beats.map((b: any) => b.id) })(req, context);
