import qrcode from "qrcode";
import type { PdfDoc } from "./pdf-table";

export interface QrMatrixRun {
  row: number;
  col: number;
  length: number;
}

export interface QrMatrixEncoded {
  value: string;
  moduleCount: number;
  quietModules: number;
  totalModules: number;
  runs: QrMatrixRun[];
}

/**
 * Encodes a string into a QR code module matrix with horizontal run-length merging
 * for compact, razor-sharp vector rendering in PDFs.
 */
export function encodeQrMatrix(
  rawValue: string,
  quietModules = 2,
  errorCorrectionLevel: "L" | "M" | "Q" | "H" = "M"
): QrMatrixEncoded {
  const value = String(rawValue || "").trim() || "-";
  const qr = qrcode.create(value, { errorCorrectionLevel });
  const moduleCount: number = qr.modules.size;
  const runs: QrMatrixRun[] = [];

  for (let row = 0; row < moduleCount; row++) {
    let runStart = -1;
    for (let col = 0; col <= moduleCount; col++) {
      const isDark = col < moduleCount ? Boolean(qr.modules.get(row, col)) : false;
      if (isDark && runStart === -1) {
        runStart = col;
      } else if (!isDark && runStart !== -1) {
        runs.push({ row, col: runStart, length: col - runStart });
        runStart = -1;
      }
    }
  }

  return {
    value,
    moduleCount,
    quietModules,
    totalModules: moduleCount + quietModules * 2,
    runs,
  };
}

/**
 * Draws a crisp vector QR code inside the square `(x, y, size, size)`.
 */
export function drawQrCodeOnPdf(
  doc: PdfDoc,
  rawValue: string,
  x: number,
  y: number,
  size: number,
  color = "#000000"
): QrMatrixEncoded {
  const encoded = encodeQrMatrix(rawValue, 1, "M");
  const cellSize = size / encoded.totalModules;
  const offset = encoded.quietModules * cellSize;

  doc.save();
  // Clean white quiet-zone background + subtle border for contrast
  doc.rect(x, y, size, size).fillColor("#FFFFFF").fill();
  doc.fillColor(color);

  for (const run of encoded.runs) {
    // Slight overlap (+0.05pt) eliminates anti-aliasing hairline seams in PDF viewers
    doc
      .rect(
        x + offset + run.col * cellSize,
        y + offset + run.row * cellSize,
        run.length * cellSize + 0.05,
        cellSize + 0.05
      )
      .fill();
  }

  doc.restore();
  return encoded;
}
