import { z } from "zod";

export const createProposalSchema = z.object({
  title: z.string().min(3, "Judul minimal 3 karakter"),
  abstract: z.string().optional().refine(
    (val) => !val || val.trim().split(/\s+/).filter(Boolean).length <= 500,
    { message: "Abstrak naskah maksimal 500 kata" }
  ),
  keywords: z.union([z.array(z.string()), z.string()]).optional(),
  advisorName1: z.string().min(2, "Nama dosen pembimbing 1 wajib diisi"),
  advisorName2: z.string().optional(),
  studyProgramId: z.coerce.number().int().positive("Program studi wajib dipilih"),
  documentCategory: z.enum(["PROPOSAL", "THESIS", "SKRIPSI"]).default("PROPOSAL"),
  // Pembagian Bab Naskah Skripsi
  chapter: z.string().optional().default("FULL_TEXT"),
  chapterTitle: z.string().optional(),
  // Bidang tambahan khusus admin / pustakawan (untuk input skripsi alumni / naskah lampau):
  authorName: z.string().optional(),
  authorNim: z.string().optional(),
  status: z.enum(["SUBMITTED", "APPROVED", "ARCHIVED", "UNDER_REVIEW"]).optional(),
  allowedStartPage: z.coerce.number().int().min(1).optional(),
  allowedEndPage: z.coerce.number().int().min(1).optional(),
});

export const updateProposalSchema = createProposalSchema.partial();

export const reviewProposalSchema = z.object({
  action: z.enum(["APPROVE", "REVISION_REQUIRED", "UNDER_REVIEW"]),
  reviewNotes: z.string().optional(),
});

export const configurePageRuleSchema = z.object({
  roleScope: z.enum(["PUBLIC", "STUDENT", "MEMBER", "ALL"]).default("PUBLIC"),
  allowedStartPage: z.coerce.number().int().min(1, "Halaman awal minimal 1"),
  allowedEndPage: z.coerce.number().int().min(1, "Halaman akhir minimal 1"),
  allowDownloadFull: z.boolean().default(false),
});

export type CreateProposalInput = z.infer<typeof createProposalSchema>;
export type UpdateProposalInput = z.infer<typeof updateProposalSchema>;
export type ReviewProposalInput = z.infer<typeof reviewProposalSchema>;
export type ConfigurePageRuleInput = z.infer<typeof configurePageRuleSchema>;
