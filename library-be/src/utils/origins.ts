const DEV_LOCALHOST_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:4173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost",
  "http://127.0.0.1",
];

const PROD_DEFAULT_ORIGINS = [
  "https://library-fe-one.vercel.app",
  "https://library.abyte.my.id",
  "https://www.library.abyte.my.id",
  "https://api-library.abyte.my.id",
];

function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Resolves the deduplicated list of allowed frontend/API origins from defaults and env vars.
 */
export function getAllowedOrigins(): string[] {
  const envEntries = [
    process.env.FRONTEND_URL,
    process.env.ALLOWED_ORIGINS,
    process.env.BETTER_AUTH_URL,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .flatMap((v) => v.split(","))
    .map(normalizeOrigin)
    .filter(Boolean);

  const baseOrigins =
    process.env.NODE_ENV === "production"
      ? PROD_DEFAULT_ORIGINS
      : [...DEV_LOCALHOST_ORIGINS, ...PROD_DEFAULT_ORIGINS];

  return Array.from(new Set([...baseOrigins, ...envEntries]));
}

/**
 * Checks whether an incoming Origin header should be allowed by CORS.
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (process.env.NODE_ENV !== "production") return true;
  return getAllowedOrigins().includes(normalizeOrigin(origin));
}
