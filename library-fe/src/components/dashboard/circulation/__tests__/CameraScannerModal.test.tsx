import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CameraScannerModal } from "../CameraScannerModal";

const mockReset = vi.fn();
const mockListDevices = vi.fn();
const mockDecodeFromVideoDevice = vi.fn();

vi.mock("@zxing/library", () => ({
  BarcodeFormat: {
    QR_CODE: 11,
    CODE_128: 4,
    CODE_39: 2,
    CODE_93: 3,
    EAN_13: 7,
    EAN_8: 6,
    UPC_A: 14,
    UPC_E: 15,
    ITF: 8,
    CODABAR: 1,
    DATA_MATRIX: 5,
  },
  DecodeHintType: {
    POSSIBLE_FORMATS: 2,
    TRY_HARDER: 3,
  },
  BrowserMultiFormatReader: vi.fn().mockImplementation(function MockReader() {
    return {
      listVideoInputDevices: mockListDevices,
      decodeFromVideoDevice: mockDecodeFromVideoDevice,
      reset: mockReset,
    };
  }),
}));

describe("CameraScannerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn() },
      configurable: true,
    });
  });

  it("shows permission error and retry button when camera access is denied", async () => {
    mockListDevices.mockResolvedValueOnce([]);
    const err = new Error("Permission denied");
    err.name = "NotAllowedError";
    mockDecodeFromVideoDevice.mockRejectedValueOnce(err);

    render(
      <CameraScannerModal
        isOpen={true}
        onClose={vi.fn()}
        onScanSuccess={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Izin akses kamera ditolak/i)
      ).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: /Coba Lagi/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tutup Kamera/i })).toBeInTheDocument();
  });

  it("retries scanning and invokes onScanSuccess with trimmed text", async () => {
    mockListDevices.mockResolvedValue([]);
    const err = new Error("Permission denied");
    err.name = "NotAllowedError";
    mockDecodeFromVideoDevice
      .mockRejectedValueOnce(err)
      .mockImplementationOnce(async (_devId, _videoEl, cb) => {
        cb({ getText: () => "  UMC-BOOK-001  " }, null);
      });

    const onScanSuccess = vi.fn();
    render(
      <CameraScannerModal
        isOpen={true}
        onClose={vi.fn()}
        onScanSuccess={onScanSuccess}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Coba Lagi/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Coba Lagi/i }));

    await waitFor(() => {
      expect(onScanSuccess).toHaveBeenCalledWith("UMC-BOOK-001");
    });
  });
});
