import { constantTimeEqual, json, readBody, sha256 } from './http.js';

const SESSION_COOKIE = 'veckansmat_session';
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const PIN_WINDOW_MS = 15 * 60 * 1000;
const PIN_ATTEMPT_LIMIT = 5;

export async function unlock(request, env) {
  if (!env.FAMILY_PIN || !/^\d{8,12}$/.test(env.FAMILY_PIN)) {
    return json({ error: 'The family PIN has not been configured correctly.' }, 503);
  }

  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const now = Date.now();
  await env.DB.prepare('DELETE FROM pin_attempts WHERE window_started <= ?').bind(now - PIN_WINDOW_MS).run();
  const attempt = await env.DB.prepare('SELECT window_started, attempts FROM pin_attempts WHERE ip = ?').bind(ip).first();
  const inWindow = attempt && now - attempt.window_started < PIN_WINDOW_MS;
  const count = inWindow ? attempt.attempts : 0;
  if (count >= PIN_ATTEMPT_LIMIT) {
    return json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  }

  let body;
  try {
    body = await readBody(request);
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  const candidate = typeof body.pin === 'string' ? body.pin : '';
  const isValid = /^\d{8,12}$/.test(candidate) && constantTimeEqual(candidate, env.FAMILY_PIN);
  if (!isValid) {
    const startedAt = inWindow ? attempt.window_started : now;
    await env.DB.prepare(`INSERT INTO pin_attempts (ip, window_started, attempts) VALUES (?, ?, 1)
      ON CONFLICT(ip) DO UPDATE SET window_started = excluded.window_started,
      attempts = CASE WHEN pin_attempts.window_started = excluded.window_started THEN pin_attempts.attempts + 1 ELSE 1 END`)
      .bind(ip, startedAt).run();
    return json({ error: 'That PIN is not correct.' }, 401);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM pin_attempts WHERE ip = ?').bind(ip),
    env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').bind(now),
  ]);
  const token = randomToken();
  const tokenHash = await sha256(token);
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  await env.DB.prepare('INSERT INTO auth_sessions (token_hash, expires_at) VALUES (?, ?)')
    .bind(tokenHash, expiresAt).run();
  return json({ authenticated: true }, 200, { 'Set-Cookie': sessionCookie(request, token) });
}

export async function getSession(request, db) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const row = await db.prepare('SELECT token_hash, expires_at FROM auth_sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, Date.now()).first();
  return row ? { hash: row.token_hash } : null;
}

export async function checkFamilyPin(request, env, candidate) {
  if (!env.FAMILY_PIN || !/^\d{8,12}$/.test(env.FAMILY_PIN)) {
    return json({ error: 'The family PIN has not been configured correctly.' }, 503);
  }
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const now = Date.now();
  await env.DB.prepare('DELETE FROM pin_attempts WHERE window_started <= ?').bind(now - PIN_WINDOW_MS).run();
  const attempt = await env.DB.prepare('SELECT window_started, attempts FROM pin_attempts WHERE ip = ?').bind(ip).first();
  const inWindow = attempt && now - attempt.window_started < PIN_WINDOW_MS;
  if (inWindow && attempt.attempts >= PIN_ATTEMPT_LIMIT) {
    return json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  }
  if (typeof candidate !== 'string' || !/^\d{8,12}$/.test(candidate) || !constantTimeEqual(candidate, env.FAMILY_PIN)) {
    const startedAt = inWindow ? attempt.window_started : now;
    await env.DB.prepare(`INSERT INTO pin_attempts (ip, window_started, attempts) VALUES (?, ?, 1)
      ON CONFLICT(ip) DO UPDATE SET window_started = excluded.window_started,
      attempts = CASE WHEN pin_attempts.window_started = excluded.window_started THEN pin_attempts.attempts + 1 ELSE 1 END`)
      .bind(ip, startedAt).run();
    return json({ error: 'That PIN is not correct.' }, 401);
  }
  await env.DB.prepare('DELETE FROM pin_attempts WHERE ip = ?').bind(ip).run();
  return null;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function readCookie(request, name) {
  const cookie = request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return cookie?.slice(name.length + 1) ?? '';
}

function sessionCookie(request, token) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function expiredCookie(request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}
