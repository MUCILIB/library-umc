import { API_BASE_URL } from "@/utils/api-config";
import { getAuthHeaders } from "@/api/client";

export interface Loan {
  id: string;
  requestId?: string;
  itemId: string;
  memberId: string;
  memberName?: string;
  memberNim?: string;
  bibliographyTitle?: string;
  bibliographyAuthor?: string;
  loanDate: string;
  dueDate: string;
  returnDate?: string;
  returnStaffName?: string;
  returnStaffSignature?: string;
  returnCondition?: "good" | "damaged" | "lost";
  returnReceiptNo?: string;
  status: "pending" | "approved" | "rejected" | "returned" | "extended";
  extensionStatus?: "none" | "pending" | "approved" | "rejected";
  extendCount: number;
  returnRequests?: Array<{ id: string; status: "pending" | "approved" }>;
  requestDate?: string;
  approvedBy?: string;
  createdAt?: string;
  updatedAt?: string;
  verificationExpiresAt?: string;
  notes?: string;
  rejectReason?: string;
  fine?: number;
  verificationToken?: string;
  qrCodeUrl?: string;
  member?: Record<string, unknown>;
  item?: {
    id: string;
    itemCode?: string;
    barcode?: string;
    uniqueCode?: string;
    locationId?: number;
    location?: {
      id?: number;
      room?: string;
      rack?: string;
      shelf?: string;
    };
    bibliographyId: string;
    status: string;
    bibliography: {
      id: string;
      title: string;
      author?: string;
      sor?: string;
      image?: string;
      callNumber?: string;
      classification?: string;
      authors?: Array<{ id?: number; name: string }>;
      bibliographyAuthors?: Array<{ author?: { name: string } }>;
    };
  } & Record<string, unknown>;
}

class LoanService {
  private baseUrl = API_BASE_URL;

  private getHeaders(customHeaders: Record<string, string> = {}): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
      ...customHeaders,
    };
  }

  // POST /loans/request - Request a book loan (Member)
  async requestLoan(data: {
    memberId: string;
    bibliographyId: string;
    itemId?: string;
    loanDate: string;
    dueDate: string;
    notes?: string;
  }): Promise<Loan> {
    const response = await fetch(`${this.baseUrl}/api/loans/request`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include",
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal mengajukan peminjaman");
    return result.data;
  }

  // POST /loans/direct - Direct loan on-site by Staff/Admin
  async createDirectLoan(payload: {
    memberIdentifier: string;
    itemIdentifier: string;
    durationDays?: number;
    loanDate?: string;
    dueDate?: string;
    notes?: string;
  }): Promise<Loan> {
    const response = await fetch(`${this.baseUrl}/api/loans/direct`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.message || "Gagal memproses peminjaman langsung");
    }
    return result.data;
  }


  // GET /loans - Get all loans (Admin)
  async getAllLoans(params?: {
    status?: string;
    memberId?: string;
    itemId?: string;
  }): Promise<Loan[]> {
    const queryParams = new URLSearchParams();
    if (params?.status) queryParams.append("status", params.status);
    if (params?.memberId) queryParams.append("memberId", params.memberId);
    if (params?.itemId) queryParams.append("itemId", params.itemId);

    const url = `${this.baseUrl}/api/loans${queryParams.toString() ? `?${queryParams}` : ""}`;
    const response = await fetch(url, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal memuat data peminjaman");
    return result.data;
  }

  // GET /loans/history - Get my loan history (Member)
  async getMyLoanHistory(): Promise<Loan[]> {
    const response = await fetch(`${this.baseUrl}/api/loans/history`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });

    let result: { success?: boolean; message?: string; data?: Loan[] } | null =
      null;
    try {
      result = await response.json();
    } catch {
      throw new Error(
        "Respon server tidak valid saat memuat riwayat peminjaman"
      );
    }

    if (!response.ok || !result?.success) {
      throw new Error(result?.message || "Gagal memuat riwayat peminjaman");
    }

    return Array.isArray(result.data) ? result.data : [];
  }

  // POST /loans/{requestId}/approve - Approve loan (Admin)
  async approveLoan(requestId: string, notes?: string): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/api/loans/${requestId}/approve`,
      {
        method: "POST",
        headers: this.getHeaders(),
        credentials: "include",
        body: JSON.stringify({ notes })
      }
    );
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal menyetujui peminjaman");
  }

  // POST /loans/{requestId}/reject - Reject loan (Admin)
  async rejectLoan(requestId: string, reason: string): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/api/loans/${requestId}/reject`,
      {
        method: "POST",
        headers: this.getHeaders(),
        credentials: "include",
        body: JSON.stringify({ reason })
      }
    );
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal menolak peminjaman");
  }

  // POST /loans/{loanId}/return-request - Member creates a return request
  async createReturnRequest(loanId: string): Promise<{ success: boolean; message: string; data: unknown }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/return-request`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Gagal mengajukan pengembalian");
    return result;
  }

  // GET /loans/return-requests/pending - Admin gets pending return requests
  async getPendingReturnRequests(): Promise<any[]> {
    const response = await fetch(`${this.baseUrl}/api/loans/return-requests/pending`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Gagal memuat permintaan pengembalian");
    return result.data;
  }

  // GET /loans/{loanId} - Get loan by ID
  async getLoanById(loanId: string): Promise<Loan> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Gagal memuat detail peminjaman");
    return result.data;
  }

  // POST /loans/{loanId}/return - Direct return by librarian
  async returnLoan(
    loanId: string,
    payload?: { condition?: string; staffName?: string; signature?: string; notes?: string }
  ): Promise<{ success: boolean; message: string; data?: any }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/return`, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify(payload || {}),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Gagal mengembalikan buku");
    return result;
  }

  // POST /loans/return-requests/{requestId}/approve - Admin approves return request
  async approveReturnRequest(
    requestId: string,
    payload?: { condition?: string; staffName?: string; signature?: string; notes?: string }
  ): Promise<any> {
    const response = await fetch(`${this.baseUrl}/api/loans/return-requests/${requestId}/approve`, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify(payload || {}),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Gagal menyetujui pengembalian");
    return result;
  }

  // GET /loans/{loanId}/return-receipt - Download Return Receipt PDF
  async downloadReturnReceiptPdf(loanId: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/return-receipt`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      const errJson = await response.json().catch(() => null);
      throw new Error(errJson?.message || "Gagal mengunduh tanda terima pengembalian PDF");
    }
    const disposition = response.headers?.get?.("Content-Disposition") || "";
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;\s]+)/i);
    const plainMatch = disposition.match(/filename="?([^";\n]+)"?/i);
    const filename =
      (utf8Match?.[1] ? decodeURIComponent(utf8Match[1].replace(/["']/g, "")) : null) ||
      plainMatch?.[1]?.trim() ||
      `resi_pengembalian_ba-ret-${loanId.slice(0, 8).toLowerCase()}_anggota.pdf`;

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }


  // GET /loans/verify/{token} - Verify loan token
  async verifyLoanToken(token: string): Promise<unknown> {
    const response = await fetch(`${this.baseUrl}/api/loans/verify/${token}`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const result = await response.json();
    if (!result.success) throw new Error(result.message || "Token tidak valid");
    return result.data;
  }

  // POST /api/loans/{loanId}/extend - Request extension (Member)
  async extendLoan(
    loanId: string
  ): Promise<{ success: boolean; message: string; data: unknown }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/extend`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal mengajukan perpanjangan");
    return result;
  }

  // POST /api/loans/{loanId}/approve-extension - Approve extension (Admin)
  async approveExtension(
    loanId: string
  ): Promise<{ success: boolean; message: string; data: unknown }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/approve-extension`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal menyetujui perpanjangan");
    return result;
  }

  // POST /api/loans/{loanId}/reject-extension - Reject extension (Admin)
  async rejectExtension(
    loanId: string
  ): Promise<{ success: boolean; message: string; data: unknown }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/reject-extension`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal menolak perpanjangan");
    return result;
  }

  // POST /api/loans/{loanId}/cancel - Cancel pending booking (Member)
  async cancelLoan(loanId: string): Promise<{ success: boolean; message: string; data?: unknown }> {
    const response = await fetch(`${this.baseUrl}/api/loans/${loanId}/cancel`, {
      method: "POST",
      headers: this.getHeaders(),
      credentials: "include"
    });
    const result = await response.json();
    if (!result.success)
      throw new Error(result.message || "Gagal membatalkan peminjaman");
    return result;
  }
}

export default new LoanService();
