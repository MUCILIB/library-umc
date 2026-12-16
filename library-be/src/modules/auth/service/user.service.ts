import { db } from "../../../db";
import {
  account,
  bibliographies,
  bibliographyViews,
  guestLogs,
  items,
  loans,
  logs,
  members,
  reservations,
  roles,
  session,
  Users,
  webTraffic,
} from "../../../db/schema";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import crypto from "crypto";
import { hashPassword } from "better-auth/crypto";
import { syncCollectionAvailableStock } from "../../shared/utils/stock-sync";
import reservationService from "../../reservation/service/reservation.service";
import { MEMBER_INPUT_LIMITS } from "../../member/validation/member.validation";

const ALLOWED_ROLES = [
  "super_admin",
  "staff",
  "student",
  "lecturer",
  "external",
] as const;

type AllowedRole = (typeof ALLOWED_ROLES)[number];

async function isValidRole(roleName: string): Promise<boolean> {
  const normalized = roleName.trim();
  if (!normalized) return false;
  if ((ALLOWED_ROLES as readonly string[]).includes(normalized)) {
    return true;
  }
  const foundRole = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.id, normalized))
    .limit(1);

  return foundRole.length > 0;
}

export const UserService = {
  createUser: async (
    payload: {
      name: string;
      email: string;
      password?: string;
      role?: string;
      nimNidn?: string;
      faculty?: string;
      phone?: string;
    },
    _actorUserId?: string
  ) => {
    try {
      const { name, email, password, role = "student", nimNidn, faculty, phone } = payload;
      if (!name || !email) {
        return {
          success: false,
          message: "Nama dan email wajib diisi",
          data: null,
        };
      }

      const trimmedName = name.trim();
      const trimmedNim = nimNidn?.trim();
      const trimmedFaculty = faculty?.trim();
      const trimmedPhone = phone?.trim();

      if (trimmedName.length > MEMBER_INPUT_LIMITS.nameMax) {
        return {
          success: false,
          message: `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`,
          data: null,
        };
      }
      if (trimmedNim) {
        if (!/^\d+$/.test(trimmedNim)) {
          return {
            success: false,
            message: "NIM/NIDN hanya boleh berisi angka",
            data: null,
          };
        }
        if (trimmedNim.length < MEMBER_INPUT_LIMITS.nimNidnMin) {
          return {
            success: false,
            message: `NIM/NIDN minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka`,
            data: null,
          };
        }
        if (trimmedNim.length > MEMBER_INPUT_LIMITS.nimNidnMax) {
          return {
            success: false,
            message: `NIM/NIDN maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka`,
            data: null,
          };
        }
      }
      if (trimmedFaculty && trimmedFaculty.length > MEMBER_INPUT_LIMITS.facultyMax) {
        return {
          success: false,
          message: `Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter`,
          data: null,
        };
      }
      if (trimmedPhone && trimmedPhone.length > MEMBER_INPUT_LIMITS.phoneMax) {
        return {
          success: false,
          message: `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} karakter`,
          data: null,
        };
      }

      const cleanEmail = email.toLowerCase().trim();
      const normalizedRole = (role || "student").trim();

      const validRole = await isValidRole(normalizedRole);
      if (!validRole) {
        return {
          success: false,
          message: "Role tidak valid",
          data: null,
        };
      }

      const existing = await db.query.Users.findFirst({
        where: eq(Users.email, cleanEmail),
      });

      if (existing) {
        return {
          success: false,
          message: `Email '${cleanEmail}' sudah terdaftar`,
          data: null,
        };
      }

      const userId = crypto.randomUUID();
      const rawPassword =
        password && password.trim().length >= 6
          ? password.trim()
          : crypto.randomBytes(24).toString("base64url");
      const passwordHash = await hashPassword(rawPassword);
      const now = new Date();

      await db.insert(Users).values({
        id: userId,
        name: name.trim(),
        email: cleanEmail,
        emailVerified: true,
        role: normalizedRole,
        passwordHash: passwordHash,
        createdAt: now,
        updatedAt: now,
      });

      await db.insert(account).values({
        id: `account-${userId}-credential`,
        accountId: cleanEmail,
        providerId: "credential",
        userId: userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });

      const memberType =
        normalizedRole === "lecturer"
          ? "lecturer"
          : normalizedRole === "staff"
          ? "staff"
          : normalizedRole === "super_admin"
          ? "super_admin"
          : normalizedRole === "external"
          ? "external"
          : "student";

      const [createdMember] = await db
        .insert(members)
        .values({
          userId,
          memberType,
          nimNidn: nimNidn ? nimNidn.trim() : "-",
          faculty: faculty ? faculty.trim() : "-",
          phone: phone ? phone.trim() : null,
          cardStatus: "active",
          cardNumber: `MUCILIB-${Date.now().toString().slice(-6)}`,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return {
        success: true,
        message: "Pengguna baru berhasil dibuat",
        data: {
          id: userId,
          name: name.trim(),
          email: cleanEmail,
          role: role.trim(),
          memberId: createdMember?.id,
          cardNumber: createdMember?.cardNumber,
        },
      };
    } catch (err) {
      console.error("[UserService] Error creating user:", err);
      return {
        success: false,
        message: "Gagal membuat pengguna baru",
        data: null,
      };
    }
  },

  getAllUsers: async () => {
    try {
      const userRows = await db
        .select({
          id: Users.id,
          name: Users.name,
          email: Users.email,
          emailVerified: Users.emailVerified,
          image: Users.image,
          role: Users.role,
          banned: Users.banned,
          banReason: Users.banReason,
          banExpires: Users.banExpires,
          createdAt: Users.createdAt,
          memberId: members.id,
          memberType: members.memberType,
          memberDeletedAt: members.deletedAt,
          memberCardStatus: members.cardStatus,
          memberCardNumber: members.cardNumber,
          memberCardRequestedAt: members.cardRequestedAt,
          memberCardApprovedAt: members.cardApprovedAt,
          memberCardExpiresAt: members.cardExpiresAt,
          memberCardRenewalStatus: members.cardRenewalStatus,
          memberCardRejectedAt: members.cardRejectedAt,
          memberCardRejectedReason: members.cardRejectedReason,
          memberNimNidn: members.nimNidn,
          memberFaculty: members.faculty,
          memberStudyProgram: members.studyProgram,
          memberOriginRegion: members.originRegion,
          memberAddress: members.address,
          memberInstitution: members.institution,
          memberPhone: members.phone
        })
        .from(Users)
        .leftJoin(members, eq(members.userId, Users.id))
        .where(isNull(Users.deletedAt))
        .orderBy(desc(Users.createdAt));

      const users = userRows.map((row) => {
        const hasMember = Boolean(row.memberId && !row.memberDeletedAt);
        return {
          id: row.id,
          name: row.name,
          email: row.email,
          emailVerified: row.emailVerified ?? false,
          image: row.image,
          role: row.role,
          banned: row.banned,
          banReason: row.banReason ?? null,
          banExpires: row.banExpires ?? null,
          createdAt: row.createdAt,
          hasSyncedMember: hasMember,
          memberType: hasMember ? row.memberType ?? null : null,
          nimNidn: hasMember ? row.memberNimNidn : null,
          faculty: hasMember ? row.memberFaculty : null,
          studyProgram: hasMember ? row.memberStudyProgram ?? null : null,
          originRegion: hasMember ? row.memberOriginRegion ?? null : null,
          address: hasMember ? row.memberAddress ?? null : null,
          institution: hasMember ? row.memberInstitution ?? null : null,
          phone: hasMember ? row.memberPhone : null,
          cardStatus: hasMember ? row.memberCardStatus : null,
          cardNumber: hasMember ? row.memberCardNumber : null,
          cardRequestedAt: hasMember ? row.memberCardRequestedAt : null,
          cardApprovedAt: hasMember ? row.memberCardApprovedAt : null,
          cardExpiresAt: hasMember ? row.memberCardExpiresAt : null,
          cardRenewalStatus: hasMember ? row.memberCardRenewalStatus ?? null : null,
          memberId: hasMember ? row.memberId : null,
          cardRejectedAt: hasMember ? row.memberCardRejectedAt : null,
          cardRejectedReason: hasMember ? row.memberCardRejectedReason : null,
        };
      });

      if (!users) {
        return {
          success: false,
          message: "Get All User failed",
          data: null
        };
      }

      return {
        success: true,
        message: "Get All User Successfully",
        data: users
      };
    } catch (err) {
      console.error("[UserService] Error getting users:", err);
      return {
        success: false,
        message: "Get All User Failed",
        data: null
      };
    }
  },

  updateUserRole: async (
    targetUserId: string,
    nextRole: string,
    actorUserId: string
  ) => {
    try {
      if (!targetUserId) {
        return {
          success: false,
          message: "User target tidak valid",
          data: null
        };
      }

      const normalizedRole = (nextRole || "").trim();
      const validRole = await isValidRole(normalizedRole);
      if (!validRole) {
        return {
          success: false,
          message: "Role tidak valid",
          data: null
        };
      }

      if (targetUserId === actorUserId) {
        return {
          success: false,
          message: "Super admin tidak bisa mengubah role dirinya sendiri",
          data: null
        };
      }

      const targetUser = await db.query.Users.findFirst({
        where: eq(Users.id, targetUserId)
      });

      if (!targetUser) {
        return {
          success: false,
          message: "User tidak ditemukan",
          data: null
        };
      }

      if (targetUser.role === normalizedRole) {
        return {
          success: true,
          message: "Role sudah sama, tidak ada perubahan",
          data: targetUser
        };
      }

      if (targetUser.role === "super_admin" && normalizedRole !== "super_admin") {
        const otherSuperAdmins = await db
          .select({ id: Users.id })
          .from(Users)
          .where(and(eq(Users.role, "super_admin"), ne(Users.id, targetUserId)))
          .limit(1);

        if (otherSuperAdmins.length === 0) {
          return {
            success: false,
            message: "Tidak bisa mengubah role super admin terakhir",
            data: null
          };
        }
      }

      const [updated] = await db
        .update(Users)
        .set({ role: normalizedRole, updatedAt: new Date() })
        .where(eq(Users.id, targetUserId))
        .returning({
          id: Users.id,
          name: Users.name,
          email: Users.email,
          image: Users.image,
          role: Users.role,
          banned: Users.banned,
          createdAt: Users.createdAt
        });

      // Synchronize members.memberType if nextRole maps to a memberType
      // Map Indonesian role names (mahasiswa, dosen, dll) to DB enum values
      const ROLE_TO_MEMBER_TYPE: Record<string, string> = {
        "mahasiswa": "student",
        "student": "student",
        "dosen": "lecturer",
        "lecturer": "lecturer",
        "pustakawan": "staff",
        "staff": "staff",
        "super_admin": "super_admin",
        "external": "external",
        "umum": "external",
      };
      const memberTypeToSync = ROLE_TO_MEMBER_TYPE[normalizedRole];
      if (memberTypeToSync) {
        await db
          .update(members)
          .set({
            memberType: memberTypeToSync as "student" | "lecturer" | "staff" | "super_admin" | "external",
            updatedAt: new Date()
          })
          .where(eq(members.userId, targetUserId));
      }

      return {
        success: true,
        message: "Role user berhasil diperbarui",
        data: updated ?? null
      };
    } catch (err) {
      console.error("[UserService] Error updating user role:", err);
      return {
        success: false,
        message: "Gagal memperbarui role user",
        data: null
      };
    }
  },

  updateUserBanStatus: async (
    targetUserId: string,
    banned: boolean,
    actorUserId: string,
    banReason?: string
  ) => {
    try {
      if (!targetUserId) {
        return {
          success: false,
          message: "User target tidak valid",
          data: null
        };
      }

      if (targetUserId === actorUserId) {
        return {
          success: false,
          message: "Super admin tidak bisa mengubah status ban dirinya sendiri",
          data: null
        };
      }

      const targetUser = await db.query.Users.findFirst({
        where: eq(Users.id, targetUserId)
      });

      if (!targetUser) {
        return {
          success: false,
          message: "User tidak ditemukan",
          data: null
        };
      }

      if (targetUser.banned === banned) {
        return {
          success: true,
          message: "Status ban sudah sama, tidak ada perubahan",
          data: targetUser
        };
      }

      if (targetUser.role === "super_admin" && banned) {
        const otherActiveSuperAdmins = await db
          .select({ id: Users.id })
          .from(Users)
          .where(
            and(
              eq(Users.role, "super_admin"),
              ne(Users.id, targetUserId),
              eq(Users.banned, false)
            )
          )
          .limit(1);

        if (otherActiveSuperAdmins.length === 0) {
          return {
            success: false,
            message: "Tidak bisa ban super admin aktif terakhir",
            data: null
          };
        }
      }

      const now = new Date();
      const freedBibliographyIds = new Set<string>();

      const updated = await db.transaction(async (tx) => {
        const [updatedUser] = await tx
          .update(Users)
          .set({
            banned,
            banReason: banned ? banReason || "Diblokir oleh super admin" : null,
            banExpires: null,
            updatedAt: now
          })
          .where(eq(Users.id, targetUserId))
          .returning({
            id: Users.id,
            name: Users.name,
            email: Users.email,
            image: Users.image,
            role: Users.role,
            banned: Users.banned,
            createdAt: Users.createdAt
          });

        if (banned) {
          // Cabut seluruh sesi aktif user agar langsung ter-logout di semua perangkat
          await tx.delete(session).where(eq(session.userId, targetUserId));

          const member = await tx.query.members.findFirst({
            where: and(
              eq(members.userId, targetUserId),
              isNull(members.deletedAt)
            ),
          });

          if (member) {
            // Lepaskan pengajuan pinjaman 'pending' yang mengunci eksemplar buku
            // (Pinjaman 'approved'/'extended' tetap dipertahankan sampai buku fisik dikembalikan)
            const pendingLoans = await tx
              .select({ id: loans.id, itemId: loans.itemId })
              .from(loans)
              .where(
                and(
                  eq(loans.memberId, member.id),
                  eq(loans.status, "pending"),
                  isNull(loans.deletedAt)
                )
              );

            if (pendingLoans.length > 0) {
              await tx
                .update(loans)
                .set({
                  status: "rejected",
                  verificationToken: null,
                  notes: "Dibatalkan otomatis karena akun peminjam diblokir.",
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(loans.memberId, member.id),
                    eq(loans.status, "pending"),
                    isNull(loans.deletedAt)
                  )
                );

              for (const pLoan of pendingLoans) {
                const itemRow = await tx.query.items.findFirst({
                  where: eq(items.id, pLoan.itemId),
                  columns: { bibliographyId: true },
                });
                if (itemRow?.bibliographyId) {
                  freedBibliographyIds.add(itemRow.bibliographyId);
                }
              }

              for (const bibId of freedBibliographyIds) {
                await syncCollectionAvailableStock(tx, bibId);
              }
            }

            // Batalkan seluruh antrean reservasi aktif milik user yang diblokir
            await tx
              .update(reservations)
              .set({ status: "canceled", updatedAt: now })
              .where(
                and(
                  eq(reservations.memberId, member.id),
                  eq(reservations.status, "waiting"),
                  isNull(reservations.deletedAt)
                )
              );
          }
        }

        return updatedUser ?? null;
      });

      if (banned && freedBibliographyIds.size > 0) {
        for (const bibId of freedBibliographyIds) {
          try {
            await reservationService.fulfillNextReservation(bibId);
          } catch {
            // Non-blocking: kegagalan notifikasi reservasi tidak menggagalkan proses ban
          }
        }
      }

      return {
        success: true,
        message: banned ? "User berhasil di-ban" : "User berhasil di-unban",
        data: updated
      };
    } catch (err) {
      console.error("[UserService] Error updating user ban status:", err);
      return {
        success: false,
        message: "Gagal memperbarui status ban user",
        data: null
      };
    }
  },

  deleteUser: async (targetUserId: string, actorUserId: string) => {
    try {
      if (!targetUserId) {
        return {
          success: false,
          message: "User target tidak valid",
          data: null
        };
      }

      if (targetUserId === actorUserId) {
        return {
          success: false,
          message: "Super admin tidak bisa menghapus akun dirinya sendiri",
          data: null
        };
      }

      const targetUser = await db.query.Users.findFirst({
        where: and(eq(Users.id, targetUserId), isNull(Users.deletedAt))
      });

      if (!targetUser) {
        return {
          success: false,
          message: "User tidak ditemukan atau sudah dihapus",
          data: null
        };
      }

      if (targetUser.role === "super_admin") {
        const otherActiveSuperAdmins = await db
          .select({ id: Users.id })
          .from(Users)
          .where(
            and(
              eq(Users.role, "super_admin"),
              ne(Users.id, targetUserId),
              isNull(Users.deletedAt)
            )
          )
          .limit(1);

        if (otherActiveSuperAdmins.length === 0) {
          return {
            success: false,
            message: "Tidak bisa menghapus super admin terakhir",
            data: null
          };
        }
      }

      // Check if user has a member profile with active loans
      const memberRecord = await db.query.members.findFirst({
        where: and(eq(members.userId, targetUserId), isNull(members.deletedAt))
      });

      if (memberRecord) {
        const activeLoans = await db
          .select({ id: loans.id })
          .from(loans)
          .where(
            and(
              eq(loans.memberId, memberRecord.id),
              inArray(loans.status, ["approved", "extended"]),
              isNull(loans.deletedAt)
            )
          )
          .limit(1);

        if (activeLoans.length > 0) {
          return {
            success: false,
            message:
              "User tidak dapat dihapus karena masih memiliki peminjaman buku yang aktif/sedang berjalan. Selesaikan pengembalian buku terlebih dahulu.",
            data: null
          };
        }
      }

      // Execute Hard Delete inside a Database Transaction
      await db.transaction(async (tx) => {
        // 1. If user has members profile, clean up associated reservation and guest logs
        if (memberRecord) {
          await tx
            .delete(reservations)
            .where(eq(reservations.memberId, memberRecord.id));
          await tx
            .delete(guestLogs)
            .where(eq(guestLogs.memberId, memberRecord.id));
          await tx.delete(members).where(eq(members.id, memberRecord.id));
        }

        // 2. Revoke and delete credentials & active sessions
        await tx.delete(session).where(eq(session.userId, targetUserId));
        await tx.delete(account).where(eq(account.userId, targetUserId));

        // 3. Nullify references in history logs to preserve analytical records safely
        await tx
          .update(logs)
          .set({ userId: null })
          .where(eq(logs.userId, targetUserId));
        await tx
          .update(bibliographyViews)
          .set({ userId: null })
          .where(eq(bibliographyViews.userId, targetUserId));
        await tx
          .update(webTraffic)
          .set({ userId: null })
          .where(eq(webTraffic.userId, targetUserId));

        // 4. Permanently delete the user record
        await tx.delete(Users).where(eq(Users.id, targetUserId));
      });

      return {
        success: true,
        message: "User berhasil dihapus secara permanen",
        data: {
          id: targetUser.id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role
        }
      };
    } catch (err) {
      console.error("[UserService] Error deleting user:", err);
      return {
        success: false,
        message: "Gagal menghapus user",
        data: null
      };
    }
  },

  getUserDetailById: async (userId: string) => {
    try {
      const targetUserId = userId.trim();
      if (!targetUserId) {
        return { success: false, message: "ID user wajib diisi", data: null };
      }

      const [row] = await db
        .select({
          id: Users.id,
          name: Users.name,
          email: Users.email,
          emailVerified: Users.emailVerified,
          image: Users.image,
          role: Users.role,
          banned: Users.banned,
          banReason: Users.banReason,
          banExpires: Users.banExpires,
          createdAt: Users.createdAt,
          updatedAt: Users.updatedAt,
          memberId: members.id,
          memberDeletedAt: members.deletedAt,
          memberType: members.memberType,
          memberNimNidn: members.nimNidn,
          memberFaculty: members.faculty,
          memberStudyProgram: members.studyProgram,
          memberOriginRegion: members.originRegion,
          memberAddress: members.address,
          memberInstitution: members.institution,
          memberPhone: members.phone,
          memberCardStatus: members.cardStatus,
          memberCardNumber: members.cardNumber,
          memberCardRequestedAt: members.cardRequestedAt,
          memberCardApprovedAt: members.cardApprovedAt,
          memberCardExpiresAt: members.cardExpiresAt,
          memberCardRenewalStatus: members.cardRenewalStatus,
          memberCardRenewalRequestedAt: members.cardRenewalRequestedAt,
          memberCardRejectedAt: members.cardRejectedAt,
          memberCardRejectedReason: members.cardRejectedReason,
        })
        .from(Users)
        .leftJoin(members, eq(members.userId, Users.id))
        .where(and(eq(Users.id, targetUserId), isNull(Users.deletedAt)))
        .limit(1);

      if (!row) {
        return { success: false, message: "User tidak ditemukan", data: null };
      }

      const hasMember = Boolean(row.memberId && !row.memberDeletedAt);
      let recentLoans: Array<{
        id: string;
        status: string;
        loanDate: string;
        dueDate: string;
        returnDate: string | null;
        itemCode: string | null;
        bookTitle: string | null;
      }> = [];
      let loanSummary = { totalLoans: 0, activeLoans: 0, returnedLoans: 0 };

      if (hasMember && row.memberId) {
        const loanRows = await db
          .select({
            id: loans.id,
            status: loans.status,
            loanDate: loans.loanDate,
            dueDate: loans.dueDate,
            returnDate: loans.returnDate,
            itemCode: items.itemCode,
            bookTitle: bibliographies.title,
          })
          .from(loans)
          .leftJoin(items, eq(loans.itemId, items.id))
          .leftJoin(bibliographies, eq(items.bibliographyId, bibliographies.id))
          .where(and(eq(loans.memberId, row.memberId), isNull(loans.deletedAt)))
          .orderBy(desc(loans.createdAt))
          .limit(20);

        recentLoans = loanRows.slice(0, 10);
        loanSummary = {
          totalLoans: loanRows.length,
          activeLoans: loanRows.filter((l) =>
            ["pending", "approved", "extended"].includes(l.status)
          ).length,
          returnedLoans: loanRows.filter((l) => l.status === "returned").length,
        };
      }

      return {
        success: true,
        message: "Detail pengguna berhasil diambil",
        data: {
          id: row.id,
          name: row.name,
          email: row.email,
          emailVerified: row.emailVerified ?? false,
          image: row.image,
          role: row.role,
          banned: row.banned,
          banReason: row.banReason ?? null,
          banExpires: row.banExpires ?? null,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          hasSyncedMember: hasMember,
          memberId: hasMember ? row.memberId : null,
          memberType: hasMember ? row.memberType ?? null : null,
          nimNidn: hasMember ? row.memberNimNidn : null,
          faculty: hasMember ? row.memberFaculty : null,
          studyProgram: hasMember ? row.memberStudyProgram ?? null : null,
          originRegion: hasMember ? row.memberOriginRegion ?? null : null,
          address: hasMember ? row.memberAddress ?? null : null,
          institution: hasMember ? row.memberInstitution ?? null : null,
          phone: hasMember ? row.memberPhone : null,
          cardStatus: hasMember ? row.memberCardStatus : null,
          cardNumber: hasMember ? row.memberCardNumber : null,
          cardRequestedAt: hasMember ? row.memberCardRequestedAt : null,
          cardApprovedAt: hasMember ? row.memberCardApprovedAt : null,
          cardExpiresAt: hasMember ? row.memberCardExpiresAt : null,
          cardRenewalStatus: hasMember ? row.memberCardRenewalStatus ?? null : null,
          cardRenewalRequestedAt: hasMember
            ? row.memberCardRenewalRequestedAt ?? null
            : null,
          cardRejectedAt: hasMember ? row.memberCardRejectedAt : null,
          cardRejectedReason: hasMember ? row.memberCardRejectedReason : null,
          loanSummary,
          recentLoans,
        },
      };
    } catch (err) {
      console.error("[UserService] Error getting user detail:", err);
      return {
        success: false,
        message: "Gagal mengambil detail pengguna",
        data: null,
      };
    }
  },

  updateUserDetail: async (
    userId: string,
    payload: {
      name?: string;
      nimNidn?: string | null;
      faculty?: string | null;
      studyProgram?: string | null;
      originRegion?: string | null;
      address?: string | null;
      institution?: string | null;
      phone?: string | null;
    }
  ) => {
    try {
      const targetUserId = userId.trim();
      const targetUser = await db.query.Users.findFirst({
        where: and(eq(Users.id, targetUserId), isNull(Users.deletedAt)),
      });
      if (!targetUser) {
        return { success: false, message: "User tidak ditemukan", data: null };
      }

      const cleanNullable = (val: string | null | undefined) => {
        if (val === undefined) return undefined;
        if (val === null) return null;
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      };

      const cleanedName = typeof payload.name === "string" ? payload.name.trim() : undefined;
      if (cleanedName && cleanedName.length > MEMBER_INPUT_LIMITS.nameMax) {
        return {
          success: false,
          message: `Nama maksimal ${MEMBER_INPUT_LIMITS.nameMax} karakter`,
          data: null,
        };
      }

      const cleanedNim = cleanNullable(payload.nimNidn);
      if (cleanedNim) {
        if (!/^\d+$/.test(cleanedNim)) {
          return {
            success: false,
            message: "NIM/NIDN hanya boleh berisi angka",
            data: null,
          };
        }
        if (cleanedNim.length < MEMBER_INPUT_LIMITS.nimNidnMin) {
          return {
            success: false,
            message: `NIM/NIDN minimal ${MEMBER_INPUT_LIMITS.nimNidnMin} digit angka`,
            data: null,
          };
        }
        if (cleanedNim.length > MEMBER_INPUT_LIMITS.nimNidnMax) {
          return {
            success: false,
            message: `NIM/NIDN maksimal ${MEMBER_INPUT_LIMITS.nimNidnMax} digit angka`,
            data: null,
          };
        }
      }

      const cleanedFaculty = cleanNullable(payload.faculty);
      if (cleanedFaculty && cleanedFaculty.length > MEMBER_INPUT_LIMITS.facultyMax) {
        return {
          success: false,
          message: `Fakultas maksimal ${MEMBER_INPUT_LIMITS.facultyMax} karakter`,
          data: null,
        };
      }

      const cleanedStudyProgram = cleanNullable(payload.studyProgram);
      if (
        cleanedStudyProgram &&
        cleanedStudyProgram.length > MEMBER_INPUT_LIMITS.studyProgramMax
      ) {
        return {
          success: false,
          message: `Program studi maksimal ${MEMBER_INPUT_LIMITS.studyProgramMax} karakter`,
          data: null,
        };
      }

      const cleanedOriginRegion = cleanNullable(payload.originRegion);
      if (
        cleanedOriginRegion &&
        cleanedOriginRegion.length > MEMBER_INPUT_LIMITS.originRegionMax
      ) {
        return {
          success: false,
          message: `Asal daerah maksimal ${MEMBER_INPUT_LIMITS.originRegionMax} karakter`,
          data: null,
        };
      }

      const cleanedAddress = cleanNullable(payload.address);
      if (cleanedAddress && cleanedAddress.length > MEMBER_INPUT_LIMITS.addressMax) {
        return {
          success: false,
          message: `Alamat maksimal ${MEMBER_INPUT_LIMITS.addressMax} karakter`,
          data: null,
        };
      }

      const cleanedInstitution = cleanNullable(payload.institution);
      if (
        cleanedInstitution &&
        cleanedInstitution.length > MEMBER_INPUT_LIMITS.institutionMax
      ) {
        return {
          success: false,
          message: `Institusi maksimal ${MEMBER_INPUT_LIMITS.institutionMax} karakter`,
          data: null,
        };
      }

      const cleanedPhone = cleanNullable(payload.phone);
      if (cleanedPhone && cleanedPhone.length > MEMBER_INPUT_LIMITS.phoneMax) {
        return {
          success: false,
          message: `Nomor telepon maksimal ${MEMBER_INPUT_LIMITS.phoneMax} karakter`,
          data: null,
        };
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        if (typeof payload.name === "string" && payload.name.trim()) {
          await tx
            .update(Users)
            .set({ name: payload.name.trim(), updatedAt: now })
            .where(eq(Users.id, targetUserId));
        }

        const existingMember = await tx.query.members.findFirst({
          where: eq(members.userId, targetUserId),
        });

        const memberPatch = {
          ...(payload.nimNidn !== undefined
            ? { nimNidn: cleanNullable(payload.nimNidn) }
            : {}),
          ...(payload.faculty !== undefined
            ? { faculty: cleanNullable(payload.faculty) }
            : {}),
          ...(payload.studyProgram !== undefined
            ? { studyProgram: cleanNullable(payload.studyProgram) }
            : {}),
          ...(payload.originRegion !== undefined
            ? { originRegion: cleanNullable(payload.originRegion) }
            : {}),
          ...(payload.address !== undefined
            ? { address: cleanNullable(payload.address) }
            : {}),
          ...(payload.institution !== undefined
            ? { institution: cleanNullable(payload.institution) }
            : {}),
          ...(payload.phone !== undefined
            ? { phone: cleanNullable(payload.phone) }
            : {}),
          updatedAt: now,
        };

        if (existingMember) {
          await tx
            .update(members)
            .set({ ...memberPatch, deletedAt: null })
            .where(eq(members.id, existingMember.id));
        } else {
          const ROLE_TO_MEMBER_TYPE: Record<string, string> = {
            super_admin: "super_admin",
            staff: "staff",
            lecturer: "lecturer",
            dosen: "lecturer",
            external: "external",
          };
          const derivedType =
            ROLE_TO_MEMBER_TYPE[targetUser.role || ""] || "student";
          await tx.insert(members).values({
            userId: targetUserId,
            memberType: derivedType as any,
            ...memberPatch,
            createdAt: now,
          });
        }
      });

      return await UserService.getUserDetailById(targetUserId);
    } catch (err) {
      console.error("[UserService] Error updating user detail:", err);
      return {
        success: false,
        message: "Gagal memperbarui detail pengguna",
        data: null,
      };
    }
  },
};
