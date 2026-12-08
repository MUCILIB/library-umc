import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { LoanController } from "../controller/loan.controller";
import { LoanService } from "../service/loan.service";
import { MemberService } from "../../member/service/member.service";

vi.mock("../../audit/service/audit.service", () => ({
  default: {
    createLog: vi.fn().mockResolvedValue(undefined),
  },
}));

// ============================================================
// SETUP: Express App Palsu untuk Controller Testing
// ============================================================
const app = express();
app.use(express.json());

const loanController = new LoanController();

// Route palsu — kita bypass middleware auth dengan menyuntikkan req.user secara manual
app.post("/loans/request", (req, res) => {
  (req as any).user = { id: "user-student-1", role: "student" };
  loanController.createRequest(req, res, (() => undefined) as any);
});

app.post("/loans/:requestId/approve", (req, res) => {
  (req as any).user = { id: "admin-1", role: "super_admin" };
  loanController.approveLoan(req, res, ((error: unknown) => {
    if (error instanceof Error) {
      return res.status(500).json({
        success: false,
        message: error.message,
        data: null,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unknown error",
      data: null,
    });
  }) as any);
});

app.post("/loans/:requestId/reject", (req, res) => {
  (req as any).user = { id: "admin-1", role: "super_admin" };
  loanController.rejectLoan(req, res, (() => undefined) as any);
});

app.post("/loans/:loanId/return", (req, res) => {
  (req as any).user = { id: "admin-1", role: "super_admin" };
  loanController.returnLoan(req, res, (() => undefined) as any);
});

app.post("/loans/:id/cancel", (req, res) => {
  (req as any).user = { id: "user-student-1", role: "student" };
  loanController.cancelLoan(req, res, (() => undefined) as any);
});

app.get("/loans", (req, res) => {
  (req as any).user = { id: "admin-1", role: "super_admin" };
  loanController.getAllLoans(req, res, (() => undefined) as any);
});

app.get("/loans/:loanId/return-receipt", (req, res) => {
  (req as any).user = { id: "user-student-1", role: "student" };
  loanController.downloadReturnReceiptPdf(req, res, (() => undefined) as any);
});

app.get("/loans/:loanId/return-signature", (req, res) => {
  const role = (req.headers["x-test-role"] as string) || "student";
  const userId = (req.headers["x-test-user"] as string) || "user-student-1";
  (req as any).user = { id: userId, role };
  loanController.getReturnSignatureEvidence(req, res, (() => undefined) as any);
});

// Route untuk simulasi request tanpa role admin (untuk test Forbidden)
app.post("/loans/:requestId/approve-noadmin", (req, res) => {
  (req as any).user = { id: "student-1", role: "student" }; // role salah!
  loanController.approveLoan(req, res, (() => undefined) as any);
});

// ============================================================
// TEST SUITE
// ============================================================
describe("LoanController Unit Tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // ==========================================================
  // POST /loans/request
  // ==========================================================
  describe("POST /loans/request", () => {
    // 🔴 RED CASE: Validasi Zod gagal — bibliographyId kosong
    it("harus return 400 jika body tidak mengandung bibliographyId", async () => {
      const response = await request(app).post("/loans/request").send({}); // body kosong

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
      expect(response.body.data.fieldErrors).toHaveProperty("bibliographyId");
    });

    // 🟢 GREEN CASE: Request berhasil
    it("harus return 200 ketika request pinjaman berhasil dibuat", async () => {
      const mockLoan = {
        id: "loan-xyz",
        memberId: "member-1",
        itemId: "item-abc",
        status: "pending",
        qrCodeUrl: "mock-qr",
      };

      // Mock MemberService.getBorrowEligibilityByUserId
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);

      // Mock requestLoan agar mengembalikan loan palsu
      vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce(
        mockLoan as any,
      );

      const response = await request(app)
        .post("/loans/request")
        .send({ bibliographyId: "biblio-abc" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe("pending");
    });

    // 🔴 RED CASE: Member profile belum dibuat
    it("harus return 400 jika member profile belum ditemukan", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: false,
        message: "Profil member belum tersedia",
        data: null,
      } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({ bibliographyId: "biblio-abc" });

      expect(response.status).toBe(400);
      expect(response.body.message).toContain("Profil member belum tersedia");
    });

    it("harus return 400 jika dueDate dimanipulasi ke 2077 tanpa mengirim loanDate (bypass proxy)", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);
      vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce({ id: "loan-1" } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({ bibliographyId: "biblio-abc", dueDate: "2077-12-31" });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
    });

    it("harus return 400 jika loanDate dimanipulasi ke masa lalu (2000-01-01)", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);
      vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce({ id: "loan-1" } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({
          bibliographyId: "biblio-abc",
          loanDate: "2000-01-01",
          dueDate: "2000-01-08",
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
    });

    it("harus return 400 jika format tanggal tidak valid secara kalender (2026-02-30)", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);
      vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce({ id: "loan-1" } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({
          bibliographyId: "biblio-abc",
          loanDate: "2026-02-30",
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
    });

    it("harus mensanitasi tag HTML dan payload XSS pada parameter notes sebelum diteruskan ke service", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);

      const spy = vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce({
        id: "loan-safe",
        status: "pending",
      } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({
          bibliographyId: "biblio-abc",
          notes: 'Pinjam <script>alert("xss")</script> <img src=x onerror=alert(1)> segera',
        });

      expect(response.status).toBe(200);
      const passedNotes = spy.mock.calls[0]?.[4];
      expect(passedNotes).toBeDefined();
      expect(passedNotes).not.toContain("<script>");
      expect(passedNotes).not.toContain("<");
      expect(passedNotes).not.toContain(">");
    });

    it("harus return 400 jika panjang notes melebihi 500 karakter", async () => {
      vi.spyOn(
        MemberService.prototype,
        "getBorrowEligibilityByUserId",
      ).mockResolvedValueOnce({
        success: true,
        message: "Eligible",
        data: { memberId: "member-1", cardStatus: "active", cardNumber: "UMCLIB-001" },
      } as any);
      vi.spyOn(LoanService.prototype, "requestLoan").mockResolvedValueOnce({ id: "loan-1" } as any);

      const response = await request(app)
        .post("/loans/request")
        .send({
          bibliographyId: "biblio-abc",
          notes: "a".repeat(501),
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
    });
  });

  // ==========================================================
  // POST /loans/:requestId/approve
  // ==========================================================
  describe("POST /loans/:requestId/approve", () => {
    // 🔴 RED CASE: Role bukan admin
    it("harus return 403 jika user bukan super_admin atau staff", async () => {
      const response = await request(app).post(
        "/loans/loan-xyz/approve-noadmin",
      );

      expect(response.status).toBe(403);
      expect(response.body.message).toContain("Admin");
    });

    // 🟢 GREEN CASE: Approve berhasil oleh admin
    it("harus return 200 ketika admin berhasil menyetujui pinjaman", async () => {
      vi.spyOn(LoanService.prototype, "approveLoan").mockResolvedValueOnce({
        message:
          "Peminjaman berhasil disetujui, email notifikasi telah dikirim.",
      });

      const response = await request(app).post("/loans/loan-xyz/approve");

      expect(response.status).toBe(200);
      expect(response.body.message).toContain("diapprove");
    });

    // 🔴 RED CASE: Pinjaman tidak ditemukan → service throw Error
    it("harus return 400 dengan pesan error jika pinjaman tidak ditemukan", async () => {
      vi.spyOn(LoanService.prototype, "approveLoan").mockRejectedValueOnce(
        new Error("Data peminjaman tidak ditemukan"),
      );

      const response = await request(app).post("/loans/loan-tidak-ada/approve");

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Data peminjaman tidak ditemukan");
    });
  });

  // ==========================================================
  // POST /loans/:loanId/return
  // ==========================================================
  describe("POST /loans/:loanId/return", () => {
    // 🟢 GREEN CASE: Pengembalian tepat waktu
    it("harus return 200 dengan pesan tepat waktu jika tidak terlambat", async () => {
      vi.spyOn(LoanService.prototype, "returnLoan").mockResolvedValueOnce({
        success: true,
        message: "Buku telah berhasil dikembalikan tepat waktu.",
      });

      const response = await request(app).post("/loans/loan-xyz/return");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain("Buku berhasil dikembalikan");
      expect(response.body.data.message).toContain("tepat waktu");
    });

    // ⭐ TEST KRITIS: Pengembalian terlambat harus ada info denda di response
    it("⭐ harus return 200 dengan pesan DENDA jika pengembalian terlambat", async () => {
      vi.spyOn(LoanService.prototype, "returnLoan").mockResolvedValueOnce({
        success: true,
        message:
          "Buku dikembalikan, namun terlambat 3 hari. Dikenakan denda sebesar Rp 1.500.",
      });

      const response = await request(app).post("/loans/loan-xyz/return");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain("Buku berhasil dikembalikan");
      expect(response.body.data.message).toContain("terlambat");
      expect(response.body.data.message).toContain("denda");
    });
  });

  // ==========================================================
  // GET /loans (Admin)
  // ==========================================================
  describe("GET /loans", () => {
    // 🟢 GREEN CASE: Get all loans berhasil
    it("harus return 200 dengan list data pinjaman", async () => {
      const mockLoans = [
        { id: "loan-1", status: "pending" },
        { id: "loan-2", status: "approved" },
      ];

      vi.spyOn(LoanService.prototype, "getAllLoans").mockResolvedValueOnce({
        success: true,
        message: "OK",
        data: mockLoans,
      } as any);

      const response = await request(app).get("/loans");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
    });

    // 🔴 RED CASE: Query parameter status tidak valid
    it("harus return 400 jika status query param bukan nilai yang valid", async () => {
      const response = await request(app).get("/loans?status=invalid-status");

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Validation Error");
    });
  });

  // ==========================================================
  // POST /loans/:id/cancel
  // ==========================================================
  describe("POST /loans/:id/cancel", () => {
    it("harus return 200 ketika member berhasil membatalkan pemesanan", async () => {
      vi.spyOn(LoanService.prototype, "getMemberIdByUserId").mockResolvedValueOnce(
        "member-1"
      );
      vi.spyOn(LoanService.prototype, "cancelLoan").mockResolvedValueOnce({
        id: "loan-xyz",
        status: "rejected",
      } as any);

      const response = await request(app).post("/loans/loan-xyz/cancel");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain("berhasil dibatalkan");
    });

    it("harus return 400 jika status peminjaman tidak bisa dibatalkan", async () => {
      vi.spyOn(LoanService.prototype, "getMemberIdByUserId").mockResolvedValueOnce(
        "member-1"
      );
      vi.spyOn(LoanService.prototype, "cancelLoan").mockRejectedValueOnce(
        new Error("Hanya pemesanan dengan status pending yang dapat dibatalkan")
      );

      const response = await request(app).post("/loans/loan-xyz/cancel");

      expect(response.status).toBe(400);
      expect(response.body.message).toContain("status pending");
    });
  });

  // ==========================================================
  // GET /loans/:loanId/return-receipt & /return-signature
  // ==========================================================
  describe("Return Receipt & Signature Evidence (Ticket 4)", () => {
    it("downloadReturnReceiptPdf sets Content-Disposition resi_pengembalian_<no-resi>_<nim>.pdf", async () => {
      vi.spyOn(LoanService.prototype, "getLoanById").mockResolvedValueOnce({
        id: "loan-uuid-1234",
        returnReceiptNo: "BA-RET-20261129-9001",
        member: { nimNidn: "230511088" },
      } as any);
      vi.spyOn(LoanService.prototype, "generateReturnReceiptPdf").mockImplementationOnce(
        async (_loanId, res) => {
          res.end(Buffer.from("%PDF-1.4"));
        }
      );

      const response = await request(app).get("/loans/loan-uuid-1234/return-receipt");
      expect(response.status).toBe(200);
      expect(response.headers["content-disposition"]).toBe(
        'attachment; filename="resi_pengembalian_ba-ret-20261129-9001_230511088.pdf"'
      );
    });

    it("getReturnSignatureEvidence streams image for loan owner and denies unrelated student", async () => {
      vi.spyOn(LoanService.prototype, "getLoanById").mockResolvedValueOnce({
        id: "loan-sig-1",
        returnStaffSignature: "evidence/ttd_ba-ret-20261129-9001_20261129-111500.png",
        member: { userId: "user-student-1" },
      } as any);
      vi.spyOn(LoanService.prototype, "readSignatureEvidenceBuffer").mockResolvedValueOnce({
        buffer: Buffer.from("png-binary"),
        contentType: "image/png",
      });

      const okRes = await request(app).get("/loans/loan-sig-1/return-signature");
      expect(okRes.status).toBe(200);
      expect(okRes.headers["content-type"]).toContain("image/png");

      vi.spyOn(LoanService.prototype, "getLoanById").mockResolvedValueOnce({
        id: "loan-sig-1",
        returnStaffSignature: "evidence/ttd_ba-ret-20261129-9001_20261129-111500.png",
        member: { userId: "user-student-1" },
      } as any);
      const forbiddenRes = await request(app)
        .get("/loans/loan-sig-1/return-signature")
        .set("x-test-user", "user-other")
        .set("x-test-role", "student");
      expect(forbiddenRes.status).toBe(403);
    });
  });

  describe("Banned Borrower Error Responses", () => {
    it("POST /loans/request mengembalikan 403 (bukan 500) jika akun pemustaka diblokir", async () => {
      vi.spyOn(MemberService.prototype, "getBorrowEligibilityByUserId").mockResolvedValueOnce({
        success: false,
        message: "Akun Anda telah diblokir dan tidak dapat mengakses layanan perpustakaan.",
        data: null,
      });

      const response = await request(app)
        .post("/loans/request")
        .send({ bibliographyId: "11111111-1111-4111-8111-111111111111" });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toMatch(/diblokir/i);
    });
  });
});
