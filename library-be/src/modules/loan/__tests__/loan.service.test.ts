import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoanService } from "../service/loan.service";
import { db } from "../../../db";
import {
  bibliographies,
  items as itemsTable,
  loans as loansTable,
  reservations as reservationsTable,
} from "../../../db/schema";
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

const { saveEvidenceMock, readEvidenceMock } = vi.hoisted(() => ({
  saveEvidenceMock: vi.fn().mockImplementation(async (filename: string) => `evidence/${filename}`),
  readEvidenceMock: vi.fn().mockResolvedValue(Buffer.from("png-bytes")),
}));

vi.mock("../../repository/service/storage.service", () => ({
  evidenceStorageService: {
    save: saveEvidenceMock,
    read: readEvidenceMock,
    resolveKey: (filename: string) => `evidence/${filename}`,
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

function createTxForStockSync(
  availableCount = 0,
  opts?: {
    lockedItem?: Record<string, any> | null;
    conflictingLoans?: Array<Record<string, any>>;
  }
) {
  let itemSelectCount = 0;
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn().mockImplementation((fields?: any) => ({
      from: vi.fn().mockImplementation((table: unknown) => {
        if (table === bibliographies) {
          return {
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([{ id: "bib-1" }]),
            }),
          };
        }
        if (table === loansTable) {
          return {
            where: vi.fn().mockResolvedValue(opts?.conflictingLoans ?? []),
          };
        }
        if (table === itemsTable) {
          itemSelectCount += 1;
          // Jika memilih count(*) -> syncCollectionAvailableStock
          if (fields && "count" in fields) {
            return {
              where: vi.fn().mockResolvedValue([{ count: availableCount }]),
            };
          }
          // Jika lock item row FOR UPDATE
          const lockedRow =
            opts && "lockedItem" in opts
              ? opts.lockedItem
              : itemSelectCount === 1
                ? { id: "item-1", itemCode: "S-2026-0001-c1", status: "available", bibliographyId: "bib-1" }
                : null;
          return {
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue(lockedRow ? [lockedRow] : []),
            }),
          };
        }
        return {
          where: vi.fn().mockResolvedValue([]),
        };
      }),
    })),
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

function createRequestLoanTx(opts?: {
  directItems?: Array<Record<string, any>>;
  candidateItems?: Array<Record<string, any>>;
  busyLoans?: Array<Record<string, any>>;
  waitingResCount?: number;
  maintenanceItem?: Record<string, any> | null;
  bib?: Record<string, any> | null;
  itemWithCt?: Record<string, any> | null;
  insertedLoan?: Record<string, any>;
  insertError?: unknown;
}) {
  let itemSelectCalls = 0;
  const valuesMock = vi.fn().mockReturnValue({
    returning: opts?.insertError
      ? vi.fn().mockRejectedValue(opts.insertError)
      : vi.fn().mockResolvedValue([
          opts?.insertedLoan ?? {
            id: "loan-1",
            memberId: "member-1",
            itemId: "item-1",
            status: "pending",
            verificationToken: "token-1",
          },
        ]),
  });

  const tx = {
    select: vi.fn().mockImplementation(() => ({
      from: vi.fn().mockImplementation((table: unknown) => {
        if (table === itemsTable) {
          itemSelectCalls += 1;
          const rows =
            itemSelectCalls === 1
              ? (opts?.directItems ?? [])
              : (opts?.candidateItems ?? []);
          return {
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue(rows),
            }),
          };
        }
        if (table === reservationsTable) {
          return {
            where: vi.fn().mockResolvedValue([{ count: opts?.waitingResCount ?? 0 }]),
          };
        }
        if (table === loansTable) {
          return {
            where: vi.fn().mockResolvedValue(opts?.busyLoans ?? []),
          };
        }
        return {
          where: vi.fn().mockResolvedValue([]),
        };
      }),
    })),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
    insert: vi.fn().mockReturnValue({ values: valuesMock }),
    query: {
      items: {
        findFirst: vi
          .fn()
          .mockImplementation(() =>
            Promise.resolve(
              opts?.maintenanceItem !== undefined
                ? opts.maintenanceItem
                : opts?.itemWithCt !== undefined
                  ? opts.itemWithCt
                  : { id: "item-1", collectionType: { code: "S", canBeBorrowed: true } }
            )
          ),
      },
      bibliographies: {
        findFirst: vi.fn().mockResolvedValue(
          opts?.bib !== undefined
            ? opts.bib
            : { id: "collection-1", collectionType: { code: "S", canBeBorrowed: true } }
        ),
      },
    },
    _valuesMock: valuesMock,
  };

  return tx;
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
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [],
        maintenanceItem: null,
        waitingResCount: 0,
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-1", "collection-1"),
      ).rejects.toThrowError("Buku ini sedang tidak tersedia untuk dipinjam");
    });

    it("throw jika buku termasuk klasifikasi referensi R (hanya dibaca di tempat)", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [{ id: "item-1", status: "available", bibliographyId: "collection-1" }],
        itemWithCt: { id: "item-1", collectionType: { code: "R", canBeBorrowed: false } },
        bib: { id: "collection-1", collectionType: { code: "R", canBeBorrowed: false } },
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-1", "collection-1"),
      ).rejects.toThrowError("Buku ini termasuk koleksi Referensi (R)");
    });

    it("sukses membuat loan pending dan qrCodeUrl", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [{ id: "item-1", status: "available", bibliographyId: "collection-1" }],
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      const result = await loanService.requestLoan("member-1", "collection-1");

      expect(result.status).toBe("pending");
      expect(result.qrCodeUrl).toContain("data:image");
    });

    it("throw jika durasi peminjaman mandiri melebihi 7 hari", async () => {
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
      expect(saveEvidenceMock).toHaveBeenCalledWith(
        expect.stringMatching(/^ttd_ba-ret-.*_\d{8}-\d{6}\.png$/),
        expect.any(Buffer),
        "image/png"
      );
      expect(updatedLoanData.returnStaffSignature).toMatch(
        /^evidence\/ttd_ba-ret-.*_\d{8}-\d{6}\.png$/
      );
    });

    it("mendukung membaca signature lama berformat base64 data URI maupun key S3 evidence", async () => {
      const legacy = await loanService.readSignatureEvidenceBuffer(
        "data:image/png;base64,aGVsbG8="
      );
      expect(legacy).not.toBeNull();
      expect(legacy?.contentType).toBe("image/png");
      expect(legacy?.buffer.toString()).toBe("hello");

      readEvidenceMock.mockResolvedValueOnce(Buffer.from("s3-png-binary"));
      const archived = await loanService.readSignatureEvidenceBuffer(
        "evidence/ttd_ba-ret-20261129-1234_20261129-111500.png"
      );
      expect(readEvidenceMock).toHaveBeenCalledWith(
        "evidence/ttd_ba-ret-20261129-1234_20261129-111500.png"
      );
      expect(archived?.contentType).toBe("image/png");
      expect(archived?.buffer.toString()).toBe("s3-png-binary");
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
      const tx = createRequestLoanTx({
        directItems: [
          {
            id: "item-maint-1",
            itemCode: "S-2026-10001-c1",
            bibliographyId: "bib-1",
            status: "maintenance",
          },
        ],
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-1", "item-maint-1")
      ).rejects.toThrowError(/sedang diperbaiki/i);
    });

    it("menolak requestLoan jika tidak ada item available dan buku sedang dalam perbaikan", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [],
        maintenanceItem: {
          id: "item-maint-2",
          bibliographyId: "bib-1",
          status: "maintenance",
        },
        waitingResCount: 0,
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-1", "bib-1")
      ).rejects.toThrowError(/dalam perbaikan/i);
    });

    it("menolak approveLoan jika item berubah status menjadi maintenance", async () => {
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(0, {
          lockedItem: {
            id: "item-maint-3",
            itemCode: "S-2026-10002-c1",
            status: "maintenance",
            bibliographyId: "bib-1",
          },
        });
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
      const tx = createRequestLoanTx({
        directItems: [
          {
            id: "item-c2",
            itemCode: "S-2026-10001-c2",
            bibliographyId: "bib-1",
            status: "loaned",
          },
        ],
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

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
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [{ id: "item-1", status: "available", bibliographyId: "collection-1" }],
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await loanService.requestLoan(
        "member-1",
        "collection-1",
        undefined,
        undefined,
        '<script>alert("xss")</script>Catatan penting'
      );

      const insertedValues = tx._valuesMock.mock.calls[0][0];
      expect(insertedValues.notes).not.toContain("<script>");
      expect(insertedValues.notes).toContain("Catatan penting");
    });
  });

  describe("single borrower per exemplar enforcement (Ticket 2)", () => {
    it("menolak requestLoan via bibliographyId jika semua salinan available ternyata sedang berstatus pending oleh peminjam lain", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [
          {
            id: "item-1",
            itemCode: "S-2026-0001-c1",
            bibliographyId: "bib-1",
            status: "available",
          },
        ],
        busyLoans: [
          {
            itemId: "item-1",
          },
        ],
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-2", "bib-1")
      ).rejects.toThrowError(/sedang dalam proses peminjaman|tidak tersedia/i);
    });

    it("memilih salinan bebas kedua jika salinan pertama sedang berstatus pending oleh peminjam lain", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [
          { id: "item-1", itemCode: "S-01-c1", bibliographyId: "bib-1", status: "available" },
          { id: "item-2", itemCode: "S-01-c2", bibliographyId: "bib-1", status: "available" },
        ],
        busyLoans: [{ itemId: "item-1" }],
        insertedLoan: { id: "loan-2", itemId: "item-2", status: "pending" },
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      const res = await loanService.requestLoan("member-2", "bib-1");
      expect(tx._valuesMock.mock.calls[0][0].itemId).toBe("item-2");
      expect(res.itemId).toBe("item-2");
    });

    it("menangani unique constraint conflict PostgreSQL (23505) secara elegan saat race condition", async () => {
      mockSelectCounts([0]);
      const tx = createRequestLoanTx({
        directItems: [],
        candidateItems: [{ id: "item-1", itemCode: "S-01-c1", bibliographyId: "bib-1", status: "available" }],
        busyLoans: [],
        insertError: { code: "23505" },
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.requestLoan("member-2", "bib-1")
      ).rejects.toThrowError(/sedang dalam proses peminjaman|dipinjam oleh pemustaka lain/i);
    });

    it("menolak createDirectLoan jika eksemplar sedang dalam proses booking pending oleh peminjam lain", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-2",
        cardStatus: "active",
        cardNumber: "UMCLIB-2026-0002",
        cardExpiresAt: "2099-12-31T00:00:00.000Z",
        user: { name: "Mahasiswa B" },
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
        id: "item-locked",
        itemCode: "S-2026-00001-c1",
        status: "available",
        bibliographyId: "bib-1",
        collectionType: { code: "S", canBeBorrowed: true },
        bibliography: { collectionType: { code: "S", canBeBorrowed: true } },
      });
      (db.transaction as any).mockImplementationOnce(async (cb: any) => {
        const tx = createTxForStockSync(1, {
          lockedItem: {
            id: "item-locked",
            itemCode: "S-2026-00001-c1",
            status: "available",
            bibliographyId: "bib-1",
          },
          conflictingLoans: [
            {
              id: "loan-pending-1",
              itemId: "item-locked",
              status: "pending",
              memberId: "mem-1",
            },
          ],
        });
        return cb(tx);
      });

      await expect(
        loanService.createDirectLoan("staff-1", {
          memberIdentifier: "22010200",
          itemIdentifier: "S-2026-00001-c1",
        })
      ).rejects.toThrowError(/sedang dalam proses peminjaman|dipinjam/i);
    });
  });

  describe("Banned Borrower Protections", () => {
    it("requestLoan menolak peminjaman jika akun pemustaka berstatus banned", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-banned",
        userId: "user-banned",
        cardStatus: "active",
        user: { id: "user-banned", banned: true, banReason: "Akun diblokir admin" },
      });

      await expect(
        loanService.requestLoan("mem-banned", "bib-1")
      ).rejects.toThrowError(/diblokir/i);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it("createDirectLoan menolak peminjaman langsung jika akun pemustaka berstatus banned", async () => {
      (db.query.members.findFirst as any).mockResolvedValueOnce({
        id: "mem-banned",
        userId: "user-banned",
        cardStatus: "active",
        cardNumber: "UMCLIB-BAD",
        user: { id: "user-banned", name: "Banned User", banned: true, banReason: "Telat berat" },
      });

      await expect(
        loanService.createDirectLoan("staff-1", {
          memberIdentifier: "UMCLIB-BAD",
          itemIdentifier: "S-2026-00001-c1",
        })
      ).rejects.toThrowError(/diblokir/i);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it("approveLoan menolak menyetujui pinjaman jika peminjam sudah di-ban sebelum persetujuan", async () => {
      const tx = {
        query: {
          loans: {
            findFirst: vi.fn().mockResolvedValueOnce({
              id: "loan-pending-ban",
              itemId: "item-1",
              memberId: "mem-banned",
              member: {
                id: "mem-banned",
                user: { id: "user-banned", name: "Banned User", banned: true, banReason: "Terblokir" },
              },
              item: { id: "item-1", status: "available", itemCode: "S-01", bibliographyId: "bib-1" },
            }),
          },
        },
        select: vi.fn(),
        update: vi.fn(),
      };
      (db.transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));

      await expect(
        loanService.approveLoan("loan-pending-ban", "admin-1")
      ).rejects.toThrowError(/diblokir/i);
    });

    it("requestExtension menolak perpanjangan jika peminjam berstatus banned", async () => {
      (db.query.loans.findFirst as any).mockResolvedValueOnce({
        id: "loan-ext-ban",
        memberId: "mem-banned",
        status: "approved",
        extensionStatus: "none",
        extendCount: 0,
        dueDate: addJakartaCalendarDays(getJakartaTodayStr(), 3),
        member: {
          id: "mem-banned",
          user: { id: "user-banned", banned: true, banReason: "Diblokir" },
        },
        item: { bibliographyId: "bib-1" },
      });

      await expect(
        loanService.requestExtension("loan-ext-ban", "mem-banned")
      ).rejects.toThrowError(/diblokir/i);
    });
  });
});
