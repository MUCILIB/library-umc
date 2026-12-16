import z from "zod";

export const createFacultySchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama fakultas minimal 3 karakter")
    .max(80, "Nama fakultas maksimal 80 karakter"),
  code: z
    .string()
    .trim()
    .max(20, "Kode fakultas maksimal 20 karakter")
    .optional()
    .or(z.literal("")),
});

export const updateFacultySchema = createFacultySchema.partial();
