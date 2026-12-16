import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import UserDetailPage from "../UserDetailPage";
import {
  usersManagementService,
  type DashboardUserDetail,
} from "@/services/dashboard/usersManagementService";
import { facultyApi, studyProgramApi } from "@/api/client";

const mockSuccessToast = vi.fn();
const mockErrorToast = vi.fn();

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({
    success: mockSuccessToast,
    error: mockErrorToast,
    info: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock("@/hooks/useRolePermissions", () => ({
  useRolePermissions: () => ({
    canEdit: () => true,
  }),
}));

vi.mock("@/services/dashboard/usersManagementService", () => ({
  usersManagementService: {
    getUserDetail: vi.fn(),
    updateUserDetail: vi.fn(),
  },
}));

vi.mock("@/api/client", () => ({
  facultyApi: {
    list: vi.fn().mockResolvedValue([
      { id: "fac-1", name: "Fakultas Teknik", code: "FT" },
    ]),
  },
  studyProgramApi: {
    list: vi.fn().mockResolvedValue([
      { id: "prodi-1", facultyId: "fac-1", name: "Teknik Informatika", degree: "S1" },
    ]),
  },
}));

const mockDetail: DashboardUserDetail = {
  id: "user-1",
  name: "Siti Aminah",
  email: "siti@umc.ac.id",
  emailVerified: true,
  image: null,
  role: "student",
  banned: false,
  banReason: null,
  banExpires: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  hasSyncedMember: true,
  memberId: "mem-1",
  memberType: "student",
  nimNidn: "230511099",
  faculty: "Fakultas Teknik",
  studyProgram: "Teknik Informatika",
  originRegion: "Cirebon",
  address: "Jl. Watubelah No. 12, Sumber",
  institution: null,
  phone: "081299988877",
  cardStatus: "active",
  cardNumber: "UMC-2026-099",
  cardRequestedAt: null,
  cardApprovedAt: "2026-01-05T00:00:00.000Z",
  cardExpiresAt: "2027-01-05T00:00:00.000Z",
  cardRenewalStatus: "none",
  cardRenewalRequestedAt: null,
  cardRejectedAt: null,
  cardRejectedReason: null,
  loanSummary: {
    totalLoans: 2,
    activeLoans: 1,
    returnedLoans: 1,
  },
  recentLoans: [
    {
      id: "loan-1",
      status: "approved",
      loanDate: "2026-02-01",
      dueDate: "2026-02-08",
      returnDate: null,
      itemCode: "INV-2026-001",
      bookTitle: "Pemrograman Web Lanjut",
    },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/dashboard/users/user-1"]}>
      <Routes>
        <Route path="/dashboard/users/:userId" element={<UserDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("UserDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usersManagementService.getUserDetail).mockResolvedValue(mockDetail);
    vi.mocked(usersManagementService.updateUserDetail).mockResolvedValue({
      ...mockDetail,
      address: "Jl. Tuparev No. 70, Cirebon",
    });
  });

  it("menampilkan detail lengkap user termasuk prodi, alamat, daerah asal, kartu, dan ringkasan pinjaman", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Siti Aminah" })).toBeInTheDocument();
    });

    expect(screen.getByText("siti@umc.ac.id")).toBeInTheDocument();
    expect(screen.getByText("230511099")).toBeInTheDocument();
    expect(screen.getByText("Fakultas Teknik")).toBeInTheDocument();
    expect(screen.getByText("Teknik Informatika")).toBeInTheDocument();
    expect(screen.getByText("Cirebon")).toBeInTheDocument();
    expect(screen.getByText("Jl. Watubelah No. 12, Sumber")).toBeInTheDocument();
    expect(screen.getByText("UMC-2026-099")).toBeInTheDocument();
    expect(screen.getByText("Pemrograman Web Lanjut")).toBeInTheDocument();
    expect(facultyApi.list).toHaveBeenCalled();
    expect(studyProgramApi.list).toHaveBeenCalled();
  });

  it("memungkinkan admin mengubah dan menyimpan alamat lengkap user", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Edit Detail User/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Edit Detail User/i }));

    const addressInput = screen.getByLabelText("Alamat Lengkap");
    fireEvent.change(addressInput, { target: { value: "Jl. Tuparev No. 70, Cirebon" } });

    fireEvent.click(screen.getByRole("button", { name: /Simpan Perubahan/i }));

    await waitFor(() => {
      expect(usersManagementService.updateUserDetail).toHaveBeenCalledWith(
        "user-1",
        expect.objectContaining({
          name: "Siti Aminah",
          studyProgram: "Teknik Informatika",
          address: "Jl. Tuparev No. 70, Cirebon",
        })
      );
      expect(mockSuccessToast).toHaveBeenCalled();
    });
  });

  it("menerapkan batas maxLength pada input edit detail user dan membatasi NIM hingga 20 digit", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Edit Detail User/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Edit Detail User/i }));

    const nameInput = screen.getByLabelText("Nama Lengkap *");
    const nimInput = screen.getByLabelText("NIM");
    const facultyInput = screen.getByLabelText("Fakultas");
    const prodiInput = screen.getByLabelText("Program Studi");
    const phoneInput = screen.getByLabelText("No. Telepon / WhatsApp");
    const addressInput = screen.getByLabelText("Alamat Lengkap");

    expect(nameInput).toHaveAttribute("maxLength", "100");
    expect(nimInput).toHaveAttribute("maxLength", "20");
    expect(facultyInput).toHaveAttribute("maxLength", "80");
    expect(prodiInput).toHaveAttribute("maxLength", "80");
    expect(phoneInput).toHaveAttribute("maxLength", "20");
    expect(addressInput).toHaveAttribute("maxLength", "255");

    // Paste angka lebih dari 20 digit akan dipotong otomatis ke 20 digit
    fireEvent.change(nimInput, { target: { value: "9".repeat(30) } });
    expect(nimInput).toHaveValue("9".repeat(20));

    // Fakultas melebihi 80 karakter ditolak saat submit
    fireEvent.change(facultyInput, { target: { value: "F".repeat(85) } });
    fireEvent.click(screen.getByRole("button", { name: /Simpan Perubahan/i }));

    expect(mockErrorToast).toHaveBeenCalledWith(
      "Validasi Gagal",
      "Fakultas maksimal 80 karakter."
    );
    expect(usersManagementService.updateUserDetail).not.toHaveBeenCalled();
  });
});
