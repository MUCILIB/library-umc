import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, Printer, CheckSquare, Square, AlertCircle, Barcode, QrCode } from "lucide-react";
import Modal from "@/components/ui/modal";
import { bibliographyApi, type Bibliography, type Item } from "@/api/client";
import { useToast } from "@/hooks/useToast";
import { encodeCode128SvgData } from "@/utils/code128";
import { encodeQrSvgData } from "@/utils/qrcode";
import { openBookLabelsPrintWindow } from "@/utils/printBookLabels";
import { cn } from "@/lib/utils";

export type LabelCodeType = "barcode" | "qr";

export interface PrintBookLabelsModalProps {
  bib: Bibliography | null;
  onClose: () => void;
}

const CODE_TYPE_OPTIONS: ReadonlyArray<{
  value: LabelCodeType;
  label: string;
  description: string;
  icon: typeof Barcode;
}> = [
  {
    value: "barcode",
    label: "Barcode (Code 128)",
    description: "Cocok untuk scanner laser & kamera",
    icon: Barcode,
  },
  {
    value: "qr",
    label: "QR Code",
    description: "Cepat dipindai kamera HP & webcam",
    icon: QrCode,
  },
];

const LABELS_PER_PAGE_OPTIONS = [
  { value: 4, label: "4 Label / Lembar", grid: "2 × 2" },
  { value: 6, label: "6 Label / Lembar (Standar)", grid: "2 × 3" },
  { value: 8, label: "8 Label / Lembar", grid: "2 × 4" },
  { value: 10, label: "10 Label / Lembar", grid: "2 × 5" },
  { value: 12, label: "12 Label / Lembar", grid: "2 × 6" },
] as const;

export function PrintBookLabelsModal({ bib, onClose }: PrintBookLabelsModalProps) {
  const { success: toastSuccess, error: toastError } = useToast();
  const [fullBib, setFullBib] = useState<Bibliography | null>(bib);
  const [items, setItems] = useState<Item[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [perPage, setPerPage] = useState<number>(6);
  const [codeType, setCodeType] = useState<LabelCodeType>("barcode");
  const [loading, setLoading] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<"download" | "print" | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!bib) return;
    setFullBib(bib);
    setLoadError(null);
    const initialItems = ((bib as any).items as Item[] | undefined) || [];
    if (initialItems.length > 0) {
      setItems(initialItems);
      setSelectedItemIds(new Set(initialItems.map((i) => i.id)));
    } else {
      setItems([]);
      setSelectedItemIds(new Set());
    }

    let active = true;
    setLoading(true);
    Promise.all([
      bibliographyApi.getById(bib.id).catch(() => ({ data: bib })),
      bibliographyApi.getItems(bib.id).catch(() => ({ data: initialItems })),
    ])
      .then(([bibRes, itemsRes]) => {
        if (!active) return;
        const resolvedBib = bibRes.data || bib;
        const rawItems =
          Array.isArray(itemsRes.data) && itemsRes.data.length > 0
            ? itemsRes.data
            : ((resolvedBib as any).items as Item[] | undefined) || [];
        const resolvedItems = [...rawItems].sort((a, b) =>
          (a.itemCode || "").localeCompare(b.itemCode || "", undefined, {
            numeric: true,
            sensitivity: "base",
          })
        );
        setFullBib(resolvedBib);
        setItems(resolvedItems);
        setSelectedItemIds(new Set(resolvedItems.map((i) => i.id)));
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Gagal memuat daftar salinan buku");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bib]);

  const currentBib = fullBib || bib;

  const selectedItems = useMemo(
    () => items.filter((item) => selectedItemIds.has(item.id)),
    [items, selectedItemIds]
  );

  const previewItem = selectedItems[0] || items[0] || null;
  const previewBarcode = useMemo(
    () => encodeCode128SvgData(previewItem?.itemCode || "S-26-10001-c1"),
    [previewItem?.itemCode]
  );
  const previewQrPayload =
    (previewItem?.qrToken && previewItem.qrToken.trim()) ||
    previewItem?.itemCode ||
    "S-26-10001-c1";
  const previewQr = useMemo(
    () => encodeQrSvgData(previewQrPayload, 1),
    [previewQrPayload]
  );

  if (!bib || !currentBib) return null;

  const authorsText = (() => {
    const names = (currentBib.authors || []).map((a) => a.name).filter(Boolean);
    if (names.length === 0) return currentBib.unlistedAuthorsLabel || "-";
    return currentBib.unlistedAuthorsLabel
      ? `${names.join(", ")}, ${currentBib.unlistedAuthorsLabel}`
      : names.join(", ");
  })();

  const classificationLines = (() => {
    const classNo = (currentBib.classification || "").trim();
    const callNo = (previewItem?.callNumber || currentBib.callNumber || "").trim();
    if (callNo) {
      const tokens = callNo.split(/\s+/).filter(Boolean);
      if (classNo && !callNo.toLowerCase().startsWith(classNo.toLowerCase())) {
        return [classNo, ...tokens];
      }
      return tokens.length > 0 ? tokens : [callNo];
    }
    if (classNo) return classNo.split(/\s+/).filter(Boolean);
    return ["-"];
  })();

  const classificationText = classificationLines.join(" ");

  const totalPages = selectedItems.length > 0 ? Math.ceil(selectedItems.length / perPage) : 0;
  const allSelected = items.length > 0 && selectedItemIds.size === items.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedItemIds(new Set());
    } else {
      setSelectedItemIds(new Set(items.map((i) => i.id)));
    }
  };

  const toggleItem = (id: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleGeneratePdf = async (mode: "download" | "print") => {
    if (selectedItems.length === 0) {
      toastError("Pilih Salinan", "Pilih minimal 1 salinan buku untuk dicetak.");
      return;
    }

    setDownloading(mode);
    try {
      const itemIdsParam =
        selectedItemIds.size === items.length ? undefined : Array.from(selectedItemIds);
      const { blob, filename } = await bibliographyApi.fetchLabelsPdf(currentBib.id, {
        perPage,
        itemIds: itemIdsParam,
        codeType,
      });

      // Detect stale backend that has not been restarted with QR PDF support yet
      const backendReturnedQr = filename.toLowerCase().includes("label-buku-qr");
      if (codeType === "qr" && !backendReturnedQr) {
        const openedFallback = openBookLabelsPrintWindow({
          title: currentBib.title,
          authorsText,
          classification: currentBib.classification,
          bibCallNumber: currentBib.callNumber,
          items: selectedItems,
          perPage,
          codeType: "qr",
        });

        if (openedFallback) {
          toastSuccess(
            "Label QR Code Siap Dicetak",
            `${selectedItems.length} label QR Code (${totalPages} halaman A4) dibuka. Gunakan "Cetak / Simpan PDF" (atau restart backend untuk unduh PDF otomatis).`
          );
          return;
        }
        throw new Error(
          "Server backend belum di-restart untuk format PDF QR Code dan pop-up browser diblokir. Silakan restart backend atau izinkan pop-up."
        );
      }

      const blobUrl = URL.createObjectURL(blob);

      if (mode === "print") {
        const opened = window.open(blobUrl, "_blank", "noopener,noreferrer");
        if (!opened) {
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
        toastSuccess(
          "Label Siap Dicetak",
          `${selectedItems.length} label (${totalPages} halaman A4) dibuka dalam PDF.`
        );
      } else {
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toastSuccess(
          "PDF Label Diunduh",
          `${filename} berisi ${selectedItems.length} label salinan buku.`
        );
      }

      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err: unknown) {
      toastError(
        "Gagal Membuat PDF Label",
        err instanceof Error ? err.message : "Terjadi kesalahan saat membuat PDF label"
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Modal
      isOpen={!!bib}
      onClose={onClose}
      title="Cetak Label & Kode Buku (PDF)"
      size="xl"
      className="max-w-5xl w-full"
    >
      <div className="space-y-4 p-1 sm:p-2 text-foreground">
        {/* Ringkasan Bibliografi — Compact Horizontal Bar */}
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground truncate">{currentBib.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              Penulis: <strong className="text-foreground">{authorsText}</strong>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-muted-foreground">
              Klasifikasi:
              <strong className="font-mono text-foreground">{classificationText}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-muted-foreground">
              Total Salinan:
              <strong className="text-foreground">{items.length} eks</strong>
            </span>
          </div>
        </div>

        {/* Main 2-Column Wide Layout (Desktop) / Stacked (Mobile) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Kolom Kiri: Pengaturan Kode, Tata Letak A4, & Pratinjau Label */}
          <div className="space-y-4 lg:col-span-7">
            {/* Pilihan Format Kode Label (Barcode / QR Code) */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Jenis Kode pada Label
              </label>
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Jenis Kode pada Label"
              >
                {CODE_TYPE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const isSelected = codeType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setCodeType(opt.value)}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer",
                        isSelected
                          ? "border-primary bg-primary/10 text-primary shadow-xs"
                          : "border-border bg-card text-muted-foreground hover:bg-muted/50"
                      )}
                    >
                      <div
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-lg border",
                          isSelected
                            ? "border-primary/30 bg-primary text-primary-foreground"
                            : "border-border bg-muted/60 text-muted-foreground"
                        )}
                      >
                        <Icon className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "text-xs font-bold leading-tight",
                            isSelected ? "text-primary" : "text-foreground"
                          )}
                        >
                          {opt.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground leading-tight">
                          {opt.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pilihan Jumlah Label Per Lembar A4 */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Tata Letak Kertas A4 (Label / Lembar)
                </label>
                <span className="text-[11px] text-muted-foreground">
                  Estimasi:{" "}
                  <strong className="text-foreground">{selectedItems.length} label</strong> •{" "}
                  <strong className="text-foreground">{totalPages} hal. A4</strong> (~9,2 × 4,4 cm)
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {LABELS_PER_PAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPerPage(opt.value)}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-all cursor-pointer",
                      perPage === opt.value
                        ? "border-primary bg-primary/10 text-primary font-bold shadow-xs"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/50"
                    )}
                  >
                    <span className="text-base font-extrabold leading-tight">{opt.value}</span>
                    <span className="text-[10px] leading-tight mt-0.5">Grid {opt.grid}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Pratinjau 1 Stiker Label (Flex Berjejer Samping) */}
            <div className="space-y-2">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Pratinjau Format Label Buku (Posisi Samping / Punggung di Kanan)
              </span>
              <div className="rounded-xl border border-border bg-muted/30 p-4 flex items-center justify-center">
                <div className="w-full max-w-[420px] rounded-lg border border-dashed border-slate-400 bg-white text-slate-900 shadow-xs overflow-hidden">
                  {/* Header Strip */}
                  <div className="flex text-white">
                    <div className="w-[65%] flex items-center justify-between bg-slate-900 px-3 py-1.5">
                      <span className="text-[10px] font-bold tracking-wide">
                        UPT PERPUSTAKAAN UMC
                      </span>
                      <span className="text-[10px] text-slate-300">
                        {Math.min(1, selectedItems.length)}/{Math.max(1, selectedItems.length)}
                      </span>
                    </div>
                    <div className="w-[35%] flex items-center justify-center bg-slate-800 px-2 py-1.5 border-l border-slate-700">
                      <span className="text-[9px] font-bold tracking-wider uppercase text-slate-100">
                        KLASIFIKASI
                      </span>
                    </div>
                  </div>

                  {/* Body Flex Row */}
                  <div className="flex items-stretch">
                    {/* Kiri: Judul, Penulis, Barcode / QR Code */}
                    <div className="w-[65%] p-3 flex flex-col justify-between gap-2.5">
                      <div>
                        <p className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug">
                          {currentBib.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 line-clamp-1">
                          Penulis: {authorsText}
                        </p>
                      </div>
                      <div className="border-t border-slate-200 pt-2">
                        {codeType === "qr" ? (
                          <div className="flex items-center gap-3">
                            <div className="shrink-0 rounded border border-slate-300 bg-white p-0.5">
                              <svg
                                viewBox={`0 0 ${previewQr.size} ${previewQr.size}`}
                                className="size-20"
                                shapeRendering="crispEdges"
                                aria-label={`QR Code ${previewItem?.itemCode || "preview"}`}
                              >
                                <rect
                                  x={0}
                                  y={0}
                                  width={previewQr.size}
                                  height={previewQr.size}
                                  fill="#FFFFFF"
                                />
                                {previewQr.rects.map((rect, idx) => (
                                  <rect
                                    key={idx}
                                    x={rect.x}
                                    y={rect.y}
                                    width={rect.width}
                                    height={1}
                                    fill="#000000"
                                  />
                                ))}
                              </svg>
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                                QR Code Sirkulasi
                              </p>
                              <p className="font-mono text-[11px] font-bold tracking-wider text-slate-900 break-all">
                                {previewItem?.itemCode || "Belum ada salinan"}
                              </p>
                              <p className="text-[9px] text-slate-500">Pindai untuk sirkulasi</p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center">
                            <svg
                              viewBox={`0 0 ${previewBarcode.totalModules} 36`}
                              className="h-9 w-full max-w-[200px]"
                              preserveAspectRatio="none"
                              aria-label={`Barcode ${previewItem?.itemCode || "preview"}`}
                            >
                              <rect
                                x={0}
                                y={0}
                                width={previewBarcode.totalModules}
                                height={36}
                                fill="#FFFFFF"
                              />
                              {previewBarcode.bars.map((bar, idx) => (
                                <rect
                                  key={idx}
                                  x={bar.x}
                                  y={0}
                                  width={bar.width}
                                  height={36}
                                  fill="#000000"
                                />
                              ))}
                            </svg>
                            <span className="mt-1 font-mono text-[11px] font-bold tracking-wider text-slate-900">
                              {previewItem?.itemCode || "Belum ada salinan"}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Kanan: No. Klasifikasi (Punggung Buku) */}
                    <div className="w-[35%] border-l border-dashed border-slate-400 bg-slate-50 px-2.5 py-3 flex flex-col items-center justify-center text-center">
                      {classificationLines.map((line, idx) => (
                        <span
                          key={`${line}-${idx}`}
                          className="text-sm font-extrabold tracking-tight text-slate-900 leading-snug break-all"
                        >
                          {line}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Kolom Kanan: Daftar Salinan yang Akan Dicetak */}
          <div className="flex flex-col space-y-2 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Daftar Salinan Buku ({selectedItems.length}/{items.length} dipilih)
              </span>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
                >
                  {allSelected ? (
                    <>
                      <CheckSquare className="size-3.5" />
                      Batal Pilih Semua
                    </>
                  ) : (
                    <>
                      <Square className="size-3.5" />
                      Pilih Semua
                    </>
                  )}
                </button>
              )}
            </div>

            {loading ? (
              <div className="flex flex-1 min-h-[220px] items-center justify-center py-6 text-xs text-muted-foreground gap-2 rounded-xl border border-border bg-card">
                <Loader2 className="size-4 animate-spin text-primary" />
                Memuat salinan buku...
              </div>
            ) : loadError ? (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="size-4 shrink-0" />
                <span>{loadError}</span>
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-1 min-h-[220px] items-center justify-center rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                Bibliografi ini belum memiliki salinan/eksemplar fisik. Tambahkan eksemplar
                terlebih dahulu untuk mencetak label &amp; kode buku.
              </div>
            ) : (
              <div className="max-h-64 lg:max-h-[404px] flex-1 overflow-y-auto rounded-xl border border-border divide-y divide-border bg-card">
                {items.map((item, idx) => {
                  const checked = selectedItemIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={cn(
                        "flex items-center justify-between gap-2.5 px-3 py-2 text-xs transition-colors cursor-pointer",
                        checked ? "bg-primary/[0.03] hover:bg-primary/[0.06]" : "hover:bg-muted/40"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(item.id)}
                          className="size-4 rounded border-border accent-primary cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block font-mono font-semibold text-foreground truncate">
                            {item.itemCode}
                          </span>
                          <span className="block text-[11px] text-muted-foreground truncate">
                            {item.location
                              ? `${item.location.room} - Rak ${item.location.rack}`
                              : "Sirkulasi"}
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        #{idx + 1}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex flex-col-reverse gap-2.5 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            Mode aktif:{" "}
            <strong className="text-foreground">
              {codeType === "qr" ? "QR Code" : "Barcode (Code 128)"}
            </strong>{" "}
            • {selectedItems.length} salinan ({totalPages} halaman A4)
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={downloading !== null}
              className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => handleGeneratePdf("print")}
              disabled={downloading !== null || selectedItems.length === 0}
              className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {downloading === "print" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Printer className="size-4" />
              )}
              Pratinjau / Cetak PDF
            </button>
            <button
              type="button"
              onClick={() => handleGeneratePdf("download")}
              disabled={downloading !== null || selectedItems.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {downloading === "download" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Unduh PDF Label
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default PrintBookLabelsModal;
