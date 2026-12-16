import { describe, expect, it } from "vitest";
import { updateProfileSchema } from "../validation/member.validation";
import {
  createUserSchema,
  updateUserDetailSchema,
} from "../../auth/validation/auth.validation";

describe("Member Validation Schema", () => {
  it("menerima update profile yang valid", () => {
    const result = updateProfileSchema.safeParse({
      nimNidn: "22010001",
      faculty: "Teknik",
      phone: "08123456789",
    });

    expect(result.success).toBe(true);
  });

  it("menolak nimNidn terlalu pendek", () => {
    const result = updateProfileSchema.safeParse({
      nimNidn: "123",
    });

    expect(result.success).toBe(false);
  });

  it("menolak nimNidn yang mengandung huruf, titik, strip, atau garis miring (harus angka saja)", () => {
    for (const invalidNim of ["2201ABCD", "2201.0001", "2201-0001", "2201/0001"]) {
      const result = updateProfileSchema.safeParse({ nimNidn: invalidNim });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("NIM/NIDN hanya boleh berisi angka");
      }
    }
  });

  it("menolak karakter terlarang / script tag pada institusi, asal daerah, dan fakultas", () => {
    const xssScript = "<script>alert(1);</script>";
    const res1 = updateProfileSchema.safeParse({ institution: xssScript });
    expect(res1.success).toBe(false);

    const res2 = updateProfileSchema.safeParse({ originRegion: xssScript });
    expect(res2.success).toBe(false);

    const res3 = updateProfileSchema.safeParse({ faculty: "Fakultas <script>" });
    expect(res3.success).toBe(false);
  });

  it("menolak karakter non-telepon pada phone", () => {
    const res = updateProfileSchema.safeParse({
      phone: "08123abc-xyz",
    });
    expect(res.success).toBe(false);
  });

  it("menolak input yang melebihi batas panjang maksimum", () => {
    const res = updateProfileSchema.safeParse({
      institution: "A".repeat(101),
      phone: "0812345678901234567890", // 22 chars
    });
    expect(res.success).toBe(false);
  });

  it("menolak nimNidn lebih dari 20 digit dan fakultas lebih dari 80 karakter", () => {
    const longNim = updateProfileSchema.safeParse({
      nimNidn: "1".repeat(21),
    });
    expect(longNim.success).toBe(false);

    const longFaculty = updateProfileSchema.safeParse({
      faculty: "F".repeat(81),
    });
    expect(longFaculty.success).toBe(false);

    const validBoundary = updateProfileSchema.safeParse({
      nimNidn: "1".repeat(20),
      faculty: "F".repeat(80),
      studyProgram: "P".repeat(80),
    });
    expect(validBoundary.success).toBe(true);
  });

  it("memvalidasi batas panjang maksimum pada createUserSchema dan updateUserDetailSchema", () => {
    const createTooLong = createUserSchema.safeParse({
      name: "Dosen Test",
      email: "dosen@umc.ac.id",
      nimNidn: "1".repeat(21),
      faculty: "2".repeat(81),
    });
    expect(createTooLong.success).toBe(false);

    const updateTooLong = updateUserDetailSchema.safeParse({
      name: "Dosen Test",
      nimNidn: "1".repeat(25),
      faculty: "F".repeat(81),
      studyProgram: "S".repeat(81),
      address: "A".repeat(256),
    });
    expect(updateTooLong.success).toBe(false);

    const updateValid = updateUserDetailSchema.safeParse({
      name: "Dosen Test",
      nimNidn: "0412345678",
      faculty: "Fakultas Teknik",
      studyProgram: "Teknik Informatika",
      address: "Jl. Watubelah No. 12",
    });
    expect(updateValid.success).toBe(true);
  });
});
