/* eslint-disable no-console */

/**
 * 邮箱账户工具
 *
 * 说明：
 * - 用户邮箱本身存放在各存储后端的 users 表 / hash 中（setUserEmail 已有实现）。
 * - 为了支持「邮箱登录」与「找回密码」的反向查找，这里基于通用 KV
 *   (getGlobalValue / setGlobalValue / deleteGlobalValue) 维护一份邮箱 -> 用户名索引，
 *   这样无需为 Redis / D1 / Postgres / Turso 分别改表结构。
 * - 验证码同样存放在通用 KV 中，带过期时间与尝试次数，验证成功后立即销毁（一次性）。
 */

import { randomInt } from 'crypto';

import { getConfig } from './config';
import { db, getStorage } from './db';
import { EmailService } from './email.service';
import { getVerificationCodeEmailTemplate } from './email.templates';

const EMAIL_INDEX_PREFIX = 'auth:email:user:';
const CODE_PREFIX = 'auth:email:code:';
const SEND_COOLDOWN_PREFIX = 'auth:email:cooldown:';

const CODE_TTL_MS = 10 * 60 * 1000; // 验证码有效期 10 分钟
const SEND_COOLDOWN_MS = 60 * 1000; // 同一邮箱发送间隔 60 秒
const MAX_CODE_ATTEMPTS = 5; // 最多尝试次数

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const value = normalizeEmail(email);
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function indexKey(email: string): string {
  return EMAIL_INDEX_PREFIX + normalizeEmail(email);
}

function codeKey(email: string): string {
  return CODE_PREFIX + normalizeEmail(email);
}

function cooldownKey(email: string): string {
  return SEND_COOLDOWN_PREFIX + normalizeEmail(email);
}

/**
 * 根据邮箱反查用户名。
 * 先查索引；索引缺失时（历史数据）扫描用户列表兜底并回填索引。
 */
export async function findUsernameByEmail(email: string): Promise<string | null> {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) return null;

  const storage = getStorage();
  if (!storage || !storage.getUserEmail) return null;

  const indexed = await db.getGlobalValue(indexKey(normalized));
  if (indexed) {
    const storedEmail = await storage.getUserEmail(indexed);
    if (storedEmail && normalizeEmail(storedEmail) === normalized) {
      return indexed;
    }
    // 索引已失效（用户改绑过邮箱），清理掉
    await db.deleteGlobalValue(indexKey(normalized));
  }

  // 兼容早期通过「邮箱设置」绑定但没有写索引的用户
  let offset = 0;
  const limit = 200;
  while (offset < 1000) {
    const { users } = await db.getUserListV2(offset, limit);
    if (!users.length) break;
    for (const user of users) {
      const storedEmail = await storage.getUserEmail(user.username);
      if (storedEmail && normalizeEmail(storedEmail) === normalized) {
        await db.setGlobalValue(indexKey(normalized), user.username);
        return user.username;
      }
    }
    offset += users.length;
    if (users.length < limit) break;
  }

  return null;
}

/** 邮箱是否已被其他账号绑定 */
export async function isEmailBound(email: string): Promise<boolean> {
  return Boolean(await findUsernameByEmail(email));
}

/**
 * 绑定邮箱：写入用户邮箱字段并维护反向索引。
 * 若用户之前绑定过其他邮箱，会清理旧索引。
 */
export async function bindUserEmail(username: string, email: string): Promise<void> {
  const storage = getStorage();
  if (!storage || !storage.setUserEmail) {
    throw new Error('当前存储模式不支持绑定邮箱');
  }

  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    throw new Error('邮箱格式不正确');
  }

  const owner = await findUsernameByEmail(normalized);
  if (owner && owner !== username) {
    throw new Error('该邮箱已被其他账号绑定');
  }

  const previous = storage.getUserEmail ? await storage.getUserEmail(username) : null;
  if (previous && normalizeEmail(previous) !== normalized) {
    await db.deleteGlobalValue(indexKey(previous));
  }

  await storage.setUserEmail(username, normalized);
  await db.setGlobalValue(indexKey(normalized), username);
}

/** 解绑邮箱（用户设置中清空邮箱时调用） */
export async function unbindUserEmail(username: string): Promise<void> {
  const storage = getStorage();
  if (!storage || !storage.setUserEmail) return;

  const previous = storage.getUserEmail ? await storage.getUserEmail(username) : null;
  if (previous) {
    await db.deleteGlobalValue(indexKey(previous));
  }
  await storage.setUserEmail(username, '');
}

interface CodeRecord {
  code: string;
  expiresAt: number;
  attempts: number;
  username: string;
}

function generateNumericCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

export interface SendCodeResult {
  ok: boolean;
  message: string;
}

/**
 * 发送邮箱动态验证码（仅用于找回密码）。
 * 出于防账号枚举考虑：邮箱未绑定账号时也返回成功，但不发送邮件。
 */
export async function sendPasswordResetCode(email: string): Promise<SendCodeResult> {
  const config = await getConfig();
  const emailConfig = config.EmailConfig;
  if (!emailConfig?.enabled) {
    throw new Error('邮件服务未配置或未启用');
  }

  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    throw new Error('邮箱格式不正确');
  }

  const username = await findUsernameByEmail(normalized);
  if (!username) {
    return { ok: true, message: '如果该邮箱已绑定账号，验证码已发送，请查收邮件' };
  }

  const lastSent = await db.getGlobalValue(cooldownKey(normalized));
  if (lastSent && Date.now() - Number(lastSent) < SEND_COOLDOWN_MS) {
    throw new Error('发送过于频繁，请 60 秒后再试');
  }

  const code = generateNumericCode();
  const record: CodeRecord = {
    code,
    expiresAt: Date.now() + CODE_TTL_MS,
    attempts: 0,
    username,
  };

  await db.setGlobalValue(codeKey(normalized), JSON.stringify(record));
  await db.setGlobalValue(cooldownKey(normalized), String(Date.now()));

  const siteName = config.SiteConfig.SiteName || 'MoonTVPlus';
  await EmailService.send(emailConfig, {
    to: normalized,
    subject: `找回密码验证码 - ${siteName}`,
    html: getVerificationCodeEmailTemplate({
      code,
      siteName,
      purpose: '找回密码',
      expiryMinutes: Math.round(CODE_TTL_MS / 60000),
    }),
  });

  return { ok: true, message: '验证码已发送，请查收邮件' };
}

export interface VerifyCodeResult {
  ok: boolean;
  username?: string;
  error?: string;
}

/** 校验验证码；成功后立即销毁，防止重复使用。 */
export async function verifyPasswordResetCode(
  email: string,
  code: string
): Promise<VerifyCodeResult> {
  const normalized = normalizeEmail(email);
  const key = codeKey(normalized);
  const raw = await db.getGlobalValue(key);

  if (!raw) {
    return { ok: false, error: '验证码不存在或已过期，请重新获取' };
  }

  let record: CodeRecord;
  try {
    record = JSON.parse(raw) as CodeRecord;
  } catch {
    await db.deleteGlobalValue(key);
    return { ok: false, error: '验证码已失效，请重新获取' };
  }

  if (!record || typeof record.code !== 'string' || !record.expiresAt) {
    await db.deleteGlobalValue(key);
    return { ok: false, error: '验证码已失效，请重新获取' };
  }

  if (Date.now() > record.expiresAt) {
    await db.deleteGlobalValue(key);
    return { ok: false, error: '验证码已过期，请重新获取' };
  }

  if ((record.attempts || 0) >= MAX_CODE_ATTEMPTS) {
    await db.deleteGlobalValue(key);
    return { ok: false, error: '验证码错误次数过多，请重新获取' };
  }

  if (record.code !== String(code || '').trim()) {
    record.attempts = (record.attempts || 0) + 1;
    await db.setGlobalValue(key, JSON.stringify(record));
    return { ok: false, error: '验证码错误' };
  }

  // 一次性使用
  await db.deleteGlobalValue(key);
  return { ok: true, username: record.username };
}
