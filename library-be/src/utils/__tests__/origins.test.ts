import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAllowedOrigins, isOriginAllowed } from "../origins";

describe("origins allowlist & CORS helper", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("allows production frontend domains including library.abyte.my.id and vercel", () => {
    process.env.NODE_ENV = "production";
    expect(isOriginAllowed("https://library.abyte.my.id")).toBe(true);
    expect(isOriginAllowed("https://www.library.abyte.my.id")).toBe(true);
    expect(isOriginAllowed("https://library-fe-one.vercel.app")).toBe(true);
    expect(isOriginAllowed("https://library.abyte.my.id/")).toBe(true);
  });

  it("supports comma-separated FRONTEND_URL and ALLOWED_ORIGINS env vars", () => {
    process.env.NODE_ENV = "production";
    process.env.FRONTEND_URL = "https://portal-a.example.com/, https://portal-b.example.com";
    process.env.ALLOWED_ORIGINS = "https://kiosk.example.com";

    const origins = getAllowedOrigins();
    expect(origins).toContain("https://portal-a.example.com");
    expect(origins).toContain("https://portal-b.example.com");
    expect(origins).toContain("https://kiosk.example.com");
    expect(isOriginAllowed("https://portal-b.example.com")).toBe(true);
  });

  it("rejects unknown and localhost origins cleanly in production", () => {
    process.env.NODE_ENV = "production";
    expect(isOriginAllowed("https://evil-site.example.com")).toBe(false);
    expect(isOriginAllowed("http://localhost:5173")).toBe(false);
    expect(isOriginAllowed("http://127.0.0.1:3000")).toBe(false);
    expect(isOriginAllowed(undefined)).toBe(true);
  });
});
