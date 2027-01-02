import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { enqueueMail } from "../mail/outbox.ts";
import { clearAttempts, blockedUntil, loginAttemptKeys, recordFailure } from "./attempts.ts";
import {
  avatarMaxBytes, decodeAvatarDataUrl, readAvatarFile,
  uploadDir, validateAvatarBytes,
} from "./avatar.ts";
import { sessionTtlSeconds } from "./cookies.ts";
import { AuthError } from "./errors.ts";
import { hashPassword, validatePassword, verifyPassword } from "./password.ts";
import { updateProfile } from "./profile.ts";
import { replaceAvatar } from "./avatar-store.ts";
import { createSession, findSession, revokeSession } from "./sessions.ts";
import { hashToken, randomToken } from "./token.ts";
import { confirmEmailWithToken, issueEmailToken, resetPasswordWithToken } from "./tokens.ts";
import { createUser, findUserForLogin, type AuthUser } from "./users.ts";

export type AuthContext = { sessionId: string; user: AuthUser; csrfSecret: string };
export type MailInput = { userId: string; template: "confirm_email" | "reset_password"; recipient: string; token: string };

export type AuthApi = {
  register(input: { email: string; login: string; password: string; timezone: string }): Promise<AuthUser>;
  confirm(token: string): Promise<void>;
  login(input: { identity: string; password: string; ip: string; userAgent?: string; remember?: boolean }): Promise<{ context: AuthContext; token: string; remember: boolean }>;
  logout(token: string): Promise<void>;
  resolveSession(token: string): Promise<AuthContext | null>;
  forgot(email: string): Promise<void>;
  reset(token: string, password: string): Promise<void>;
  updateProfile(ctx: AuthContext, patch: { timezone?: string; maxLink?: string | null }): Promise<AuthUser>;
  saveAvatar(ctx: AuthContext, image: string): Promise<AuthUser>;
  deleteAvatar(ctx: AuthContext, expected?: string): Promise<AuthUser>;
  readAvatar(ctx: AuthContext): Promise<{ bytes: Buffer; type: string } | null>;
};

export function createAuth(options: {
  pool?: pg.Pool;
  enqueue?: (input: MailInput) => Promise<unknown>;
  dir?: string;
} = {}): AuthApi {
  const pool = options.pool ?? db;
  const dir = options.dir ?? uploadDir();
  const enqueue = options.enqueue ?? ((input: MailInput) => enqueueMail({ ...input }, pool));
  let dummy: Promise<string> | undefined;

  async function context(token: string): Promise<AuthContext | null> {
    if (!token) return null;
    const record = await findSession(hashToken(token), pool);
    if (!record || !record.user.confirmed) return null;
    return { sessionId: record.id, user: record.user, csrfSecret: record.csrfSecret };
  }

  return {
    async register(input) {
      const issue = validatePassword(input.password);
      if (issue) throw new AuthError(400, issue);
      if (!Intl.supportedValuesOf("timeZone").includes(input.timezone))
        throw new AuthError(400, "Выберите поддерживаемый часовой пояс.");
      const passwordHash = await hashPassword(input.password);
      const user = await createUser({
        email: input.email.trim().toLowerCase(),
        login: input.login.trim().toLowerCase(),
        passwordHash,
        timezone: input.timezone,
      }, pool);
      const token = await issueEmailToken(user.id, "confirm", pool);
      await enqueue({ userId: user.id, template: "confirm_email", recipient: user.email, token });
      return user;
    },

    async confirm(token) {
      if (!token) throw new AuthError(400, "Ссылка недействительна.");
      const userId = await confirmEmailWithToken(token, pool);
      if (!userId) throw new AuthError(400, "Ссылка недействительна или истекла.");
    },

    async login(input) {
      const identity = input.identity.trim().toLowerCase();
      const keys = loginAttemptKeys(identity, input.ip);
      const until = await blockedUntil(keys, pool);
      if (until) throw new AuthError(429, "Слишком много попыток. Повторите через 15 минут.");
      const user = await findUserForLogin(identity, pool);
      if (!user) {
        dummy ??= hashPassword("dummy password for timing");
        await verifyPassword(input.password, await dummy);
        for (const key of keys) await recordFailure(key, pool);
        throw new AuthError(401, "Неверный логин или пароль.");
      }
      const valid = await verifyPassword(input.password, user.passwordHash);
      if (!valid) {
        for (const key of keys) await recordFailure(key, pool);
        throw new AuthError(401, "Неверный логин или пароль.");
      }
      if (!user.confirmed) throw new AuthError(403, "Подтвердите почту по ссылке из письма.");
      await clearAttempts(keys, pool);
      const token = randomToken();
      const csrfSecret = randomToken();
      const remember = input.remember !== false;
      const ttlSeconds = remember ? sessionTtlSeconds : 24 * 60 * 60;
      const sessionId = await createSession({
        userId: user.id,
        tokenHash: hashToken(token),
        csrfSecret,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
        ip: input.ip,
        userAgent: input.userAgent,
      }, pool);
      const { passwordHash: _hash, ...safe } = user;
      return { context: { sessionId, user: safe, csrfSecret }, token, remember };
    },

    async logout(token) {
      if (token) await revokeSession(hashToken(token), pool);
    },

    resolveSession: context,

    async forgot(email) {
      const user = await findUserForLogin(email.trim().toLowerCase(), pool);
      if (!user || !user.confirmed) return;
      const token = await issueEmailToken(user.id, "reset", pool);
      await enqueue({ userId: user.id, template: "reset_password", recipient: user.email, token });
    },

    async reset(token, password) {
      const issue = validatePassword(password);
      if (issue) throw new AuthError(400, issue);
      const passwordHash = await hashPassword(password);
      const userId = await resetPasswordWithToken(token, passwordHash, pool);
      if (!userId) throw new AuthError(400, "Ссылка недействительна или истекла.");
    },

    async updateProfile(ctx, patch) {
      return updateProfile(ctx.user.id, patch, pool);
    },

    async saveAvatar(ctx, image) {
      const max = avatarMaxBytes();
      if (typeof image === "string" && image.length > max * 2) throw new AuthError(400, "Файл больше допустимого размера.");
      const { bytes, mime } = decodeAvatarDataUrl(image);
      validateAvatarBytes(bytes, mime);
      return replaceAvatar(pool, dir, ctx.user.id, { bytes, mime });
    },

    async deleteAvatar(ctx, expected) {
      return replaceAvatar(pool, dir, ctx.user.id, null, expected);
    },

    async readAvatar(ctx) {
      if (!ctx.user.avatarPath) return null;
      return readAvatarFile(ctx.user.avatarPath, dir);
    },
  };
}
