import { API_BASE_URL } from "@/utils/api-config";
import { getAuthHeaders } from "@/api/client";

export interface DashboardUser {
  id: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  image: string | null;
  role: "super_admin" | "staff" | "student" | "lecturer" | string;
  banned: boolean;
  banReason?: string | null;
  banExpires?: string | null;
  createdAt: string;
  hasSyncedMember?: boolean;
  memberType?: string | null;
  nimNidn?: string | null;
  faculty?: string | null;
  studyProgram?: string | null;
  originRegion?: string | null;
  address?: string | null;
  institution?: string | null;
  phone?: string | null;
  cardStatus?:
    | "not_requested"
    | "pending"
    | "active"
    | "rejected"
    | "expired"
    | null;
  cardNumber?: string | null;
  cardRequestedAt?: string | null;
  cardApprovedAt?: string | null;
  cardExpiresAt?: string | null;
  cardRenewalStatus?: string | null;
  memberId?: string | null;
  cardRejectedAt?: string | null;
  cardRejectedReason?: string | null;
}

export interface DashboardUserDetail extends DashboardUser {
  updatedAt?: string;
  cardRenewalRequestedAt?: string | null;
  loanSummary: {
    totalLoans: number;
    activeLoans: number;
    returnedLoans: number;
  };
  recentLoans: Array<{
    id: string;
    status: string;
    loanDate: string;
    dueDate: string;
    returnDate: string | null;
    itemCode: string | null;
    bookTitle: string | null;
  }>;
}

export interface UpdateUserDetailPayload {
  name?: string;
  nimNidn?: string | null;
  faculty?: string | null;
  studyProgram?: string | null;
  originRegion?: string | null;
  address?: string | null;
  institution?: string | null;
  phone?: string | null;
}

export interface PendingMemberCardRequest {
  id: string;
  userId: string;
  memberType: "student" | "lecturer" | "staff" | "super_admin";
  nimNidn: string | null;
  faculty: string | null;
  phone: string | null;
  cardStatus: "pending";
  cardNumber: string | null;
  cardRequestedAt: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    role: string;
  };
}

const jsonOrThrow = async (res: Response) => {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.message) msg = errData.message;
    } catch {
      // Non-JSON response (e.g. 502 Bad Gateway / HTML error page)
    }
    throw new Error(msg);
  }
  return await res.json();
};

export const usersManagementService = {
  async createUser(payload: {
    name: string;
    email: string;
    password?: string;
    role: string;
    nimNidn?: string;
    faculty?: string;
    phone?: string;
  }) {
    const res = await fetch(`${API_BASE_URL}/api/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return jsonOrThrow(res);
  },

  async getUsers(): Promise<DashboardUser[]> {
    const res = await fetch(`${API_BASE_URL}/api/users/all`, {
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
      },
    });
    const data = await jsonOrThrow(res);
    return data.success && Array.isArray(data.data) ? data.data : [];
  },

  async updateRole(userId: string, role: string) {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}/role`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify({ role })
    });
    return jsonOrThrow(res);
  },

  async updateBanStatus(userId: string, banned: boolean, banReason?: string) {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}/ban`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify({ banned, banReason })
    });
    return jsonOrThrow(res);
  },

  async deleteUser(userId: string) {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
      },
    });
    return jsonOrThrow(res);
  },

  async syncMemberByUserId(userId: string) {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}/sync-member`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      }
    });
    return jsonOrThrow(res);
  },

  async issueMemberCard(
    userId: string,
    cardNumber?: string,
    options?: { cardExpiresAt?: string; durationDays?: number }
  ) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${userId}/card/issue`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({
          cardNumber,
          cardExpiresAt: options?.cardExpiresAt,
          durationDays: options?.durationDays,
        })
      }
    );
    return jsonOrThrow(res);
  },

  async getPendingCardRequests(
    limit = 100
  ): Promise<PendingMemberCardRequest[]> {
    const query = new URLSearchParams({ limit: String(limit) });
    const res = await fetch(
      `${API_BASE_URL}/api/members/cards/pending?${query.toString()}`,
      {
        credentials: "include",
        headers: {
          ...getAuthHeaders(),
        },
      }
    );
    const data = await jsonOrThrow(res);
    return data.success && Array.isArray(data.data) ? data.data : [];
  },

  async approveMemberCard(
    memberId: string,
    cardNumber?: string,
    options?: { cardExpiresAt?: string; durationDays?: number }
  ) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${memberId}/card/approve`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({
          cardNumber,
          cardExpiresAt: options?.cardExpiresAt,
          durationDays: options?.durationDays,
        }),
      }
    );
    return jsonOrThrow(res);
  },

  async updateCardExpiry(
    memberId: string,
    payload: { cardExpiresAt?: string; durationDays?: number }
  ) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${memberId}/card/expiry`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify(payload),
      }
    );
    return jsonOrThrow(res);
  },


  async rejectMemberCard(memberId: string, reason: string) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${memberId}/card/reject`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({ reason })
      }
    );
    return jsonOrThrow(res);
  },

  async getPendingCardRenewals(limit = 100): Promise<PendingMemberCardRequest[]> {
    const query = new URLSearchParams({ limit: String(limit) });
    const res = await fetch(
      `${API_BASE_URL}/api/members/cards/renewals/pending?${query.toString()}`,
      {
        credentials: "include",
        headers: {
          ...getAuthHeaders(),
        },
      }
    );
    const data = await jsonOrThrow(res);
    return data.success && Array.isArray(data.data) ? data.data : [];
  },

  async approveCardRenewal(memberId: string, durationDays = 365) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${memberId}/card/renew/approve`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({ durationDays })
      }
    );
    return jsonOrThrow(res);
  },

  async rejectCardRenewal(memberId: string, reason: string) {
    const res = await fetch(
      `${API_BASE_URL}/api/members/${memberId}/card/renew/reject`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({ reason })
      }
    );
    return jsonOrThrow(res);
  },

  async getMembers(): Promise<any[]> {
    const res = await fetch(`${API_BASE_URL}/api/members`, {
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
      },
    });
    const data = await jsonOrThrow(res);
    return data.success && Array.isArray(data.data) ? data.data : [];
  },

  async getUserDetail(userId: string): Promise<DashboardUserDetail> {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}/detail`, {
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
      },
    });
    const data = await jsonOrThrow(res);
    if (!data.success || !data.data) {
      throw new Error(data.message || "Gagal mengambil detail pengguna");
    }
    return data.data;
  },

  async updateUserDetail(
    userId: string,
    payload: UpdateUserDetailPayload
  ): Promise<DashboardUserDetail> {
    const res = await fetch(`${API_BASE_URL}/api/users/${userId}/detail`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const data = await jsonOrThrow(res);
    if (!data.success || !data.data) {
      throw new Error(data.message || "Gagal memperbarui detail pengguna");
    }
    return data.data;
  }
};
