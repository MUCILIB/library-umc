import { db } from "../../../db";
import { eq, and, sql, isNull, or, ilike, inArray, lte, ne } from "drizzle-orm";
import {
  items,
  loans,
  members,
  fines,
  reservations,
  bibliographies,
  Users,
  returnRequests,
  transactions
} from "../../../db/schema";
import crypto from "crypto";
import qrcode from "qrcode";
import { NotificationService } from "../../notification/service/notification.service";
import reservationService from "../../reservation/service/reservation.service";
import { ROLES } from "../../../utils/auth-types";
import { syncCollectionAvailableStock } from "../../shared/utils/stock-sync";
import PDFDocument from "pdfkit";
import { Response } from "express";
import {
  sanitizePlainTextNote,
  validateLoanDatesWindow,
} from "../validation/loan.validation";
import { evidenceStorageService } from "../../repository/service/storage.service";
import { buildEvidenceSignatureFilename } from "../../../utils/filename";
import {
  formatBannedUserMessage,
  isUserBanned,
} from "../../../utils/user-ban-policy";

const notificationService = new NotificationService();

export class LoanService {
  private isPgUniqueViolation(err: unknown): boolean {
    const e = err as { code?: string; cause?: { code?: string } } | null;
    return e?.code === "23505" || e?.cause?.code === "23505";
  }

  private async expireStalePendingLoans(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    itemIds: string[]
  ): Promise<void> {
    if (itemIds.length === 0) return;
    await tx
      .update(loans)
      .set({
        status: "rejected",
        verificationToken: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          inArray(loans.itemId, itemIds),
          eq(loans.status, "pending"),
          isNull(loans.deletedAt),
          lte(loans.verificationExpiresAt, new Date())
        )
      );
  }

  private async findActiveLoanForItem(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    itemId: string,
    excludeLoanId?: string
  ) {
    await this.expireStalePendingLoans(tx, [itemId]);
    const conditions = [
      eq(loans.itemId, itemId),
      inArray(loans.status, ["pending", "approved", "extended"]),
      isNull(loans.deletedAt),
    ];
    if (excludeLoanId) {
      conditions.push(ne(loans.id, excludeLoanId));
    }
    const activeRows = await tx
      .select({ id: loans.id, status: loans.status, memberId: loans.memberId })
      .from(loans)
      .where(and(...conditions));
    return activeRows[0] ?? null;
  }

  private async assertBorrowerNotBanned(txOrDb: any, memberId: string) {
    if (!memberId || typeof txOrDb?.query?.members?.findFirst !== "function") {
      return;
    }
    const memberRecord = await txOrDb.query.members.findFirst({
      where: and(eq(members.id, memberId), isNull(members.deletedAt)),
      with: { user: true },
    });
    if (isUserBanned(memberRecord?.user)) {
      throw new Error(formatBannedUserMessage(memberRecord?.user?.banReason));
    }
  }

  /**
   * 1. Mahasiswa Request Pinjam Buku
   */
  async requestLoan(
    memberId: string,
    bibliographyId: string,
    reqLoanDate?: string,
    reqDueDate?: string,
    notes?: string,
    requestedItemId?: string
  ) {
    await this.assertBorrowerNotBanned(db, memberId);

    // Validasi batas waktu & tanggal mutlak terhadap jam server WIB sebelum transaksi
    const dateCheck = validateLoanDatesWindow({
      loanDate: reqLoanDate,
      dueDate: reqDueDate,
      defaultDurationDays: 7,
      isDirectLoan: false,
    });
    if (!dateCheck.ok) {
      throw new Error(dateCheck.message);
    }
    const sanitizedNotes = sanitizePlainTextNote(notes);

    // Best Practice: Cek apakah member sudah meminjam terlalu banyak (Limit: 3 buku aktif)
    const activeLoansCount = await db
      .select({ count: sql<number>`count(*)` })
      .from(loans)
      .where(
        and(
          eq(loans.memberId, memberId),
          sql`${loans.status} IN ('approved', 'pending', 'extended')`,
          isNull(loans.deletedAt)
        )
      );

    if (Number(activeLoansCount[0].count) >= 3) {
      throw new Error(
        "Anda sudah mencapai batas maksimal peminjaman (3 buku). Silakan kembalikan buku terlebih dahulu."
      );
    }

    const token = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + 20 * 60 * 1000); // 20 menit

    const loan = await db.transaction(async (tx) => {
      await this.assertBorrowerNotBanned(tx, memberId);

      // Resolusi item spesifik (jika dipilih) atau apakah bibliographyId adalah ID item langsung
      let targetBibId = bibliographyId;
      const itemLookupId = requestedItemId || bibliographyId;

      const lockedDirectRows = await tx
        .select()
        .from(items)
        .where(and(eq(items.id, itemLookupId), isNull(items.deletedAt)))
        .for("update");
      const directItem = lockedDirectRows[0] ?? null;

      if (requestedItemId && !directItem) {
        throw new Error("Eksemplar buku yang dipilih tidak ditemukan.");
      }

      if (directItem) {
        if (
          requestedItemId &&
          bibliographyId !== requestedItemId &&
          directItem.bibliographyId !== bibliographyId
        ) {
          throw new Error(
            "Eksemplar buku yang dipilih tidak sesuai dengan judul buku."
          );
        }
        if (directItem.status !== "available") {
          if (directItem.status === "maintenance") {
            throw new Error(
              `Eksemplar [${directItem.itemCode}] sedang diperbaiki (maintenance) dan tidak dapat dipinjam.`
            );
          }
          throw new Error(
            `Eksemplar [${directItem.itemCode}] sedang berstatus '${directItem.status}' dan tidak tersedia untuk dipinjam.`
          );
        }
        const existingLoanForItem = await this.findActiveLoanForItem(tx, directItem.id);
        if (existingLoanForItem) {
          throw new Error(
            `Eksemplar [${directItem.itemCode}] sedang dalam proses peminjaman lain dan belum tersedia.`
          );
        }
        targetBibId = directItem.bibliographyId || bibliographyId;
      }

      // Validasi antrian reservasi untuk koleksi ini (FIFO)
      const [waitingResCount] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(reservations)
        .where(
          and(
            eq(reservations.bibliographyId, targetBibId),
            eq(reservations.status, "waiting"),
            isNull(reservations.deletedAt)
          )
        );

      // Kunci baris item tersedia untuk bibliografi ini dan kecualikan yang sudah memiliki pinjaman pending/aktif
      const candidateItems = directItem
        ? [directItem]
        : await tx
            .select()
            .from(items)
            .where(
              and(
                eq(items.bibliographyId, targetBibId),
                eq(items.status, "available"),
                isNull(items.deletedAt)
              )
            )
            .for("update");

      let freeItems = candidateItems;
      if (!directItem && candidateItems.length > 0) {
        const candidateIds = candidateItems.map((c: any) => c.id);
        await this.expireStalePendingLoans(tx, candidateIds);
        const busyLoans = await tx
          .select({ itemId: loans.itemId })
          .from(loans)
          .where(
            and(
              inArray(loans.itemId, candidateIds),
              inArray(loans.status, ["pending", "approved", "extended"]),
              isNull(loans.deletedAt)
            )
          );
        const busyIds = new Set(busyLoans.map((l: any) => l.itemId));
        freeItems = candidateItems.filter((c: any) => !busyIds.has(c.id));
      }

      if (freeItems.length <= 0) {
        if (candidateItems.length > 0) {
          throw new Error(
            "Semua eksemplar buku ini sedang dalam proses peminjaman oleh peminjam lain."
          );
        }
        const maintenanceItem = await tx.query.items.findFirst({
          where: and(
            eq(items.bibliographyId, targetBibId),
            eq(items.status, "maintenance"),
            isNull(items.deletedAt)
          ),
        });
        if (maintenanceItem && Number(waitingResCount.count) === 0) {
          throw new Error(
            "Buku ini sedang dalam perbaikan (maintenance) dan tidak dapat dipinjam."
          );
        }
        if (Number(waitingResCount.count) > 0) {
          throw new Error(
            "Buku ini sedang dipesan (reserved) oleh orang lain di antrian. Silakan masuk antrian reservasi."
          );
        }
        throw new Error("Buku ini sedang tidak tersedia untuk dipinjam");
      }

      if (freeItems.length <= Number(waitingResCount.count)) {
        throw new Error(
          "Buku ini sedang dipesan (reserved) oleh orang lain di antrian. Silakan masuk antrian reservasi."
        );
      }

      const item = freeItems[0];

      // Validasi Klasifikasi Koleksi (Buku Referensi R hanya bisa dibaca di tempat)
      const targetBib = await tx.query.bibliographies.findFirst({
        where: eq(bibliographies.id, targetBibId),
        with: { collectionType: true }
      });

      const itemWithCt = await tx.query.items.findFirst({
        where: eq(items.id, item.id),
        with: { collectionType: true }
      });

      const isReference =
        (itemWithCt?.collectionType && (itemWithCt.collectionType.canBeBorrowed === false || itemWithCt.collectionType.code === "R")) ||
        (targetBib?.collectionType && (targetBib.collectionType.canBeBorrowed === false || targetBib.collectionType.code === "R"));

      if (isReference) {
        throw new Error(
          "Buku ini termasuk koleksi Referensi (R) dan HANYA DAPAT DIBACA DI TEMPAT perpustakaan (tidak dapat dipinjam keluar)."
        );
      }

      try {
        const [inserted] = await tx
          .insert(loans)
          .values({
            memberId,
            itemId: item.id,
            status: "pending",
            loanDate: dateCheck.loanDate,
            dueDate: dateCheck.dueDate,
            notes: sanitizedNotes,
            verificationToken: token,
            verificationExpiresAt: expiresAt
          })
          .returning();
        return inserted;
      } catch (err) {
        if (this.isPgUniqueViolation(err)) {
          throw new Error(
            "Eksemplar buku ini sedang dalam proses peminjaman atau dipinjam oleh pemustaka lain."
          );
        }
        throw err;
      }
    });

    const qrCodeUrl = await qrcode.toDataURL(token, {
      width: 300,
      errorCorrectionLevel: "H"
    });

    return { ...loan, qrCodeUrl };
  }

  /**
   * 1b. Peminjaman Langsung di Tempat oleh Petugas (Direct Staff Loan)
   * Skenario: Mahasiswa sudah memiliki kartu anggota tetapi tidak membawa HP
   */
  async createDirectLoan(
    staffUserId: string,
    payload: {
      memberIdentifier: string;
      itemIdentifier: string;
      loanDate?: string;
      dueDate?: string;
      durationDays?: number;
      notes?: string;
    }
  ) {
    const cleanMemberId = payload.memberIdentifier.trim();
    const isMemberUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanMemberId);

    const memberConditions = [isNull(members.deletedAt)];
    if (isMemberUUID) {
      memberConditions.push(
        or(
          eq(members.id, cleanMemberId),
          ilike(members.cardNumber, cleanMemberId),
          ilike(members.nimNidn, cleanMemberId)
        )!
      );
    } else {
      memberConditions.push(
        or(
          ilike(members.cardNumber, cleanMemberId),
          ilike(members.nimNidn, cleanMemberId)
        )!
      );
    }

    let member = await db.query.members.findFirst({
      where: and(...memberConditions),
      with: { user: true }
    });

    if (!member) {
      const matchedUser = await db.query.Users.findFirst({
        where: and(
          isNull(Users.deletedAt),
          or(ilike(Users.email, cleanMemberId), ilike(Users.name, cleanMemberId))
        ),
        with: { member: true }
      });
      if (matchedUser?.member) {
        member = { ...matchedUser.member, user: matchedUser };
      }
    }

    if (!member) {
      throw new Error(
        `Data pemustaka tidak ditemukan berdasarkan identifikasi '${cleanMemberId}'. Pastikan Nomor Kartu Anggota atau NIM/NIDN sudah benar.`
      );
    }

    if (isUserBanned(member.user)) {
      throw new Error(formatBannedUserMessage(member.user?.banReason));
    }

    if (member.cardStatus !== "active" || !member.cardNumber) {
      throw new Error(
        `Kartu anggota ${member.user?.name || "pemustaka"} belum aktif atau belum diterbitkan (Status: ${member.cardStatus}). Peminjaman mandiri di tempat memerlukan kartu aktif.`
      );
    }

    if (member.cardExpiresAt && new Date(member.cardExpiresAt) < new Date()) {
      throw new Error(
        `Masa berlaku kartu anggota ${member.user?.name || "pemustaka"} telah kedaluwarsa pada ${new Date(member.cardExpiresAt).toLocaleDateString("id-ID")}. Harap perpanjang masa aktif kartu terlebih dahulu.`
      );
    }

    // Periksa denda tertunggak
    const unpaidFines = await db
      .select({ amount: fines.amount })
      .from(fines)
      .innerJoin(loans, eq(fines.loanId, loans.id))
      .where(
        and(
          eq(loans.memberId, member.id),
          eq(fines.status, "unpaid"),
          isNull(fines.deletedAt)
        )
      );
    if (unpaidFines.length > 0) {
      const totalFine = unpaidFines.reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
      throw new Error(
        `Pemustaka memiliki ${unpaidFines.length} denda tertunggak sebesar Rp ${totalFine.toLocaleString("id-ID")}. Harap selesaikan denda terlebih dahulu.`
      );
    }

    // Periksa batas peminjaman aktif
    const activeLoans = await db.query.loans.findMany({
      where: and(
        eq(loans.memberId, member.id),
        inArray(loans.status, ["approved", "extended"]),
        isNull(loans.deletedAt)
      )
    });
    if (activeLoans.length >= 3) {
      throw new Error(
        `Pemustaka telah mencapai kuota maksimal peminjaman aktif (${activeLoans.length}/3 buku).`
      );
    }

    // Periksa keterlambatan pengembalian
    const todayStr = new Date().toISOString().split("T")[0];
    const hasOverdue = activeLoans.some((l) => l.dueDate < todayStr);
    if (hasOverdue) {
      throw new Error(
        "Pemustaka memiliki buku yang terlambat dikembalikan. Harap kembalikan buku tersebut terlebih dahulu."
      );
    }

    // Identifikasi Item / Eksemplar
    const cleanItemId = payload.itemIdentifier.trim();
    const isItemUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanItemId);

    const itemConditions = [isNull(items.deletedAt)];
    if (isItemUUID) {
      itemConditions.push(
        or(
          eq(items.id, cleanItemId),
          ilike(items.itemCode, cleanItemId),
          ilike(items.inventoryCode, cleanItemId),
          ilike(items.qrToken, cleanItemId)
        )!
      );
    } else {
      itemConditions.push(
        or(
          ilike(items.itemCode, cleanItemId),
          ilike(items.inventoryCode, cleanItemId),
          ilike(items.qrToken, cleanItemId)
        )!
      );
    }

    let item = await db.query.items.findFirst({
      where: and(...itemConditions),
      with: {
        collectionType: true,
        bibliography: {
          with: {
            bibliographyAuthors: { with: { author: true } },
            collectionType: true
          }
        }
      }
    });

    // Jika identifier berupa UUID bibliografi, cari eksemplar pertama yang tersedia
    if (!item && isItemUUID) {
      item = await db.query.items.findFirst({
        where: and(
          eq(items.bibliographyId, cleanItemId),
          eq(items.status, "available"),
          isNull(items.deletedAt)
        ),
        with: {
          collectionType: true,
          bibliography: {
            with: {
              bibliographyAuthors: { with: { author: true } },
              collectionType: true
            }
          }
        }
      });
    }

    if (!item) {
      throw new Error(
        `Buku / Eksemplar tidak ditemukan berdasarkan identifikasi '${cleanItemId}'. Pastikan Barcode, Kode Item, atau No. Inventaris sudah tepat.`
      );
    }

    // Validasi Klasifikasi Koleksi (Buku Referensi R hanya bisa dibaca di tempat)
    const isReference =
      ((item as any).collectionType && (!(item as any).collectionType.canBeBorrowed || (item as any).collectionType.code === "R")) ||
      ((item as any).bibliography?.collectionType && (!(item as any).bibliography.collectionType.canBeBorrowed || (item as any).bibliography.collectionType.code === "R"));

    if (isReference) {
      throw new Error(
        `Eksemplar [${item.itemCode}] termasuk koleksi Referensi (R) dan HANYA DAPAT DIBACA DI TEMPAT perpustakaan (tidak dapat dipinjam keluar).`
      );
    }

    if (item.status !== "available") {
      if (item.status === "maintenance") {
        throw new Error(
          `Eksemplar [${item.itemCode}] sedang berstatus 'Sedang Diperbaiki' (maintenance) dan tidak tersedia untuk dipinjam.`
        );
      }
      throw new Error(
        `Eksemplar [${item.itemCode}] sedang berstatus '${item.status}' dan tidak tersedia untuk dipinjam.`
      );
    }

    // Hitung tanggal peminjaman dan jatuh tempo (maksimal 7 hari standar)
    const durationDays = payload.durationDays && payload.durationDays > 0 ? Math.min(payload.durationDays, 7) : 7;
    const directDateCheck = validateLoanDatesWindow({
      loanDate: payload.loanDate,
      dueDate: payload.dueDate,
      defaultDurationDays: durationDays,
      isDirectLoan: true,
    });
    if (!directDateCheck.ok) {
      throw new Error(directDateCheck.message);
    }

    const sanitizedDirectNotes = sanitizePlainTextNote(payload.notes);

    // Eksekusi transaksi langsung status approved dengan kunci baris item FOR UPDATE
    const createdLoan = await db.transaction(async (tx) => {
      const [lockedItem] = await tx
        .select()
        .from(items)
        .where(and(eq(items.id, item.id), isNull(items.deletedAt)))
        .for("update");

      if (!lockedItem) {
        throw new Error(`Eksemplar [${item.itemCode}] tidak ditemukan.`);
      }

      if (lockedItem.status !== "available") {
        if (lockedItem.status === "maintenance") {
          throw new Error(
            `Eksemplar [${lockedItem.itemCode}] sedang berstatus 'Sedang Diperbaiki' (maintenance) dan tidak tersedia untuk dipinjam.`
          );
        }
        throw new Error(
          `Eksemplar [${lockedItem.itemCode}] sedang berstatus '${lockedItem.status}' dan tidak tersedia untuk dipinjam.`
        );
      }

      const activeLoan = await this.findActiveLoanForItem(tx, lockedItem.id);
      if (activeLoan) {
        throw new Error(
          `Eksemplar [${lockedItem.itemCode}] sedang dalam proses peminjaman oleh pemustaka lain dan belum tersedia.`
        );
      }

      let newLoan;
      try {
        const [inserted] = await tx
          .insert(loans)
          .values({
            memberId: member.id,
            itemId: lockedItem.id,
            status: "approved",
            approvedBy: staffUserId,
            loanDate: directDateCheck.loanDate,
            dueDate: directDateCheck.dueDate,
            notes: sanitizedDirectNotes || "Peminjaman langsung di tempat oleh petugas perpustakaan",
            verificationToken: null,
            verificationExpiresAt: null
          })
          .returning();
        newLoan = inserted;
      } catch (err) {
        if (this.isPgUniqueViolation(err)) {
          throw new Error(
            `Eksemplar [${lockedItem.itemCode}] sedang dipinjam atau dalam proses verifikasi pemustaka lain.`
          );
        }
        throw err;
      }

      await tx
        .update(items)
        .set({ status: "loaned", updatedAt: new Date() })
        .where(eq(items.id, lockedItem.id));

      await syncCollectionAvailableStock(tx, lockedItem.bibliographyId);

      return newLoan;
    });

    const fullLoan = await db.query.loans.findFirst({
      where: eq(loans.id, createdLoan.id),
      with: {
        member: {
          with: { user: true }
        },
        item: {
          with: {
            bibliography: {
              with: {
                bibliographyAuthors: { with: { author: true } }
              }
            }
          }
        }
      }
    });

    // Kirim notifikasi email ke pemustaka secara asynchronous (jika email tersedia)
    if (fullLoan?.member?.user?.email) {
      try {
        await notificationService.sendLoansNotification(
          fullLoan.member.user.email,
          fullLoan.member.user.name,
          fullLoan.item?.bibliography?.title ?? "Buku",
          fullLoan.dueDate
        );
      } catch (err) {
        console.warn("[LoanService] Gagal mengirim notifikasi email peminjaman langsung:", err);
      }
    }

    return fullLoan;
  }


  /**
   * 2. Admin Scan / Check Token
   */
  async verifyToken(token: string) {
    const loan = await db.query.loans.findFirst({
      where: and(
        eq(loans.verificationToken, token),
        eq(loans.status, "pending"),
        isNull(loans.deletedAt)
      ),
      with: {
        member: { with: { user: true } },
        item: {
          with: {
            bibliography: {
              with: {
                bibliographyAuthors: {
                  with: { author: true }
                }
              }
            }
          }
        }
      }
    });

    if (!loan) {
      throw new Error("Token invalid atau peminjaman sudah di proses");
    }

    if (isUserBanned(loan.member?.user)) {
      throw new Error(formatBannedUserMessage(loan.member?.user?.banReason));
    }

    if (new Date() > (loan.verificationExpiresAt ?? new Date(0))) {
      throw new Error("Token telah kadaluarsa. Silakan request ulang.");
    }

    return loan;
  }

  /**
   * 3. Admin approve peminjaman (Email Otomatis)
   */
  async approveLoan(loanId: string, adminId: string) {
    const result = await db.transaction(async (tx) => {
      // Ambil data peminjaman untuk kirim email
      const loanData = await tx.query.loans.findFirst({
        where: and(eq(loans.id, loanId), isNull(loans.deletedAt)),
        with: {
          member: { with: { user: true } },
          item: {
            with: {
              bibliography: {
                with: {
                  bibliographyAuthors: {
                    with: { author: true }
                  }
                }
              }
            }
          }
        }
      });

      if (!loanData) {
        throw new Error("Data peminjaman tidak ditemukan");
      }

      if (isUserBanned(loanData.member?.user)) {
        throw new Error(formatBannedUserMessage(loanData.member?.user?.banReason));
      }

      // Kunci baris item secara atomik agar tidak terjadi race condition saat approval
      const lockedItems = await tx
        .select()
        .from(items)
        .where(and(eq(items.id, loanData.itemId), isNull(items.deletedAt)))
        .for("update");
      const lockedItem = lockedItems[0];

      const effectiveItemStatus = lockedItem?.status ?? loanData.item?.status;
      const effectiveItemCode = lockedItem?.itemCode ?? loanData.item?.itemCode;

      if (effectiveItemStatus && effectiveItemStatus !== "available") {
        if (effectiveItemStatus === "maintenance") {
          throw new Error(
            `Eksemplar [${effectiveItemCode}] berstatus Sedang Diperbaiki (maintenance) sehingga tidak dapat dipinjamkan.`
          );
        }
        throw new Error(
          `Eksemplar [${effectiveItemCode}] sedang berstatus '${effectiveItemStatus}' dan tidak tersedia untuk dipinjam.`
        );
      }

      const conflictingLoan = await this.findActiveLoanForItem(tx, loanData.itemId, loanId);
      if (conflictingLoan) {
        throw new Error(
          `Eksemplar [${effectiveItemCode}] sedang dalam proses peminjaman lain dan tidak dapat disetujui.`
        );
      }

      // Update Loan Status
      const [updatedLoan] = await tx
        .update(loans)
        .set({
          status: "approved",
          approvedBy: adminId,
          verificationToken: null // Hapus token setelah digunakan
        })
        .where(and(eq(loans.id, loanId), isNull(loans.deletedAt)))
        .returning();

      // Update Item Status menjadi 'loaned'
      await tx
        .update(items)
        .set({ status: "loaned", updatedAt: new Date() })
        .where(eq(items.id, updatedLoan.itemId));

      await syncCollectionAvailableStock(tx, loanData.item.bibliographyId);

      return loanData;
    });

    // Kirim Email Notifikasi dan tangkap errornya jika gagal (untuk debugging)
    if (result.member.user.email) {
      try {
        await notificationService.sendLoansNotification(
          result.member.user.email,
          result.member.user.name,
          result.item.bibliography.title ?? "Buku",
          result.dueDate
        );
      } catch (error: any) {
        return {
          message: `Peminjaman berhasil, NAMUN EMAIL GAGAL DIKIRIM: ${error.message}`
        };
      }
    }

    return {
      message: "Peminjaman berhasil disetujui, email notifikasi telah dikirim."
    };
  }

  /**
   * 4. Admin reject peminjaman
   */
  async rejectLoan(loanId: string, adminId: string) {
    await db.transaction(async (tx) => {
      const loanData = await tx.query.loans.findFirst({
        where: and(eq(loans.id, loanId), isNull(loans.deletedAt)),
        with: {
          item: true
        }
      });

      if (!loanData) {
        throw new Error("Peminjaman tidak ditemukan");
      }

      const [updatedLoan] = await tx
        .update(loans)
        .set({
          status: "rejected",
          approvedBy: adminId,
          verificationToken: null
        })
        .where(and(eq(loans.id, loanId), isNull(loans.deletedAt)))
        .returning();

      if (!updatedLoan) {
        throw new Error("Peminjaman tidak ditemukan");
      }

      await tx
        .update(items)
        .set({ status: "available", updatedAt: new Date() })
        .where(eq(items.id, updatedLoan.itemId));

      await syncCollectionAvailableStock(tx, loanData.item.bibliographyId);
    });

    return {
      message: "Peminjaman berhasil ditolak"
    };
  }

  /**
   * Member membatalkan pemesanan/peminjaman (hanya jika status pending)
   */
  async cancelLoan(loanId: string, memberId: string, userRole?: string) {
    return await db.transaction(async (tx) => {
      const loanData = await tx.query.loans.findFirst({
        where: and(eq(loans.id, loanId), isNull(loans.deletedAt)),
        with: {
          member: { with: { user: true } },
          item: { with: { bibliography: true } }
        }
      });

      if (!loanData) {
        throw new Error("Peminjaman tidak ditemukan");
      }

      const isOwner = loanData.memberId === memberId;
      const isAdmin = userRole === "super_admin" || userRole === "staff";
      if (!isOwner && !isAdmin) {
        throw new Error("Akses ditolak: Anda tidak memiliki hak untuk membatalkan peminjaman ini");
      }

      if (loanData.status !== "pending") {
        throw new Error("Hanya pemesanan dengan status pending yang dapat dibatalkan");
      }

      const [updatedLoan] = await tx
        .update(loans)
        .set({
          status: "rejected",
          verificationToken: null,
          updatedAt: new Date()
        })
        .where(and(eq(loans.id, loanId), isNull(loans.deletedAt)))
        .returning();

      await tx
        .update(items)
        .set({ status: "available", updatedAt: new Date() })
        .where(eq(items.id, loanData.itemId));

      if (loanData.item?.bibliographyId) {
        await syncCollectionAvailableStock(tx, loanData.item.bibliographyId);
      }

      // Auto-fulfill reservasi berikutnya jika ada
      if (loanData.item?.bibliographyId) {
        void reservationService.fulfillNextReservation(loanData.item.bibliographyId);
      }

      // Kirim notifikasi email pembatalan jika user memiliki email
      const userEmail = loanData.member?.user?.email;
      const userName = loanData.member?.user?.name || "Anggota Perpustakaan";
      const bookTitle = loanData.item?.bibliography?.title || "Buku Perpustakaan";
      if (userEmail) {
        try {
          await notificationService.sendBookingCanceledNotification(
            userEmail,
            userName,
            bookTitle,
            "Pemesanan dibatalkan oleh pengguna."
          );
        } catch (mailError) {
          console.error("[LoanService] Gagal kirim email cancel booking:", mailError);
        }
      }

      return updatedLoan;
    });
  }

  /**
   * Return Loan (Pengembalian Buku secara langsung oleh Admin/Staff)
   */
  async returnLoan(
    loanId: string,
    adminId: string,
    payload?: string | { condition?: string; staffName?: string; signature?: string; notes?: string }
  ) {
    const options: {
      condition?: string;
      staffName?: string;
      signature?: string;
      notes?: string;
    } = typeof payload === "string" ? { condition: payload } : (payload || {});
    const condition = options.condition || "good";
    const staffName = options.staffName || "Petugas Perpustakaan";
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const receiptNo = `BA-RET-${dateStr}-${randomSuffix}`;
    const signature = await this.persistReturnSignatureEvidence(options.signature, receiptNo);

    const txResult = await db.transaction(async (tx) => {
      // Find the loan
      const loan = await tx.query.loans.findFirst({
        where: and(eq(loans.id, loanId), isNull(loans.deletedAt))
      });
      if (!loan || !["approved", "extended"].includes(loan.status)) {
        throw new Error("Buku tidak dalam status dipinjam atau data tidak ditemukan");
      }

      const returnDateStr = new Date().toISOString().split("T")[0];

      // Update loan status to returned with verification metadata
      await tx.update(loans).set({
        status: "returned",
        extensionStatus: "none",
        returnDate: returnDateStr,
        returnCondition: condition,
        returnStaffName: staffName,
        returnStaffSignature: signature,
        returnReceiptNo: receiptNo,
        notes: sanitizePlainTextNote(options.notes) ?? loan.notes,
        updatedAt: new Date()
      }).where(eq(loans.id, loan.id));

      // Update item status based on condition
      const itemStatus = condition === "damaged" ? "damaged" : condition === "lost" ? "lost" : "available";
      await tx.update(items).set({ status: itemStatus as any, updatedAt: new Date() }).where(eq(items.id, loan.itemId));

      // Auto-approve any pending return requests for this loan to avoid desync
      await tx.update(returnRequests).set({
        status: "approved",
        processedAt: new Date(),
        processedBy: adminId
      }).where(and(eq(returnRequests.loanId, loan.id), eq(returnRequests.status, "pending")));

      // Sync collection stock if needed
      const loanItem = await tx.query.items.findFirst({ where: and(eq(items.id, loan.itemId), isNull(items.deletedAt)) });
      if (loanItem?.bibliographyId) {
        await syncCollectionAvailableStock(tx, loanItem.bibliographyId);
      }

      const fulfilledBibliographyId =
        itemStatus === "available" && loanItem?.bibliographyId
          ? loanItem.bibliographyId
          : null;

      // Calculate late fine or settle existing fine upon return
      const returnDateObj = new Date();
      const dueDateObj = new Date(loan.dueDate);
      returnDateObj.setHours(0, 0, 0, 0);
      dueDateObj.setHours(0, 0, 0, 0);
      const isLate = returnDateObj > dueDateObj;

      const existingUnpaidFine = tx.query.fines
        ? await tx.query.fines.findFirst({
            where: and(
              eq(fines.loanId, loan.id),
              eq(fines.status, "unpaid"),
              isNull(fines.deletedAt)
            )
          })
        : null;

      if (isLate || existingUnpaidFine) {
        let fineAmount = 0;
        let diffDays = 0;

        if (isLate) {
          const diffTime = Math.abs(returnDateObj.getTime() - dueDateObj.getTime());
          diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          const finePerDay = 500;
          fineAmount = diffDays * finePerDay;
        } else if (existingUnpaidFine) {
          fineAmount = Number(existingUnpaidFine.amount) || 0;
        }

        let fineId: string;

        if (existingUnpaidFine) {
          fineId = existingUnpaidFine.id;
          await tx.update(fines).set({
            amount: fineAmount.toString(),
            status: "paid",
            updatedAt: new Date()
          }).where(eq(fines.id, existingUnpaidFine.id));
        } else {
          const insertQuery = tx.insert(fines).values({
            loanId: loan.id,
            amount: fineAmount.toString(),
            status: "paid"
          });
          const inserted = typeof (insertQuery as any).returning === "function"
            ? await (insertQuery as any).returning()
            : await insertQuery;
          const newFine = Array.isArray(inserted) ? inserted[0] : inserted;
          fineId = newFine?.id || "fine-" + loan.id;
        }

        if (fineId && !fineId.startsWith("fine-")) {
          await tx.insert(transactions).values({
            fineId: fineId,
            paymentMethod: "cash",
            confirmedBy: adminId,
            paidAt: returnDateStr
          });
        }

        return {
          fulfilledBibliographyId,
          response: {
            success: true,
            message: isLate
              ? `Buku berhasil dikembalikan dan denda keterlambatan sebesar Rp ${fineAmount.toLocaleString("id-ID")} (${diffDays} hari) telah dilunasi.`
              : `Buku berhasil dikembalikan dan denda sebesar Rp ${fineAmount.toLocaleString("id-ID")} telah dilunasi.`,
            fine: {
              id: fineId,
              overdueDays: diffDays,
              assessedAmount: fineAmount.toString(),
              status: "paid",
            }
          }
        };
      }

      return {
        fulfilledBibliographyId,
        response: { success: true, message: "Buku telah berhasil dikembalikan tepat waktu.", fine: null }
      };
    });

    if (txResult?.fulfilledBibliographyId) {
      await reservationService.fulfillNextReservation(txResult.fulfilledBibliographyId);
    }

    return txResult.response;
  }

  /**
   * 5. Return Loan (Pengembalian Buku) - NEW
   */
  async approveReturnRequest(
    requestId: string,
    adminId: string,
    payload?: { condition?: string; staffName?: string; signature?: string; notes?: string }
  ) {
    const condition = payload?.condition || "good";
    const staffName = payload?.staffName || "Petugas Perpustakaan";
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const receiptNo = `BA-RET-${dateStr}-${randomSuffix}`;
    const signature = await this.persistReturnSignatureEvidence(payload?.signature, receiptNo);

    const txResult = await db.transaction(async (tx) => {
      // Verify super_admin
      const adminUser = await tx.query.Users.findFirst({ where: eq(Users.id, adminId) });
      if (!adminUser || adminUser.role !== ROLES.SUPER_ADMIN) {
        throw new Error("Pengembalian buku harus disetujui oleh Super Admin");
      }

      // Find pending return request
      const request = await tx.query.returnRequests.findFirst({
        where: and(eq(returnRequests.id, requestId), eq(returnRequests.status, "pending"))
      });
      if (!request) {
        throw new Error("Permintaan pengembalian tidak ditemukan atau sudah diproses");
      }

      // Get the associated loan
      const loan = await tx.query.loans.findFirst({
        where: and(eq(loans.id, request.loanId), isNull(loans.deletedAt))
      });
      if (!loan) {
        throw new Error("Data peminjaman tidak ditemukan");
      }

      // If loan is already returned (e.g. via direct return), approve the request idempotently
      if (loan.status === "returned") {
        await tx.update(returnRequests).set({
          status: "approved",
          processedAt: new Date(),
          processedBy: adminId
        }).where(eq(returnRequests.id, requestId));

        return {
          fulfilledBibliographyId: null as string | null,
          response: {
            success: true,
            message: "Permintaan pengembalian disetujui (buku telah tercatat dikembalikan sebelumnya)."
          }
        };
      }

      if (!["approved", "extended"].includes(loan.status)) {
        throw new Error("Buku tidak dalam status dipinjam atau data tidak ditemukan");
      }

      const returnDateStr = new Date().toISOString().split("T")[0];

      // Update loan status to returned with verification metadata
      await tx.update(loans).set({
        status: "returned",
        extensionStatus: "none",
        returnDate: returnDateStr,
        returnCondition: condition,
        returnStaffName: staffName,
        returnStaffSignature: signature,
        returnReceiptNo: receiptNo,
        notes: payload?.notes || loan.notes,
        updatedAt: new Date()
      }).where(eq(loans.id, loan.id));

      // Update item status based on condition
      const itemStatus = condition === "damaged" ? "damaged" : condition === "lost" ? "lost" : "available";
      await tx.update(items).set({ status: itemStatus as any, updatedAt: new Date() }).where(eq(items.id, loan.itemId));

      // Sync collection stock if needed
      const loanItem = await tx.query.items.findFirst({ where: and(eq(items.id, loan.itemId), isNull(items.deletedAt)) });
      if (loanItem?.bibliographyId) {
        await syncCollectionAvailableStock(tx, loanItem.bibliographyId);
      }

      const fulfilledBibliographyId =
        itemStatus === "available" && loanItem?.bibliographyId
          ? loanItem.bibliographyId
          : null;

      // Calculate late fine or settle existing fine upon return
      const returnDateObj = new Date();
      const dueDateObj = new Date(loan.dueDate);
      returnDateObj.setHours(0, 0, 0, 0);
      dueDateObj.setHours(0, 0, 0, 0);
      const isLate = returnDateObj > dueDateObj;

      const existingUnpaidFine = await tx.query.fines.findFirst({
        where: and(
          eq(fines.loanId, loan.id),
          eq(fines.status, "unpaid"),
          isNull(fines.deletedAt)
        )
      });

      if (isLate || existingUnpaidFine) {
        let fineAmount = 0;
        let diffDays = 0;

        if (isLate) {
          const diffTime = Math.abs(returnDateObj.getTime() - dueDateObj.getTime());
          diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          const finePerDay = 500;
          fineAmount = diffDays * finePerDay;
        } else if (existingUnpaidFine) {
          fineAmount = Number(existingUnpaidFine.amount) || 0;
        }

        let fineId: string;

        if (existingUnpaidFine) {
          fineId = existingUnpaidFine.id;
          await tx.update(fines).set({
            amount: fineAmount.toString(),
            status: "paid",
            updatedAt: new Date()
          }).where(eq(fines.id, existingUnpaidFine.id));
        } else {
          const insertQuery = tx.insert(fines).values({
            loanId: loan.id,
            amount: fineAmount.toString(),
            status: "paid"
          });
          const inserted = typeof (insertQuery as any).returning === "function"
            ? await (insertQuery as any).returning()
            : await insertQuery;
          const newFine = Array.isArray(inserted) ? inserted[0] : inserted;
          fineId = newFine?.id || "fine-" + loan.id;
        }

        if (fineId && !fineId.startsWith("fine-")) {
          await tx.insert(transactions).values({
            fineId: fineId,
            paymentMethod: "cash",
            confirmedBy: adminId,
            paidAt: returnDateStr
          });
        }

        // Update request status to approved
        await tx.update(returnRequests).set({ status: "approved", processedAt: new Date(), processedBy: adminId }).where(eq(returnRequests.id, requestId));

        return {
          fulfilledBibliographyId,
          response: {
            success: true,
            message: isLate
              ? `Buku berhasil dikembalikan dan denda keterlambatan sebesar Rp ${fineAmount.toLocaleString("id-ID")} (${diffDays} hari) telah dilunasi.`
              : `Buku berhasil dikembalikan dan denda sebesar Rp ${fineAmount.toLocaleString("id-ID")} telah dilunasi.`
          }
        };
      }

      // Update request status to approved (no fine)
      await tx.update(returnRequests).set({ status: "approved", processedAt: new Date(), processedBy: adminId }).where(eq(returnRequests.id, requestId));
      return {
        fulfilledBibliographyId,
        response: { success: true, message: "Buku telah berhasil dikembalikan tepat waktu." }
      };
    });

    if (txResult?.fulfilledBibliographyId) {
      await reservationService.fulfillNextReservation(txResult.fulfilledBibliographyId);
    }

    return txResult.response;
  }

  /**
   * 5b. Create Return Request (Member mengajukan pengembalian)
   */
  async createReturnRequest(loanId: string, memberId: string) {
    // Verify loan belongs to member and is eligible for return
    const loan = await db.query.loans.findFirst({
      where: and(eq(loans.id, loanId), eq(loans.memberId, memberId), isNull(loans.deletedAt))
    });
    if (!loan || !["approved", "extended"].includes(loan.status)) {
      throw new Error("Loan not found or not in a returnable status");
    }
    // Check if there's already a pending return request for this loan
    const existingRequest = await db.query.returnRequests.findFirst({
      where: and(eq(returnRequests.loanId, loanId), eq(returnRequests.status, "pending"))
    });
    if (existingRequest) {
      throw new Error("Sudah ada permintaan pengembalian yang sedang menunggu persetujuan");
    }
    // Insert pending return request
    const [newRequest] = await db.insert(returnRequests).values({
      loanId,
      status: "pending"
    }).returning();
    return { success: true, message: "Permintaan pengembalian buku berhasil diajukan", data: newRequest };
  }

  /**
   * 5c. Get All Pending Return Requests (for Super Admin dashboard)
   */
  async getPendingReturnRequests() {
    const requests = await db.query.returnRequests.findMany({
      where: eq(returnRequests.status, "pending"),
      with: {
        loan: {
          with: {
            member: { with: { user: true } },
            item: {
              with: {
                bibliography: {
                  with: {
                    bibliographyAuthors: {
                      with: { author: true }
                    }
                  }
                }
              }
            }
          }
        }
      }
    });
    const validPending = requests.filter((r) => r.loan && ["approved", "extended"].includes(r.loan.status));
    return { success: true, data: validPending };
  }


  // Helper: Get Member by User ID
  async getMemberIdByUserId(userId: string) {
    const member = await db.query.members.findFirst({
      where: and(eq(members.userId, userId), isNull(members.deletedAt))
    });
    return member?.id;
  }

  /**
   * 6. Get All Loans (With filters)
   */
  async getAllLoans(filters: {
    memberId?: string;
    status?: "pending" | "approved" | "returned" | "extended" | "rejected" | "overdue";
    limit?: number;
    offset?: number;
  }) {
    const whereConditions = [isNull(loans.deletedAt)];

    if (filters.memberId) {
      whereConditions.push(eq(loans.memberId, filters.memberId));
    }

    if (filters.status) {
      if (filters.status === "approved") {
        whereConditions.push(sql`${loans.status} IN ('approved', 'extended')`);
      } else if (filters.status === "overdue") {
        whereConditions.push(
          sql`${loans.status} IN ('approved', 'extended') AND ${loans.dueDate} < CURRENT_DATE`
        );
      } else {
        whereConditions.push(eq(loans.status, filters.status));
      }
    }

    const result = await db.query.loans.findMany({
      where: and(...whereConditions),
      limit: filters.limit || 50,
      offset: filters.offset || 0,
      with: {
        item: {
          with: {
            bibliography: {
              with: {
                bibliographyAuthors: {
                  with: { author: true }
                }
              }
            },
            location: true
          }
        },
        member: {
          with: {
            user: true
          }
        },
        returnRequests: true
      },
      orderBy: (loans, { desc }) => [desc(loans.createdAt)]
    });

    const loansWithQr = await Promise.all(
      result.map(async (loan: any) => {
        // Standardize author name on item.bibliography
        if (loan.item?.bibliography) {
          const bib = loan.item.bibliography;
          const authorNames = Array.isArray(bib.bibliographyAuthors)
            ? bib.bibliographyAuthors.map((ba: any) => ba.author?.name).filter(Boolean).join(", ")
            : "";
          bib.author = authorNames || bib.author || bib.sor || "Penulis tidak tersedia";
          bib.authors = Array.isArray(bib.bibliographyAuthors)
            ? bib.bibliographyAuthors.map((ba: any) => ba.author).filter(Boolean)
            : [];
        }

        const qrData = loan.verificationToken || loan.item?.itemCode || loan.item?.barcode || loan.id;
        if (qrData) {
          try {
            const qrCodeUrl = await qrcode.toDataURL(qrData, {
              width: 300,
              errorCorrectionLevel: "H"
            });
            return { ...loan, qrCodeUrl };
          } catch (_e) {
            return loan;
          }
        }
        return loan;
      })
    );

    return {
      success: true,
      message: "Loans retrieved successfully",
      data: loansWithQr
    };
  }
  /**
   * 7. Request Extension (Pengajuan Perpanjangan oleh Member)
   */
  async requestExtension(loanId: string, memberId: string) {
    // 1. Cari data loan
    const loan = await db.query.loans.findFirst({
      where: and(
        eq(loans.id, loanId),
        isNull(loans.deletedAt)
      ),
      with: {
        item: true,
        member: { with: { user: true } }
      }
    });

    if (!loan) {
      throw new Error("Data peminjaman tidak ditemukan.");
    }

    if (isUserBanned((loan as any).member?.user)) {
      throw new Error(formatBannedUserMessage((loan as any).member?.user?.banReason));
    }

    // 2. Validasi kepemilikan
    if (loan.memberId !== memberId) {
      throw new Error("Akses ditolak — Anda bukan peminjam buku ini.");
    }

    // 3. Validasi status: Hanya yang 'approved' atau 'extended' yang bisa diperpanjang.
    if (loan.status !== "approved" && loan.status !== "extended") {
      throw new Error(
        "Hanya buku yang sedang dipinjam yang dapat diperpanjang."
      );
    }

    // 4. Validasi status pengajuan saat ini
    if (loan.extensionStatus === "pending") {
      throw new Error(
        "Permintaan perpanjangan untuk buku ini sedang diproses oleh admin."
      );
    }

    // 5. Validasi extendCount: limit 1x
    if (loan.extendCount >= 1) {
      throw new Error(
        "Buku ini sudah pernah diperpanjang sebelumnya. Batas perpanjangan adalah 1 kali."
      );
    }

    // 6. Validasi Overdue: Tidak boleh extend jika sudah lewat dueDate.
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDate = new Date(loan.dueDate);
    dueDate.setHours(0, 0, 0, 0);

    if (today > dueDate) {
      throw new Error(
        "Buku sudah melewati batas waktu pengembalian. Silakan kembalikan buku dan bayar denda jika ada."
      );
    }

    // 7. Validasi Reservasi: Tidak boleh extend jika ada orang lain yang sudah antri (waiting) untuk koleksi ini.
    const [waitingResCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(reservations)
      .where(
        and(
          eq(reservations.bibliographyId, loan.item.bibliographyId),
          eq(reservations.status, "waiting"),
          isNull(reservations.deletedAt)
        )
      );

    if (Number(waitingResCount.count) > 0) {
      throw new Error(
        "Buku ini tidak dapat diperpanjang karena sudah dipesan (reserved) oleh orang lain di antrian."
      );
    }

    // 8. Eksekusi pengajuan perpanjangan
    await db
      .update(loans)
      .set({
        extensionStatus: "pending",
        updatedAt: new Date()
      })
      .where(eq(loans.id, loanId));

    return {
      success: true,
      message: "Permintaan perpanjangan peminjaman berhasil diajukan. Menunggu persetujuan admin.",
      data: {
        loanId,
        extensionStatus: "pending"
      }
    };
  }

  /**
   * 8. Approve Extension (Admin/Staff Menyetujui Perpanjangan)
   */
  async approveExtension(loanId: string, adminId: string) {
    return await db.transaction(async (tx) => {
      const loan = await tx.query.loans.findFirst({
        where: and(
          eq(loans.id, loanId),
          isNull(loans.deletedAt)
        ),
        with: {
          item: true,
          member: { with: { user: true } }
        }
      });

      if (!loan) {
        throw new Error("Data peminjaman tidak ditemukan.");
      }

      if (isUserBanned((loan as any).member?.user)) {
        throw new Error(formatBannedUserMessage((loan as any).member?.user?.banReason));
      }

      if (loan.extensionStatus !== "pending") {
        throw new Error("Tidak ada permintaan perpanjangan yang aktif untuk peminjaman ini.");
      }

      if (loan.extendCount >= 1) {
        throw new Error("Buku ini sudah mencapai batas maksimal perpanjangan.");
      }

      // Validasi Reservasi ulang
      const [waitingResCount] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(reservations)
        .where(
          and(
            eq(reservations.bibliographyId, loan.item.bibliographyId),
            eq(reservations.status, "waiting"),
            isNull(reservations.deletedAt)
          )
        );

      if (Number(waitingResCount.count) > 0) {
        throw new Error("Buku ini tidak dapat diperpanjang karena sudah dipesan oleh orang lain.");
      }

      const dueDate = new Date(loan.dueDate);
      dueDate.setHours(0, 0, 0, 0);

      // Tambah 7 hari dari dueDate lama
      const newDueDate = new Date(dueDate);
      newDueDate.setDate(newDueDate.getDate() + 7);
      const newDueDateStr = newDueDate.toISOString().split("T")[0];

      await tx
        .update(loans)
        .set({
          dueDate: newDueDateStr,
          extendCount: loan.extendCount + 1,
          status: "extended",
          extensionStatus: "approved",
          approvedBy: adminId,
          updatedAt: new Date()
        })
        .where(eq(loans.id, loanId));

      return {
        success: true,
        message: `Peminjaman berhasil diperpanjang hingga ${newDueDate.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}.`,
        data: {
          loanId,
          newDueDate: newDueDateStr,
          extensionStatus: "approved",
          status: "extended"
        }
      };
    });
  }

  /**
   * 9. Reject Extension (Admin/Staff Menolak Perpanjangan)
   */
  async rejectExtension(loanId: string, adminId: string) {
    const loan = await db.query.loans.findFirst({
      where: and(
        eq(loans.id, loanId),
        isNull(loans.deletedAt)
      )
    });

    if (!loan) {
      throw new Error("Data peminjaman tidak ditemukan.");
    }

    if (loan.extensionStatus !== "pending") {
      throw new Error("Tidak ada permintaan perpanjangan yang aktif untuk peminjaman ini.");
    }

    await db
      .update(loans)
      .set({
        extensionStatus: "rejected",
        updatedAt: new Date()
      })
      .where(eq(loans.id, loanId));

    return {
      success: true,
      message: "Permintaan perpanjangan peminjaman ditolak oleh admin.",
      data: {
        loanId,
        extensionStatus: "rejected"
      }
    };
  }

  async getLoanById(loanId: string) {
    const loan = await db.query.loans.findFirst({
      where: and(eq(loans.id, loanId), isNull(loans.deletedAt)),
      with: {
        item: {
          with: {
            bibliography: {
              with: {
                bibliographyAuthors: { with: { author: true } }
              }
            },
            location: true,
          }
        },
        member: {
          with: { user: true }
        },
        returnRequests: true,
      }
    });
    if (!loan) return null;

    if ((loan as any).item?.bibliography) {
      const bib = (loan as any).item.bibliography;
      const authorNames = Array.isArray(bib.bibliographyAuthors)
        ? bib.bibliographyAuthors.map((ba: any) => ba.author?.name).filter(Boolean).join(", ")
        : "";
      bib.author = authorNames || bib.author || bib.sor || "Penulis tidak tersedia";
    }
    return loan;
  }

  async generateReturnReceiptPdf(loanId: string, res: Response): Promise<void> {
    const loan = await this.getLoanById(loanId);
    if (!loan) {
      throw new Error("Peminjaman tidak ditemukan");
    }

    const doc = new PDFDocument({ margin: 40, size: "A4" });
    doc.pipe(res);

    // Kop Surat UMC
    doc.fontSize(14).font("Helvetica-Bold").text("UNIVERSITAS MUHAMMADIYAH CIREBON", { align: "center" });
    doc.fontSize(11).font("Helvetica-Bold").text("UPT PERPUSTAKAAN", { align: "center" });
    doc.fontSize(8.5).font("Helvetica").text("Jl. Tuparev No. 70 Cirebon 45153 — Telp: (0231) 209608 — perpustakaan@umc.ac.id", { align: "center" });
    doc.moveDown(0.5);

    // Divider
    doc.strokeColor("#0F172A").lineWidth(2).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.strokeColor("#64748B").lineWidth(0.5).moveTo(40, doc.y + 2).lineTo(555, doc.y + 2).stroke();
    doc.moveDown(1.2);

    // Title
    doc.fontSize(12).font("Helvetica-Bold").text("TANDA TERIMA & BERITA ACARA PENGEMBALIAN BUKU", { align: "center" });
    doc.fontSize(9).font("Helvetica").text(`Nomor: ${loan.returnReceiptNo || "BA-RET-MANUAL"}`, { align: "center" });
    doc.moveDown(1);

    // Box data
    const startY = doc.y;
    doc.rect(40, startY, 515, 195).strokeColor("#CBD5E1").lineWidth(1).stroke();

    doc.fontSize(9).fillColor("#0F172A");
    const memberCodeVal =
      (loan.member as any)?.cardNumber ||
      (loan.member as any)?.nimNidn ||
      (loan.member as any)?.memberCode ||
      (loan.member as any)?.nim ||
      "-";

    const fields = [
      ["Nama Peminjam / Anggota", ": " + ((loan.member as any)?.user?.name || (loan.member as any)?.name || "-")],
      ["Nomor Induk / Kode Member", ": " + memberCodeVal],
      ["Fakultas / Unit", ": " + ((loan.member as any)?.faculty || "-")],
      ["Judul Buku / Bahan Pustaka", ": " + ((loan.item as any)?.bibliography?.title || "-")],
      ["No. Inventaris / Kode Eksemplar", ": " + ((loan.item as any)?.inventoryCode || (loan.item as any)?.itemCode || "-")],
      ["Tanggal Peminjaman", ": " + (loan.loanDate || "-")],
      ["Batas Waktu Pengembalian", ": " + (loan.dueDate || "-")],
      ["Tanggal Realisasi Kembali", ": " + (loan.returnDate || "-")],
      ["Kondisi Fisik Saat Kembali", ": " + (loan.returnCondition === "damaged" ? "Rusak" : loan.returnCondition === "lost" ? "Hilang" : "Baik & Lengkap (Normal)")],
      ["Status Pengesahan", ": SAH / TELAH DIVERIFIKASI PETUGAS"],
    ];

    let fieldY = startY + 10;
    fields.forEach(([label, value]) => {
      doc.font("Helvetica-Bold").text(label, 50, fieldY, { width: 170 });
      doc.font("Helvetica").text(value, 220, fieldY, { width: 320 });
      fieldY += 17;
    });

    // Verification signature area
    const signY = fieldY + 30;

    // Member side
    doc.fontSize(9).font("Helvetica").text("Peminjam / Anggota,", 60, signY);
    doc.text((loan.member as any)?.user?.name || (loan.member as any)?.name || "Anggota Perpustakaan", 60, signY + 70);

    // Officer side
    doc.text(`Cirebon, ${loan.returnDate || new Date().toISOString().split("T")[0]}`, 360, signY);
    doc.text("Petugas Penerima Perpustakaan,", 360, signY + 12);

    const signatureEvidence = await this.readSignatureEvidenceBuffer(loan.returnStaffSignature);
    if (signatureEvidence) {
      try {
        doc.image(signatureEvidence.buffer, 360, signY + 25, { width: 90, height: 35 });
      } catch {
        doc.text("[ Tanda Tangan Digital ]", 360, signY + 35);
      }
    } else {
      doc.text("[ Tanda Tangan Digital ]", 360, signY + 35);
    }

    doc.font("Helvetica-Bold").text(loan.returnStaffName || "Petugas Perpustakaan", 360, signY + 70);
    doc.font("Helvetica").fontSize(8).fillColor("#64748B").text("UPT Perpustakaan UMC", 360, signY + 82);

    // Official Digital Stamp
    doc.rect(230, signY + 15, 110, 50).strokeColor("#059669").lineWidth(1.5).stroke();
    doc.fontSize(7.5).font("Helvetica-Bold").fillColor("#059669")
      .text("TERVERIFIKASI SAH", 235, signY + 22, { width: 100, align: "center" })
      .text("PERPUSTAKAAN UMC", 235, signY + 34, { width: 100, align: "center" })
      .text(loan.returnDate || "", 235, signY + 46, { width: 100, align: "center" });

    doc.end();
  }

  private async persistReturnSignatureEvidence(
    rawSignature: string | null | undefined,
    receiptNo: string
  ): Promise<string | null> {
    if (!rawSignature || !rawSignature.trim()) return null;
    const trimmed = rawSignature.trim();
    if (!trimmed.startsWith("data:image")) {
      return trimmed;
    }

    const commaIndex = trimmed.indexOf(",");
    if (commaIndex === -1) return null;

    const header = trimmed.slice(0, commaIndex);
    const base64Body = trimmed.slice(commaIndex + 1).trim();
    if (!base64Body) return null;

    const mimeMatch = header.match(/^data:(image\/[a-z0-9.+-]+);base64$/i);
    const contentType = mimeMatch?.[1] || "image/png";
    const buffer = Buffer.from(base64Body, "base64");
    if (buffer.length === 0) return null;

    const filename = buildEvidenceSignatureFilename(receiptNo);
    await evidenceStorageService.save(filename, buffer, contentType);
    return evidenceStorageService.resolveKey(filename);
  }

  async readSignatureEvidenceBuffer(
    signature?: string | null
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    if (!signature || !signature.trim()) return null;
    const trimmed = signature.trim();

    if (trimmed.startsWith("data:image")) {
      const commaIndex = trimmed.indexOf(",");
      if (commaIndex === -1) return null;
      const header = trimmed.slice(0, commaIndex);
      const base64Body = trimmed.slice(commaIndex + 1).trim();
      if (!base64Body) return null;
      const mimeMatch = header.match(/^data:(image\/[a-z0-9.+-]+);base64$/i);
      const contentType = mimeMatch?.[1] || "image/png";
      return {
        buffer: Buffer.from(base64Body, "base64"),
        contentType,
      };
    }

    try {
      const buffer = await evidenceStorageService.read(trimmed);
      const lower = trimmed.toLowerCase();
      const contentType = lower.endsWith(".jpg") || lower.endsWith(".jpeg")
        ? "image/jpeg"
        : lower.endsWith(".webp")
          ? "image/webp"
          : "image/png";
      return { buffer, contentType };
    } catch {
      return null;
    }
  }
}
