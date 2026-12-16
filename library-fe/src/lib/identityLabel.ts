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
  codeMax: 20,
  originRegionMax: 100,
  institutionMax: 100,
  phoneMinDigits: 9,
  phoneMax: 20,
  addressMax: 255,
  guestPurposeMax: 255,
} as const;

/**
 * Returns the localized academic identity label based on the user's role or member type.
 */
export function getIdentityNumberLabel(
  roleOrType?: string | null
): "NIM" | "NIDN" | "NIM/NIDN" {
  const normalized = (roleOrType || "").trim().toLowerCase();
  if (normalized === "student" || normalized === "mahasiswa") {
    return "NIM";
  }
  if (normalized === "lecturer" || normalized === "dosen" || normalized === "staff") {
    return "NIDN";
  }
  return "NIM/NIDN";
}

/**
 * Strips any non-digit character, enforces max length, and reports whether disallowed characters were removed.
 */
export function sanitizeNumericIdentity(
  raw: string,
  maxLength: number = MEMBER_INPUT_LIMITS.nimNidnMax
): {
  digits: string;
  hadInvalidChars: boolean;
  wasTruncated: boolean;
} {
  const onlyDigits = raw.replace(/\D/g, "");
  const digits = onlyDigits.slice(0, maxLength);
  return {
    digits,
    hadInvalidChars: onlyDigits !== raw,
    wasTruncated: onlyDigits.length > maxLength,
  };
}

export function getNumericIdentityToast(
  label: "NIM" | "NIDN" | "NIM/NIDN"
): { title: string; description: string } {
  return {
    title: `Format ${label} Tidak Valid`,
    description: `${label} hanya boleh berisi angka. Huruf dan simbol tidak diperbolehkan.`,
  };
}
