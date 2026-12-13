// Strict CSV parser + validators for the faculty and reporter uploads (doc 03 A1).
// Text only, <= 1 MB, <= MAX_ROWS rows. Export cells are neutralised against formula injection.
// Faculty contact fields are returned to the caller for Blobs only; never log rows.

export const MAX_BYTES = 1_000_000;
export const MAX_ROWS = 5000;
export const MAX_COLS = 30;
export const MAX_CELL = 1000;

export class CsvError extends Error {}

/** Strict UTF-8 decode of the bytes actually read (Ruby B4): invalid sequences and NUL reject the file; BOM is stripped. */
export function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_BYTES) throw new CsvError("File is larger than 1 MB");
  let t: string;
  try { t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes); } catch { throw new CsvError("File is not valid UTF-8 text"); }
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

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

// Export side: a cell starting with = + - @ (or tab/CR) can run as a formula in Excel. Prefix a single quote (Ruby B4); never strip.
export function safeCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
export function toCsv(header: string[], rows: Record<string, unknown>[]): string {
  return [header.map(safeCell).join(","), ...rows.map((r) => header.map((h) => safeCell(r[h])).join(","))].join("\n") + "\n";
}

// Header must match docs/templates/experts-template.csv (plus rank and media_trained, owner 2026-12-12 FAU policy).
export const EXPERT_COLS = ["name", "title", "rank", "department", "profile_url", "email", "phone", "expertise", "beats", "media_ready", "media_trained", "media_bio", "notes"];
export const REPORTER_COLS = ["name", "outlet", "domain", "beats", "role", "notes"];
const CONTACT_COL = /^(e-?mail|phone|mobile|cell|tel|telephone|twitter|x|linkedin|facebook|instagram|bluesky|threads|social|handle)\b/i;
const split = (s: string) => s.split(/[;|]/).map((x) => x.trim()).filter(Boolean);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// rejected[] carries the row number and a fixed reason CODE only; never cell contents (Ruby B4).
/** Plain-language text for each skipped-row code (Pearl may show these as they are). */
export const REJECT_MESSAGES: Record<string, string> = {
  missing_name: "The name is blank.", bad_name: "The name has no letters.", duplicate: "This person is listed twice. The first row was kept.",
  unknown_beat: "A beat in this row is not one of the 12 beats.", bad_email: "The email address does not look right.", bad_url: "The profile link must start with https://.",
  bad_yes_no: "Media ready and media trained must be yes or no.", bad_domain: "The outlet web address does not look right.",
};
export interface Rejected { row: number; code: string }
const yn = (v: string, dflt = "no") => { const x = (v || dflt).toLowerCase(); return x === "yes" || x === "no" ? x === "yes" : null; };

function table(text: string, known: string[]) {
  const { header, records } = parseTable(text);
  if (!header.includes("name")) throw new CsvError("Missing required column: name");
  const unknownColumns = header.filter((h) => h && !known.includes(h)); // reported by name only; their data is dropped
  return { records, unknownColumns };
}

export function validateExperts(text: string, { beatIds }: { beatIds: string[] }) {
  const { records, unknownColumns } = table(text, EXPERT_COLS);
  const ok: Record<string, unknown>[] = []; const rejected: Rejected[] = []; const seen = new Set<string>();
  records.forEach((r, idx) => {
    const row = idx + 2; const no = (code: string) => void rejected.push({ row, code });
    if (!r.name) return no("missing_name");
    const id = slug(r.name);
    if (!id) return no("bad_name");
    if (seen.has(id)) return no("duplicate");
    const beats = split(r.beats ?? "");
    if (beats.some((b) => !beatIds.includes(b))) return no("unknown_beat");
    if (r.email && !EMAIL.test(r.email)) return no("bad_email");
    if (r.profile_url && !/^https:\/\//i.test(r.profile_url)) return no("bad_url");
    const mr = yn(r.media_ready); const mt = yn(r.media_trained);
    if (mr === null || mt === null) return no("bad_yes_no");
    seen.add(id);
    ok.push({
      id, name: r.name, title: r.title ?? "", rank: r.rank ?? "", department: r.department ?? "", profileUrl: r.profile_url ?? "",
      email: r.email ?? "", phone: r.phone ?? "", expertise: split(r.expertise ?? ""), beats,
      mediaReady: mr, mediaTrained: mt, mediaBio: r.media_bio ?? "", notes: r.notes ?? "",
    });
  });
  return { records: ok, rejected, unknownColumns };
}

// Reporter file: names, outlets, beats and the owner's notes only. Contact and social columns are dropped, never stored.
export function validateReporters(text: string, { beatIds }: { beatIds: string[] }) {
  const { header, records } = parseTable(text);
  if (!header.includes("name")) throw new CsvError("Missing required column: name");
  const contactColumnsDropped = header.some((h) => CONTACT_COL.test(h));
  const unknownColumns = header.filter((h) => h && !REPORTER_COLS.includes(h) && !CONTACT_COL.test(h));
  const ok: Record<string, unknown>[] = []; const rejected: Rejected[] = []; const seen = new Set<string>();
  records.forEach((r, idx) => {
    const row = idx + 2; const no = (code: string) => void rejected.push({ row, code });
    if (!r.name) return no("missing_name");
    const domain = (r.domain ?? "").toLowerCase().replace(/^www\./, "");
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return no("bad_domain");
    const beats = split(r.beats ?? "");
    if (beats.some((b) => !beatIds.includes(b))) return no("unknown_beat");
    const id = `${slug(r.name)}@${domain || slug(r.outlet ?? "") || "unknown"}`;
    if (seen.has(id)) return no("duplicate");
    seen.add(id);
    ok.push({ id, name: r.name, outlet: r.outlet ?? "", domain, beats, role: r.role ?? "", notes: r.notes ?? "" });
  });
  return { records: ok, rejected, unknownColumns, contactColumnsDropped };
}
