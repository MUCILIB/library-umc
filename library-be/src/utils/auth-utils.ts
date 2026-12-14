import { auth } from "../lib/auth";
import type { Request } from "express";
import { db } from "../db";
import { session as sessionTable, Users } from "../db/schema";
import { and, eq, gt } from "drizzle-orm";
import { verifyStreamTicket } from "./stream-ticket";
import {
  BANNED_USER_MESSAGE,
  formatBannedUserMessage,
  isUserBanned,
} from "./user-ban-policy";

// Definisi Role seuai schema/better-auth
import { ROLES, type Role } from "./auth-types";

export { BANNED_USER_MESSAGE, formatBannedUserMessage, isUserBanned };

async function getLiveBanState(userId: string) {
  if (!userId || typeof db?.query?.Users?.findFirst !== "function") {
    return null;
  }
  try {
    return await db.query.Users.findFirst({
      where: eq(Users.id, userId),
      columns: {
        id: true,
        role: true,
        banned: true,
        banReason: true,
        banExpires: true,
        deletedAt: true,
      },
    });
  } catch {
    return null;
  }
}

async function revokeSessionsForBlockedUser(userId: string) {
  if (!userId || typeof db?.delete !== "function") return;
  try {
    await db.delete(sessionTable).where(eq(sessionTable.userId, userId));
  } catch {
    // Non-blocking cleanup when DB mock omits delete
  }
}

function isStreamTicketRoute(req: Request): boolean {
  if (req.method !== "GET") return false;
  const reqPath = (req.originalUrl || req.url || req.path || "").split("?")[0];
  return /\/(view-pdf|pdf|stream|download)$/.test(reqPath);
}

/**
 * GET current session from request headers (Server-side check)
 * Digunakan di dalam controller atau middlware Express
 */

export async function getSession(req: Request) {
  // Convert Node/Express headers to Web Standard Headers
  const headers = new Headers();
  let bearerToken = "";

  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      value.forEach((v) => headers.append(key, v));
    } else if (typeof value === "string") {
      headers.append(key, value);
      if (
        key.toLowerCase() === "authorization" &&
        value.startsWith("Bearer ")
      ) {
        bearerToken = value.split(" ")[1];
      }
    }
  }

  // Ephemeral Stream Ticket support (SEC-01: scoped to GET PDF/stream/download endpoints only)
  if (req.query && typeof req.query.ticket === "string" && isStreamTicketRoute(req)) {
    const ticketData = verifyStreamTicket(req.query.ticket);
    if (ticketData) {
      const liveUser = await getLiveBanState(ticketData.userId);
      if (!liveUser || isUserBanned(liveUser)) {
        return null;
      }
      return {
        session: {
          id: `ticket-${ticketData.userId}`,
          token: `ticket-${ticketData.userId}`,
          userId: ticketData.userId,
          expiresAt: new Date(ticketData.exp),
        },
        user: {
          id: ticketData.userId,
          role: liveUser.role || ticketData.role,
          email: ticketData.email || "",
          banned: liveUser.banned ?? false,
          banReason: liveUser.banReason ?? null,
          banExpires: liveUser.banExpires ?? null,
        },
      } as any;
    }
  }

  // Fallback: ambil token dari query parameter jika direct navigation / iframe
  if (!bearerToken && req.query && typeof req.query.token === "string") {
    bearerToken = req.query.token;
  }

  if (bearerToken) {
    const existingCookie = headers.get("cookie");
    const sessionCookie = `better-auth.session_token=${bearerToken}`;
    const secureSessionCookie = `__Secure-better-auth.session_token=${bearerToken}`;
    const injectedCookies = `${sessionCookie}; ${secureSessionCookie}`;

    if (existingCookie) {
      headers.set("cookie", `${existingCookie}; ${injectedCookies}`);
    } else {
      headers.set("cookie", injectedCookies);
    }
  }

  try {
    const session = await auth.api.getSession({
      headers: headers,
    });
    if (session) {
      const liveUser = session.user?.id
        ? await getLiveBanState(session.user.id)
        : null;
      if (isUserBanned(liveUser ?? (session.user as any))) {
        if (session.user?.id) {
          await revokeSessionsForBlockedUser(session.user.id);
        }
        return null;
      }
      return session;
    }
  } catch (error) {
    console.error("Error getting session from auth.api: ", error);
  }

  // Resilient fallback: lookup active session directly in DB using bearerToken
  if (bearerToken) {
    try {
      const foundSession = await db.query.session.findFirst({
        where: and(
          eq(sessionTable.token, bearerToken),
          gt(sessionTable.expiresAt, new Date())
        ),
      });

      if (foundSession) {
        const user = await db.query.Users.findFirst({
          where: eq(Users.id, foundSession.userId),
        });

        if (user) {
          if (isUserBanned(user)) {
            await revokeSessionsForBlockedUser(user.id);
            return null;
          }
          return {
            session: foundSession,
            user: user,
          } as any;
        }
      }
    } catch (dbErr) {
      console.error("Error getting session fallback from db: ", dbErr);
    }
  }

  return null;
}

/**
 * Helper untuk mendapatkan User dari session
 */

export async function getCurrentUser(req: Request) {
  const session = await getSession(req);
  return session?.user ?? null;
}

/**
 * Check if user has a spesific role
 */

export function hasRole(
  userRole: string | null | undefined,
  requiredRole: Role,
) {
  return userRole === requiredRole;
}

/**
 * Check if user has any of the spesific roles
 */

export function hasAnyRole(userRole: string | null | undefined, roles: Role[]) {
  if (!userRole) return false;
  return roles.includes(userRole as Role);
}

/**
 * Check if user can manage other users(super_admin)
 */

export function canManageUsers(userRole: string | null | undefined) {
  return userRole === ROLES.SUPER_ADMIN;
}

/**
 * Helper Middleware like function (opsional, jika tidak ingin pakai middleware express full)
 * Melempar error jika tidak punya akses
 */

export function requireRole(
  userRole: string | null | undefined,
  allowedRoles: Role[],
) {
  if (!userRole || !hasAnyRole(userRole, allowedRoles)) {
    throw new Error("FORBIDDEN_ACCESS");
  }
  return true;
}
