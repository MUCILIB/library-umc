import { db } from "../../../db";
import { items, bibliographies, locations, logs, loans } from "../../../db/schema";
import { eq, and, ne, like, ilike, or, isNull, isNotNull, sql, asc, desc } from "drizzle-orm";
import type { CreateItemData, BulkCreateItemData, UpdateItemData } from "../validation/item.validation";
import { syncCollectionAvailableStock } from "../../shared/utils/stock-sync";
import reservationService from "../../reservation/service/reservation.service";
import crypto from "crypto";

export class ItemService {

  async getAllItems(
    bibliographyId?: string,
    page: number = 1,
    limit: number = 20,
    q?: string,
    status?: string,
    locationId?: number,
    sortBy?: string,
    sortOrder?: "asc" | "desc"
  ) {
    const skip = (page - 1) * limit;
    let whereClause: any = isNull(items.deletedAt);
    
    if (bibliographyId) {
      whereClause = and(whereClause, eq(items.bibliographyId, bibliographyId));
    }

    if (status && ["available", "loaned", "maintenance", "damaged", "lost"].includes(status)) {
      whereClause = and(whereClause, eq(items.status, status as any));
    }

    if (locationId) {
      whereClause = and(whereClause, eq(items.locationId, locationId));
    }
    
    if (q) {
      const searchPattern = `%${q}%`;
      whereClause = and(
        whereClause,
        or(
          ilike(items.itemCode, searchPattern),
          ilike(items.inventoryCode, searchPattern),
          sql`${items.bibliographyId} IN (
            SELECT id FROM bibliographies 
            WHERE title ILIKE ${searchPattern} AND deleted_at IS NULL
          )`
        )
      );
    }

    let orderClause: any[];
    if (sortBy === "created_at" || sortBy === "createdAt") {
      orderClause = sortOrder === "asc"
        ? [asc(items.createdAt), asc(items.itemCode)]
        : [desc(items.createdAt), asc(items.itemCode)];
    } else if (sortBy === "inventory_code" || sortBy === "inventoryCode") {
      orderClause = sortOrder === "desc" ? [desc(items.inventoryCode)] : [asc(items.inventoryCode)];
    } else if (sortBy === "status") {
      orderClause = sortOrder === "desc"
        ? [desc(items.status), asc(items.itemCode)]
        : [asc(items.status), asc(items.itemCode)];
    } else {
      // Default: Urutkan berdasarkan itemCode menaik agar eksemplar 1, 2, 3 selalu rapi
      orderClause = sortOrder === "desc" ? [desc(items.itemCode)] : [asc(items.itemCode)];
    }

    const [data, total] = await Promise.all([
      db.query.items.findMany({
        where: whereClause,
        with: { bibliography: true, location: true, vendor: true, collectionType: true },
        orderBy: orderClause,
        offset: skip,
        limit,
      }),
      db.select({ count: sql<number>`count(*)` }).from(items).where(whereClause),
    ]);
    const totalCount = Number(total[0]?.count ?? 0);
    return {
      success: true,
      message: "Items retrieved",
      data,
      pagination: {
        total: totalCount,
        page,
        limit,
        totalPages: Math.ceil(totalCount / limit),
      },
    };
  }

  async getItemById(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return { success: false, message: "Item not found", data: null };
    }
    const result = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
      with: { bibliography: true, location: true, vendor: true, collectionType: true },
    });
    if (!result) return { success: false, message: "Item not found", data: null };
    return { success: true, message: "Item retrieved", data: result };
  }

  async getItemByBarcode(barcode: string) {
    const result = await db.query.items.findFirst({
      where: and(eq(items.itemCode, barcode), isNull(items.deletedAt)),
      with: { bibliography: true, location: true },
    });
    if (!result) return { success: false, message: "Item not found", data: null };
    return { success: true, message: "Item retrieved", data: result };
  }

  async resolveByQrToken(token: string) {
    const item = await db.query.items.findFirst({
      where: and(eq(items.qrToken, token), isNull(items.deletedAt), isNull(items.qrRevokedAt)),
      with: {
        bibliography: { with: { bibliographyAuthors: { with: { author: true } }, bibliographySubjects: { with: { subject: true } } } },
        location: true,
      },
    });
    if (!item) return null;
    return item;
  }

  async lookupItem(param: { itemCode?: string; token?: string; intent?: string }) {
    const rawVal = (param.itemCode || param.token || "").trim();
    if (!rawVal) {
      return { success: false, message: "Kode item atau QR token wajib diisi", data: null };
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawVal);
    const lowerVal = rawVal.toLowerCase();

    // 1. Cari item berdasarkan itemCode, inventoryCode, qrToken, atau id (case-insensitive)
    let item = await db.query.items.findFirst({
      where: and(
        isNull(items.deletedAt),
        or(
          ilike(items.itemCode, rawVal),
          ilike(items.inventoryCode, rawVal),
          eq(items.qrToken, rawVal),
          eq(sql`lower(${items.qrToken})`, lowerVal),
          isUuid ? eq(items.id, rawVal) : undefined
        )
      ),
      with: {
        bibliography: true,
        location: true,
      },
    });

    // 2. Jika belum ditemukan dan berupa UUID, mungkin ini bibliographyId
    if (!item && isUuid) {
      item = await db.query.items.findFirst({
        where: and(
          eq(items.bibliographyId, rawVal),
          isNull(items.deletedAt)
        ),
        with: {
          bibliography: true,
          location: true,
        },
      });
    }

    // 3. Jika belum ditemukan, periksa apakah rawVal adalah verificationToken di tabel loans
    let activeLoanData: any = null;
    if (!item) {
      const loanByToken = await db.query.loans.findFirst({
        where: and(
          or(
            eq(loans.verificationToken, rawVal),
            ilike(loans.verificationToken, rawVal)
          ),
          isNull(loans.deletedAt)
        ),
        with: {
          item: {
            with: {
              bibliography: true,
              location: true,
            }
          },
          member: {
            with: {
              user: true,
            }
          }
        }
      });

      if (loanByToken?.item) {
        item = loanByToken.item as any;
        activeLoanData = {
          id: loanByToken.id,
          loanCode: loanByToken.id.slice(0, 8).toUpperCase(),
          memberId: loanByToken.memberId,
          memberName: loanByToken.member?.user?.name || "-",
          itemId: loanByToken.itemId,
          status: loanByToken.status,
          loanDate: loanByToken.loanDate,
          dueDate: loanByToken.dueDate,
          returnDate: loanByToken.returnDate,
          extensionStatus: (loanByToken as any).extensionStatus || "none",
          extendCount: (loanByToken as any).extendCount ?? 0,
        };
      }
    }

    if (!item) {
      return { success: false, message: `Item dengan kode/token "${rawVal}" tidak ditemukan`, data: null };
    }

    // 4. Cari active loan jika belum ditemukan
    if (!activeLoanData) {
      const activeLoan = await db.query.loans.findFirst({
        where: and(
          eq(loans.itemId, item.id),
          sql`${loans.status} IN ('approved', 'extended', 'pending')`,
          isNull(loans.deletedAt)
        ),
        with: {
          member: {
            with: {
              user: true,
            }
          }
        },
        orderBy: (loans, { desc }) => [desc(loans.createdAt)],
      });

      if (activeLoan) {
        activeLoanData = {
          id: activeLoan.id,
          loanCode: activeLoan.id.slice(0, 8).toUpperCase(),
          memberId: activeLoan.memberId,
          memberName: activeLoan.member?.user?.name || "-",
          itemId: activeLoan.itemId,
          status: activeLoan.status,
          loanDate: activeLoan.loanDate,
          dueDate: activeLoan.dueDate,
          returnDate: activeLoan.returnDate,
          extensionStatus: (activeLoan as any).extensionStatus || "none",
          extendCount: (activeLoan as any).extendCount ?? 0,
        };
      }
    }

    // 5. Tentukan allowedActions
    const allowedActions: string[] = [];
    const isLoaned = item.status === "loaned" || (activeLoanData && ["approved", "extended"].includes(activeLoanData.status));

    if (item.status === "available" && !isLoaned) {
      allowedActions.push("loan");
    } else if (isLoaned) {
      allowedActions.push("return");
      if (activeLoanData?.extensionStatus === "pending") {
        allowedActions.push("approve_extension");
      }
    }

    // Format location string
    let locationStr = "-";
    if (item.location) {
      const parts = [
        item.location.room,
        item.location.rack ? `Rak ${item.location.rack}` : null,
        item.location.shelf ? `Baris ${item.location.shelf}` : null
      ].filter(Boolean);
      locationStr = parts.join(" - ") || "-";
    } else if (item.callNumber) {
      locationStr = item.callNumber;
    }

    const responsePayload = {
      item: {
        id: item.id,
        itemCode: item.itemCode,
        title: item.bibliography?.title || "Tanpa Judul",
        status: item.status,
        location: locationStr,
        bibliographyId: item.bibliographyId,
      },
      activeLoan: activeLoanData,
      allowedActions,
    };

    return {
      success: true,
      message: "Item ditemukan",
      data: responsePayload,
    };
  }

  private generateQrToken(): string {
    return crypto.randomBytes(20).toString("hex");
  }

  private formatItemCodeYear(year?: number | string | null): string {
    const raw = year !== null && year !== undefined ? String(year).trim() : "";
    if (/^\d{2}$/.test(raw)) return raw;
    if (/^\d{4,}$/.test(raw)) return raw.slice(-2);
    const parsed = Number(raw);
    const resolved = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : new Date().getFullYear();
    return String(resolved).padStart(2, "0").slice(-2);
  }

  private async getNextBookSequenceNumber(): Promise<string> {
    const allRecentItems = await db.query.items.findMany({
      where: isNull(items.deletedAt),
      columns: { itemCode: true },
      orderBy: [desc(items.createdAt)],
      limit: 1000,
    });

    let maxSeq = 1000;
    for (const it of allRecentItems) {
      const m = (it.itemCode || "").match(/^[A-Z0-9_.-]+-(?:\d{2}|\d{4})-(\d{1,4})(?:-|$)/i);
      if (m) {
        const val = parseInt(m[1], 10);
        if (!isNaN(val) && val > maxSeq && val <= 9999) {
          maxSeq = val;
        }
      }
    }

    if (maxSeq > 1000 && maxSeq < 9999) {
      return String(maxSeq + 1);
    }

    const [totalCount] = await db.select({ count: sql<number>`count(*)` }).from(items);
    const nextNum = 1000 + (Number(totalCount?.count || 0) % 8999) + 1;
    return String(Math.min(9999, nextNum));
  }

  private async generateItemCode(bibliographyId: string, customPattern?: string): Promise<string> {
    const bib = await db.query.bibliographies.findFirst({
      where: eq(bibliographies.id, bibliographyId),
      with: { collectionType: true }
    });
    if (!bib) throw new Error("Bibliography not found");

    let basePrefix = "";
    if (customPattern && customPattern.trim()) {
      basePrefix = customPattern.trim().toUpperCase().replace(/[\s/\\_]+/g, "-");
    } else {
      const allBibItems = await db.query.items.findMany({
        where: and(eq(items.bibliographyId, bibliographyId), isNull(items.deletedAt)),
        columns: { itemCode: true },
      });

      // 1. Prioritas utama: jika buku sudah memiliki eksemplar berformat standar, pertahankan awalan yang sama!
      let establishedPrefix = "";
      for (const it of allBibItems) {
        const m = it.itemCode.match(/^([SR]-(?:\d{2}|\d{4})-[A-Z0-9]+)-c\d+$/i) ||
                  it.itemCode.match(/^([SR]-(?:\d{2}|\d{4})-[A-Z0-9]+)-\d+$/i);
        if (m) {
          establishedPrefix = m[1].toUpperCase();
          break;
        }
      }

      if (establishedPrefix) {
        basePrefix = establishedPrefix;
      } else if ((bib as any).collectionType?.code) {
        // Format Standar: S (Sirkulasi) atau R (Referensi) dengan tahun 2 digit (YY)
        const isRef =
          (bib as any).collectionType?.code?.toUpperCase() === "R" ||
          (bib as any).collectionType?.canBeBorrowed === false ||
          bib.collectionTypeId === 2;
        const prefix = isRef ? "R" : String((bib as any).collectionType.code).trim().replace(/[\s/\\_]+/g, "-").toUpperCase();
        const year = this.formatItemCodeYear(bib.publishYear);

        const existingMatch = allBibItems.find(i => /^[A-Z0-9_.-]+-(?:\d{2}|\d{4})-(\d{1,4})-/i.test(i.itemCode));
        let seqNum = "1001";
        if (existingMatch) {
          const m = existingMatch.itemCode.match(/^[A-Z0-9_.-]+-(?:\d{2}|\d{4})-(\d{1,4})-/i);
          if (m) seqNum = m[1];
        } else {
          seqNum = await this.getNextBookSequenceNumber();
        }

        basePrefix = `${prefix}-${year}-${seqNum}`;
      } else if (bib.callNumber && bib.callNumber.trim()) {
        basePrefix = bib.callNumber.trim().toUpperCase().replace(/[\s/\\_]+/g, "-");
      } else {
        // Format Standar Default: S (Sirkulasi) atau R (Referensi) dengan tahun 2 digit (YY)
        const isRef = bib.collectionTypeId === 2;
        const prefix = isRef ? "R" : "S";
        const year = this.formatItemCodeYear(bib.publishYear);

        const existingMatch = allBibItems.find(i => /^[A-Z0-9_.-]+-(?:\d{2}|\d{4})-(\d{1,4})-/i.test(i.itemCode));
        let seqNum = "1001";
        if (existingMatch) {
          const m = existingMatch.itemCode.match(/^[A-Z0-9_.-]+-(?:\d{2}|\d{4})-(\d{1,4})-/i);
          if (m) seqNum = m[1];
        } else {
          seqNum = await this.getNextBookSequenceNumber();
        }

        basePrefix = `${prefix}-${year}-${seqNum}`;
      }
    }

    const existingCodes = await db.query.items.findMany({
      where: and(eq(items.bibliographyId, bibliographyId), isNull(items.deletedAt)),
      columns: { itemCode: true },
    });

    const used = new Set(existingCodes.map((i) => i.itemCode.toUpperCase()));
    const usesCFormat = Array.from(used).some((c) => /-c\d+$/i.test(c));

    // Cari nomor urut c{n} atau {nn} tertinggi yang sudah ada di buku ini agar salinan selalu melanjutkan
    let maxCopyNum = 0;
    for (const code of used) {
      const m = code.match(/-c(\d+)$/i) || code.match(/-(\d+)$/i);
      if (m) {
        const val = parseInt(m[1], 10);
        if (!isNaN(val) && val > maxCopyNum) maxCopyNum = val;
      }
    }

    const startNum = Math.max(1, maxCopyNum + 1);
    for (let n = startNum; n <= startNum + 1000; n++) {
      const code = usesCFormat
        ? `${basePrefix}-c${n}`
        : `${basePrefix}-${String(n).padStart(2, "0")}`;
      if (!used.has(code.toUpperCase())) {
        const globalExists = await db.query.items.findFirst({
          where: and(eq(items.itemCode, code), isNull(items.deletedAt)),
          columns: { id: true },
        });
        if (!globalExists) return code;
      }
    }
    return `${basePrefix}-${Date.now().toString().slice(-4)}`;
  }

  async generateItemCodePreview(bibliographyId: string, customPattern?: string): Promise<string> {
    return this.generateItemCode(bibliographyId, customPattern);
  }

  async generateCodePreview(collectionTypeCode?: string, publishYear?: number): Promise<string> {
    const prefix = collectionTypeCode?.toUpperCase() === "R" ? "R" : "S";
    const year = this.formatItemCodeYear(publishYear);
    const seqNum = await this.getNextBookSequenceNumber();
    return `${prefix}-${year}-${seqNum}-c1`;
  }

  async createItem(data: CreateItemData) {
    const bib = await db.query.bibliographies.findFirst({ where: eq(bibliographies.id, data.bibliographyId) });
    if (!bib) return { success: false, message: "Bibliography not found" };

    const userProvidedCode = data.itemCode;
    let itemCode: string;
    if (!userProvidedCode) {
      itemCode = await this.generateItemCode(data.bibliographyId, (data as any).pattern);
    } else {
      const existing = await db.query.items.findFirst({
        where: and(eq(items.itemCode, userProvidedCode), isNull(items.deletedAt)),
      });
      if (existing) return { success: false, message: "item_code already exists" };
      itemCode = userProvidedCode;
    }

    const location = await db.query.locations.findFirst({ where: eq(locations.id, data.locationId) });
    if (!location) return { success: false, message: "Location not found" };

    let result: any;
    try {
      result = await db.transaction(async (tx) => {
        const effectiveInventoryCode = data.inventoryCode && data.inventoryCode.trim() !== "" ? data.inventoryCode.trim() : itemCode;
        const insertData: any = {
          ...data,
          itemCode,
          inventoryCode: effectiveInventoryCode,
          price: data.price != null ? String(data.price) : null,
          qrToken: this.generateQrToken(),
          qrVersion: 1,
          qrGeneratedAt: new Date(),
        };
        delete insertData.pattern;
        const [newItem] = await tx.insert(items).values(insertData).returning();
        await syncCollectionAvailableStock(tx, data.bibliographyId);
        return newItem;
      });
    } catch (err: any) {
      // Handle unique constraint violations gracefully
      if (err?.cause?.code === '23505' || err?.code === '23505') {
        const detail = err?.cause?.detail || err?.detail || '';
        if (detail.includes('item_code') || detail.includes('item_item_code')) {
          return { success: false, message: "item_code already exists" };
        }
        if (detail.includes('inventory_code') || detail.includes('item_inventory_code')) {
          return { success: false, message: "inventory_code already exists" };
        }
        if (detail.includes('qr_token') || detail.includes('item_qr_token')) {
          return { success: false, message: "QR token collision, please retry" };
        }
      }
      throw err;
    }

    if (result?.status === "available") {
      await reservationService.fulfillNextReservation(data.bibliographyId);
    }

    return { success: true, message: "Item created", data: result };
  }

  async bulkCreate(bibliographyId: string, data: BulkCreateItemData) {
    const bib = await db.query.bibliographies.findFirst({ where: eq(bibliographies.id, bibliographyId) });
    if (!bib) return { success: false, message: "Bibliography not found" };

    const createdItems: any[] = [];
    const errors: { itemCode: string; error: string }[] = [];

    let fallbackLocationId = data.defaults?.locationId;
    if (!fallbackLocationId) {
      const firstLocation = await (db.query as any).locations?.findFirst?.();
      fallbackLocationId = firstLocation?.id ?? 1;
    }

    await db.transaction(async (tx) => {
      const runInSavepoint = async (fn: (itemTx: typeof tx) => Promise<void>) => {
        if (typeof (tx as any).transaction === "function") {
          await (tx as any).transaction(fn);
        } else {
          await fn(tx);
        }
      };

      for (const itemData of data.items) {
        try {
          await runInSavepoint(async (itemTx) => {
            const existing = await itemTx.query.items.findFirst({
              where: and(eq(items.itemCode, itemData.itemCode), isNull(items.deletedAt)),
            });
            if (existing) {
              errors.push({ itemCode: itemData.itemCode, error: "Duplicate item_code" });
              return;
            }

            const locId = itemData.locationId || fallbackLocationId || 1;
            const effectiveInventory =
              itemData.inventoryCode && itemData.inventoryCode.trim() !== ""
                ? itemData.inventoryCode.trim()
                : itemData.itemCode;
            const [newItem] = await itemTx
              .insert(items)
              .values({
                bibliographyId,
                itemCode: itemData.itemCode,
                inventoryCode: effectiveInventory,
                callNumber: itemData.callNumber || null,
                locationId: locId,
                source: data.defaults?.source || null,
                priceCurrency: data.defaults?.priceCurrency || "IDR",
                collectionTypeId:
                  (itemData as any).collectionTypeId ||
                  data.defaults?.collectionTypeId ||
                  bib.collectionTypeId ||
                  null,
                status: ((itemData as any).status || data.defaults?.status || "available") as any,
                qrToken: this.generateQrToken(),
                qrVersion: 1,
                qrGeneratedAt: new Date(),
              })
              .returning();
            createdItems.push(newItem);
          });
        } catch (err) {
          errors.push({
            itemCode: itemData.itemCode,
            error: err instanceof Error ? err.message : "Unknown error",
          });
        }
      }
      await syncCollectionAvailableStock(tx, bibliographyId);
    });

    if (createdItems.some((item) => item?.status === "available")) {
      await reservationService.fulfillNextReservation(bibliographyId);
    }

    return { success: true, message: `Created ${createdItems.length} items`, data: { created: createdItems.length, items: createdItems, errors } };
  }

  async standardizeCodes(bibliographyId: string, customPrefix?: string) {
    const bib = await db.query.bibliographies.findFirst({
      where: and(eq(bibliographies.id, bibliographyId), isNull(bibliographies.deletedAt)),
      with: { collectionType: true }
    });
    if (!bib) return { success: false, message: "Bibliography not found" };

    const activeItems = await db.query.items.findMany({
      where: and(eq(items.bibliographyId, bibliographyId), isNull(items.deletedAt)),
      orderBy: (items, { asc }) => [asc(items.createdAt), asc(items.id)],
    });

    if (activeItems.length === 0) {
      return { success: true, message: "Belum ada eksemplar untuk diseragamkan", data: { updatedCount: 0, canonicalPrefix: "", items: [] } };
    }

    // 1. Tentukan canonical base prefix
    let canonicalPrefix = (customPrefix || "").trim().toUpperCase().replace(/[\s/\\_]+/g, "-");

    if (!canonicalPrefix) {
      // Cari prefix standar yang paling banyak digunakan atau terbaru pada buku ini
      const prefixCounts = new Map<string, number>();
      for (const it of activeItems) {
        const match = it.itemCode.match(/^([SR]-(?:\d{2}|\d{4})-[A-Z0-9]+)-c\d+$/i) ||
                      it.itemCode.match(/^([SR]-(?:\d{2}|\d{4})-[A-Z0-9]+)/i);
        if (match) {
          const p = match[1].toUpperCase();
          prefixCounts.set(p, (prefixCounts.get(p) || 0) + 1);
        }
      }

      if (prefixCounts.size > 0) {
        let maxCount = 0;
        for (const [p, count] of prefixCounts.entries()) {
          if (count > maxCount) {
            maxCount = count;
            canonicalPrefix = p;
          }
        }
      }

      // Jika belum ditemukan (misal semua item diawali ITEM-), bentuk prefix standar baru
      if (!canonicalPrefix) {
        const isRef =
          (bib as any).collectionType?.code?.toUpperCase() === "R" ||
          (bib as any).collectionType?.canBeBorrowed === false ||
          bib.collectionTypeId === 2;
        const prefix = isRef ? "R" : "S";
        const year = this.formatItemCodeYear(bib.publishYear);
        const [totalCount] = await db.select({ count: sql<number>`count(*)` }).from(items);
        const nextNum = 1000 + (Number(totalCount?.count || 0) % 8999) + 1;
        canonicalPrefix = `${prefix}-${year}-${Math.min(9999, nextNum)}`;
      }
    }

    // Batasi panjang prefix agar INV-<prefix>-c<n> selalu muat dalam varchar(50)
    if (canonicalPrefix.length > 40) {
      canonicalPrefix = canonicalPrefix.slice(0, 40).replace(/-+$/g, "");
    }

    // 2. Perbarui seluruh kode eksemplar dalam transaksi atomic
    const updatedItems: any[] = [];
    try {
      await db.transaction(async (tx) => {
        // Tahap 1: Pindahkan itemCode dan inventoryCode ke nilai sementara
        // agar pertukaran urutan / kode antar-eksemplar tidak memicu unique violation
        for (let i = 0; i < activeItems.length; i++) {
          const it = activeItems[i];
          await tx
            .update(items)
            .set({
              itemCode: `TEMP-STD-${it.id}`,
              inventoryCode: `TEMP-INV-${it.id}`,
            })
            .where(eq(items.id, it.id));
        }

        // Kumpulkan kode yang sudah dipakai oleh item soft-deleted atau bibliografi lain
        const occupiedItemCodes = new Set<string>();
        const occupiedInventoryCodes = new Set<string>();
        if (typeof (tx as any).select === "function") {
          const conflictingRows = await tx
            .select({
              itemCode: items.itemCode,
              inventoryCode: items.inventoryCode,
            })
            .from(items)
            .where(
              and(
                or(ne(items.bibliographyId, bibliographyId), isNotNull(items.deletedAt)),
                or(
                  ilike(items.itemCode, `${canonicalPrefix}-c%`),
                  ilike(items.inventoryCode, `INV-${canonicalPrefix}-c%`)
                )
              )
            );
          for (const row of conflictingRows || []) {
            if (row.itemCode) occupiedItemCodes.add(String(row.itemCode).toUpperCase());
            if (row.inventoryCode) occupiedInventoryCodes.add(String(row.inventoryCode).toUpperCase());
          }
        }

        // Tahap 2: Terapkan format standar UMC: [canonicalPrefix]-c1, c2, ... sambil melewati nomor yang bentrok
        let nextCopyNum = 1;
        for (let i = 0; i < activeItems.length; i++) {
          const it = activeItems[i];
          let newCode = `${canonicalPrefix}-c${nextCopyNum}`;
          let newInvCode = `INV-${newCode}`;

          while (
            occupiedItemCodes.has(newCode.toUpperCase()) ||
            occupiedInventoryCodes.has(newInvCode.toUpperCase())
          ) {
            nextCopyNum += 1;
            newCode = `${canonicalPrefix}-c${nextCopyNum}`;
            newInvCode = `INV-${newCode}`;
          }

          occupiedItemCodes.add(newCode.toUpperCase());
          occupiedInventoryCodes.add(newInvCode.toUpperCase());
          nextCopyNum += 1;

          const [updated] = await tx
            .update(items)
            .set({
              itemCode: newCode,
              inventoryCode: newInvCode,
              updatedAt: new Date(),
            })
            .where(eq(items.id, it.id))
            .returning();
          updatedItems.push(updated);
        }
      });
    } catch (err: any) {
      if (err?.cause?.code === "23505" || err?.code === "23505") {
        return {
          success: false,
          message:
            "Terjadi konflik kode eksemplar atau inventaris yang sudah digunakan oleh data lain. Gunakan prefix kustom yang berbeda.",
        };
      }
      throw err;
    }

    return {
      success: true,
      message: `Berhasil menyeragamkan ${updatedItems.length} eksemplar ke format ${canonicalPrefix}`,
      data: {
        canonicalPrefix,
        updatedCount: updatedItems.length,
        items: updatedItems,
      },
    };
  }

  async updateItem(id: string, data: UpdateItemData) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };

    // Validasi duplikasi itemCode jika diubah
    if (data.itemCode && data.itemCode !== existingItem.itemCode) {
      const duplicate = await db.query.items.findFirst({
        where: and(eq(items.itemCode, data.itemCode), isNull(items.deletedAt)),
      });
      if (duplicate) {
        return { success: false, message: "Kode item sudah digunakan oleh item lain" };
      }
    }

    const result = await db.transaction(async (tx) => {
      const updateData: any = { ...data, updatedAt: new Date() };
      if (data.price != null) updateData.price = String(data.price);
      const [updated] = await tx.update(items).set(updateData).where(eq(items.id, id)).returning();
      
      // Sinkronisasi stok koleksi agar tetap sinkron jika status item berubah
      await syncCollectionAvailableStock(tx, existingItem.bibliographyId);
      
      return updated;
    });

    if (result?.status === "available") {
      await reservationService.fulfillNextReservation(existingItem.bibliographyId);
    }

    return { success: true, message: "Item updated", data: result };
  }

  async updateItemStatus(id: string, status: string) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };

    const result = await db.transaction(async (tx) => {
      const [updated] = await tx.update(items).set({ status: status as any, updatedAt: new Date() }).where(eq(items.id, id)).returning();
      await syncCollectionAvailableStock(tx, existingItem.bibliographyId);
      return updated;
    });

    if (status === "available") {
      await reservationService.fulfillNextReservation(existingItem.bibliographyId);
    }

    return { success: true, message: "Status updated", data: result };
  }

  async updateItemLocation(id: string, locationId: number) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };

    const [updated] = await db.update(items).set({ locationId, updatedAt: new Date() }).where(eq(items.id, id)).returning();
    return { success: true, message: "Location updated", data: updated };
  }

  async deleteItem(id: string) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };
    if (existingItem.status === "loaned") return { success: false, message: "Cannot delete loaned item" };

    await db.transaction(async (tx) => {
      await tx.update(items).set({ deletedAt: new Date(), status: "lost" }).where(eq(items.id, id));
      await syncCollectionAvailableStock(tx, existingItem.bibliographyId);
    });

    return { success: true, message: "Item deleted" };
  }

  async regenerateQr(id: string, userId?: string) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };

    const oldVersion = existingItem.qrVersion || 0;
    const newVersion = oldVersion + 1;
    const newToken = this.generateQrToken();

    await db.transaction(async (tx) => {
      const [updated] = await tx.update(items).set({
        qrToken: newToken,
        qrVersion: newVersion,
        qrGeneratedAt: new Date(),
        qrRevokedAt: null,
        updatedAt: new Date(),
      }).where(eq(items.id, id)).returning();

      await tx.insert(logs).values({
        userId: userId || null,
        action: "update",
        entity: "item",
        entityId: id,
        detail: JSON.stringify({
          event: "QR_REGENERATED",
          itemCode: existingItem.itemCode,
          oldVersion,
          newVersion,
        }),
      });

      return updated;
    });

    const updated = await db.query.items.findFirst({ where: eq(items.id, id) });
    return { success: true, message: "QR regenerated", data: updated };
  }

  async revokeQr(id: string, userId?: string) {
    const existingItem = await db.query.items.findFirst({
      where: and(eq(items.id, id), isNull(items.deletedAt)),
    });
    if (!existingItem) return { success: false, message: "Item not found" };

    await db.transaction(async (tx) => {
      const [updated] = await tx.update(items).set({
        qrRevokedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(items.id, id)).returning();

      await tx.insert(logs).values({
        userId: userId || null,
        action: "update",
        entity: "item",
        entityId: id,
        detail: JSON.stringify({
          event: "QR_REVOKED",
          itemCode: existingItem.itemCode,
          version: existingItem.qrVersion,
        }),
      });

      return updated;
    });

    const updated = await db.query.items.findFirst({ where: eq(items.id, id) });
    return { success: true, message: "QR revoked", data: updated };
  }

  async getBulkLabelData(ids: string[]) {
    const result = await db.query.items.findMany({
      where: and(isNull(items.deletedAt), sql`${items.id} = ANY(${ids})`),
      with: { bibliography: true, location: true },
    });
    return result;
  }
}

export const itemService = new ItemService();
