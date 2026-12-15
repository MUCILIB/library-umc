import { API_BASE_URL } from "@/utils/api-config";

// ==========================================
// Types
// ==========================================

export interface ApiSuccessResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Bibliography
export interface BibliographyAuthor {
  id: number;
  name: string;
  role: string;
  position: number;
}

export interface BibliographySubject {
  id: number;
  name: string;
}

export interface Bibliography {
  id: string;
  title: string;
  isbn?: string;
  issn?: string;
  isbnIssn?: string;
  edition?: string;
  publishYear?: number;
  collation?: string;
  seriesTitle?: string;
  callNumber?: string;
  classification?: string;
  notes?: string;
  image?: string;
  sor?: string;
  description?: string;
  type?: string;
  stock: number;
  authors: BibliographyAuthor[];
  subjects: BibliographySubject[];
  unlistedAuthorsLabel?: string;
  totalItems: number;
  availableItems: number;
  publisher?: { id: number; name: string };
  publicationPlace?: { id: number; name: string };
  language?: { id: number; code: string; name: string };
  collectionTypeId?: number;
  collectionType?: CollectionType;
  gmdId?: number;
  gmd?: { id: number; name: string };
  faculties?: { id: number; name: string; code?: string }[];
  studyPrograms?: { id: number; name: string; code?: string; faculty?: { id: number; name: string } }[];
  isPopular?: boolean;
  lastExportedAt?: string | null;
  exportCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface BibliographyListResponse {
  items: Bibliography[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Item
export interface Item {
  id: string;
  bibliographyId: string;
  itemCode: string;
  inventoryCode?: string;
  callNumber?: string;
  locationId?: number;
  status: string;
  site?: string;
  source?: string;
  price?: string;
  priceCurrency?: string;
  qrToken?: string;
  qrVersion?: number;
  location?: { id: number; room: string; rack: string; shelf: string };
  bibliography?: Bibliography;
  lastExportedAt?: string | null;
  exportCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

// Import
export interface ImportBatch {
  id: string;
  type: "bibliography" | "item";
  filename: string;
  status: string;
  totalRows: number;
  processedRows: number;
  validRows: number;
  invalidRows: number;
  committedRows: number;
  duplicateRows: number;
  failedRows: number;
  createdAt: string;
  committedAt?: string;
}

export interface ImportApprovalResponse {
  processed: number;
  committed: number;
  failed: number;
  remaining: number;
  hasMore: boolean;
}

export interface ImportPreviewResponse {
  batch: ImportBatch;
  rows: Array<{
    id: string;
    rowNumber: number;
    rawData: Record<string, string>;
    resolvedData?: Record<string, unknown>;
    status: string;
  }>;
  errors: Array<{
    rowNumber: number;
    errors: string[];
  }>;
  pagination: PaginationMeta;
}

// ==========================================
// Auth Token & Header Utilities
// ==========================================

const TOKEN_STORAGE_KEY = "better_auth_token";

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string): void {
  if (typeof window === "undefined" || !token) return;
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearAuthToken(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ==========================================
// HTTP Client
// ==========================================

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiSuccessResponse<T>> {
  const url = `${API_BASE_URL}${path}`;
  const authHeaders = getAuthHeaders();
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      ...authHeaders,
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: response.statusText }));
    if (error.message === "Validation Error" && error.data?.fieldErrors) {
      const details = Object.entries(error.data.fieldErrors)
        .map(([field, msgs]) => {
          const fieldLabel = field === "isbnIssn" ? "ISBN/ISSN" : field === "title" ? "Judul" : field;
          return `${fieldLabel}: ${(msgs as string[]).join(", ")}`;
        })
        .join("; ");
      throw new Error(`Validasi Gagal - ${details}`);
    }
    throw new Error(error.message || `HTTP ${response.status}`);
  }

  return response.json();
}

function extractFilenameFromHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  const utf8Match = header.match(/filename\*=UTF-8''([^;\s]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, ""));
    } catch {
      return utf8Match[1].replace(/["']/g, "");
    }
  }
  const plainMatch = header.match(/filename="?([^";\n]+)"?/i);
  return plainMatch?.[1]?.trim() || null;
}

async function apiFetchBlob(path: string, fallbackFilename: string): Promise<void> {
  const url = `${API_BASE_URL}${path}`;
  const authHeaders = getAuthHeaders();
  const response = await fetch(url, {
    credentials: "include",
    headers: {
      ...authHeaders,
    },
  });

  if (!response.ok) {
    throw new Error(`Export failed: ${response.statusText}`);
  }

  const resolvedFilename =
    extractFilenameFromHeader(response.headers?.get?.("Content-Disposition")) ||
    fallbackFilename;

  const blob = await response.blob();
  const downloadUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = downloadUrl;
  a.download = resolvedFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(downloadUrl);
}

// ==========================================
// Bibliography API
// ==========================================

export const bibliographyApi = {
  list: async (params?: Record<string, string | number | undefined>, options?: RequestInit) => {
    const searchParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== "") searchParams.set(key, String(value));
      });
    }
    const query = searchParams.toString();
    try {
      return await apiFetch<BibliographyListResponse>(`/api/bibliographies${query ? `?${query}` : ""}`, options);
    } catch (err: any) {
      if (err?.status === 401 || err?.statusCode === 401 || err?.message?.includes("401") || err?.message?.includes("Unauthorized")) {
        return await apiFetch<BibliographyListResponse>(`/api/collections${query ? `?${query}` : ""}`, options);
      }
      throw err;
    }
  },

  getById: async (id: string) => {
    try {
      return await apiFetch<Bibliography>(`/api/bibliographies/${id}`);
    } catch (err: any) {
      if (err?.status === 401 || err?.statusCode === 401 || err?.message?.includes("401") || err?.message?.includes("Unauthorized")) {
        return await apiFetch<Bibliography>(`/api/collections/${id}`);
      }
      throw err;
    }
  },

  create: (data: Record<string, unknown>) =>
    apiFetch<Bibliography>("/api/bibliographies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  update: (id: string, data: Record<string, unknown>) =>
    apiFetch<Bibliography>(`/api/bibliographies/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    apiFetch<null>(`/api/bibliographies/${id}`, { method: "DELETE" }),

  getItems: (id: string) =>
    apiFetch<Item[]>(`/api/bibliographies/${id}/items`),

  checkDuplicate: (params: { isbn?: string; issn?: string; title?: string; author?: string; excludeId?: string }) => {
    const search = new URLSearchParams();
    if (params.isbn) search.set("isbn", params.isbn);
    if (params.issn) search.set("issn", params.issn);
    if (params.title) search.set("title", params.title);
    if (params.author) search.set("author", params.author);
    if (params.excludeId) search.set("excludeId", params.excludeId);
    return apiFetch<{ hasExactMatch: boolean; duplicates: Array<{ id: string; title: string; isbn?: string; issn?: string; isbnIssn?: string; classification?: string; callNumber?: string; authors: Array<{ name: string }>; similarity: string }> }>(
      `/api/bibliographies/check-duplicate?${search.toString()}`
    );
  },

  deduplicate: () =>
    apiFetch<{ processedGroups: number; mergedCount: number; cleanedDuplicates: number }>(
      "/api/bibliographies/deduplicate",
      { method: "POST" }
    ),

  fetchLabelsPdf: async (
    id: string,
    params?: { perPage?: number; itemIds?: string[]; codeType?: "barcode" | "qr" }
  ): Promise<{ blob: Blob; filename: string }> => {
    const search = new URLSearchParams();
    if (params?.perPage) search.set("perPage", String(params.perPage));
    if (params?.itemIds && params.itemIds.length > 0) {
      search.set("itemIds", params.itemIds.join(","));
    }
    if (params?.codeType) {
      search.set("codeType", params.codeType);
    }
    const qs = search.toString();
    const response = await fetch(
      `${API_BASE_URL}/api/bibliographies/${id}/labels/pdf${qs ? `?${qs}` : ""}`,
      {
        credentials: "include",
        cache: "no-store",
        headers: {
          ...getAuthHeaders(),
        },
      }
    );

    if (!response.ok) {
      const errJson = await response.json().catch(() => null);
      throw new Error(errJson?.message || `Gagal membuat PDF label (${response.status})`);
    }

    const fallbackPrefix = params?.codeType === "qr" ? "label-buku-qr" : "label-buku";
    const filename =
      extractFilenameFromHeader(response.headers?.get?.("Content-Disposition")) ||
      `${fallbackPrefix}_${params?.perPage || 6}-per-lembar.pdf`;
    const blob = await response.blob();
    return { blob, filename };
  },
};

// ==========================================
// Item API
// ==========================================

export const itemApi = {
  getById: (id: string) =>
    apiFetch<Item>(`/api/items/${id}`),

  create: (bibliographyId: string, data: Record<string, unknown>) =>
    apiFetch<Item>(`/api/bibliographies/${bibliographyId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  bulkCreate: (bibliographyId: string, data: { items: Array<Record<string, unknown>>; defaults?: Record<string, unknown> }) =>
    apiFetch<{ created: number; errors: unknown[] }>(
      `/api/bibliographies/${bibliographyId}/items/bulk`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }
    ),

  standardizeCodes: async (bibliographyId: string, customPrefix?: string) => {
    // 1. Coba endpoint resmi bibliographies
    try {
      return await apiFetch<{ canonicalPrefix: string; updatedCount: number; items: Item[] }>(
        `/api/bibliographies/${bibliographyId}/items/standardize`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customPrefix }),
        }
      );
    } catch (err: any) {
      const isNotFound =
        err?.status === 404 ||
        err?.statusCode === 404 ||
        (typeof err?.message === "string" && (err.message.includes("404") || err.message.includes("Not Found")));

      if (isNotFound) {
        // 2. Coba endpoint alias items
        try {
          return await apiFetch<{ canonicalPrefix: string; updatedCount: number; items: Item[] }>(
            `/api/items/standardize/${bibliographyId}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ customPrefix }),
            }
          );
        } catch {
          // 3. Fail-safe fallback jika backend belum restart: update per item via itemApi.update
          const itemsRes = await bibliographyApi.getItems(bibliographyId);
          const rawItems = itemsRes.data || [];
          if (rawItems.length === 0) {
            return {
              success: true,
              message: "Belum ada eksemplar untuk diseragamkan.",
              data: { canonicalPrefix: customPrefix || "", updatedCount: 0, items: [] },
            };
          }

          const prefix = customPrefix?.trim().toUpperCase().replace(/[\s/\\_]+/g, "-") || "S-24-2342";
          let updatedCount = 0;
          const updatedItems: Item[] = [];

          for (let i = 0; i < rawItems.length; i++) {
            const it = rawItems[i];
            const targetCode = `${prefix}-c${i + 1}`;
            const targetInv = it.inventoryCode && it.inventoryCode.startsWith("INV-") ? `INV-${targetCode}` : targetCode;

            if (it.itemCode !== targetCode || (it.inventoryCode && it.inventoryCode !== targetInv)) {
              const res = await itemApi.update(it.id, {
                itemCode: targetCode,
                inventoryCode: targetInv,
              });
              updatedItems.push(res.data);
              updatedCount++;
            } else {
              updatedItems.push(it);
            }
          }

          return {
            success: true,
            message: `Berhasil menyeragamkan ${updatedCount} eksemplar.`,
            data: { canonicalPrefix: prefix, updatedCount, items: updatedItems },
          };
        }
      }
      throw err;
    }
  },

  update: (id: string, data: Record<string, unknown>) =>
    apiFetch<Item>(`/api/items/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  updateStatus: (id: string, status: string) =>
    apiFetch<Item>(`/api/items/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  updateLocation: (id: string, locationId: number) =>
    apiFetch<Item>(`/api/items/${id}/location`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationId }),
    }),

  delete: (id: string) =>
    apiFetch<null>(`/api/items/${id}`, { method: "DELETE" }),

  getQrSvg: (id: string) => `${API_BASE_URL}/api/items/${id}/qr?format=svg`,
  getQrPng: (id: string) => `${API_BASE_URL}/api/items/${id}/qr?format=png`,

  resolveQr: (token: string) =>
    apiFetch<Item>(`/api/qr/resolve/${token}`),

  regenerateQr: (id: string) =>
    apiFetch<Item>(`/api/items/${id}/qr/regenerate`, { method: "POST" }),

  revokeQr: (id: string) =>
    apiFetch<Item>(`/api/items/${id}/qr/revoke`, { method: "POST" }),

  generateCode: (bibliographyId: string, pattern?: string) =>
    apiFetch<{ itemCode: string }>(
      `/api/items/generate-code/${bibliographyId}${pattern ? `?pattern=${encodeURIComponent(pattern)}` : ""}`
    ),
};

// ==========================================
// Location API
// ==========================================

export interface Location {
  id: number;
  room: string;
  rack: string;
  shelf: string;
}

export const locationApi = {
  list: () => apiFetch<Location[]>("/api/locations"),
  getById: (id: number) => apiFetch<Location>(`/api/locations/${id}`),
  create: (data: { room: string; rack: string; shelf: string }) =>
    apiFetch<Location>("/api/locations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  update: (id: number, data: { room: string; rack: string; shelf: string }) =>
    apiFetch<Location>(`/api/locations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  delete: (id: number) =>
    apiFetch<void>(`/api/locations/${id}`, { method: "DELETE" }),
};

// ==========================================
// Faculty API
// ==========================================

export interface Faculty {
  id: number;
  name: string;
  code?: string;
  createdAt?: string;
}

export const facultyApi = {
  list: () => apiFetch<Faculty[]>("/api/faculties"),

  getById: (id: number) => apiFetch<Faculty>(`/api/faculties/${id}`),

  create: (data: { name: string; code?: string }) =>
    apiFetch<Faculty>("/api/faculties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  update: (id: number, data: { name: string; code?: string }) =>
    apiFetch<Faculty>(`/api/faculties/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  delete: (id: number) =>
    apiFetch<null>(`/api/faculties/${id}`, { method: "DELETE" }),
};

// ==========================================
// Study Program API
// ==========================================

export interface StudyProgram {
  id: number;
  facultyId: number;
  name: string;
  code?: string;
  faculty?: { id: number; name: string };
  createdAt?: string;
}

export const studyProgramApi = {
  list: (facultyId?: number) => {
    const params = facultyId ? `?facultyId=${facultyId}` : "";
    return apiFetch<StudyProgram[]>(`/api/study-programs${params}`);
  },

  getById: (id: number) => apiFetch<StudyProgram>(`/api/study-programs/${id}`),

  create: (data: { name: string; code?: string; facultyId: number }) =>
    apiFetch<StudyProgram>("/api/study-programs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  update: (id: number, data: { name: string; code?: string; facultyId?: number }) =>
    apiFetch<StudyProgram>(`/api/study-programs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  delete: (id: number) =>
    apiFetch<null>(`/api/study-programs/${id}`, { method: "DELETE" }),
};

// ==========================================
// Collection Type / Klasifikasi Buku API
// ==========================================

export interface CollectionType {
  id: number;
  name: string;
  code: string;
  canBeBorrowed: boolean;
  description?: string | null;
  colorTag?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export const collectionTypeApi = {
  list: () => apiFetch<CollectionType[]>("/api/collection-types"),

  getById: (id: number) => apiFetch<CollectionType>(`/api/collection-types/${id}`),

  create: (data: {
    name: string;
    code: string;
    canBeBorrowed?: boolean;
    description?: string;
    colorTag?: string;
  }) =>
    apiFetch<CollectionType>("/api/collection-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  update: (
    id: number,
    data: {
      name?: string;
      code?: string;
      canBeBorrowed?: boolean;
      description?: string;
      colorTag?: string;
    }
  ) =>
    apiFetch<CollectionType>(`/api/collection-types/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  delete: (id: number) =>
    apiFetch<null>(`/api/collection-types/${id}`, { method: "DELETE" }),
};

// ==========================================
// GMD (General Material Designation) API
// ==========================================

export interface Gmd {
  id: number;
  name: string;
}

export const gmdApi = {
  list: () => apiFetch<Gmd[]>("/api/gmds"),
  create: (data: { name: string }) =>
    apiFetch<Gmd>("/api/gmds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  update: (id: number, data: { name: string }) =>
    apiFetch<Gmd>(`/api/gmds/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  delete: (id: number) =>
    apiFetch<null>(`/api/gmds/${id}`, { method: "DELETE" }),
};

// ==========================================
// Import API
// ==========================================

export const importApi = {
  uploadBibliography: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{ batchId: string; filename: string }>(
      "/api/import/bibliographies/upload",
      { method: "POST", body: formData }
    );
  },

  uploadItem: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{ batchId: string; filename: string }>(
      "/api/import/items/upload",
      { method: "POST", body: formData }
    );
  },

  parse: (batchId: string) =>
    apiFetch<{ totalRows: number; parsedRows: number }>(
      `/api/import/batches/${batchId}/parse`,
      { method: "POST" }
    ),

  validate: (batchId: string) =>
    apiFetch<{ totalRows: number; validRows: number; invalidRows: number }>(
      `/api/import/batches/${batchId}/validate`,
      { method: "POST" }
    ),

  preview: (batchId: string, limit = 20) =>
    apiFetch<ImportPreviewResponse>(`/api/import/batches/${batchId}/preview?limit=${limit}`),

  approve: (batchId: string) =>
    apiFetch<ImportApprovalResponse>(
      `/api/import/batches/${batchId}/approve`,
      { method: "POST" }
    ),

  cancel: (batchId: string) =>
    apiFetch<{ success: boolean }>(
      `/api/import/batches/${batchId}/cancel`,
      { method: "POST" }
    ),

  list: () => apiFetch<ImportBatch[]>("/api/import/batches"),

  get: (batchId: string) =>
    apiFetch<ImportBatch>(`/api/import/batches/${batchId}`),

  getErrors: (batchId: string) =>
    apiFetch<Array<{ rowNumber: number; errors: string[]; rawData: unknown }>>(
      `/api/import/batches/${batchId}/errors`
    ),

  downloadErrors: (batchId: string) =>
    apiFetchBlob(`/api/import/batches/${batchId}/errors.csv`, `errors-${batchId}.csv`),

  downloadTemplate: (module: string) =>
    apiFetchBlob(`/api/import/template/${module}`, `template_${module}.csv`),

  uploadGuests: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{
      total: number;
      successCount: number;
      errorCount: number;
      errors: Array<{ row: number; errors: string[] }>;
    }>("/api/import/guests", { method: "POST", body: formData });
  },

  uploadUsers: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{
      total: number;
      successCount: number;
      errorCount: number;
      errors: Array<{ row: number; errors: string[] }>;
    }>("/api/import/users", { method: "POST", body: formData });
  },

  uploadLoans: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<{
      total: number;
      successCount: number;
      errorCount: number;
      errors: Array<{ row: number; errors: string[] }>;
    }>("/api/import/loans", { method: "POST", body: formData });
  },
};

// ==========================================
// Export API
// ==========================================

export interface ExportFilterParams {
  facultyId?: number | string;
  studyProgramId?: number | string;
  categoryId?: number | string;
  subject?: string;
  status?: string;
  exportStatus?: "all" | "exported" | "unexported";
  delimiter?: ";" | ",";
  format?: "library" | "slims";
}

export const exportApi = {
  downloadBibliographies: (params?: ExportFilterParams) => {
    const query = new URLSearchParams();
    if (params?.facultyId) query.set("facultyId", String(params.facultyId));
    if (params?.studyProgramId) query.set("studyProgramId", String(params.studyProgramId));
    if (params?.categoryId) query.set("categoryId", String(params.categoryId));
    if (params?.subject) query.set("subject", params.subject);
    if (params?.status) query.set("status", params.status);
    if (params?.exportStatus && params.exportStatus !== "all") query.set("exportStatus", params.exportStatus);
    if (params?.delimiter) query.set("delimiter", params.delimiter);
    if (params?.format) query.set("format", params.format);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/bibliographies${qs ? `?${qs}` : ""}`, "bibliographies_export.csv");
  },

  downloadBibliographiesPdf: (params?: ExportFilterParams) => {
    const query = new URLSearchParams();
    if (params?.facultyId) query.set("facultyId", String(params.facultyId));
    if (params?.studyProgramId) query.set("studyProgramId", String(params.studyProgramId));
    if (params?.categoryId) query.set("categoryId", String(params.categoryId));
    if (params?.subject) query.set("subject", params.subject);
    if (params?.status) query.set("status", params.status);
    if (params?.exportStatus && params.exportStatus !== "all") query.set("exportStatus", params.exportStatus);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/bibliographies/pdf${qs ? `?${qs}` : ""}`, "katalog_koleksi_umc.pdf");
  },

  downloadItems: (params?: ExportFilterParams) => {
    const query = new URLSearchParams();
    if (params?.facultyId) query.set("facultyId", String(params.facultyId));
    if (params?.studyProgramId) query.set("studyProgramId", String(params.studyProgramId));
    if (params?.categoryId) query.set("categoryId", String(params.categoryId));
    if (params?.subject) query.set("subject", params.subject);
    if (params?.status) query.set("status", params.status);
    if (params?.exportStatus && params.exportStatus !== "all") query.set("exportStatus", params.exportStatus);
    if (params?.delimiter) query.set("delimiter", params.delimiter);
    if (params?.format) query.set("format", params.format);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/items${qs ? `?${qs}` : ""}`, "items_export.csv");
  },

  downloadGuests: (params?: { startDate?: string; endDate?: string; faculty?: string; major?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.startDate) query.set("startDate", params.startDate);
    if (params?.endDate) query.set("endDate", params.endDate);
    if (params?.faculty) query.set("faculty", params.faculty);
    if (params?.major) query.set("major", params.major);
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/guests${qs ? `?${qs}` : ""}`, "guests_export.csv");
  },

  downloadLoans: (params?: { status?: string; startDate?: string; endDate?: string; faculty?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.status && params.status !== "all") query.set("status", params.status);
    if (params?.startDate) query.set("startDate", params.startDate);
    if (params?.endDate) query.set("endDate", params.endDate);
    if (params?.faculty) query.set("faculty", params.faculty);
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/loans${qs ? `?${qs}` : ""}`, "loans_export.csv");
  },

  downloadUsers: (params?: { role?: string; faculty?: string; banned?: boolean; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.role && params.role !== "all") query.set("role", params.role);
    if (params?.faculty) query.set("faculty", params.faculty);
    if (params?.banned !== undefined) query.set("banned", String(params.banned));
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return apiFetchBlob(`/api/export/users${qs ? `?${qs}` : ""}`, "users_export.csv");
  },
};

// ==========================================
// Guest / Presensi Kiosk API
// ==========================================

export interface GuestLookupResponse {
  memberId: string;
  name: string;
  nim?: string | null;
  cardNumber?: string | null;
  prodi: string;
  faculty: string;
  cardStatus?: string;
  memberType?: string;
}

export interface GuestScanResponse {
  id: string;
  memberId: string;
  name: string;
  email?: string | null;
  prodi: string;
  faculty: string;
  timestamp: string;
  cardNumber?: string;
  nim?: string;
  alreadyCheckedIn: boolean;
}

export interface NonMemberGuestPayload {
  fullName: string;
  institution: string;
  purpose: string;
  phone?: string;
  studyProgramId?: number | null;
  facultyId?: number | null;
}

export const guestApi = {
  lookup: (identifier: string) =>
    apiFetch<GuestLookupResponse>(
      `/api/guests/lookup?identifier=${encodeURIComponent(identifier)}`
    ),

  scan: (memberIdentifier: string) =>
    apiFetch<GuestScanResponse>("/api/guests/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberIdentifier }),
    }),

  createNonMember: (data: NonMemberGuestPayload) =>
    apiFetch<any>("/api/guests/non-member", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  createAbsensi: (data: { name: string; major: string }) =>
    apiFetch<any>("/api/guests/absensi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  list: (params?: {
    page?: number;
    limit?: number;
    studyProgramId?: number;
    facultyId?: number;
    type?: string;
    search?: string;
  }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.studyProgramId) query.set("studyProgramId", String(params.studyProgramId));
    if (params?.facultyId) query.set("facultyId", String(params.facultyId));
    if (params?.type) query.set("type", params.type);
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return apiFetch<any[]>(`/api/guests${qs ? `?${qs}` : ""}`);
  },
};

// ==========================================
// Roles & Dynamic RBAC API
// ==========================================

export interface Role {
  id: string;
  name: string;
  description?: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  permissionsCount?: number;
}

export interface PermissionItem {
  menuKey: string;
  canView: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface RoleDetail extends Role {
  permissions: PermissionItem[];
}

export interface SidebarMenuMeta {
  key: string;
  label: string;
  group: string;
  description: string;
}

export const roleApi = {
  getMenus: () => apiFetch<SidebarMenuMeta[]>("/api/roles/menus"),
  getMyPermissions: () =>
    apiFetch<{
      role: string;
      permissions: Record<string, { canView: boolean; canAdd: boolean; canEdit: boolean; canDelete: boolean }>;
    }>("/api/roles/me/permissions"),
  getAll: () => apiFetch<Role[]>("/api/roles"),
  getById: (id: string) => apiFetch<RoleDetail>(`/api/roles/${id}`),
  create: (data: { name: string; description?: string }) =>
    apiFetch<RoleDetail>("/api/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  update: (id: string, data: { name?: string; description?: string }) =>
    apiFetch<Role>(`/api/roles/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    apiFetch<null>(`/api/roles/${id}`, { method: "DELETE" }),
  updatePermissions: (id: string, permissions: PermissionItem[]) =>
  apiFetch<RoleDetail>(`/api/roles/${id}/permissions`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ permissions }),
  }),
  };

  export { siteSettingApi } from "./siteSettingApi";
  export type {
  AllSiteSettings,
  BrandingSettings,
  BannerSettings,
  HeroSettings,
  LocationSettings,
  FooterSettings,
  } from "./siteSettingApi";

export const bookmarkApi = {
  getMyIds: () => apiFetch<string[]>("/api/bookmarks"),
  getMyBooks: () => apiFetch<Bibliography[]>("/api/bookmarks?full=true"),
  check: (bibliographyId: string) =>
    apiFetch<{ isSaved: boolean }>(`/api/bookmarks/check/${bibliographyId}`),
  toggle: (bibliographyId: string) =>
    apiFetch<{ saved: boolean }>(`/api/bookmarks/toggle/${bibliographyId}`, {
      method: "POST",
    }),
  add: (bibliographyId: string) =>
    apiFetch<{ saved: boolean }>(`/api/bookmarks/${bibliographyId}`, {
      method: "POST",
    }),
  remove: (bibliographyId: string) =>
    apiFetch<{ removed: boolean }>(`/api/bookmarks/${bibliographyId}`, {
      method: "DELETE",
    }),
  sync: (bibliographyIds: string[]) =>
    apiFetch<string[]>("/api/bookmarks/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bibliographyIds }),
    }),
};


