import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { db } from "../db";
import * as schema from "../db/schema";
import { AuthService } from "../modules/auth/service/auth.service";
import { NotificationService } from "../modules/notification/service/notification.service";
import { generateDefaultAvatar } from "../utils/avatar";
import { getAllowedOrigins } from "../utils/origins";
import { formatBannedUserMessage, isUserBanned } from "../utils/user-ban-policy";

const authService = new AuthService();

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:4000",
  trustedOrigins: getAllowedOrigins(), // Whitelist URL frontend
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.Users,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url, token }) => {
      const notificationService = new NotificationService();
      await notificationService.sendResetPasswordEmail(
        user.email,
        user.name,
        url
      );
    },
    resetPasswordTokenExpiresIn: 3600, // 1 jam dalam detik
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "student",
        input: false,
      },
      banned: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      banReason: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },
  account: {
    skipStateCookieCheck: true, // Fix for cross-domain OAuth (Vercel FE <-> VPS BE) where third-party state cookies are blocked
  },
  onAPIError: {
    errorURL: `${process.env.FRONTEND_URL || "https://library-fe-one.vercel.app"}/login`,
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: "none",
      secure: true,
      httpOnly: true,
    },
  },
  plugins: [
    // Plugin admin() dihapus untuk mencegah akses ke endpoint bawaan 
    // seperti /api/auth/admin/update-user dan /api/auth/admin/revoke-user-session
    // yang menyebabkan bug impersonasi dan perubahan data user lain.
  ],
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          console.log("[HOOK] User Create BEFORE:", user.email);

          const trimmedName = typeof user.name === "string" ? user.name.trim() : "";
          if (trimmedName.length < 2) {
            throw new APIError("BAD_REQUEST", {
              message: "Nama minimal 2 karakter dan tidak boleh kosong",
            });
          }

          const avatarImage =
            user.image && user.image.trim() !== ""
              ? user.image
              : generateDefaultAvatar(user.email || trimmedName);

          try {
            await authService.getCampusUser(user.email);
            console.log("[HOOK] Campus Verification PASSED.");
          } catch (_err) {
            console.log(
              "[HOOK] Campus user not found or API error — proceeding as regular registration.",
            );
          }
          return { data: { ...user, name: trimmedName, image: avatarImage } };
        },
        after: async (user) => {
          console.log("[HOOK] User Create AFTER Triggered. ID:", user.id);

          try {
            const campusUser = await authService.getCampusUser(user.email);
            console.log("[HOOK] Calling SyncMember...");
            await authService.syncMember(user.id, campusUser);
          } catch (_err) {
            console.log(
              "[HOOK] No campus data or API error — skipping member sync for:",
              user.email,
            );
          }
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const user = await db.query.Users.findFirst({
            where: eq(schema.Users.id, session.userId),
            columns: {
              id: true,
              banned: true,
              banReason: true,
              banExpires: true,
              deletedAt: true,
            },
          });

          if (isUserBanned(user)) {
            throw new APIError("FORBIDDEN", {
              message: formatBannedUserMessage(user?.banReason),
            });
          }

          return { data: session };
        },
      },
    },
  },
});
