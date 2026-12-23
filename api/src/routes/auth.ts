import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  actorOf, authenticate, clientIp, isViewer, issueApprovalToken, issueSession, revokeToken, verifyPassword, verifyPin, can,
  type ApprovalAction,
} from '../auth.js';
import { audit } from '../audit.js';
import { query, runAsBusiness } from '../db.js';
import { ApiError } from '../errors.js';
import { getAllSettings } from '../settings.js';
import { businessByCid } from '../tenant.js';
import { getFeatures } from '../platform-settings.js';
import { planUsage } from '../plan.js';
import type { Actor } from '../types.js';

export const router = Router();

const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => clientIp(req) ?? 'unknown',
  handler: (_req, res) => res.status(429).type('application/problem+json').json({ status: 429, code: 'RATE_LIMITED', message: 'Too many login attempts — wait a minute' }),
});

async function sessionPayload(user: { id: number; name: string; username: string; role: string }, terminalId: number | null, method: 'pin' | 'password') {
  const session = await issueSession(user, terminalId, method);
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  return { ...session, user: { id: user.id, name: user.name, username: user.username, role: user.role } };
}

const userActor = (base: Actor, userId: number): Actor => ({ ...base, actorType: 'USER', actorId: userId });

/** PIN tiles for the shared-terminal login screen. */
router.get('/auth/users', async (_req, res) => {
  const { rows } = await query(`SELECT id, name, role::text FROM users WHERE active AND pin_hash IS NOT NULL ORDER BY role, name`);
  res.json({ data: rows });
});

/**
 * Owner sign-in: CID + username + password. Mounted BEFORE requireBusiness so
 * it works with no salon in the request — the CID names the salon. On a
 * paired device the terminal key already names it (a CID, if sent, must match).
 */
export const loginRouter = Router();
loginRouter.post('/auth/login', loginLimiter, async (req, res) => {
  const b = z
    .object({
      cid: z.string().trim().max(5).optional(),
      username: z.string().trim().min(1).max(40),
      password: z.string().min(1).max(200),
    })
    .parse(req.body);
  const named = req.business && !req.businessFromDefault ? req.business : null;
  let biz = named;
  if (b.cid) {
    const byCid = await businessByCid(b.cid);
    if (!byCid) throw new ApiError(401, 'LOGIN_INVALID', 'Incorrect CID, username or password');
    if (named && named.id !== byCid.id) throw new ApiError(401, 'LOGIN_INVALID', 'This device belongs to another salon — check the CID');
    biz = byCid;
  }
  if (!biz) throw new ApiError(400, 'VALIDATION', 'Enter your CID', 'cid');
  if (biz.status !== 'ACTIVE') throw new ApiError(403, 'BUSINESS_SUSPENDED', 'This salon account is suspended. Contact support.');
  const terminalId = named ? (req.terminal?.id ?? null) : null;
  res.json(
    await runAsBusiness(biz.id, async () => {
      const u = await verifyPassword(b.username, b.password).catch((e) => {
        throw e instanceof ApiError && e.code === 'LOGIN_INVALID' ? new ApiError(401, 'LOGIN_INVALID', 'Incorrect CID, username or password') : e;
      });
      await audit(userActor(actorOf(req), u.id), 'auth.login', { entityType: 'user', entityId: u.id, payload: { method: 'password' } });
      return sessionPayload(u, terminalId, 'password');
    }),
  );
});

router.post('/auth/pin-login', loginLimiter, async (req, res) => {
  const b = z.object({ pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4–8 digits'), user_id: z.number().int().positive().optional() }).parse(req.body);
  const u = await verifyPin(b.pin, { userId: b.user_id });
  await audit(userActor(actorOf(req), u.id), 'auth.login', { entityType: 'user', entityId: u.id, payload: { method: 'pin' } });
  res.json(await sessionPayload(u, req.terminal?.id ?? null, 'pin'));
});

router.post('/auth/logout', authenticate, async (req, res) => {
  const token = req.get('authorization')?.slice(7);
  if (token) revokeToken(token);
  if (isViewer(req.user)) await audit(actorOf(req), 'platform.view_ended', { entityType: 'business', entityId: req.business!.id });
  else await audit(actorOf(req), 'auth.logout', { entityType: 'user', entityId: req.user!.id });
  res.json({ ok: true });
});

/** Plan + cards used, for the usage line on the Cards page. */
router.get('/plan', authenticate, async (_req, res) => {
  res.json(await planUsage());
});

router.get('/auth/me', authenticate, async (req, res) => {
  const s = await getAllSettings();
  res.json({
    user: { id: req.user!.id, name: req.user!.name, username: req.user!.username, role: req.user!.role, permissions: [...req.user!.perms] },
    terminal: req.terminal ?? null,
    business: { cid: req.business!.cid, slug: req.business!.slug, name: req.business!.name },
    features: await getFeatures(),
    plan: await planUsage(),
    settings: { general: s.general, security: s.security, printer: s.printer, receipt: s.receipt, loyalty: s.loyalty },
  });
});

/**
 * Manager step-up. The approver enters their PIN on the same screen; the
 * returned short-lived token (120 s) is sent as X-Approval-Token on retry.
 */
router.post('/auth/approve', authenticate, loginLimiter, async (req, res) => {
  const b = z
    .object({
      pin: z.string().regex(/^\d{4,8}$/),
      action: z.enum(['void', 'adjust', 'archive', 'refund', 'large_amount', 'reverse', 'restore', 'erase', 'delete', 'bulk_void']),
      approver_id: z.number().int().positive().optional(),
    })
    .parse(req.body);
  const approverRoles = (await query<{ role: string }>(`SELECT DISTINCT role::text FROM role_permissions WHERE permission IN ('approve', '*')`)).rows.map((r) => r.role);
  const approver = await verifyPin(b.pin, { userId: b.approver_id, roles: approverRoles });
  const token = issueApprovalToken(approver.id, b.action as ApprovalAction, req.user!.id);
  await audit(actorOf(req), 'approval.granted', { entityType: 'user', entityId: approver.id, payload: { action: b.action, approver: approver.name, requester: req.user!.name } });
  res.json({ approval_token: token, approver: { id: approver.id, name: approver.name }, expires_in: 120 });
});

/** Activity-lock unlock: re-verify the current user's PIN without a new session. */
router.post('/auth/unlock', authenticate, loginLimiter, async (req, res) => {
  const b = z.object({ pin: z.string().regex(/^\d{4,8}$/) }).parse(req.body);
  try {
    await verifyPin(b.pin, { userId: req.user!.id });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(401, 'PIN_INVALID', 'Incorrect PIN');
  }
  res.json({ ok: true, can_approve: can(req.user, 'approve') });
});
