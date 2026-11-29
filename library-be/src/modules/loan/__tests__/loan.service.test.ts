import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoanService } from "../service/loan.service";
import { db } from "../../../db";
import reservationService from "../../reservation/service/reservation.service";
import {
  addJakartaCalendarDays,
  getJakartaTodayStr,
} from "../validation/loan.validation";

vi.mock("../../../db", () => ({
  db: {
    query: {
      loans: { findFirst: vi.fn(), findMany: vi.fn() },
      items: { findFirst: vi.fn(), findMany: vi.fn() },
      members: { findFirst: vi.fn(), findMany: vi.fn() },
      bibliographies: { findFirst: vi.fn() },
    },
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock("../../../db/schema", () => ({
  loans: Symbol("loans"),
  items: Symbol("items"),
  members: Symbol("members"),
  fines: Symbol("fines"),
  bibliographies: Symbol("bibliographies"),
  reservations: Symbol("reservations"),
  returnRequests: Symbol("returnRequests"),
  Users: Symbol("Users"),
}));

vi.mock("../../notification/service/notification.service", () => ({
  NotificationService: class {
    sendLoansNotification = vi.fn().mockResolvedValue(undefined);
    sendBookingCanceledNotification = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock("../../reservation/service/reservation.service", () => ({
  default: {
    fulfillNextReservation: vi.fn().mockResolvedValue(undefined),
  },
}));

function mockSelectCounts(counts: number[]) {
  counts.forEach((count) => {
    (db.select as any).mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count }]),
      }),
    });
  });
}

function createTxForStockSync(availableCount = 0) {
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn()
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            for: vi.fn().mockResolvedValue([{ id: "bib-1" }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: availableCount }]),
        }),
      }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{}]),
        }),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockResolvedValue([{}]),
    }),
    query: {
      loans: { findFirst: vi.fn() },
      items: { findFirst: vi.fn() },
      returnRequests: { findFirst: vi.fn() },
    },
  };
}

describe("LoanService Unit Tests", () => {
  let loanService: LoanService;

  beforeEach(() => {
    vi.resetAllMocks();
    loanService = new LoanService();
  });

  describe("requestLoan", () => {
    it("throw jika member sudah mencapai 3 pinjaman aktif", async () => {
      mockSelectCounts([3]);

      await expect(
        loanService.requestLoan("member-1", "collection-1"),
      ).rejects.toThrowError("batas maksimal peminjaman");
    });

    it("throw jika buku tidak tersedia", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any).mockResolvedValueOnce(null);

      await expect(
        loanService.requestLoan("member-1", "collection-1"),
      ).rejects.toThrowError("Buku ini sedang tidak tersedia untuk dipinjam");
    });

    it("throw jika buku termasuk klasifikasi referensi R (hanya dibaca di tempat)", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce(null) // directItem
        .mockResolvedValueOnce({
          id: "item-1",
          status: "available",
          collectionType: { code: "R", canBeBorrowed: false }
        })
        .mockResolvedValueOnce({
          id: "item-1",
          collectionType: { code: "R", canBeBorrowed: false }
        });
      (db.query.bibliographies.findFirst as any)
        .mockResolvedValueOnce({
          id: "collection-1",
          collectionType: { code: "R", canBeBorrowed: false }
        });

      await expect(
        loanService.requestLoan("member-1", "collection-1"),
      ).rejects.toThrowError("Buku ini termasuk koleksi Referensi (R)");
    });

    it("sukses membuat loan pending dan qrCodeUrl", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        status: "available",
        collectionType: { code: "S", canBeBorrowed: true }
      });
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "collection-1",
        collectionType: { code: "S", canBeBorrowed: true }
      });
      (db.insert as any).mockReturnValueOnce({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "loan-1",
              memberId: "member-1",
              itemId: "item-1",
              status: "pending",
              verificationToken: "token-1",
            },
          ]),
        }),
      });

      const result = await loanService.requestLoan("member-1", "collection-1");

      expect(result.status).toBe("pending");
      expect(result.qrCodeUrl).toContain("data:image");
    });

    it("throw jika durasi peminjaman mandiri melebihi 7 hari", async () => {
      mockSelectCounts([0, 0, 1]);

      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-1",
        status: "available",
        collectionType: { code: "S", canBeBorrowed: true }
      });
      (db.query.bibliographies.findFirst as any).mockResolvedValueOnce({
        id: "collection-1",
        collectionType: { code: "S", canBeBorrowed: true }
      });

      const todayWib = getJakartaTodayStr();
      await expect(
        loanService.requestLoan(
          "member-1",
          "collection-1",
          todayWib,
          addJakartaCalendarDays(todayWib, 14) // 14 hari
        )
      ).rejects.toThrowError("Durasi peminjaman mandiri maksimal adalah 7 hari.");
    });

    it("throw jika tanggal jatuh tempo sebelum tanggal peminjaman", async () => {
      mockSelectCounts([0, 0, 1]);

      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-1",
        status: "available",
        collectionType: { code: "S", canBeBorrowed: true }
      });
      (db.query.bibliographies.findFirst as any).mockResolvedValueOnce({
        id: "collection-1",
        collectionType: { code: "S", canBeBorrowed: true }
      });

      const todayWib = getJakartaTodayStr();
      await expect(
        loanService.requestLoan(
          "member-1",
          "collection-1",
          todayWib,
          addJakartaCalendarDays(todayWib, -5)
        )
      ).rejects.toThrowError("Tanggal jatuh tempo harus setelah tanggal peminjaman.");
    });
  });

  describe("approveLoan", () => {
    it("throw jika loan tidak ditemukan", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce(null);
        return cb(tx);
      });

      await expect(
        loanService.approveLoan("loan-x", "admin-1"),
      ).rejects.toThrowError("Data peminjaman tidak ditemukan");
    });

    it("sukses approve loan", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(2);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          itemId: "item-1",
          dueDate: "2026-04-10",
          member: { user: { email: "user@example.com", name: "User" } },
          item: {
            bibliography: { title: "Buku A", bibliographyId: "bib-1" },
          },
        });
        tx.update = vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi
                .fn()
                .mockResolvedValue([{ id: "loan-1", itemId: "item-1" }]),
            }),
          }),
        });
        return cb(tx);
      });

      const result = await loanService.approveLoan("loan-1", "admin-1");
      expect(result.message).toContain("berhasil disetujui");
    });
  });

  describe("returnLoan", () => {
    it("sukses return tepat waktu tanpa denda", async () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);

      let insertCalled = false;
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(3);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          itemId: "item-1",
          status: "approved",
          dueDate: tomorrow.toISOString().split("T")[0],
        });
        tx.query.items.findFirst = vi.fn().mockResolvedValueOnce({
          id: "item-1",
          bibliographyId: "bib-1",
        });
        tx.insert = vi.fn().mockImplementation(() => {
          insertCalled = true;
          return { values: vi.fn().mockResolvedValue([{}]) };
        });
        return cb(tx);
      });

      const result = await loanService.returnLoan("loan-1", "admin-1");
      expect(result.message).toContain("tepat waktu");
      expect(insertCalled).toBe(false);
    });

    it("sukses return terlambat dan membuat denda", async () => {
      // Menggunakan selisih tepat 5 hari berdasarkan batas UTC/lokal
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const fiveDaysAgo = new Date(today.getTime() - 5 * 24 * 60 * 60 * 1000);

      let insertedFine: any = null;
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(3);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          itemId: "item-1",
          status: "approved",
          dueDate: `${fiveDaysAgo.getFullYear()}-${String(fiveDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(fiveDaysAgo.getDate()).padStart(2, "0")}`,
        });
        tx.query.items.findFirst = vi.fn().mockResolvedValueOnce({
          id: "item-1",
          bibliographyId: "bib-1",
        });
        tx.insert = vi.fn().mockImplementation(() => ({
          values: vi.fn().mockImplementation((data: any) => {
            if (data.amount) {
              insertedFine = data;
            }
            return Promise.resolve([{ id: "fine-1", ...data }]);
          }),
        }));
        return cb(tx);
      });

      const result = await loanService.returnLoan("loan-1", "admin-1");
      expect(result.message).toContain("terlambat");
      expect(insertedFine.amount).toBe("2500");
      expect(insertedFine.status).toBe("paid");
      expect(reservationService.fulfillNextReservation).toHaveBeenCalledWith(
        "bib-1",
      );
    });

    it("sukses mengembalikan buku dengan metadata verifikasi (nama petugas, ttd, berita acara)", async () => {
      let updatedLoanData: any = null;
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          itemId: "item-1",
          status: "approved",
          dueDate: new Date().toISOString().split("T")[0],
        });
        tx.query.items.findFirst = vi.fn().mockResolvedValueOnce({
          id: "item-1",
          bibliographyId: "bib-1",
        });
        tx.update = vi.fn().mockImplementation(() => ({
          set: vi.fn().mockImplementation((data: any) => {
            if (data.returnReceiptNo) {
              updatedLoanData = data;
            }
            return {
              where: vi.fn().mockResolvedValue([{}]),
            };
          }),
        }));
        return cb(tx);
      });

      const result = await loanService.returnLoan("loan-1", "admin-1", {
        condition: "good",
        staffName: "Roni",
        signature: "data:image/png;base64,sampleSignature",
      });

      expect(result.success).toBe(true);
      expect(updatedLoanData).not.toBeNull();
      expect(updatedLoanData.returnStaffName).toBe("Roni");
      expect(updatedLoanData.returnCondition).toBe("good");
      expect(updatedLoanData.returnReceiptNo).toMatch(/^BA-RET-/);
      expect(updatedLoanData.returnStaffSignature).toBe("data:image/png;base64,sampleSignature");
    });
  });

  describe("cancelLoan", () => {
    it("throw jika loan tidak ditemukan", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce(null);
        return cb(tx);
      });

      await expect(
        loanService.cancelLoan("loan-x", "member-1")
      ).rejects.toThrowError("Peminjaman tidak ditemukan");
    });

    it("throw jika member bukan pemilik loan dan bukan admin", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          memberId: "member-other",
          status: "pending",
        });
        return cb(tx);
      });

      await expect(
        loanService.cancelLoan("loan-1", "member-1")
      ).rejects.toThrowError("Akses ditolak");
    });

    it("throw jika status bukan pending", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          memberId: "member-1",
          status: "approved",
        });
        return cb(tx);
      });

      await expect(
        loanService.cancelLoan("loan-1", "member-1")
      ).rejects.toThrowError("status pending");
    });

    it("sukses membatalkan loan pending oleh member", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(1);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-1",
          memberId: "member-1",
          itemId: "item-1",
          status: "pending",
          member: { user: { email: "member@umc.ac.id", name: "Member" } },
          item: { bibliographyId: "bib-1", bibliography: { title: "Buku A" } },
        });
        tx.update = vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: "loan-1", status: "rejected" }]),
            }),
          }),
        });
        return cb(tx);
      });

      const result = await loanService.cancelLoan("loan-1", "member-1");
      expect(result.status).toBe("rejected");
    });
  });

  describe("approveReturnRequest", () => {
    it("throw jika adminId bukan ber-role super_admin", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = {
          query: {
            Users: { findFirst: vi.fn().mockResolvedValueOnce({ id: "staff-1", role: "staff" }) },
          },
        };
        return cb(tx);
      });

      await expect(
        loanService.approveReturnRequest("req-1", "staff-1")
      ).rejects.toThrowError("Pengembalian buku harus disetujui oleh Super Admin");
    });

    it("sukses menyetujui secara idempoten jika buku sudah berstatus returned", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = {
          query: {
            Users: { findFirst: vi.fn().mockResolvedValueOnce({ id: "admin-1", role: "super_admin" }) },
            returnRequests: { findFirst: vi.fn().mockResolvedValueOnce({ id: "req-1", loanId: "loan-1", status: "pending" }) },
            loans: { findFirst: vi.fn().mockResolvedValueOnce({ id: "loan-1", status: "returned" }) },
          },
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{}]),
            }),
          }),
        };
        return cb(tx);
      });

      const res = await loanService.approveReturnRequest("req-1", "admin-1");
      expect(res.success).toBe(true);
      expect(res.message).toContain("telah tercatat dikembalikan sebelumnya");
    });
  });

  describe("generateReturnReceiptPdf", () => {
    it("harus mencetak nomor kartu member yang benar dan bukan '-'", async () => {
      const mockLoan = {
        id: "loan-pdf-1",
        loanDate: "2026-11-01",
        dueDate: "2026-11-08",
        returnDate: "2026-11-05",
        returnReceiptNo: "BA-RET-20261105-001",
        returnCondition: "good",
        member: {
          id: "member-1",
          cardNumber: "UMCLIB-2026-0008",
          nimNidn: "22010199",
          faculty: "Fakultas Teknik",
          user: { name: "Ahmad Fauzi" }
        },
        item: {
          inventoryCode: "INV-001",
          itemCode: "ITEM-001",
          bibliography: { title: "Pemrograman Web Modern" }
        }
      };

      vi.spyOn(loanService, "getLoanById").mockResolvedValueOnce(mockLoan as any);

      const chunks: Buffer[] = [];
      const dummyRes = {
        write: (chunk: any) => chunks.push(Buffer.from(chunk)),
        end: (chunk?: any) => {
          if (chunk) chunks.push(Buffer.from(chunk));
        },
        on: vi.fn(),
        once: vi.fn(),
        emit: vi.fn(),
      } as any;

      await new Promise<void>((resolve, reject) => {
        dummyRes.on = (event: string, cb: any) => {
          if (event === "finish") dummyRes.finishCb = cb;
          return dummyRes;
        };
        dummyRes.end = (chunk?: any) => {
          if (chunk) chunks.push(Buffer.from(chunk));
          if (dummyRes.finishCb) dummyRes.finishCb();
          resolve();
        };
        loanService.generateReturnReceiptPdf("loan-pdf-1", dummyRes).catch(reject);
      });
      const zlib = await import("zlib");
      const rawBuffer = Buffer.concat(chunks);
      // Decode Flate stream jika ada kompresi zlib
      const streamStart = rawBuffer.indexOf(Buffer.from("stream\n")) + 7;
      const streamEnd = rawBuffer.indexOf(Buffer.from("\nendstream"));
      let decoded = "";
      if (streamStart > 6 && streamEnd > streamStart) {
        try {
          decoded = zlib.inflateSync(rawBuffer.subarray(streamStart, streamEnd)).toString();
        } catch {
          decoded = rawBuffer.toString();
        }
      } else {
        decoded = rawBuffer.toString();
      }

      const hexExpected = Buffer.from("UMCLIB-2026-0008").toString("hex");
      expect(decoded).toContain(hexExpected);
      expect(decoded).not.toContain("[<3a> 50 <202d> 0]");
    });
  });

  describe("getAllLoans", () => {
    it("harus berhasil mengambil data dengan filter status overdue tanpa error", async () => {
      const mockResult = [
        {
          id: "loan-1",
          status: "approved",
          dueDate: "2026-11-01",
          verificationToken: "token-1",
          item: {
            itemCode: "ITM-001",
            bibliography: {
              title: "Buku Overdue",
              bibliographyAuthors: [{ author: { name: "Penulis A" } }]
            }
          },
          member: { user: { name: "Baji" } }
        }
      ];

      (db.query.loans.findMany as any).mockResolvedValueOnce(mockResult);

      const res = await loanService.getAllLoans({ status: "overdue" });
      expect(res.success).toBe(true);
      expect(res.data).toHaveLength(1);
      expect(res.data[0].id).toBe("loan-1");
      expect(res.data[0].qrCodeUrl).toBeDefined();
    });

    it("harus berhasil mengambil data dengan filter status approved", async () => {
      (db.query.loans.findMany as any).mockResolvedValueOnce([]);

      const res = await loanService.getAllLoans({ status: "approved" });
      expect(res.success).toBe(true);
      expect(res.data).toEqual([]);
    });
  });

  describe("requestExtension", () => {
    it("menolak pengajuan perpanjangan jika sudah pernah diperpanjang 1 kali (extendCount >= 1)", async () => {
      (db.query.loans.findFirst as any).mockResolvedValueOnce({
        id: "loan-ext-1",
        memberId: "member-1",
        status: "approved",
        extendCount: 1,
        extensionStatus: "approved",
        dueDate: "2099-12-31",
        item: { bibliographyId: "bib-1" },
      });

      await expect(
        loanService.requestExtension("loan-ext-1", "member-1")
      ).rejects.toThrowError("Batas perpanjangan adalah 1 kali");
    });
  });

  describe("createDirectLoan", () => {
    it("menolak peminjaman di tempat jika dueDate melebihi 7 hari", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-1",
        cardStatus: "active",
        cardNumber: "UMCLIB-2026-0001",
        cardExpiresAt: "2099-12-31T00:00:00.000Z",
        user: { name: "Mahasiswa A" },
      });
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.query.loans.findMany as any).mockResolvedValueOnce([]);
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-1",
        itemCode: "S-2026-00001-c1",
        status: "available",
        bibliographyId: "bib-1",
        collectionType: { code: "S", canBeBorrowed: true },
        bibliography: { collectionType: { code: "S", canBeBorrowed: true } },
      });

      const todayWib = getJakartaTodayStr();
      await expect(
        loanService.createDirectLoan("staff-1", {
          memberIdentifier: "22010199",
          itemIdentifier: "S-2026-00001-c1",
          loanDate: todayWib,
          dueDate: addJakartaCalendarDays(todayWib, 14),
        })
      ).rejects.toThrowError("Durasi peminjaman di tempat maksimal adalah 7 hari.");
    });

    it("menolak peminjaman di tempat jika loanDate berada di masa lalu", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-1",
        cardStatus: "active",
        cardNumber: "UMCLIB-2026-0001",
        cardExpiresAt: "2099-12-31T00:00:00.000Z",
        user: { name: "Mahasiswa A" },
      });
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.query.loans.findMany as any).mockResolvedValueOnce([]);
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-1",
        itemCode: "S-2026-00001-c1",
        status: "available",
        bibliographyId: "bib-1",
        collectionType: { code: "S", canBeBorrowed: true },
        bibliography: { collectionType: { code: "S", canBeBorrowed: true } },
      });

      await expect(
        loanService.createDirectLoan("staff-1", {
          memberIdentifier: "22010199",
          itemIdentifier: "S-2026-00001-c1",
          loanDate: "2020-01-01",
          dueDate: "2020-01-05",
        })
      ).rejects.toThrowError(/masa lalu/i);
    });

    it("menolak peminjaman di tempat jika eksemplar berstatus maintenance", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-1",
        cardStatus: "active",
        cardNumber: "UMCLIB-2026-0001",
        cardExpiresAt: "2099-12-31T00:00:00.000Z",
        user: { name: "Mahasiswa A" },
      });
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.query.loans.findMany as any).mockResolvedValueOnce([]);
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-maint",
        itemCode: "S-2026-00002-c1",
        status: "maintenance",
        bibliographyId: "bib-1",
        collectionType: { code: "S", canBeBorrowed: true },
        bibliography: { collectionType: { code: "S", canBeBorrowed: true } },
      });

      await expect(
        loanService.createDirectLoan("staff-1", {
          memberIdentifier: "22010199",
          itemIdentifier: "S-2026-00002-c1",
        })
      ).rejects.toThrowError(/Sedang Diperbaiki.*maintenance/i);
    });
  });

  describe("maintenance item loan prevention", () => {
    it("menolak requestLoan jika item yang dipilih langsung berstatus maintenance", async () => {
      mockSelectCounts([0]);
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-maint-1",
        itemCode: "S-2026-10001-c1",
        bibliographyId: "bib-1",
        status: "maintenance",
      });

      await expect(
        loanService.requestLoan("member-1", "item-maint-1")
      ).rejects.toThrowError(/sedang diperbaiki/i);
    });

    it("menolak requestLoan jika tidak ada item available dan buku sedang dalam perbaikan", async () => {
      mockSelectCounts([0, 0, 0]);
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: "item-maint-2",
          bibliographyId: "bib-1",
          status: "maintenance",
        });

      await expect(
        loanService.requestLoan("member-1", "bib-1")
      ).rejects.toThrowError(/dalam perbaikan/i);
    });

    it("menolak approveLoan jika item berubah status menjadi maintenance", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0);
        tx.query.loans.findFirst = vi.fn().mockResolvedValueOnce({
          id: "loan-pending-1",
          itemId: "item-maint-3",
          member: { user: { email: "user@example.com", name: "User" } },
          item: {
            id: "item-maint-3",
            itemCode: "S-2026-10002-c1",
            status: "maintenance",
            bibliography: { title: "Buku Perbaikan", bibliographyId: "bib-1" },
          },
        });
        return cb(tx);
      });

      await expect(
        loanService.approveLoan("loan-pending-1", "admin-1")
      ).rejects.toThrowError(/Sedang Diperbaiki/i);
    });

    it("menolak requestLoan jika itemId spesifik yang dipilih berstatus loaned/maintenance meskipun ada salinan lain tersedia", async () => {
      mockSelectCounts([0]);
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-c2",
        itemCode: "S-2026-10001-c2",
        bibliographyId: "bib-1",
        status: "loaned",
      });

      await expect(
        loanService.requestLoan(
          "member-1",
          "bib-1",
          undefined,
          undefined,
          undefined,
          "item-c2"
        )
      ).rejects.toThrowError(/S-2026-10001-c2.*loaned/i);
    });

    it("menolak requestLoan jika tanggal peminjaman melebihi tanggal saat ini", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce({
          id: "item-ok",
          itemCode: "S-2026-10001-c1",
          bibliographyId: "bib-1",
          status: "available",
        })
        .mockResolvedValueOnce({
          id: "item-ok",
          collectionType: { canBeBorrowed: true, code: "S" },
        });
      (db.query.loans.findFirst as any).mockResolvedValueOnce(null);
      (db.query.bibliographies.findFirst as any).mockResolvedValueOnce({
        id: "bib-1",
        collectionType: { canBeBorrowed: true, code: "S" },
      });

      await expect(
        loanService.requestLoan(
          "member-1",
          "bib-1",
          "2099-12-31",
          "2100-01-05",
          undefined,
          "item-ok"
        )
      ).rejects.toThrowError(/melebihi tanggal saat ini/i);
    });

    it("menolak requestLoan jika tanggal peminjaman berada di masa lalu (misal 2000-01-01)", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce({
          id: "item-ok",
          itemCode: "S-2026-10001-c1",
          bibliographyId: "bib-1",
          status: "available",
        })
        .mockResolvedValueOnce({
          id: "item-ok",
          collectionType: { canBeBorrowed: true, code: "S" },
        });
      (db.query.loans.findFirst as any).mockResolvedValueOnce(null);
      (db.query.bibliographies.findFirst as any).mockResolvedValueOnce({
        id: "bib-1",
        collectionType: { canBeBorrowed: true, code: "S" },
      });

      await expect(
        loanService.requestLoan(
          "member-1",
          "bib-1",
          "2000-01-01",
          "2000-01-08",
          undefined,
          "item-ok"
        )
      ).rejects.toThrowError(/masa lalu/i);
    });

    it("mensanitasi payload XSS pada notes saat requestLoan menyimpan ke database", async () => {
      mockSelectCounts([0, 0, 1]);
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        status: "available",
        collectionType: { code: "S", canBeBorrowed: true },
      });
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "collection-1",
        collectionType: { code: "S", canBeBorrowed: true },
      });
      const valuesMock = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            id: "loan-xss",
            memberId: "member-1",
            itemId: "item-1",
            status: "pending",
          },
        ]),
      });
      (db.insert as any).mockReturnValueOnce({ values: valuesMock });

      await loanService.requestLoan(
        "member-1",
        "collection-1",
        undefined,
        undefined,
        '<script>alert("xss")</script>Catatan penting'
      );

      const insertedValues = valuesMock.mock.calls[0][0];
      expect(insertedValues.notes).not.toContain("<script>");
      expect(insertedValues.notes).toContain("Catatan penting");
    });
  });
});
