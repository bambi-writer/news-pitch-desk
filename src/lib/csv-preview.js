// Browser-side CSV preview (nothing is uploaded until the owner confirms). The server re-validates everything.
// RFC 4180 quotes, BOM stripped. Contact columns are never shown in the preview.
export const MAX_BYTES = 1_000_000;
export const CONTACT_COLUMNS = ["email", "phone", "mobile", "cell", "telephone", "twitter", "linkedin", "instagram", "facebook", "social", "notes"];
export const CONTACT_PRIVATE = ["email", "phone", "mobile", "cell", "telephone", "twitter", "linkedin", "instagram", "facebook", "social"];

export function parseCsv(text) {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = []; let row = [], cell = "", q = false, i = 0;
  while (i < t.length) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += c; i++; continue;
    }
    if (c === '"' && cell === "") { q = true; i++; continue; }
    if (c === ",") { row.push(cell); cell = ""; i++; continue; }
    if (c === "\r") { i++; continue; }
    if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; continue; }
    cell += c; i++;
  }
  if (q) return { error: "unclosed" };
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return { rows: rows.filter((r) => r.some((c) => c.trim() !== "")) };
}

// kind: "experts" | "reporters". Returns a plain result object for the page to render.
export function previewCsv(text, kind) {
  const parsed = parseCsv(text);
  if (parsed.error) return { error: "unclosed" };
  const [head, ...body] = parsed.rows;
  if (!head) return { error: "empty" };
  const cols = head.map((c) => c.trim().toLowerCase());
  const nameIdx = cols.indexOf("name");
  if (nameIdx < 0) return { error: "missing-column", column: "name" };
  if (!body.length) return { error: "empty" };
  const problems = [];
  let good = 0;
  body.forEach((r, n) => {
    const rowNo = n + 2;
    if (!(r[nameIdx] || "").trim()) problems.push(`Row ${rowNo}: name is missing`);
    else good += 1;
  });
  const shown = cols.map((c, i) => ({ c, i })).filter(({ c }) => !CONTACT_COLUMNS.includes(c) && c !== "media_bio");
  const ignored = kind === "reporters" ? cols.filter((c) => CONTACT_PRIVATE.includes(c)) : [];
  return {
    rows: body.length, good, problems,
    headers: shown.map(({ c }) => c),
    sample: body.slice(0, 10).map((r, n) => ({ row: n + 2, cells: shown.map(({ i }) => (r[i] ?? "").slice(0, 80)) })),
    ignoredContact: ignored.length > 0,
  };
}

// Reporters: drop email/phone/social columns before upload (the server drops them too).
export function stripContactColumns(text) {
  const parsed = parseCsv(text);
  if (parsed.error || !parsed.rows.length) return text;
  const keep = parsed.rows[0].map((c, i) => ({ c: c.trim().toLowerCase(), i })).filter(({ c }) => !CONTACT_PRIVATE.includes(c)).map(({ i }) => i);
  const q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return parsed.rows.map((r) => keep.map((i) => q(r[i] ?? "")).join(",")).join("\n") + "\n";
}
