import z from "zod";
import {
  FORBIDDEN_CHARS_REGEX,
  MEMBER_INPUT_LIMITS,
  NIM_REGEX,
  PHONE_REGEX,
} from "../../member/validation/member.validation";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.emailMax, `Email maksimal ${MEMBER_INPUT_LIMITS.emailMax} karakter`)
    .email("Format email tidak valid"),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(MEMBER_INPUT_LIMITS.nameMin, `Nama minimal ${MEMBER_INPUT_LIMITS.nameMin} karakter`)
    .max(MEMBER_INPUT_LIMITS.nameMax, `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan"),
  email: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.emailMax, `Email maksimal ${MEMBER_INPUT_LIMITS.emailMax} karakter`)
    .email("Format email tidak valid"),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .max(MEMBER_INPUT_LIMITS.passwordMax, `Password maksimal ${MEMBER_INPUT_LIMITS.passwordMax} karakter`),
});

export const loginCredentialSchema = z.object({
  email: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.emailMax, `Email maksimal ${MEMBER_INPUT_LIMITS.emailMax} karakter`)
    .email("Format email tidak valid"),
  password: z
    .string()
    .min(1, "Password tidak boleh kosong")
    .max(MEMBER_INPUT_LIMITS.passwordMax, `Password maksimal ${MEMBER_INPUT_LIMITS.passwordMax} karakter`),
});

const optionalNullableString = (
  maxLength: number,
  label: string,
  extra?: { minLength?: number; regex?: RegExp; regexMessage?: string; minMessage?: string; maxMessage?: string }
) =>
  z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === "string") {
        const trimmed = val.trim();
        return trimmed.length === 0 ? null : trimmed;
      }
      return val;
    },
    (() => {
      let schema = z.string();
      if (extra?.regex) {
        schema = schema.regex(
          extra.regex,
          extra.regexMessage || `${label} mengandung karakter tidak valid`
        );
      }
      if (extra?.minLength !== undefined) {
        schema = schema.min(
          extra.minLength,
          extra.minMessage || `${label} minimal ${extra.minLength} karakter`
        );
      }
      schema = schema.max(
        maxLength,
        extra?.maxMessage || `${label} maksimal ${maxLength} karakter`
      );
      return schema.nullable().optional();
    })()
  );

export const createUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(MEMBER_INPUT_LIMITS.nameMin, `Nama minimal ${MEMBER_INPUT_LIMITS.nameMin} karakter`)
    .max(MEMBER_INPUT_LIMITS.nameMax, `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan"),
  email: z
    .string()
    .trim()
    .max(MEMBER_INPUT_LIMITS.emailMax, `Email maksimal ${MEMBER_INPUT_LIMITS.emailMax} karakter`)
    .email("Format email tidak valid"),
  password: optionalNullableString(MEMBER_INPUT_LIMITS.passwordMax, "Password", {
    minLength: MEMBER_INPUT_LIMITS.passwordMin,
    minMessage: `Password minimal ${MEMBER_INPUT_LIMITS.passwordMin} karakter`,
  }),
  role: z
    .string()
    .trim()
    .max(50, "Role maksimal 50 karakter")
    .optional(),
  nimNidn: optionalNullableString(MEMBER_INPUT_LIMITS.nimNidnMax, "NIM/NIDN", {
    minLength: MEMBER_INPUT_LIMITS.nimNidnMin,
    minMessage: `NIM/NIDN minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka`,
    maxMessage: `NIM/NIDN maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka`,
    regex: NIM_REGEX,
    regexMessage: "NIM/NIDN hanya boleh berisi angka",
  }),
  faculty: optionalNullableString(MEMBER_INPUT_LIMITS.facultyMax, "Fakultas", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  phone: optionalNullableString(MEMBER_INPUT_LIMITS.phoneMax, "Nomor telepon", {
    regex: PHONE_REGEX,
    regexMessage: "Nomor telepon hanya boleh berisi angka dan simbol (+, -, ())",
  }),
});

export const updateUserDetailSchema = z.object({
  name: z
    .string()
    .trim()
    .min(MEMBER_INPUT_LIMITS.nameMin, `Nama minimal ${MEMBER_INPUT_LIMITS.nameMin} karakter`)
    .max(MEMBER_INPUT_LIMITS.nameMax, `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`)
    .regex(FORBIDDEN_CHARS_REGEX, "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan")
    .optional(),
  nimNidn: optionalNullableString(MEMBER_INPUT_LIMITS.nimNidnMax, "NIM/NIDN", {
    minLength: MEMBER_INPUT_LIMITS.nimNidnMin,
    minMessage: `NIM/NIDN minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka`,
    maxMessage: `NIM/NIDN maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka`,
    regex: NIM_REGEX,
    regexMessage: "NIM/NIDN hanya boleh berisi angka",
  }),
  faculty: optionalNullableString(MEMBER_INPUT_LIMITS.facultyMax, "Fakultas", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  studyProgram: optionalNullableString(MEMBER_INPUT_LIMITS.studyProgramMax, "Program studi", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  originRegion: optionalNullableString(MEMBER_INPUT_LIMITS.originRegionMax, "Asal daerah", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  address: optionalNullableString(MEMBER_INPUT_LIMITS.addressMax, "Alamat", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  institution: optionalNullableString(MEMBER_INPUT_LIMITS.institutionMax, "Institusi", {
    regex: FORBIDDEN_CHARS_REGEX,
    regexMessage: "Karakter seperti <, >, ;, \", \\ tidak diperbolehkan",
  }),
  phone: optionalNullableString(MEMBER_INPUT_LIMITS.phoneMax, "Nomor telepon", {
    regex: PHONE_REGEX,
    regexMessage: "Nomor telepon hanya boleh berisi angka dan simbol (+, -, ())",
  }),
});
