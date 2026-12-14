import { describe, it, expect, vi, beforeEach } from "vitest";
import { UserService } from "../service/user.service";
import { db } from "../../../db";
import { session as sessionTable, loans as loansTable, reservations as reservationsTable, Users as usersTable } from "../../../db/schema";

vi.mock("../../../db", () => {
  const mockOrderBy = vi.fn().mockResolvedValue([
    {
      id: "user-new",
      name: "New User",
      email: "new@example.com",
      image: null,
      role: "student",
      banned: false,
      createdAt: new Date("2026-10-23T10:00:00Z"),
      memberId: "mem-1",
      memberDeletedAt: null,
      memberCardStatus: "not_requested",
      memberCardNumber: null,
      memberCardRequestedAt: null,
      memberCardApprovedAt: null,
      memberCardRejectedAt: null,
      memberCardRejectedReason: null,
      memberNimNidn: "23010001",
      memberFaculty: "Teknik",
      memberPhone: "081234567890",
    },
    {
      id: "user-old",
      name: "Old User",
      email: "old@example.com",
      image: null,
      role: "student",
      banned: false,
      createdAt: new Date("2026-10-20T10:00:00Z"),
      memberId: null,
      memberDeletedAt: null,
      memberCardStatus: null,
      memberCardNumber: null,
      memberCardRequestedAt: null,
      memberCardApprovedAt: null,
      memberCardRejectedAt: null,
      memberCardRejectedReason: null,
      memberNimNidn: null,
      memberFaculty: null,
      memberPhone: null,
    },
  ]);

  const mockWhere = vi.fn().mockReturnValue({
    orderBy: mockOrderBy,
    limit: vi.fn().mockResolvedValue([{ id: "admin-2" }]),
  });

  const mockLeftJoin = vi.fn().mockReturnValue({
    where: mockWhere,
  });

  const mockFrom = vi.fn().mockReturnValue({
    leftJoin: mockLeftJoin,
    where: mockWhere,
  });

  const mockSelect = vi.fn().mockReturnValue({
    from: mockFrom,
  });

  const mockTx = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ id: "mem-1" }]),
      }),
    }),
    delete: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue([]),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
  };

  return {
    db: {
      select: mockSelect,
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: "user-target",
                name: "Target User",
                email: "target@example.com",
                role: "custom_role",
              },
            ]),
          }),
        }),
      }),
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: "mem-created-1", cardNumber: "MUCILIB-999999" }]),
        }),
      }),
      query: {
        Users: {
          findFirst: vi.fn(),
        },
        members: {
          findFirst: vi.fn(),
        },
      },
      transaction: vi.fn().mockImplementation(async (callback) => {
        return callback(mockTx);
      }),
    },
  };
});

describe("UserService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getAllUsers", () => {
    it("should return users ordered by createdAt descending and map hasSyncedMember", async () => {
      const result = await UserService.getAllUsers();
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.data![0].id).toBe("user-new");
      expect(result.data![0].hasSyncedMember).toBe(true);
      expect(result.data![0].nimNidn).toBe("23010001");
      expect(result.data![0].faculty).toBe("Teknik");
      expect(result.data![0].phone).toBe("081234567890");
      expect(result.data![1].id).toBe("user-old");
      expect(result.data![1].hasSyncedMember).toBe(false);
      expect(result.data![1].nimNidn).toBeNull();
    });
  });

  describe("deleteUser (hard delete)", () => {
    it("should reject deleting self", async () => {
      const res = await UserService.deleteUser("admin-1", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("tidak bisa menghapus akun dirinya sendiri");
    });

    it("should reject if target user not found", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce(undefined as any);
      const res = await UserService.deleteUser("non-existent", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("tidak ditemukan");
    });

    it("should reject deleting user with active loans", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "student-1",
        role: "student",
        name: "Student",
        email: "student@example.com",
        deletedAt: null,
      } as any);

      vi.mocked(db.query.members.findFirst).mockResolvedValueOnce({
        id: "mem-1",
        userId: "student-1",
        deletedAt: null,
      } as any);

      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValueOnce([{ id: "loan-1" }]),
          }),
        }),
      } as any);

      const res = await UserService.deleteUser("student-1", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("masih memiliki peminjaman buku yang aktif");
    });

    it("should execute hard delete inside transaction when safe to delete", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "student-1",
        role: "student",
        name: "Student",
        email: "student@example.com",
        deletedAt: null,
      } as any);

      vi.mocked(db.query.members.findFirst).mockResolvedValueOnce({
        id: "mem-1",
        userId: "student-1",
        deletedAt: null,
      } as any);

      // loans check -> empty
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      } as any);

      const res = await UserService.deleteUser("student-1", "admin-1");
      expect(res.success).toBe(true);
      expect(res.message).toContain("berhasil dihapus secara permanen");
      expect(db.transaction).toHaveBeenCalled();
    });
  });

  describe("createUser", () => {
    it("should reject when name or email is empty", async () => {
      const res = await UserService.createUser({ name: "", email: "" }, "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("Nama dan email wajib diisi");
    });

    it("should reject if email already exists", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "existing-id",
        email: "test@example.com",
      } as any);

      const res = await UserService.createUser(
        { name: "Existing User", email: "test@example.com", role: "student" },
        "admin-1"
      );
      expect(res.success).toBe(false);
      expect(res.message).toContain("sudah terdaftar");
    });

    it("should create user and member profile successfully", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce(undefined as any);

      const res = await UserService.createUser(
        {
          name: "Baru User",
          email: "baru@umc.ac.id",
          password: "Secret123!",
          role: "lecturer",
          nimNidn: "0412345678",
          faculty: "Teknik",
        },
        "admin-1"
      );

      expect(res.success).toBe(true);
      expect(res.message).toContain("Pengguna baru berhasil dibuat");
      expect(res.data?.email).toBe("baru@umc.ac.id");
      expect(res.data?.role).toBe("lecturer");
      expect(db.insert).toHaveBeenCalled();
    });
  });

  describe("updateUserRole", () => {
    it("should reject when targetUserId is missing", async () => {
      const res = await UserService.updateUserRole("", "staff", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("User target tidak valid");
    });

    it("should reject updating self", async () => {
      const res = await UserService.updateUserRole("admin-1", "staff", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toContain("tidak bisa mengubah role dirinya sendiri");
    });

    it("should reject invalid role not in static list and not in roles table", async () => {
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      } as any);

      const res = await UserService.updateUserRole("user-target", "role_unknown", "admin-1");
      expect(res.success).toBe(false);
      expect(res.message).toBe("Role tidak valid");
    });

    it("should successfully update user role to a static role and synchronize members.memberType", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "user-target",
        role: "external",
      } as any);

      const res = await UserService.updateUserRole("user-target", "student", "admin-1");
      expect(res.success).toBe(true);
      expect(res.message).toBe("Role user berhasil diperbarui");
      // Expect db.update to be called for Users and members
      expect(db.update).toHaveBeenCalledWith(expect.anything());
    });

    it("should successfully update user role to a custom role from roles table", async () => {
      // Mock db.select for checking roles table
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValueOnce([{ id: "pustakawan_ahli" }]),
          }),
        }),
      } as any);

      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "user-target",
        role: "student",
      } as any);

      const res = await UserService.updateUserRole("user-target", "pustakawan_ahli", "admin-1");
      expect(res.success).toBe(true);
      expect(res.message).toBe("Role user berhasil diperbarui");
      expect(db.update).toHaveBeenCalled();
    });
  });

  describe("getUserDetailById", () => {
    it("should reject when userId is empty", async () => {
      const res = await UserService.getUserDetailById("   ");
      expect(res.success).toBe(false);
      expect(res.message).toContain("ID user wajib diisi");
    });

    it("should return error when user is not found", async () => {
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValueOnce([]),
            }),
          }),
        }),
      } as any);

      const res = await UserService.getUserDetailById("missing-user");
      expect(res.success).toBe(false);
      expect(res.message).toBe("User tidak ditemukan");
    });

    it("should return full user detail including studyProgram, address, originRegion, and loan summary", async () => {
      vi.mocked(db.select)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValueOnce([
                  {
                    id: "user-1",
                    name: "Budi Santoso",
                    email: "budi@umc.ac.id",
                    emailVerified: true,
                    image: null,
                    role: "student",
                    banned: false,
                    banReason: null,
                    banExpires: null,
                    createdAt: new Date("2026-01-01T00:00:00Z"),
                    updatedAt: new Date("2026-01-02T00:00:00Z"),
                    memberId: "mem-1",
                    memberDeletedAt: null,
                    memberType: "student",
                    memberNimNidn: "230511001",
                    memberFaculty: "Fakultas Teknik",
                    memberStudyProgram: "Teknik Informatika",
                    memberOriginRegion: "Cirebon",
                    memberAddress: "Jl. Tuparev No. 70, Cirebon",
                    memberInstitution: null,
                    memberPhone: "08123456789",
                    memberCardStatus: "active",
                    memberCardNumber: "UMC-2026-001",
                    memberCardRequestedAt: null,
                    memberCardApprovedAt: new Date("2026-01-05T00:00:00Z"),
                    memberCardExpiresAt: new Date("2027-01-05T00:00:00Z"),
                    memberCardRenewalStatus: "none",
                    memberCardRenewalRequestedAt: null,
                    memberCardRejectedAt: null,
                    memberCardRejectedReason: null,
                  },
                ]),
              }),
            }),
          }),
        } as any)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  orderBy: vi.fn().mockReturnValue({
                    limit: vi.fn().mockResolvedValueOnce([
                      {
                        id: "loan-1",
                        status: "approved",
                        loanDate: "2026-02-01",
                        dueDate: "2026-02-08",
                        returnDate: null,
                        itemCode: "INV-001",
                        bookTitle: "Clean Architecture",
                      },
                      {
                        id: "loan-2",
                        status: "returned",
                        loanDate: "2026-01-10",
                        dueDate: "2026-01-17",
                        returnDate: "2026-01-15",
                        itemCode: "INV-002",
                        bookTitle: "Refactoring",
                      },
                    ]),
                  }),
                }),
              }),
            }),
          }),
        } as any);

      const res = await UserService.getUserDetailById("user-1");
      expect(res.success).toBe(true);
      expect(res.data?.studyProgram).toBe("Teknik Informatika");
      expect(res.data?.address).toBe("Jl. Tuparev No. 70, Cirebon");
      expect(res.data?.originRegion).toBe("Cirebon");
      expect(res.data?.loanSummary).toEqual({
        totalLoans: 2,
        activeLoans: 1,
        returnedLoans: 1,
      });
      expect(res.data?.recentLoans).toHaveLength(2);
    });
  });

  describe("updateUserDetail", () => {
    it("should update user name and existing member fields then return updated detail", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "user-1",
        role: "student",
      } as any);

      const txUpdateWhere = vi.fn().mockResolvedValue([]);
      const txUpdateSet = vi.fn().mockReturnValue({ where: txUpdateWhere });
      const txUpdate = vi.fn().mockReturnValue({ set: txUpdateSet });

      vi.mocked(db.transaction).mockImplementationOnce(async (cb: any) => {
        return await cb({
          update: txUpdate,
          insert: vi.fn(),
          query: {
            members: {
              findFirst: vi.fn().mockResolvedValueOnce({ id: "mem-1", userId: "user-1" }),
            },
          },
        });
      });

      const detailSpy = vi
        .spyOn(UserService, "getUserDetailById")
        .mockResolvedValueOnce({
          success: true,
          message: "Detail pengguna berhasil diambil",
          data: {
            id: "user-1",
            name: "Budi Santoso Baru",
            studyProgram: "Sistem Informasi",
            address: "Jl. Perjuangan No. 10",
          } as any,
        });

      const res = await UserService.updateUserDetail("user-1", {
        name: "Budi Santoso Baru",
        studyProgram: "Sistem Informasi",
        address: "Jl. Perjuangan No. 10",
      });

      expect(txUpdate).toHaveBeenCalledTimes(2);
      expect(res.success).toBe(true);
      expect(res.data?.studyProgram).toBe("Sistem Informasi");
      expect(res.data?.address).toBe("Jl. Perjuangan No. 10");
      detailSpy.mockRestore();
    });
  });

  describe("updateUserBanStatus", () => {
    it("should revoke active sessions and cancel pending loans & waiting reservations when banning a user", async () => {
      vi.mocked(db.query.Users.findFirst).mockResolvedValueOnce({
        id: "user-bad",
        role: "student",
        banned: false,
      } as any);

      const deletedTables: any[] = [];
      const updatedTargets: Array<{ table: any; payload: any }> = [];

      const txMock = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockImplementation((table: any) => ({
            where: vi.fn().mockImplementation(() => {
              if (table === loansTable) {
                return Promise.resolve([{ id: "loan-pending-1", itemId: "item-locked-1" }]);
              }
              const rows = [{ count: 1 }] as any;
              rows.for = vi.fn().mockResolvedValue([{ id: "bib-1" }]);
              return rows;
            }),
          })),
        }),
        delete: vi.fn().mockImplementation((table: any) => {
          deletedTables.push(table);
          return { where: vi.fn().mockResolvedValue([]) };
        }),
        update: vi.fn().mockImplementation((table: any) => ({
          set: vi.fn().mockImplementation((payload: any) => {
            updatedTargets.push({ table, payload });
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: "user-bad",
                    name: "Bad User",
                    email: "bad@umc.ac.id",
                    image: null,
                    role: "student",
                    banned: true,
                  },
                ]),
              }),
            };
          }),
        })),
        query: {
          members: {
            findFirst: vi.fn().mockResolvedValueOnce({ id: "mem-bad", userId: "user-bad" }),
          },
          items: {
            findFirst: vi.fn().mockResolvedValueOnce({ bibliographyId: "bib-1" }),
          },
        },
      };

      vi.mocked(db.transaction).mockImplementationOnce(async (cb: any) => cb(txMock));

      const res = await UserService.updateUserBanStatus(
        "user-bad",
        true,
        "admin-1",
        "Pelanggaran"
      );

      expect(res.success).toBe(true);
      expect(res.data?.banned).toBe(true);
      expect(deletedTables).toContain(sessionTable);
      expect(
        updatedTargets.some(
          (u) => u.table === usersTable && u.payload.banned === true
        )
      ).toBe(true);
      expect(
        updatedTargets.some(
          (u) =>
            u.table === loansTable &&
            u.payload.status === "rejected" &&
            u.payload.verificationToken === null
        )
      ).toBe(true);
      expect(
        updatedTargets.some(
          (u) => u.table === reservationsTable && u.payload.status === "canceled"
        )
      ).toBe(true);
    });
  });
});
