import { type NextFunction, type Request, type Response } from "express";
import path from "path";
import crypto from "crypto";
import { MemberService } from "../service/member.service";
import { avatarStorageService } from "../../repository/service/storage.service";
import {
  approveCardSchema,
  rejectCardSchema,
  requestPhoneOtpSchema,
  updateCardExpirySchema,
  updateProfileSchema,
  verifyPhoneOtpSchema
} from "../validation/member.validation";
import { phoneOtpService } from "../service/phone-otp.service";
import {
  sendSuccess,
  sendError,
  sendValidationError
} from "../../../utils/api-utils";
import auditService from "../../audit/service/audit.service";

const memberService = new MemberService();

export class MemberController {
  /**
   * GET /me — Ambil profil user yang sedang login
   */
  async getMyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const result = await memberService.getMemberByUserId(req.user.id);

      if (!result.success) {
        return sendError(res, result.message ?? "Data tidak ditemukan", 404);
      }

      sendSuccess(res, "Profil berhasil diambil", result.data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /me — Update profil user yang sedang login
   */
  async updateMyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = updateProfileSchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const result = await memberService.updateProfile(
        req.user.id,
        validation.data
      );

      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal memperbarui profil",
          400
        );
      }

      sendSuccess(res, "Profil berhasil diperbarui", result.data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /members/me/avatar — Upload foto profil user ke S3
   */
  async uploadMyAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      if (!req.file) {
        return sendError(res, "Berkas gambar wajib diunggah", 400);
      }

      const originalExt = path.extname(req.file.originalname).toLowerCase();
      const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(originalExt)
        ? originalExt
        : ".png";

      const filename = `avatar-${req.user.id}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}${safeExt}`;
      const s3Key = await avatarStorageService.save(
        filename,
        req.file.buffer,
        req.file.mimetype || "image/png"
      );

      const avatarUrl = `/api/members/avatar/${filename}`;

      // Update user image automatically
      await memberService.updateProfile(req.user.id, {
        image: avatarUrl
      });

      return sendSuccess(
        res,
        "Foto profil berhasil diunggah",
        {
          url: avatarUrl,
          key: s3Key,
          filename
        },
        201
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /members/avatar/:filename — Stream foto profil
   */
  async getAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      const rawParam = req.params.filename as string;
      if (!rawParam || rawParam.includes("..") || rawParam.includes("/") || rawParam.includes("\\")) {
        return sendError(res, "Nama berkas avatar tidak valid", 400);
      }

      const ext = path.extname(rawParam).toLowerCase();
      const mimeMap: Record<string, string> = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp"
      };
      const contentType = mimeMap[ext] || "image/jpeg";

      let buffer: Buffer;
      try {
        buffer = await avatarStorageService.read(`library/avatars/${rawParam}`);
      } catch {
        try {
          buffer = await avatarStorageService.read(rawParam);
        } catch {
          return sendError(res, "Berkas avatar tidak ditemukan", 404);
        }
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=43200");
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  async requestMyMemberCard(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const result = await memberService.requestMemberCard(req.user.id);
      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal mengajukan kartu member",
          400
        );
      }

      await auditService.createLog({
        userId: req.user.id,
        action: "create",
        entity: "Users",
        entityId: String(result.data?.id || req.user.id),
        ipAddress: req.ip,
        detail: "request_member_card"
      });

      sendSuccess(res, "Pengajuan kartu member berhasil", result.data, 201);
    } catch (error) {
      next(error);
    }
  }

  async getMyMemberCard(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const result = await memberService.getMyCardByUserId(req.user.id);
      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Data kartu member tidak ditemukan",
          404
        );
      }

      sendSuccess(res, "Data kartu member berhasil diambil", result.data);
    } catch (error) {
      next(error);
    }
  }

  async getPendingCardRequests(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const limit = Number(req.query.limit || 100);
      const result = await memberService.getPendingCardMembers(limit);

      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal mengambil daftar pengajuan",
          400
        );
      }

      sendSuccess(
        res,
        "Daftar pengajuan kartu member berhasil diambil",
        result.data
      );
    } catch (error) {
      next(error);
    }
  }

  async approveMemberCard(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = approveCardSchema.safeParse(req.body ?? {});
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const memberId = String(req.params.id || "");
      if (!memberId) {
        return sendError(res, "Member ID tidak valid", 400);
      }

      const result = await memberService.approveMemberCard(
        memberId,
        validation.data.cardNumber,
        {
          cardExpiresAt: validation.data.cardExpiresAt,
          durationDays: validation.data.durationDays,
          requirePending: true,
        }
      );
      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal approve kartu member",
          400
        );
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "approve",
        entity: "Users",
        entityId: memberId,
        ipAddress: req.ip,
        detail: "approve_member_card"
      });

      sendSuccess(res, "Kartu member berhasil diaktifkan", result.data);
    } catch (error) {
      next(error);
    }
  }

  async issueMemberCard(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = approveCardSchema.safeParse(req.body ?? {});
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const userId = String(req.params.id || "");
      if (!userId) {
        return sendError(res, "User ID tidak valid", 400);
      }

      const memberResult = await memberService.getMemberByUserId(userId);
      if (!memberResult.success || !memberResult.data?.id) {
        return sendError(res, "Member belum tersinkronisasi", 404);
      }

      const result = await memberService.approveMemberCard(
        memberResult.data.id,
        validation.data.cardNumber,
        {
          cardExpiresAt: validation.data.cardExpiresAt,
          durationDays: validation.data.durationDays
        }
      );
      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal menerbitkan kartu member",
          400
        );
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "create",
        entity: "Users",
        entityId: memberResult.data.id,
        ipAddress: req.ip,
        detail: "issue_member_card"
      });

      sendSuccess(res, "Kartu member berhasil diterbitkan", result.data);
    } catch (error) {
      next(error);
    }
  }

  async rejectMemberCard(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = rejectCardSchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const memberId = String(req.params.id || "");
      if (!memberId) {
        return sendError(res, "Member ID tidak valid", 400);
      }

      const result = await memberService.rejectMemberCard(
        memberId,
        validation.data.reason
      );
      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal menolak pengajuan kartu member",
          400
        );
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "update",
        entity: "Users",
        entityId: memberId,
        ipAddress: req.ip,
        detail: `reject_member_card; reason=${validation.data.reason}`
      });

      sendSuccess(res, "Pengajuan kartu member berhasil ditolak", result.data);
    } catch (error) {
      next(error);
    }
  }

  async getAllMembers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Number(req.query.limit || 200);
      const result = await memberService.getAllMembers(limit);

      if (!result.success) {
        return sendError(
          res,
          result.message ?? "Gagal mengambil daftar anggota",
          400
        );
      }

      sendSuccess(res, "Daftar anggota berhasil diambil", result.data);
    } catch (error) {
      next(error);
    }
  }

  async requestCardRenewal(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return sendError(res, "User tidak terautentikasi", 401);
      }

      const result = await memberService.requestCardRenewal(userId);
      if (!result.success) {
        return sendError(res, result.message ?? "Gagal mengajukan perpanjangan", 400);
      }

      await auditService.createLog({
        userId,
        action: "update",
        entity: "Users",
        entityId: result.data?.id,
        ipAddress: req.ip,
        detail: "request_card_renewal"
      });

      sendSuccess(res, "Pengajuan perpanjangan kartu berhasil", result.data);
    } catch (error) {
      next(error);
    }
  }

  async getPendingCardRenewals(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Number(req.query.limit || 100);
      const result = await memberService.getPendingCardRenewals(limit);

      if (!result.success) {
        return sendError(res, result.message ?? "Gagal memuat perpanjangan kartu", 400);
      }

      sendSuccess(res, "Daftar perpanjangan kartu berhasil diambil", result.data);
    } catch (error) {
      next(error);
    }
  }

  async approveCardRenewal(req: Request, res: Response, next: NextFunction) {
    try {
      const memberId = String(req.params.id || "");
      if (!memberId) {
        return sendError(res, "Member ID tidak valid", 400);
      }

      const durationDays = req.body?.durationDays ? Number(req.body.durationDays) : 365;
      const cardExpiresAt = req.body?.cardExpiresAt;
      const result = await memberService.approveCardRenewal(memberId, durationDays, { cardExpiresAt });

      if (!result.success) {
        return sendError(res, result.message ?? "Gagal menyetujui perpanjangan", 400);
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "update",
        entity: "Users",
        entityId: memberId,
        ipAddress: req.ip,
        detail: `approve_card_renewal; durationDays=${durationDays}; cardExpiresAt=${cardExpiresAt || ""}`
      });

      sendSuccess(res, "Perpanjangan kartu member berhasil disetujui", result.data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /members/:id/card/expiry — Ubah masa berlaku kartu anggota (Admin/Staff)
   */
  async updateCardExpiry(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = updateCardExpirySchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const memberId = String(req.params.id || "");
      if (!memberId) {
        return sendError(res, "Member ID tidak valid", 400);
      }

      const result = await memberService.updateCardExpiry(memberId, validation.data);
      if (!result.success) {
        return sendError(res, result.message ?? "Gagal mengubah masa aktif kartu", 400);
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "update",
        entity: "Users",
        entityId: memberId,
        ipAddress: req.ip,
        detail: `update_card_expiry; ${JSON.stringify(validation.data)}`
      });

      sendSuccess(res, result.message, result.data);
    } catch (error) {
      next(error);
    }
  }


  async rejectCardRenewal(req: Request, res: Response, next: NextFunction) {
    try {
      const validation = rejectCardSchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const memberId = String(req.params.id || "");
      if (!memberId) {
        return sendError(res, "Member ID tidak valid", 400);
      }

      const result = await memberService.rejectCardRenewal(
        memberId,
        validation.data.reason
      );

      if (!result.success) {
        return sendError(res, result.message ?? "Gagal menolak perpanjangan kartu", 400);
      }

      await auditService.createLog({
        userId: req.user?.id,
        action: "update",
        entity: "Users",
        entityId: memberId,
        ipAddress: req.ip,
        detail: `reject_card_renewal; reason=${validation.data.reason}`
      });

      sendSuccess(res, "Pengajuan perpanjangan kartu member berhasil ditolak", result.data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /members/me/phone/request-otp — Kirim kode OTP WhatsApp untuk verifikasi nomor telepon
   */
  async requestPhoneOtp(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const validation = requestPhoneOtpSchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      // Ensure member record exists before sending OTP
      const memberRes = await memberService.getMemberByUserId(req.user.id);
      if (!memberRes.success) {
        return sendError(res, memberRes.message ?? "Data member tidak ditemukan", 404);
      }

      const result = await phoneOtpService.requestOtp(req.user.id, validation.data.phone);
      if (!result.success) {
        return sendError(res, result.message, 400);
      }

      sendSuccess(res, result.message, result.data);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /members/me/phone/verify-otp — Verifikasi kode OTP dan simpan nomor telepon terverifikasi
   */
  async verifyPhoneOtp(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) {
        return sendError(res, "Tidak terautentikasi", 401);
      }

      const validation = verifyPhoneOtpSchema.safeParse(req.body);
      if (!validation.success) {
        return sendValidationError(res, validation.error.flatten());
      }

      const result = await memberService.verifyPhoneOtpAndSave(req.user.id, validation.data);
      if (!result.success) {
        return sendError(res, result.message, 400);
      }

      await auditService.createLog({
        userId: req.user.id,
        action: "update",
        entity: "Users",
        entityId: req.user.id,
        ipAddress: req.ip,
        detail: "verify_phone_otp"
      });

      sendSuccess(res, result.message, result.data);
    } catch (error) {
      next(error);
    }
  }
}
