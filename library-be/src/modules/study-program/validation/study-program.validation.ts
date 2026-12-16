import z from "zod";

export const createStudyProgramSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama program studi minimal 3 karakter")
    .max(80, "Nama program studi maksimal 80 karakter"),
  code: z
    .string()
    .trim()
    .max(20, "Kode program studi maksimal 20 karakter")
    .optional()
    .or(z.literal("")),
  facultyId: z.coerce.number().int().positive("Faculty is required"),
});

export const updateStudyProgramSchema = createStudyProgramSchema.partial();
