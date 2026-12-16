import { z } from "zod";

export const createGuestSchema = z.object({
  name: z.string().trim().min(3, "Nama minimal 3 karakter").max(100, "Nama maksimal 100 karakter"),
  identifier: z.string().trim().min(1, "NIM/KTP Wajib diisi").max(30, "NIM/KTP maksimal 30 karakter"),
  email: z.string().trim().max(120, "Email maksimal 120 karakter").email("Email tidak valid").optional().or(z.literal("")),
  faculty: z.string().trim().max(80, "Fakultas maksimal 80 karakter").optional(),
  major: z.string().trim().max(80, "Program studi maksimal 80 karakter").optional(),
});

export const updateGuestSchema = createGuestSchema.partial();

export const scanMemberSchema = z.object({
  memberIdentifier: z.string().trim().min(1, "NIM, Barcode, atau Kartu Anggota wajib diisi").max(100, "Identifier maksimal 100 karakter"),
});

export const createNonMemberGuestSchema = z.object({
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(100, "Nama lengkap maksimal 100 karakter"),
  institution: z.string().trim().min(1, "Institusi/asal kampus wajib diisi").max(100, "Institusi maksimal 100 karakter"),
  purpose: z.string().trim().min(1, "Keperluan wajib diisi").max(255, "Keperluan maksimal 255 karakter"),
  phone: z
    .union([
      z.string().trim().min(8, "Nomor HP minimal 8 digit").max(20, "Nomor HP maksimal 20 karakter"),
      z.literal(""),
    ])
    .optional()
    .nullable(),
  studyProgramId: z.coerce.number().int().positive().optional().nullable(),
  facultyId: z.coerce.number().int().positive().optional().nullable(),
});

export const guestFilterQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(50),
  studyProgramId: z.coerce.number().int().positive().optional(),
  facultyId: z.coerce.number().int().positive().optional(),
  type: z.enum(["member", "non-member"]).optional(),
  search: z.string().optional(),
});
