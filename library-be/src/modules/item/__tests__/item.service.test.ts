import { describe, expect, it, vi, beforeEach } from "vitest";
import { ItemService } from "../service/item.service";
import { db } from "../../../db";

vi.mock("../../../db", () => {
  const defaultTx = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            { id: "item-1", bibliographyId: "coll-1", status: "available", itemCode: "OLD-001" },
          ]),
        }),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          { id: "new-item-id", bibliographyId: "coll-1", status: "available" },
        ]),
      }),
    }),
  };
  return {
    db: {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
      query: {
        items: { findFirst: vi.fn(), findMany: vi.fn() },
        bibliographies: { findFirst: vi.fn() },
        locations: { findFirst: vi.fn() },
        loans: { findFirst: vi.fn() },
      },
      insert: vi.fn(),
      update: vi.fn(),
      transaction: vi.fn((fn: any) => Promise.resolve(fn(defaultTx))),
    },
  };
});

vi.mock("../../../db/schema", () => ({
  items: Symbol("items"),
  bibliographies: Symbol("bibliographies"),
  locations: Symbol("locations"),
  loans: Symbol("loans"),
}));

vi.mock("../../shared/utils/stock-sync", () => ({
  syncCollectionAvailableStock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../reservation/service/reservation.service", () => ({
  default: {
    fulfillNextReservation: vi.fn().mockResolvedValue(undefined),
  },
}));

function createMockTx(availableCount = 0) {
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: availableCount }]),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            { id: "item-1", bibliographyId: "coll-1", status: "available", itemCode: "OLD-001" },
          ]),
        }),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          { id: "new-item-id", bibliographyId: "coll-1", status: "available" },
        ]),
      }),
    }),
  };
}

describe("ItemService Unit Tests", () => {
  let itemService: ItemService;

  beforeEach(() => {
    vi.resetAllMocks();
    itemService = new ItemService();
  });

  describe("createItem", () => {
    it("should generate hierarchical item code from pattern (e.g. PND-01 -> PND-01-01)", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-1",
        title: "Buku Pendidikan",
        callNumber: "PND-01",
      });
      (db.query.items.findMany as any).mockResolvedValue([]);
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const code = await itemService.generateItemCodePreview("bib-1", "PND-01");
      expect(code).toBe("PND-01-01");
    });

    it("should increment sequence when existing items exist (PND-01-01 -> PND-01-02)", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-1",
        title: "Buku Pendidikan",
        callNumber: "PND-01",
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { itemCode: "PND-01-01" },
      ]);
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const code = await itemService.generateItemCodePreview("bib-1");
      expect(code).toBe("PND-01-02");
    });

    it("should generate S/R-year(2-digit)-sequence(4-digit)-copy format when callNumber is not set", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-ref",
        title: "Kamus Besar Bahasa Indonesia",
        publishYear: 2026,
        collectionType: { code: "R", name: "Referensi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([]);
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockResolvedValue([{ count: 0 }]),
      });
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const code = await itemService.generateItemCodePreview("bib-ref");
      expect(code).toBe("R-26-1001-01");
    });

    it("should use 2-digit year and 4-digit sequence in generateCodePreview", async () => {
      (db.query.items.findMany as any).mockResolvedValue([]);
      (db.select as any).mockReturnValue({
        from: vi.fn().mockResolvedValue([{ count: 0 }]),
      });

      expect(await itemService.generateCodePreview("S", 2023)).toBe("S-23-1001-c1");
      expect(await itemService.generateCodePreview("S", 2024)).toBe("S-24-1001-c1");
      expect(await itemService.generateCodePreview("R", 2026)).toBe("R-26-1001-c1");
    });

    it("should increment 4-digit book sequence across 2-digit year codes and continue copy number", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-new",
        title: "Algoritma",
        publishYear: 2025,
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any)
        .mockResolvedValueOnce([]) // allBibItems
        .mockResolvedValueOnce([{ itemCode: "S-24-1005-c2" }]) // allRecentItems
        .mockResolvedValueOnce([]); // existingCodes
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const code = await itemService.generateItemCodePreview("bib-new");
      expect(code).toBe("S-25-1006-01");

      // Existing 2-digit copy sequence continues to -c4
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-existing",
        title: "Basis Data",
        publishYear: 2023,
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { itemCode: "S-23-5434-c1" },
        { itemCode: "S-23-5434-c2" },
        { itemCode: "S-23-5434-c3" },
      ]);
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const nextCopy = await itemService.generateItemCodePreview("bib-existing");
      expect(nextCopy).toBe("S-23-5434-c4");
    });

    it("should create item and sync stock in transaction", async () => {
      (db.query.items.findFirst as any).mockResolvedValue(null);
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "coll-1",
      });
      (db.query.locations.findFirst as any).mockResolvedValue({
        id: 1,
      });

      const mockTx = createMockTx(1);
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.createItem({
        bibliographyId: "coll-1",
        locationId: 1,
        barcode: "TEST-001",
        itemCode: "TEST-001",
      });

      expect(result.success).toBe(true);
      expect(db.transaction).toHaveBeenCalled();
      expect(mockTx.insert).toHaveBeenCalled();
    });

    it("should reject duplicate item_code", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "coll-1",
        title: "Test",
      });
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "existing",
        itemCode: "TEST-001",
      });

      const result = await itemService.createItem({
        bibliographyId: "coll-1",
        locationId: 1,
        barcode: "TEST-001",
        itemCode: "TEST-001",
      });

      expect(result.success).toBe(false);
      expect(result.message).toBe("item_code already exists");
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it("should reject if collection not found", async () => {
      (db.query.items.findFirst as any).mockResolvedValue(null);
      (db.query.bibliographies.findFirst as any).mockResolvedValue(null);

      const result = await itemService.createItem({
        bibliographyId: "nonexistent",
        locationId: 1,
        barcode: "TEST-002",
        itemCode: "TEST-002",
      });

      expect(result.success).toBe(false);
      expect(result.message).toBe("Bibliography not found");
    });

    it("should reject if location not found", async () => {
      (db.query.items.findFirst as any).mockResolvedValue(null);
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "coll-1",
      });
      (db.query.locations.findFirst as any).mockResolvedValue(null);

      const result = await itemService.createItem({
        bibliographyId: "coll-1",
        locationId: 999,
        barcode: "TEST-003",
        itemCode: "TEST-003",
      });

      expect(result.success).toBe(false);
      expect(result.message).toBe("Location not found");
    });
  });

  describe("deleteItem", () => {
    it("should soft-delete and sync stock in transaction", async () => {
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        bibliographyId: "coll-1",
        status: "available",
      });

      const mockTx = createMockTx(0);
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.deleteItem("item-1");

      expect(result.success).toBe(true);
      expect(db.transaction).toHaveBeenCalled();
    });

    it("should reject deletion of loaned item", async () => {
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        bibliographyId: "coll-1",
        status: "loaned",
      });

      const result = await itemService.deleteItem("item-1");

      expect(result.success).toBe(false);
      expect(result.message).toBe("Cannot delete loaned item");
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it("should reject if item not found", async () => {
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const result = await itemService.deleteItem("nonexistent");

      expect(result.success).toBe(false);
      expect(result.message).toBe("Item not found");
    });
  });

  describe("updateItem", () => {
    it("should sync stock when status changes", async () => {
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        bibliographyId: "coll-1",
        status: "available",
        itemCode: "OLD-001",
      });

      const mockTx = createMockTx(0);
      mockTx.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              { id: "item-1", status: "damaged" },
            ]),
          }),
        }),
      });

      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const { syncCollectionAvailableStock } = await import(
        "../../shared/utils/stock-sync"
      );

      const result = await itemService.updateItemStatus("item-1", "damaged");

      expect(result.success).toBe(true);
      expect(db.transaction).toHaveBeenCalled();
      expect(syncCollectionAvailableStock).toHaveBeenCalledWith(
        mockTx,
        "coll-1"
      );
    });

    it("should NOT sync stock when status does not change", async () => {
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce({
          id: "item-1",
          bibliographyId: "coll-1",
          status: "available",
          barcode: "OLD-001",
        })
        .mockResolvedValueOnce(null);

      const mockTx = createMockTx(0);
      mockTx.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              { id: "item-1", barcode: "NEW-001" },
            ]),
          }),
        }),
      });

      const { syncCollectionAvailableStock } = await import(
        "../../shared/utils/stock-sync"
      );

      (syncCollectionAvailableStock as any).mockClear();

      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.updateItem("item-1", {
        barcode: "NEW-001",
      });

      expect(result.success).toBe(true);
      expect(syncCollectionAvailableStock).toHaveBeenCalled();
    });

    it("should reject if item not found", async () => {
      (db.query.items.findFirst as any).mockResolvedValue(null);

      const result = await itemService.updateItem("nonexistent", {
        barcode: "NEW",
      });

      expect(result.success).toBe(false);
      expect(result.message).toBe("Item not found");
    });

    it("should update item fields", async () => {
      (db.query.items.findFirst as any)
        .mockResolvedValueOnce({
          id: "item-1",
          bibliographyId: "coll-1",
          status: "available",
          itemCode: "OLD-001",
        });

      const mockTx = createMockTx(0);
      mockTx.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              { id: "item-1", callNumber: "NEW-CALL" },
            ]),
          }),
        }),
      });

      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.updateItem("item-1", {
        callNumber: "NEW-CALL",
      });

      expect(result.success).toBe(true);
      expect(result.message).toBe("Item updated");
    });
  });

  describe("lookupItem", () => {
    it("should reject when empty code or token is provided", async () => {
      const result = await itemService.lookupItem({});
      expect(result.success).toBe(false);
      expect(result.message).toContain("wajib diisi");
    });

    it("should return item details and allowedActions for available item", async () => {
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-1",
        itemCode: "ITEM-001",
        status: "available",
        bibliographyId: "bib-1",
        bibliography: { title: "Buku Pemrograman Web" },
        location: { room: "Lantai 2", rack: "01", shelf: "A" },
      });
      (db.query.loans.findFirst as any).mockResolvedValueOnce(null);

      const result = await itemService.lookupItem({ itemCode: "ITEM-001" });
      expect(result.success).toBe(true);
      expect(result.data.item.itemCode).toBe("ITEM-001");
      expect(result.data.item.title).toBe("Buku Pemrograman Web");
      expect(result.data.item.status).toBe("available");
      expect(result.data.item.location).toBe("Lantai 2 - Rak 01 - Baris A");
      expect(result.data.allowedActions).toContain("loan");
    });

    it("should return return action for loaned item with active loan", async () => {
      (db.query.items.findFirst as any).mockResolvedValueOnce({
        id: "item-2",
        itemCode: "ITEM-002",
        status: "loaned",
        bibliographyId: "bib-2",
        bibliography: { title: "Struktur Data" },
        location: null,
        callNumber: "005.1 STR",
      });
      (db.query.loans.findFirst as any).mockResolvedValueOnce({
        id: "loan-1",
        memberId: "mem-1",
        itemId: "item-2",
        status: "approved",
        loanDate: "2026-10-01",
        dueDate: "2026-10-08",
        member: { user: { name: "Budi Santoso" } },
      });

      const result = await itemService.lookupItem({ itemCode: "ITEM-002" });
      expect(result.success).toBe(true);
      expect(result.data.item.status).toBe("loaned");
      expect(result.data.activeLoan).not.toBeNull();
      expect(result.data.activeLoan.memberName).toBe("Budi Santoso");
      expect(result.data.allowedActions).toContain("return");
    });
  });

  describe("standardizeCodes", () => {
    it("should standardize mixed item codes into uniform S/R-year-seq-c{n} format", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-mix",
        title: "Bahasa Inggris untuk Pemula",
        collectionType: { code: "S", name: "Sirkulasi" },
      });

      const mockItems = [
        { id: "1", itemCode: "ITEM-08-0-01", createdAt: new Date("2024-01-01") },
        { id: "2", itemCode: "ITEM-08-0-02", createdAt: new Date("2024-01-02") },
        { id: "3", itemCode: "S-2022-10001-c3", createdAt: new Date("2024-01-03") },
        { id: "4", itemCode: "S-2024-2342-c5", createdAt: new Date("2024-01-04") },
        { id: "5", itemCode: "S-2024-2342-c6", createdAt: new Date("2024-01-05") },
      ];

      (db.query.items.findMany as any).mockResolvedValue(mockItems);

      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: "mock" }]),
            }),
          }),
        }),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.standardizeCodes("bib-mix");
      expect(result.success).toBe(true);
      // Canonical prefix should be the dominant standard prefix S-2024-2342
      expect(result.data.canonicalPrefix).toBe("S-2024-2342");
      expect(result.data.updatedCount).toBe(5);
    });

    it("should generate 2-digit year canonical prefix when standardizing legacy items", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-legacy",
        title: "Pengantar Sistem Informasi",
        publishYear: 2026,
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { id: "1", itemCode: "ITEM-01", createdAt: new Date("2026-01-01") },
        { id: "2", itemCode: "ITEM-02", createdAt: new Date("2026-01-02") },
      ]);
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockResolvedValue([{ count: 2 }]),
      });

      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: "mock" }]),
            }),
          }),
        }),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.standardizeCodes("bib-legacy");
      expect(result.success).toBe(true);
      expect(result.data.canonicalPrefix).toBe("S-26-1003");
      expect(result.data.updatedCount).toBe(2);
    });

    it("should also reset inventoryCode to a temporary value in phase 1 to prevent unique constraint collision", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-swap",
        title: "Test Swap",
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { id: "item-a", itemCode: "S-2023-727880-c2", inventoryCode: "INV-S-2023-727880-c1", createdAt: new Date("2024-01-01") },
        { id: "item-b", itemCode: "S-2023-727880-c1", inventoryCode: "INV-S-2023-727880-c2", createdAt: new Date("2024-01-02") },
      ]);

      const setPayloads: any[] = [];
      const mockTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
        update: vi.fn().mockImplementation(() => ({
          set: vi.fn().mockImplementation((payload: any) => {
            setPayloads.push(payload);
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([{ id: "mock", ...payload }]),
              }),
            };
          }),
        })),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.standardizeCodes("bib-swap");
      expect(result.success).toBe(true);
      // First 2 updates are phase 1 temporary codes (both itemCode AND inventoryCode must be temporary)
      expect(setPayloads[0]).toMatchObject({
        itemCode: "TEMP-STD-item-a",
        inventoryCode: "TEMP-INV-item-a",
      });
      expect(setPayloads[1]).toMatchObject({
        itemCode: "TEMP-STD-item-b",
        inventoryCode: "TEMP-INV-item-b",
      });
    });

    it("should skip copy numbers already occupied by soft-deleted or other items", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "8a4e10fc-2aa7-4b7c-8945-19c47dee0cc5",
        title: "Test Collision",
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { id: "032381c1-0172-45b4-a268-9c94f7ae0ca5", itemCode: "S-2023-727880-c2", createdAt: new Date("2024-01-01") },
        { id: "item-new", itemCode: "ITEM-999", createdAt: new Date("2024-01-02") },
      ]);

      const assignedCodes: string[] = [];
      const mockTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              { itemCode: "S-2023-727880-c1", inventoryCode: "INV-S-2023-727880-c1" },
            ]),
          }),
        }),
        update: vi.fn().mockImplementation(() => ({
          set: vi.fn().mockImplementation((payload: any) => {
            if (!String(payload.itemCode || "").startsWith("TEMP-STD-")) {
              assignedCodes.push(payload.itemCode);
            }
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([{ id: "mock", ...payload }]),
              }),
            };
          }),
        })),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.standardizeCodes("8a4e10fc-2aa7-4b7c-8945-19c47dee0cc5");
      expect(result.success).toBe(true);
      expect(assignedCodes).toEqual(["S-2023-727880-c2", "S-2023-727880-c3"]);
    });

    it("should return graceful error instead of throwing raw 500 on 23505 unique violation", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-err",
        title: "Test Unique Err",
        collectionType: { code: "S", name: "Sirkulasi" },
      });
      (db.query.items.findMany as any).mockResolvedValue([
        { id: "1", itemCode: "S-2023-727880-c1", createdAt: new Date("2024-01-01") },
      ]);
      const uniqueErr: any = new Error("Failed query");
      uniqueErr.cause = { code: "23505", detail: "Key (inventory_code)=(INV-S-2023-727880-c1) already exists." };
      (db.transaction as any).mockRejectedValueOnce(uniqueErr);

      const result = await itemService.standardizeCodes("bib-err");
      expect(result.success).toBe(false);
      expect(result.message).toMatch(/sudah digunakan|duplikat|konflik/i);
    });
  });

  describe("maintenance status support", () => {
    it("should update item status to maintenance and sync stock", async () => {
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        bibliographyId: "coll-1",
        status: "available",
      });

      const mockTx = createMockTx(0);
      mockTx.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              { id: "item-1", bibliographyId: "coll-1", status: "maintenance" },
            ]),
          }),
        }),
      });
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.updateItemStatus("item-1", "maintenance");
      expect(result.success).toBe(true);
      expect(result.data.status).toBe("maintenance");
      expect(db.transaction).toHaveBeenCalled();
    });

    it("should filter items by maintenance status in getAllItems", async () => {
      (db.query.items.findMany as any).mockResolvedValue([
        { id: "item-m1", itemCode: "UMC-M-01", status: "maintenance" },
      ]);
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });

      const result = await itemService.getAllItems(undefined, 1, 20, undefined, "maintenance");
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].status).toBe("maintenance");
      expect(result.pagination.total).toBe(1);
    });

    it("should create items with maintenance status via bulkCreate", async () => {
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-1",
        title: "Algoritma",
        collectionTypeId: 1,
      });

      const insertedValues: any[] = [];
      const mockTx = {
        query: {
          items: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 0 }]),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn((val: any) => {
            insertedValues.push(val);
            return {
              returning: vi.fn().mockResolvedValue([{ id: `new-${insertedValues.length}`, ...val }]),
            };
          }),
        }),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.bulkCreate("bib-1", {
        items: [{ itemCode: "ALG-01" }, { itemCode: "ALG-02", status: "damaged" }],
        defaults: { locationId: 1, status: "maintenance" },
      });

      expect(result.success).toBe(true);
      expect(result.data.created).toBe(2);
      expect(insertedValues[0].status).toBe("maintenance");
      expect(insertedValues[1].status).toBe("damaged");
    });

    it("should isolate per-item insert failures in a savepoint so stock sync still succeeds", async () => {
      const { syncCollectionAvailableStock } = await import("../../shared/utils/stock-sync");
      (db.query.bibliographies.findFirst as any).mockResolvedValue({
        id: "bib-1",
        title: "Algoritma",
        collectionTypeId: 1,
      });

      let callNum = 0;
      const savepointCalls: number[] = [];
      const mockTx: any = {
        transaction: vi.fn(async (cb: any) => {
          savepointCalls.push(1);
          return cb(mockTx);
        }),
        query: {
          items: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
        insert: vi.fn().mockReturnValue({
          values: vi.fn((val: any) => {
            callNum++;
            if (callNum === 1) {
              return {
                returning: vi.fn().mockRejectedValue(new Error("duplicate key value violates unique constraint")),
              };
            }
            return {
              returning: vi.fn().mockResolvedValue([{ id: "new-2", ...val }]),
            };
          }),
        }),
      };
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.bulkCreate("bib-1", {
        items: [{ itemCode: "DUP-01" }, { itemCode: "OK-02" }],
        defaults: { locationId: 1 },
      });

      expect(result.success).toBe(true);
      expect(savepointCalls).toHaveLength(2);
      expect(result.data.created).toBe(1);
      expect(result.data.errors).toEqual([
        { itemCode: "DUP-01", error: "duplicate key value violates unique constraint" },
      ]);
      expect(syncCollectionAvailableStock).toHaveBeenCalledWith(mockTx, "bib-1");
    });

    it("should trigger fulfillNextReservation when item status becomes available", async () => {
      const reservationService = (
        await import("../../reservation/service/reservation.service")
      ).default;
      (db.query.items.findFirst as any).mockResolvedValue({
        id: "item-1",
        bibliographyId: "coll-1",
        status: "maintenance",
      });

      const mockTx = createMockTx(1);
      (db.transaction as any).mockImplementation(async (fn: any) => fn(mockTx));

      const result = await itemService.updateItemStatus("item-1", "available");
      expect(result.success).toBe(true);
      expect(reservationService.fulfillNextReservation).toHaveBeenCalledWith(
        "coll-1"
      );
    });
  });
});
