import { encodeCode128SvgData } from "./code128";
import { encodeQrSvgData } from "./qrcode";

export interface PrintableBookLabelItem {
  id: string;
  itemCode: string;
  callNumber?: string | null;
  qrToken?: string | null;
}

export interface PrintableBookLabelOptions {
  title: string;
  authorsText: string;
  classification?: string | null;
  bibCallNumber?: string | null;
  items: PrintableBookLabelItem[];
  perPage: number;
  codeType: "barcode" | "qr";
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSpineLines(
  bibClassification?: string | null,
  bibCallNumber?: string | null,
  itemCallNumber?: string | null
): string[] {
  const classNo = (bibClassification || "").trim();
  const callNo = (itemCallNumber || bibCallNumber || "").trim();
  if (callNo) {
    const tokens = callNo.split(/\s+/).filter(Boolean);
    if (classNo && !callNo.toLowerCase().startsWith(classNo.toLowerCase())) {
      return [classNo, ...tokens];
    }
    return tokens.length > 0 ? tokens : [callNo];
  }
  if (classNo) return classNo.split(/\s+/).filter(Boolean);
  return ["-"];
}

function renderQrSvgMarkup(payload: string): string {
  const qr = encodeQrSvgData(payload, 1);
  const rects = qr.rects
    .map(
      (r) =>
        `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="1" fill="#000000" />`
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${qr.size} ${qr.size}" width="60pt" height="60pt" shape-rendering="crispEdges"><rect x="0" y="0" width="${qr.size}" height="${qr.size}" fill="#FFFFFF" />${rects}</svg>`;
}

function renderBarcodeSvgMarkup(itemCode: string): string {
  const bc = encodeCode128SvgData(itemCode);
  const bars = bc.bars
    .map((b) => `<rect x="${b.x}" y="0" width="${b.width}" height="36" fill="#000000" />`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bc.totalModules} 36" preserveAspectRatio="none" style="width:100%;height:29pt;display:block;"><rect x="0" y="0" width="${bc.totalModules}" height="36" fill="#FFFFFF" />${bars}</svg>`;
}

/**
 * Renders a print-ready A4 HTML sheet matching the exact 262pt x 124pt UMC book label PDF layout.
 * Used as a fail-safe fallback when the backend server has not yet restarted with QR PDF support.
 */
export function buildBookLabelsPrintHtml(options: PrintableBookLabelOptions): string {
  const { title, authorsText, classification, bibCallNumber, items, perPage, codeType } = options;
  const sortedItems = [...items].sort((a, b) =>
    (a.itemCode || "").localeCompare(b.itemCode || "", undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );

  const safeTitle = escapeHtml((title || "-").replace(/\s+/g, " ").trim());
  const safeAuthors = escapeHtml(authorsText || "-");
  const pages: PrintableBookLabelItem[][] = [];
  for (let i = 0; i < sortedItems.length; i += perPage) {
    pages.push(sortedItems.slice(i, i + perPage));
  }

  const pagesHtml = pages
    .map((pageItems, pageIdx) => {
      const cardsHtml = pageItems
        .map((item, localIdx) => {
          const globalIdx = pageIdx * perPage + localIdx;
          const spineLines = getSpineLines(classification, bibCallNumber, item.callNumber);
          const spineHtml = spineLines
            .map((line) => `<div class="spine-line">${escapeHtml(line)}</div>`)
            .join("");

          const codeBlockHtml =
            codeType === "qr"
              ? (() => {
                  const qrPayload =
                    (item.qrToken && item.qrToken.trim()) || item.itemCode;
                  return `
                    <div class="qr-row">
                      <div class="qr-box">${renderQrSvgMarkup(qrPayload)}</div>
                      <div class="qr-meta">
                        <div class="qr-tag">QR CODE SIRKULASI</div>
                        <div class="qr-code-text">${escapeHtml(item.itemCode)}</div>
                        <div class="qr-hint">Pindai untuk sirkulasi</div>
                      </div>
                    </div>
                  `;
                })()
              : `
                <div class="barcode-wrap">
                  ${renderBarcodeSvgMarkup(item.itemCode)}
                  <div class="barcode-text">${escapeHtml(item.itemCode)}</div>
                </div>
              `;

          return `
            <div class="label-card">
              <div class="label-header">
                <div class="header-left">
                  <span class="header-brand">UPT PERPUSTAKAAN UMC</span>
                  <span class="header-count">${globalIdx + 1}/${sortedItems.length}</span>
                </div>
                <div class="header-right">KLASIFIKASI</div>
              </div>
              <div class="label-body">
                <div class="body-left">
                  <div class="meta-top">
                    <div class="book-title">${safeTitle}</div>
                    <div class="book-author">Penulis: ${safeAuthors}</div>
                  </div>
                  <div class="code-section">${codeBlockHtml}</div>
                </div>
                <div class="body-right">${spineHtml}</div>
              </div>
            </div>
          `;
        })
        .join("");

      return `<section class="a4-sheet"><div class="label-grid">${cardsHtml}</div></section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Cetak Label Buku (${codeType === "qr" ? "QR Code" : "Barcode"}) - ${safeTitle}</title>
  <style>
    @page { size: A4 portrait; margin: 24pt 16pt; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; padding: 16px; background: #1e293b; font-family: Helvetica, Arial, sans-serif; color: #0f172a; }
    .toolbar { max-width: 595pt; margin: 0 auto 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; background: #0f172a; color: #f8fafc; padding: 10px 14px; border-radius: 10px; font-size: 12px; }
    .toolbar button { background: #9d171d; color: #fff; border: 0; border-radius: 8px; padding: 7px 14px; font-weight: 700; cursor: pointer; font-size: 12px; }
    .toolbar button:hover { background: #b91c1c; }
    .a4-sheet { width: 595pt; min-height: 842pt; margin: 0 auto 18px; padding: 24pt 29.5pt; background: #ffffff; box-shadow: 0 10px 30px rgba(0,0,0,0.35); page-break-after: always; }
    .a4-sheet:last-child { page-break-after: auto; }
    .label-grid { display: grid; grid-template-columns: repeat(2, 262pt); gap: 8pt 12pt; justify-content: center; }
    .label-card { width: 262pt; height: 124pt; border: 0.75pt dashed #94a3b8; border-radius: 4pt; overflow: hidden; display: flex; flex-direction: column; background: #ffffff; break-inside: avoid; }
    .label-header { height: 17pt; display: flex; flex-shrink: 0; }
    .header-left { width: 65%; background: #0f172a; color: #ffffff; padding: 0 7pt; display: flex; align-items: center; justify-content: space-between; }
    .header-brand { font-size: 7pt; font-weight: 700; letter-spacing: 0.2pt; }
    .header-count { font-size: 6.2pt; color: #cbd5e1; }
    .header-right { width: 35%; background: #1e293b; color: #f8fafc; font-size: 6.5pt; font-weight: 700; display: flex; align-items: center; justify-content: center; letter-spacing: 0.4pt; }
    .label-body { flex: 1; display: flex; min-height: 0; }
    .body-left { width: 65%; padding: 4pt 8pt; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
    .body-right { width: 35%; background: #f8fafc; border-left: 0.75pt dashed #94a3b8; padding: 4pt 6pt; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    .book-title { font-size: 7.9pt; font-weight: 700; line-height: 1.18; color: #0f172a; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .book-author { margin-top: 1.5pt; font-size: 6.7pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .code-section { border-top: 0.5pt solid #e2e8f0; padding-top: 3.5pt; }
    .qr-row { display: flex; align-items: center; gap: 7pt; }
    .qr-box { width: 60pt; height: 60pt; flex-shrink: 0; border: 0.4pt solid #cbd5e1; border-radius: 2pt; overflow: hidden; background: #fff; }
    .qr-meta { min-width: 0; flex: 1; }
    .qr-tag { font-size: 5.5pt; font-weight: 700; color: #64748b; letter-spacing: 0.3pt; }
    .qr-code-text { margin-top: 4pt; font-family: "Courier New", Courier, monospace; font-size: 7.8pt; font-weight: 700; color: #0f172a; word-break: break-all; line-height: 1.2; }
    .qr-hint { margin-top: 5pt; font-size: 5.4pt; color: #64748b; }
    .barcode-wrap { display: flex; flex-direction: column; align-items: center; }
    .barcode-text { margin-top: 2pt; font-family: "Courier New", Courier, monospace; font-size: 7.8pt; font-weight: 700; color: #0f172a; text-align: center; }
    .spine-line { font-size: 11.5pt; font-weight: 700; line-height: 1.22; color: #0f172a; word-break: break-word; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none !important; }
      .a4-sheet { width: auto; min-height: auto; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>Label Buku (${codeType === "qr" ? "QR Code" : "Barcode"})</strong> — ${sortedItems.length} label (${pages.length} halaman A4)</span>
    <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
  </div>
  ${pagesHtml}
</body>
</html>`;
}

export function openBookLabelsPrintWindow(options: PrintableBookLabelOptions): boolean {
  const html = buildBookLabelsPrintHtml(options);
  const printWin = window.open("", "_blank");
  if (!printWin) return false;
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}
