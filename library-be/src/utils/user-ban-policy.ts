export const BANNED_USER_MESSAGE =
  "Akun Anda telah diblokir dan tidak dapat mengakses layanan perpustakaan. Silakan hubungi administrator perpustakaan.";

export interface BanCheckSubject {
  banned?: boolean | null;
  banReason?: string | null;
  banExpires?: Date | string | null;
  deletedAt?: Date | string | null;
}

/**
 * Checks whether a user account is blocked due to active ban or soft-deletion.
 */
export function isUserBanned(user?: BanCheckSubject | null): boolean {
  if (!user) return false;
  if (user.deletedAt) return true;
  if (!user.banned) return false;

  if (user.banExpires) {
    const expiresAt = new Date(user.banExpires);
    if (!Number.isNaN(expiresAt.getTime()) && expiresAt <= new Date()) {
      return false;
    }
  }

  return true;
}

export function formatBannedUserMessage(banReason?: string | null): string {
  const cleanReason = typeof banReason === "string" ? banReason.trim() : "";
  return cleanReason
    ? `${BANNED_USER_MESSAGE} Alasan: ${cleanReason}`
    : BANNED_USER_MESSAGE;
}
