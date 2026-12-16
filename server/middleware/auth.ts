import type { NextFunction, Request, Response } from 'express';
import { authService, verifySessionToken } from '../services/authService.ts';
import type { PublicUser } from '../types.ts';

export const SESSION_COOKIE_NAME = 'iuo_ece_session';

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      cookies[name] = decodeURIComponent(rawVal);
    } catch {
      cookies[name] = rawVal;
    }
  }
  return cookies;
}

export function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

export async function attachUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) {
      next();
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      next();
      return;
    }
    const user = await authService.getUserById(payload.sub);
    if (user) {
      req.user = user;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user) {
    res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
    });
    return;
  }
  next();
}

export function requireApprovedAccount(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
    });
    return;
  }
  if (user.accountStatus === 'pending') {
    res.status(403).json({
      error: 'Your lecturer account is awaiting administrator approval.',
      accountStatus: 'pending',
    });
    return;
  }
  if (user.accountStatus === 'rejected') {
    res.status(403).json({
      error:
        user.rejectionReason ||
        'Your lecturer account application was declined by the department administrator.',
      accountStatus: 'rejected',
    });
    return;
  }
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || req.user.role !== 'admin' || req.user.accountStatus !== 'approved') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function requireSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const expectedHost = (
    req.get('x-forwarded-host') ||
    req.get('host') ||
    ''
  ).toLowerCase();
  const origin = req.get('origin');

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === expectedHost) {
        next();
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    res.status(403).json({ error: 'Cross-origin mutation rejected.' });
    return;
  }

  const requestedWith = req.get('x-requested-with');
  if (requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }

  const referer = req.get('referer');
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (refererHost === expectedHost) {
        next();
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid request referer.' });
      return;
    }
  }

  res.status(403).json({
    error: 'Missing same-origin verification header.',
  });
}
