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
