/**
 * Standardized WIB-timestamped filename builders for exports, imports, receipts, and evidence files.
 */

export function formatWibTimestampFilename(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || "00";

  const hour = lookup("hour") === "24" ? "00" : lookup("hour");
  return `${lookup("year")}${lookup("month")}${lookup("day")}-${hour}${lookup("minute")}${lookup("second")}`;
}

export function slugifyFilenamePart(
  value?: string | null,
  fallback: string = "semua"
): string {
  if (!value) return fallback;
  const cleaned = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

export function buildExportFilename(options: {
  module: string;
  format: string;
  scopeParts?: Array<string | undefined | null>;
  ext: "csv" | "pdf";
  date?: Date;
}): string {
  const mod = slugifyFilenamePart(options.module, "export");
  const fmt = slugifyFilenamePart(options.format, "library");
  const cleanedScopes = (options.scopeParts || [])
    .map((part) => slugifyFilenamePart(part, ""))
    .filter(Boolean);
  const scope = cleanedScopes.length > 0 ? cleanedScopes.join("-") : "semua";
  const timestamp = formatWibTimestampFilename(options.date);
  return `${mod}_${fmt}_${scope}_${timestamp}.${options.ext}`;
}

export function buildImportErrorFilename(
  originFilename?: string | null,
  date?: Date
): string {
  const rawBase = (originFilename || "batch")
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]+$/, "");
  const safeBase = slugifyFilenamePart(rawBase, "batch");
  return `import-error_${safeBase}_${formatWibTimestampFilename(date)}.csv`;
}

export function buildReceiptPdfFilename(options: {
  type: "peminjaman" | "pengembalian";
  receiptNo: string;
  memberCode?: string | null;
}): string {
  const safeReceipt = slugifyFilenamePart(options.receiptNo, "resi");
  const safeMember = slugifyFilenamePart(options.memberCode, "anggota");
  return `resi_${options.type}_${safeReceipt}_${safeMember}.pdf`;
}

export function buildEvidenceSignatureFilename(
  receiptNo: string,
  date?: Date
): string {
  const safeReceipt = slugifyFilenamePart(receiptNo, "resi");
  return `ttd_${safeReceipt}_${formatWibTimestampFilename(date)}.png`;
}
