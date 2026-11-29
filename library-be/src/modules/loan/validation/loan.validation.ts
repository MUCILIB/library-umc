import z from "zod";

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_PREFIX = /^\d{4}-\d{2}-\d{2}T/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const MAX_LOAN_NOTES_LENGTH = 500;

/**
 * Mengambil tanggal hari ini dalam format YYYY-MM-DD berdasarkan jam server zona Asia/Jakarta (WIB).
 */
export function getJakartaTodayStr(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
}

/**
 * Mem-parsing input tanggal secara ketat menjadi YYYY-MM-DD pada zona Asia/Jakarta.
 * Menolak tanggal kalender fiktif (mis. 2026-02-30) dan format arbitrer.
 */
export function parseStrictJakartaYmd(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (YMD_REGEX.test(trimmed)) {
    const [year, month, day] = trimmed.split("-").map(Number);
    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() + 1 !== month ||
      utcDate.getUTCDate() !== day
    ) {
      return null;
    }
    return trimmed;
  }

  if (ISO_DATETIME_PREFIX.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (isNaN(parsed.getTime())) return null;
    return getJakartaTodayStr(parsed);
  }

  return null;
}

function ymdToUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffJakartaCalendarDays(startYmd: string, endYmd: string): number {
  return Math.round((ymdToUtcMs(endYmd) - ymdToUtcMs(startYmd)) / MS_PER_DAY);
}

export function addJakartaCalendarDays(startYmd: string, days: number): string {
  const utc = new Date(ymdToUtcMs(startYmd) + days * MS_PER_DAY);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type LoanDateValidationResult =
  | { ok: true; loanDate: string; dueDate: string }
  | { ok: false; field: "loanDate" | "dueDate"; message: string };

/**
 * Validasi mutlak tanggal peminjaman & jatuh tempo terhadap jam server WIB.
 * Memastikan loanDate tidak di masa lalu maupun masa depan, dan selisih dueDate berada pada rentang 1–7 hari.
 */
export function validateLoanDatesWindow(params: {
  loanDate?: string;
  dueDate?: string;
  defaultDurationDays?: number;
  isDirectLoan?: boolean;
  now?: Date;
}): LoanDateValidationResult {
  const todayWib = getJakartaTodayStr(params.now);
  const rawLoan = params.loanDate?.trim();

  let resolvedLoanDate = todayWib;
  if (rawLoan) {
    const parsedLoan = parseStrictJakartaYmd(rawLoan);
    if (!parsedLoan) {
      return {
        ok: false,
        field: "loanDate",
        message: "Format tanggal peminjaman tidak valid.",
      };
    }
    if (parsedLoan < todayWib) {
      return {
        ok: false,
        field: "loanDate",
        message: "Tanggal peminjaman tidak boleh di masa lalu.",
      };
    }
    if (parsedLoan > todayWib) {
      return {
        ok: false,
        field: "loanDate",
        message: "Tanggal peminjaman tidak boleh melebihi tanggal saat ini.",
      };
    }
    resolvedLoanDate = parsedLoan;
  }

  const rawDue = params.dueDate?.trim();
  const fallbackDays =
    params.defaultDurationDays && params.defaultDurationDays > 0
      ? Math.min(params.defaultDurationDays, 7)
      : 7;

  let resolvedDueDate = addJakartaCalendarDays(resolvedLoanDate, fallbackDays);
  if (rawDue) {
    const parsedDue = parseStrictJakartaYmd(rawDue);
    if (!parsedDue) {
      return {
        ok: false,
        field: "dueDate",
        message: "Format tanggal jatuh tempo tidak valid.",
      };
    }
    const diffDays = diffJakartaCalendarDays(resolvedLoanDate, parsedDue);
    if (diffDays < 1) {
      return {
        ok: false,
        field: "dueDate",
        message: "Tanggal jatuh tempo harus setelah tanggal peminjaman.",
      };
    }
    if (diffDays > 7) {
      return {
        ok: false,
        field: "dueDate",
        message: params.isDirectLoan
          ? "Durasi peminjaman di tempat maksimal adalah 7 hari."
          : "Durasi peminjaman mandiri maksimal adalah 7 hari.",
      };
    }
    resolvedDueDate = parsedDue;
  }

  return { ok: true, loanDate: resolvedLoanDate, dueDate: resolvedDueDate };
}

/**
 * Membersihkan catatan teks dari payload HTML/script berbahaya untuk mencegah Stored XSS.
 */
export function sanitizePlainTextNote(input?: string | null): string | null {
  if (input === undefined || input === null) return null;
  let cleaned = String(input);
  // Hapus blok <script> dan <style> beserta isinya
  cleaned = cleaned.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ");
  cleaned = cleaned.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  // Hapus seluruh tag HTML
  cleaned = cleaned.replace(/<[^>]+>/g, " ");
  // Hapus karakter sudut sisa dan skema URI berbahaya / event handler
  cleaned = cleaned.replace(/[<>]/g, "");
  cleaned = cleaned.replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "");
  cleaned = cleaned.replace(/\bon\w+\s*=/gi, "");
  // Hapus control chars kecuali tab/newline lalu rapikan spasi
  // eslint-disable-next-line no-control-regex
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  if (!cleaned) return null;
  return cleaned.slice(0, MAX_LOAN_NOTES_LENGTH);
}

const optionalSanitizedNotes = z
  .string()
  .max(MAX_LOAN_NOTES_LENGTH, `Catatan maksimal ${MAX_LOAN_NOTES_LENGTH} karakter`)
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    return sanitizePlainTextNote(val) ?? undefined;
  });

export const createLoanSchema = z
  .object({
    bibliographyId: z.string().optional(),
    collectionId: z.string().optional(),
    itemId: z.string().optional(),
    memberId: z.string().optional(),
    loanDate: z.string().optional(),
    dueDate: z.string().optional(),
    notes: optionalSanitizedNotes,
  })
  .refine((data) => !!(data.bibliographyId || data.collectionId || data.itemId), {
    message: "Bibliography ID / Item ID wajib diisi",
    path: ["bibliographyId"],
  })
  .superRefine((data, ctx) => {
    const check = validateLoanDatesWindow({
      loanDate: data.loanDate,
      dueDate: data.dueDate,
      isDirectLoan: false,
    });
    if (!check.ok) {
      ctx.addIssue({
        code: "custom",
        message: check.message,
        path: [check.field],
      });
    }
  });

export const getLoansQuerySchema = z.object({
  status: z
    .enum([
      "pending",
      "approved",
      "rejected",
      "returned",
      "extended",
      "overdue",
      "canceled",
    ])
    .optional(),
  memberId: z.string().optional(),
});

export const extendLoanSchema = z.object({
  loanId: z.string().uuid("Loan ID tidak valid"),
});

export const returnLoanSchema = z.object({
  condition: z.enum(["good", "damaged", "lost"]).optional().default("good"),
  staffName: z.string().optional(),
  signature: z.string().optional(),
  notes: optionalSanitizedNotes,
});

export const directLoanSchema = z
  .object({
    memberIdentifier: z
      .string()
      .min(1, "ID Member, Nomor Kartu, atau NIM/NIDN wajib diisi"),
    itemIdentifier: z
      .string()
      .min(1, "ID Item, Kode Eksemplar, atau Barcode wajib diisi"),
    loanDate: z.string().optional(),
    dueDate: z.string().optional(),
    durationDays: z
      .number()
      .int()
      .min(1, "Durasi minimal 1 hari")
      .max(7, "Durasi peminjaman di tempat maksimal 7 hari")
      .optional()
      .default(7),
    notes: optionalSanitizedNotes,
  })
  .superRefine((data, ctx) => {
    const check = validateLoanDatesWindow({
      loanDate: data.loanDate,
      dueDate: data.dueDate,
      defaultDurationDays: data.durationDays,
      isDirectLoan: true,
    });
    if (!check.ok) {
      ctx.addIssue({
        code: "custom",
        message: check.message,
        path: [check.field],
      });
    }
  });
