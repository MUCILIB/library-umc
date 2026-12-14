import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { lookupMemberMock } = vi.hoisted(() => ({
  lookupMemberMock: vi.fn(),
}));

vi.mock("../service/guest.service", () => ({
  GuestService: class {
    lookupMember = lookupMemberMock;
  },
}));

import { GuestController } from "../controller/guest.controller";

const app = express();
const controller = new GuestController();
app.get("/guests/lookup", (req, res) => controller.lookupMember(req, res));

describe("GuestController GET /guests/lookup (Ticket 5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 400 when identifier query is missing or empty", async () => {
    const res = await request(app).get("/guests/lookup");
    expect(res.status).toBe(400);
    expect(lookupMemberMock).not.toHaveBeenCalled();
  });

  it("returns 404 when member is not found", async () => {
    lookupMemberMock.mockResolvedValueOnce({
      success: false,
      code: "not_found",
      message: "Data anggota tidak ditemukan",
      data: null,
    });

    const res = await request(app).get("/guests/lookup?identifier=00000000");
    expect(res.status).toBe(404);
    expect(lookupMemberMock).toHaveBeenCalledWith("00000000");
  });

  it("returns 200 with safe identity payload when member matches", async () => {
    lookupMemberMock.mockResolvedValueOnce({
      success: true,
      message: "Identitas anggota ditemukan",
      data: {
        memberId: "mem-1",
        name: "Siti Aminah",
        nim: "230511001",
        cardNumber: "UMCLIB-2026-0001",
        prodi: "Teknik Informatika",
        faculty: "Fakultas Teknik",
        cardStatus: "active",
      },
    });

    const res = await request(app).get("/guests/lookup?identifier=230511001");
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Siti Aminah");
    expect(res.body.data.prodi).toBe("Teknik Informatika");
  });
});
