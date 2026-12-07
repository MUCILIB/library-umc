import z from "zod";

export const getRecommendationsQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  dosenId: z.string().optional(),
  limit: z.coerce.number().int().positive().optional(),
  offset: z.coerce.number().int().min(0).optional()
});

const NO_HTML_ANGLE_REGEX = /^[^<>]*$/;
const HTML_DISALLOWED_MESSAGE = "Karakter < dan > tidak diperbolehkan";

export const createRecommendationSchema = z.object({
  isbn: z
    .string()
    .trim()
    .max(50, "ISBN maksimal 50 karakter")
    .regex(NO_HTML_ANGLE_REGEX, HTML_DISALLOWED_MESSAGE)
    .optional()
    .or(z.literal("")),
  title: z
    .string()
    .trim()
    .min(1, "Judul buku wajib diisi")
    .max(255, "Judul buku maksimal 255 karakter")
    .regex(NO_HTML_ANGLE_REGEX, HTML_DISALLOWED_MESSAGE),
  author: z
    .string()
    .trim()
    .min(1, "Penulis wajib diisi")
    .max(255, "Nama penulis maksimal 255 karakter")
    .regex(NO_HTML_ANGLE_REGEX, HTML_DISALLOWED_MESSAGE),
  publisher: z
    .string()
    .trim()
    .max(255, "Nama penerbit maksimal 255 karakter")
    .regex(NO_HTML_ANGLE_REGEX, HTML_DISALLOWED_MESSAGE)
    .optional()
    .or(z.literal("")),
  reason: z
    .string()
    .trim()
    .min(1, "Alasan pengajuan wajib diisi")
    .max(1000, "Alasan pengajuan maksimal 1000 karakter")
    .regex(NO_HTML_ANGLE_REGEX, HTML_DISALLOWED_MESSAGE),
});

export const updateRecommendationStatusSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"])
});
