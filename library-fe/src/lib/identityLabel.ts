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
 * Strips any non-digit character and reports whether disallowed characters were removed.
 */
export function sanitizeNumericIdentity(raw: string): {
  digits: string;
  hadInvalidChars: boolean;
} {
  const digits = raw.replace(/\D/g, "");
  return {
    digits,
    hadInvalidChars: digits !== raw,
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
