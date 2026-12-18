import z from "zod";

export const MEMBER_INPUT_LIMITS = {
  nameMin: 2,
  nameMax: 100,
  emailMax: 120,
  passwordMin: 6,
  passwordMax: 128,
  nimNidnMin: 4,
  nimNidnMax: 20,
  facultyMax: 80,
  studyProgramMax: 80,
  originRegionMax: 100,
  institutionMax: 100,
  phoneMinDigits: 9,
  phoneMax: 20,
  addressMax: 255,
} as const;

export const FORBIDDEN_CHARS_REGEX = /^[^<>{};"\\`^*|=$~]*$/;
export const PHONE_REGEX = /^[0-9+\-\s()]*$/;
export const NIM_REGEX = /^\d*$/;

export const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(MEMBER_INPUT_LIMITS.nameMin, `Nama minimal ${MEMBER_INPUT_LIMITS.nameMin} karakter`)
    .max(MEMBER_INPUT_LIMITS.nameMax, `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  nimNidn: z
    .string()
    .trim()
    .min(MEMBER_INPUT_LIMITS.nimNidnMin, `NIM/NIDN minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka`)
    .max(MEMBER_INPUT_LIMITS.nimNidnMax, `NIM/NIDN maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka`)
    .regex(NIM_REGEX, "NIM/NIDN hanya boleh berisi angka")
    .optional()
    .or(z.literal("")),
  faculty: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.facultyMax, `Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  studyProgram: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.studyProgramMax, `Program studi maksimal ${MEMBER_INPUT_LIMITS.studyProgramMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  originRegion: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.originRegionMax, `Asal daerah maksimal ${MEMBER_INPUT_LIMITS.originRegionMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  address: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.addressMax, `Alamat maksimal ${MEMBER_INPUT_LIMITS.addressMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  institution: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.institutionMax, `Institusi maksimal ${MEMBER_INPUT_LIMITS.institutionMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
  phone: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.phoneMax, `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} karakter`)
    .regex(PHONE_REGEX, "Nomor telepon hanya boleh berisi angka dan simbol (+, -, ())")
    .optional()
    .or(z.literal("")),
  image: z.string().url("URL avatar tidak valid").or(z.string().startsWith("/api/")).optional().or(z.literal(""))
});

export const approveCardSchema = z.object({
  cardNumber: z.string().min(6).max(100).optional(),
  cardExpiresAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Format tanggal kedaluwarsa kartu tidak valid",
    })
    .optional(),
  durationDays: z.coerce.number().int().positive().optional(),
});

export const updateCardExpirySchema = z.object({
  cardExpiresAt: z.string().optional(),
  durationDays: z.coerce.number().int().positive().optional(),
}).refine((data) => Boolean(data.cardExpiresAt || data.durationDays), {
  message: "Tanggal kedaluwarsa (cardExpiresAt) atau durasi hari (durationDays) wajib diisi",
});

export const rejectCardSchema = z.object({
  reason: z.string().min(3, "Reason is required").max(255)
});

export const requestPhoneOtpSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(9, "Nomor telepon minimal 9 karakter")
    .max(20, "Nomor telepon maksimal 20 karakter")
    .regex(PHONE_REGEX, "Nomor telepon hanya boleh berisi angka dan simbol (+, -, ())")
    .refine((val) => {
      const digits = val.replace(/\D/g, "");
      return digits.length >= 9 && digits.length <= 15;
    }, "Nomor telepon wajib berisi 9 hingga 15 digit angka"),
});

export const verifyPhoneOtpSchema = requestPhoneOtpSchema.extend({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Kode OTP harus terdiri dari 6 digit angka"),
  name: z
    .string()
    .min(2, "Nama minimal 2 karakter")
    .max(100, "Nama maksimal 100 karakter")
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional()
    .or(z.literal("")),
});
