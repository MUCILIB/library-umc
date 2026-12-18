import { db } from "../../../db";
import { members, Users } from "../../../db/schema";
import { eq, and, or, isNull } from "drizzle-orm";
import { normalizeIndonesianPhone } from "../../../config/whatsapp";
import { phoneOtpService } from "./phone-otp.service";
import {
  formatBannedUserMessage,
  isUserBanned,
} from "../../../utils/user-ban-policy";

type ServiceResponse<T> = {
  success: boolean;
  message: string;
  data: T | null;
};

type UpdateProfileData = {
  name?: string;
  nimNidn?: string;
  faculty?: string;
  originRegion?: string;
  institution?: string;
  phone?: string;
  image?: string;
};

type MemberCardStatus =
  | "not_requested"
  | "pending"
  | "active"
  | "rejected"
  | "expired";

export class MemberService {
  private generateCardNumber(memberId: string): string {
    const shortId = memberId.replace(/-/g, "").slice(-8).toUpperCase();
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return `UMCLIB-${date}-${shortId}`;
  }

  /**
   * Get member by user ID
   */
  async getMemberByUserId(userId: string): Promise<ServiceResponse<any>> {
    try {
      // Validate userId
      if (!userId) {
        return {
          success: false,
          message: "User ID is required",
          data: null
        };
      }

      let member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt)),
        with: {
          user: true
        }
      });

      // Auto-heal: If member not found, attempt to sync it from Users table
      if (!member) {
        try {
          const { AuthService } = await import("../../auth/service/auth.service");
          const authService = new AuthService();
          await authService.syncUserMemberByUserId(userId);
          
          member = await db.query.members.findFirst({
            where: and(eq(members.userId, userId), isNull(members.deletedAt)),
            with: {
              user: true
            }
          });
        } catch (syncErr) {
          console.error("[MemberService] Auto-sync member failed:", syncErr);
        }
      }

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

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
      const validMemberTypes = ["student", "lecturer", "staff", "super_admin", "external"];
      const resolvedMemberType = ROLE_TO_MEMBER_TYPE[member.user?.role ?? ""] ?? member.user?.role;
      if (
        resolvedMemberType &&
        validMemberTypes.includes(resolvedMemberType) &&
        member.memberType !== resolvedMemberType
      ) {
        try {
          await db
            .update(members)
            .set({
              memberType: resolvedMemberType as any,
              updatedAt: new Date()
            })
            .where(eq(members.id, member.id));
          member.memberType = resolvedMemberType as any;
        } catch (_syncErr) {
          // Keep read path resilient
        }
      }

      let phoneVerified = false;
      try {
        phoneVerified = await phoneOtpService.isPhoneVerified(userId, member.phone);
      } catch {
        phoneVerified = false;
      }

      return {
        success: true,
        message: "Member retrieved successfully",
        data: {
          ...member,
          phoneVerified,
          isExternal: member.memberType === "external"
        }
      };
    } catch (err) {
      console.error("[MemberService] Error getting member by userId:", err);
      return {
        success: false,
        message: "Failed to get member",
        data: null
      };
    }
  }

  /**
   * Reusable gate for borrowing actions
   */
  async getBorrowEligibilityByUserId(userId: string): Promise<
    ServiceResponse<{
      memberId: string;
      cardStatus: MemberCardStatus;
      cardNumber: string | null;
    }>
  > {
    try {
      if (!userId) {
        return {
          success: false,
          message: "User ID is required",
          data: null
        };
      }

      const member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt)),
        with: { user: true },
      });

      if (!member) {
        return {
          success: false,
          message:
            "Profil member belum tersedia. Silakan sinkronisasi data GREAT terlebih dahulu.",
          data: null
        };
      }

      if (isUserBanned(member.user)) {
        return {
          success: false,
          message: formatBannedUserMessage(member.user?.banReason),
          data: null
        };
      }

      if (member.cardExpiresAt && new Date(member.cardExpiresAt) < new Date()) {
        return {
          success: false,
          message: "Kartu member Anda sudah kedaluwarsa. Ajukan aktivasi ulang.",
          data: {
            memberId: member.id,
            cardStatus: "expired",
            cardNumber: member.cardNumber
          }
        };
      }

      if (member.cardStatus !== "active") {
        const statusMessage: Record<MemberCardStatus, string> = {
          not_requested:
            "Kartu member belum diajukan. Ajukan kartu member terlebih dahulu.",
          pending: "Kartu member Anda masih menunggu persetujuan admin.",
          rejected:
            "Pengajuan kartu member ditolak. Periksa alasan penolakan pada profil Anda.",
          expired:
            "Kartu member Anda sudah kedaluwarsa. Ajukan aktivasi ulang.",
          active: "Kartu member aktif."
        };

        return {
          success: false,
          message: statusMessage[member.cardStatus as MemberCardStatus],
          data: {
            memberId: member.id,
            cardStatus: member.cardStatus as MemberCardStatus,
            cardNumber: member.cardNumber
          }
        };
      }

      return {
        success: true,
        message: "Eligible for borrowing",
        data: {
          memberId: member.id,
          cardStatus: member.cardStatus as MemberCardStatus,
          cardNumber: member.cardNumber
        }
      };
    } catch (err) {
      console.error("[MemberService] Error checking borrow eligibility:", err);
      return {
        success: false,
        message: "Failed to validate borrowing eligibility",
        data: null
      };
    }
  }

  async getMyCardByUserId(userId: string): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt))
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      return {
        success: true,
        message: "Member card data retrieved successfully",
        data: {
          memberId: member.id,
          cardStatus: member.cardStatus,
          cardNumber: member.cardNumber,
          cardRequestedAt: member.cardRequestedAt,
          cardApprovedAt: member.cardApprovedAt,
          cardRejectedAt: member.cardRejectedAt,
          cardRejectedReason: member.cardRejectedReason,
          isExternal: member.memberType === "external"
        }
      };
    } catch (err) {
      console.error("[MemberService] Error getting member card:", err);
      return {
        success: false,
        message: "Failed to get member card",
        data: null
      };
    }
  }

  async requestMemberCard(userId: string): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt)),
        with: { user: true },
      });

      if (!member) {
        return {
          success: false,
          message:
            "Profil member belum tersedia. Silakan sinkronisasi data GREAT terlebih dahulu.",
          data: null
        };
      }

      if (isUserBanned(member.user)) {
        return {
          success: false,
          message: formatBannedUserMessage(member.user?.banReason),
          data: null
        };
      }

      if (member.cardExpiresAt && new Date(member.cardExpiresAt) < new Date()) {
        return {
          success: false,
          message: "Kartu member Anda sudah kedaluwarsa. Ajukan aktivasi ulang.",
          data: {
            memberId: member.id,
            cardStatus: "expired",
            cardNumber: member.cardNumber
          }
        };
      }

      if (member.cardStatus === "active") {
        return {
          success: false,
          message: "Kartu member sudah aktif.",
          data: null
        };
      }

      if (member.cardStatus === "pending") {
        return {
          success: false,
          message: "Pengajuan kartu member Anda masih diproses.",
          data: null
        };
      }

      const [updated] = await db
        .update(members)
        .set({
          cardStatus: "pending",
          cardRequestedAt: new Date(),
          cardRejectedAt: null,
          cardRejectedReason: null,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Pengajuan kartu member berhasil dibuat.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error requesting member card:", err);
      return {
        success: false,
        message: "Failed to request member card",
        data: null
      };
    }
  }

  async approveMemberCard(
    memberId: string,
    cardNumber?: string,
    options?: { cardExpiresAt?: string | Date; durationDays?: number; requirePending?: boolean }
  ): Promise<ServiceResponse<any>> {
    try {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId);
      const idFilter = isUuid
        ? or(eq(members.id, memberId), eq(members.userId, memberId))
        : eq(members.userId, memberId);

      const member = await db.query.members.findFirst({
        where: and(idFilter, isNull(members.deletedAt))
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      if (options?.requirePending && member.cardStatus !== "pending") {
        return {
          success: false,
          message: "Pengajuan kartu member tidak dalam status menunggu persetujuan",
          data: null
        };
      }

      const nextCardNumber =
        cardNumber?.trim() ||
        member.cardNumber ||
        this.generateCardNumber(member.id);

      let expiryDate: Date;
      if (options?.cardExpiresAt) {
        expiryDate = new Date(options.cardExpiresAt);
        if (Number.isNaN(expiryDate.getTime())) {
          return {
            success: false,
            message: "Tanggal kedaluwarsa kartu tidak valid",
            data: null
          };
        }
      } else if (options?.durationDays && Number(options.durationDays) > 0) {
        expiryDate = new Date(Date.now() + Number(options.durationDays) * 24 * 60 * 60 * 1000);
      } else {
        expiryDate = new Date();
        expiryDate.setFullYear(expiryDate.getFullYear() + 1);
      }

      const [updated] = await db
        .update(members)
        .set({
          cardStatus: "active",
          cardNumber: nextCardNumber,
          cardApprovedAt: new Date(),
          cardExpiresAt: expiryDate,
          cardRenewalStatus: null,
          cardRejectedAt: null,
          cardRejectedReason: null,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Kartu member berhasil diaktifkan.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error approving member card:", err);
      return {
        success: false,
        message: "Failed to approve member card",
        data: null
      };
    }
  }

  async rejectMemberCard(
    memberId: string,
    reason: string
  ): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(
          or(eq(members.id, memberId), eq(members.userId, memberId)),
          isNull(members.deletedAt)
        )
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      const [updated] = await db
        .update(members)
        .set({
          cardStatus: "rejected",
          cardRejectedAt: new Date(),
          cardRejectedReason: reason,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Pengajuan kartu member ditolak.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error rejecting member card:", err);
      return {
        success: false,
        message: "Failed to reject member card",
        data: null
      };
    }
  }

  async getPendingCardMembers(limit = 100): Promise<ServiceResponse<any[]>> {
    try {
      const pendingMembers = await db.query.members.findMany({
        where: and(
          eq(members.cardStatus, "pending"),
          isNull(members.deletedAt)
        ),
        with: {
          user: true
        },
        limit
      });

      return {
        success: true,
        message: "Pending member card requests retrieved successfully",
        data: pendingMembers
      };
    } catch (err) {
      console.error("[MemberService] Error getting pending card members:", err);
      return {
        success: false,
        message: "Failed to get pending member card requests",
        data: null
      };
    }
  }

  async requestCardRenewal(userId: string): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt))
      });

      if (!member) {
        return {
          success: false,
          message: "Profil member tidak ditemukan.",
          data: null
        };
      }

      if (member.cardStatus !== "active" && member.cardStatus !== "expired") {
        return {
          success: false,
          message: "Hanya kartu yang aktif atau kedaluwarsa yang dapat diperpanjang.",
          data: null
        };
      }

      if (member.cardRenewalStatus === "pending") {
        return {
          success: false,
          message: "Pengajuan perpanjangan kartu Anda masih dalam proses peninjauan.",
          data: null
        };
      }

      const [updated] = await db
        .update(members)
        .set({
          cardRenewalStatus: "pending",
          cardRenewalRequestedAt: new Date(),
          cardRejectedReason: null,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Pengajuan perpanjangan kartu member berhasil dikirim.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error requesting card renewal:", err);
      return {
        success: false,
        message: "Gagal mengajukan perpanjangan kartu member",
        data: null
      };
    }
  }

  async getPendingCardRenewals(limit = 100): Promise<ServiceResponse<any[]>> {
    try {
      const pendingRenewals = await db.query.members.findMany({
        where: and(
          eq(members.cardRenewalStatus, "pending"),
          isNull(members.deletedAt)
        ),
        with: {
          user: true
        },
        limit
      });

      return {
        success: true,
        message: "Berhasil memuat daftar perpanjangan kartu",
        data: pendingRenewals
      };
    } catch (err) {
      console.error("[MemberService] Error getting pending card renewals:", err);
      return {
        success: false,
        message: "Failed to fetch pending card renewals",
        data: []
      };
    }
  }

  async approveCardRenewal(
    memberId: string,
    durationDays = 365,
    options?: { cardExpiresAt?: string | Date }
  ): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(
          or(eq(members.id, memberId), eq(members.userId, memberId)),
          isNull(members.deletedAt)
        )
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      let newExpiry: Date;
      if (options?.cardExpiresAt) {
        newExpiry = new Date(options.cardExpiresAt);
      } else {
        const baseDate =
          member.cardExpiresAt && new Date(member.cardExpiresAt) > new Date()
            ? new Date(member.cardExpiresAt)
            : new Date();
        newExpiry = new Date(baseDate.getTime() + Number(durationDays) * 24 * 60 * 60 * 1000);
      }

      const [updated] = await db
        .update(members)
        .set({
          cardStatus: "active",
          cardRenewalStatus: "approved",
          cardExpiresAt: newExpiry,
          cardApprovedAt: new Date(),
          cardRejectedReason: null,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Perpanjangan kartu member berhasil disetujui.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error approving card renewal:", err);
      return {
        success: false,
        message: "Failed to approve card renewal",
        data: null
      };
    }
  }

  /**
   * Update masa aktif kartu anggota oleh admin (hanya untuk kartu yang sudah diterbitkan)
   */
  async updateCardExpiry(
    memberId: string,
    payload: { cardExpiresAt?: string | Date; durationDays?: number }
  ): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(
          or(eq(members.id, memberId), eq(members.userId, memberId)),
          isNull(members.deletedAt)
        ),
        with: { user: true }
      });

      if (!member) {
        return {
          success: false,
          message: "Profil member belum tersedia. Sinkronisasi atau terbitkan kartu member terlebih dahulu.",
          data: null
        };
      }

      const isCardIssued =
        Boolean(member.cardNumber) &&
        (member.cardStatus === "active" || member.cardStatus === "expired");
      if (!isCardIssued) {
        return {
          success: false,
          message:
            "Kartu anggota belum diterbitkan atau belum disetujui. Ajukan kartu atau terbitkan kartu terlebih dahulu sebelum mengubah masa aktif.",
          data: null
        };
      }

      let newExpiry: Date;
      if (payload.cardExpiresAt) {
        newExpiry = new Date(payload.cardExpiresAt);
      } else if (payload.durationDays && Number(payload.durationDays) > 0) {
        const baseDate =
          member.cardExpiresAt && new Date(member.cardExpiresAt) > new Date()
            ? new Date(member.cardExpiresAt)
            : new Date();
        newExpiry = new Date(baseDate.getTime() + Number(payload.durationDays) * 24 * 60 * 60 * 1000);
      } else {
        newExpiry = new Date();
        newExpiry.setFullYear(newExpiry.getFullYear() + 1);
      }

      if (isNaN(newExpiry.getTime())) {
        return {
          success: false,
          message: "Format tanggal masa berlaku tidak valid",
          data: null
        };
      }

      const endOfExpiryDay = new Date(newExpiry);
      endOfExpiryDay.setHours(23, 59, 59, 999);
      const nextCardStatus: MemberCardStatus =
        endOfExpiryDay.getTime() < Date.now() ? "expired" : "active";

      const [updated] = await db
        .update(members)
        .set({
          cardExpiresAt: newExpiry,
          cardStatus: nextCardStatus,
          cardRenewalStatus: null,
          cardRejectedAt: null,
          cardRejectedReason: null,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: `Masa aktif kartu berhasil diperbarui hingga ${newExpiry.toLocaleDateString("id-ID")}.`,
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error updating card expiry:", err);
      return {
        success: false,
        message: "Gagal memperbarui masa aktif kartu",
        data: null
      };
    }
  }


  async rejectCardRenewal(
    memberId: string,
    reason: string
  ): Promise<ServiceResponse<any>> {
    try {
      const member = await db.query.members.findFirst({
        where: and(
          or(eq(members.id, memberId), eq(members.userId, memberId)),
          isNull(members.deletedAt)
        )
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      const [updated] = await db
        .update(members)
        .set({
          cardRenewalStatus: "rejected",
          cardRejectedReason: reason,
          updatedAt: new Date()
        })
        .where(eq(members.id, member.id))
        .returning();

      return {
        success: true,
        message: "Pengajuan perpanjangan kartu member ditolak.",
        data: updated
      };
    } catch (err) {
      console.error("[MemberService] Error rejecting card renewal:", err);
      return {
        success: false,
        message: "Failed to reject card renewal",
        data: null
      };
    }
  }

  async getAllMembers(limit = 200): Promise<ServiceResponse<any[]>> {
    try {
      const allMembers = await db.query.members.findMany({
        where: isNull(members.deletedAt),
        with: {
          user: true
        },
        limit,
        orderBy: (members, { desc }) => [desc(members.createdAt)]
      });

      return {
        success: true,
        message: "All members retrieved successfully",
        data: allMembers
      };
    } catch (err) {
      console.error("[MemberService] Error getting all members:", err);
      return {
        success: false,
        message: "Failed to get all members",
        data: null
      };
    }
  }

  /**
   * Update member profile with validation
   */
  async updateProfile(
    userId: string,
    data: UpdateProfileData
  ): Promise<ServiceResponse<any>> {
    try {
      // Validate userId
      if (!userId) {
        return {
          success: false,
          message: "User ID is required",
          data: null
        };
      }

      // Check if member exists
      const member = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt))
      });

      if (!member) {
        return {
          success: false,
          message: "Member not found",
          data: null
        };
      }

      // Validate phone number format & OTP verification when setting/changing phone
      if (data.phone && data.phone.trim() !== "") {
        const phoneRegex = /^[\d\s\-+()]+$/;
        if (!phoneRegex.test(data.phone)) {
          return {
            success: false,
            message: "Invalid phone number format",
            data: null
          };
        }

        const currentNormalized = normalizeIndonesianPhone(member.phone || "");
        const nextNormalized = normalizeIndonesianPhone(data.phone.trim());
        if (!currentNormalized || currentNormalized !== nextNormalized) {
          const isVerified = await phoneOtpService.isPhoneVerified(userId, data.phone.trim());
          if (!isVerified) {
            return {
              success: false,
              message: "Nomor telepon wajib diverifikasi dengan kode OTP terlebih dahulu.",
              data: null
            };
          }
        }
      }

      // Prepare update data
      const updateDataMember = {
        nimNidn: data.nimNidn !== undefined ? data.nimNidn.trim() : member.nimNidn,
        faculty: data.faculty !== undefined ? data.faculty.trim() : member.faculty,
        originRegion: data.originRegion !== undefined ? data.originRegion.trim() : member.originRegion,
        institution: data.institution !== undefined ? data.institution.trim() : member.institution,
        phone: data.phone !== undefined ? data.phone.trim() : member.phone,
        updatedAt: new Date()
      };

      // Update user image or name if provided
      const userUpdateFields: Record<string, any> = {};
      if (data.image !== undefined) {
        userUpdateFields.image = data.image.trim() || null;
      }
      if (data.name !== undefined && data.name.trim() !== "") {
        userUpdateFields.name = data.name.trim();
      }
      if (Object.keys(userUpdateFields).length > 0) {
        userUpdateFields.updatedAt = new Date();
        await db
          .update(Users)
          .set(userUpdateFields)
          .where(eq(Users.id, userId));
      }

      // Update member
      const [updatedMember] = await db
        .update(members)
        .set(updateDataMember)
        .where(and(eq(members.userId, userId), isNull(members.deletedAt)))
        .returning();

      if (!updatedMember) {
        return {
          success: false,
          message: "Failed to update profile",
          data: null
        };
      }

      // Fetch the updated member with user populated
      const updatedMemberWithUser = await db.query.members.findFirst({
        where: and(eq(members.userId, userId), isNull(members.deletedAt)),
        with: {
          user: true
        }
      });

      let phoneVerified = false;
      try {
        phoneVerified = await phoneOtpService.isPhoneVerified(
          userId,
          updatedMemberWithUser?.phone
        );
      } catch {
        phoneVerified = false;
      }

      return {
        success: true,
        message: "Profile updated successfully",
        data: updatedMemberWithUser
          ? {
              ...updatedMemberWithUser,
              phoneVerified,
              isExternal: updatedMemberWithUser.memberType === "external"
            }
          : null
      };
    } catch (err) {
      console.error("[MemberService] Error updating profile:", err);
      return {
        success: false,
        message: "Failed to update profile",
        data: null
      };
    }
  }

  /**
   * Verify phone OTP and persist the verified phone number (plus optional name) to member profile
   */
  async verifyPhoneOtpAndSave(
    userId: string,
    payload: { phone: string; code: string; name?: string }
  ): Promise<ServiceResponse<any>> {
    try {
      if (!userId) {
        return { success: false, message: "User ID is required", data: null };
      }

      const memberResult = await this.getMemberByUserId(userId);
      if (!memberResult.success || !memberResult.data) {
        return { success: false, message: "Member not found", data: null };
      }

      const verifyRes = await phoneOtpService.verifyOtp(
        userId,
        payload.phone,
        payload.code
      );
      if (!verifyRes.success || !verifyRes.data) {
        return { success: false, message: verifyRes.message, data: null };
      }

      const updateRes = await this.updateProfile(userId, {
        phone: verifyRes.data.displayPhone,
        ...(payload.name && payload.name.trim() !== "" ? { name: payload.name.trim() } : {})
      });

      if (!updateRes.success) {
        return updateRes;
      }

      return {
        success: true,
        message: "Nomor telepon berhasil diverifikasi dan disimpan.",
        data: {
          ...updateRes.data,
          phoneVerified: true
        }
      };
    } catch (err) {
      console.error("[MemberService] Error verifying phone OTP:", err);
      return {
        success: false,
        message: "Gagal memverifikasi nomor telepon",
        data: null
      };
    }
  }
}
