// Strict CSV parser + validators for the faculty and reporter uploads (doc 03 A1).
// Text only, <= 1 MB, <= MAX_ROWS rows. Export cells are neutralised against formula injection.
// Faculty contact fields are returned to the caller for Blobs only; never log rows.

export const MAX_BYTES = 1_000_000;
export const MAX_ROWS = 2000;
export const MAX_COLS = 20;
export const MAX_CELL = 2000;

export class CsvError extends Error {}

export function parseCsv(text: string): string[][] {
  if (typeof text !== "string") throw new CsvError("CSV must be text");
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) throw new CsvError("File is larger than 1 MB");
  if (text.includes("\u0000")) throw new CsvError("File is not plain text");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQ = false;
  let i = 0;
  const endCell = () => {
    if (cell.length > MAX_CELL) throw new CsvError("A cell is too long");
    row.push(cell);
    if (row.length > MAX_COLS) throw new CsvError("Too many columns");
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === "")) rows.push(row); // skip blank lines
    if (rows.length > MAX_ROWS + 1) throw new CsvError("Too many rows");
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      cell += c; i++; continue;
    }
    if (c === '"' && cell === "") { inQ = true; i++; continue; }
    if (c === '"') throw new CsvError("Stray quote in a cell");
    if (c === ",") { endCell(); i++; continue; }
    if (c === "\r") { if (text[i + 1] === "\n") i++; endRow(); i++; continue; }
    if (c === "\n") { endRow(); i++; continue; }
    cell += c; i++;
  }
  if (inQ) throw new CsvError("Unclosed quote");
  if (cell !== "" || row.length) endRow();
  return rows;
}

export function parseTable(text: string): { header: string[]; records: Record<string, string>[] } {
  const rows = parseCsv(text);
  if (!rows.length) throw new CsvError("File is empty");
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const records = rows.slice(1).map((r) => {
    const o: Record<string, string> = {};
    header.forEach((h, idx) => { o[h] = (r[idx] ?? "").trim(); });
    return o;
  });
  return { header, records };
}

// Export side: a cell starting with = + - @ (or tab/CR) can run as a formula in Excel. Strip those leading characters.
export function safeCell(v: unknown): string {
  let s = String(v ?? "").replace(/^[=+\-@\t\r]+/, "");
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
export function toCsv(header: string[], rows: Record<string, unknown>[]): string {
  return [header.map(safeCell).join(","), ...rows.map((r) => header.map((h) => safeCell(r[h])).join(","))].join("\n") + "\n";
}

const EXPERT_COLS = ["name", "title", "department", "profile_url", "email", "phone", "expertise", "beats", "media_ready", "media_bio", "notes"];
const REPORTER_COLS = ["name", "outlet", "domain", "beats", "role", "notes"];
const split = (s: string) => s.split(/[;|]/).map((x) => x.trim()).filter(Boolean);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export interface Rejected { row: number; reason: string }

export function validateExperts(text: string, { beatIds }: { beatIds: string[] }) {
  const { header, records } = parseTable(text);
  if (!header.includes("name")) throw new CsvError("Missing required column: name");
  const ok: Record<string, unknown>[] = []; const rejected: Rejected[] = []; const seen = new Set<string>();
  records.forEach((r, idx) => {
    const row = idx + 2;
    if (!r.name) return void rejected.push({ row, reason: "Name is missing" });
    const id = slug(r.name);
    if (!id) return void rejected.push({ row, reason: "Name has no letters" });
    if (seen.has(id)) return void rejected.push({ row, reason: "Duplicate name" });
    const beats = split(r.beats ?? "");
    const bad = beats.filter((b) => !beatIds.includes(b));
    if (bad.length) return void rejected.push({ row, reason: `Unknown beat: ${bad[0]}` });
    if (r.email && !EMAIL.test(r.email)) return void rejected.push({ row, reason: "Email looks wrong" });
    if (r.profile_url && !/^https:\/\//i.test(r.profile_url)) return void rejected.push({ row, reason: "Profile link must start with https://" });
    const mr = (r.media_ready || "no").toLowerCase();
    if (!["yes", "no"].includes(mr)) return void rejected.push({ row, reason: "media_ready must be yes or no" });
    seen.add(id);
    ok.push({
      id, name: r.name, title: r.title ?? "", department: r.department ?? "", profileUrl: r.profile_url ?? "",
      email: r.email ?? "", phone: r.phone ?? "", expertise: split(r.expertise ?? ""), beats,
      mediaReady: mr === "yes", mediaBio: r.media_bio ?? "", notes: r.notes ?? "",
    });
  });
  return { records: ok, rejected, columns: EXPERT_COLS };
}

// Reporter file: names, outlets, beats and the owner's notes only. No emails or phones are read, even if the columns exist.
export function validateReporters(text: string, { beatIds }: { beatIds: string[] }) {
  const { header, records } = parseTable(text);
  if (!header.includes("name")) throw new CsvError("Missing required column: name");
  const ok: Record<string, unknown>[] = []; const rejected: Rejected[] = []; const seen = new Set<string>();
  records.forEach((r, idx) => {
    const row = idx + 2;
    if (!r.name) return void rejected.push({ row, reason: "Name is missing" });
    const domain = (r.domain ?? "").toLowerCase().replace(/^www\./, "");
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return void rejected.push({ row, reason: "Domain looks wrong" });
    const beats = split(r.beats ?? "");
    const bad = beats.filter((b) => !beatIds.includes(b));
    if (bad.length) return void rejected.push({ row, reason: `Unknown beat: ${bad[0]}` });
    const id = `${slug(r.name)}@${domain || slug(r.outlet ?? "") || "unknown"}`;
    if (seen.has(id)) return void rejected.push({ row, reason: "Duplicate reporter" });
    seen.add(id);
    ok.push({ id, name: r.name, outlet: r.outlet ?? "", domain, beats, role: r.role ?? "", notes: r.notes ?? "" });
  });
  return { records: ok, rejected, columns: REPORTER_COLS };
}
