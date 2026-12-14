import { BarcodeFormat, EncodeHintType, QRCodeWriter } from "@zxing/library";

export interface QrSvgRect {
  x: number;
  y: number;
  width: number;
}

export interface QrSvgData {
  value: string;
  size: number;
  rects: QrSvgRect[];
}

/**
 * Synchronously encodes a string into compact horizontal-run SVG rectangles
 * for crisp client-side QR Code preview rendering.
 */
export function encodeQrSvgData(rawValue: string, margin = 2): QrSvgData {
  const value = String(rawValue || "").trim() || "-";
  try {
    const writer = new QRCodeWriter();
    const hints = new Map<EncodeHintType, number>([[EncodeHintType.MARGIN, margin]]);
    const matrix = writer.encode(value, BarcodeFormat.QR_CODE, 0, 0, hints);
    const width = matrix.getWidth();
    const height = matrix.getHeight();
    const size = Math.max(width, height);
    const rects: QrSvgRect[] = [];

    for (let y = 0; y < height; y++) {
      let runStart = -1;
      for (let x = 0; x <= width; x++) {
        const isDark = x < width ? matrix.get(x, y) : false;
        if (isDark && runStart === -1) {
          runStart = x;
        } else if (!isDark && runStart !== -1) {
          rects.push({ x: runStart, y, width: x - runStart });
          runStart = -1;
        }
      }
    }

    return { value, size, rects };
  } catch {
    return { value, size: 21, rects: [] };
  }
}
