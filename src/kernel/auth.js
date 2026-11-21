import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { addDaysIso, nowIso } from './time.js';
import { unauthenticated } from './errors.js';

// Session tokens are opaque. Only a SHA-256 hash is stored.
// Authentication method (A7) is TBD; this is the interim session mechanism.
const SESSION_DAYS = 30;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function issueSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare(`
    INSERT INTO iam_sessions (session_id, user_id, token_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), userId, hashToken(token), nowIso(), addDaysIso(SESSION_DAYS));
  return token;
}

export function resolveSession(db, authorizationHeader) {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    throw unauthenticated();
  }
  const token = authorizationHeader.slice('Bearer '.length).trim();
  const row = db.prepare(`
    SELECT s.user_id, s.expires_at, u.account_status
    FROM iam_sessions s
    JOIN iam_user_accounts u ON u.user_id = s.user_id
    WHERE s.token_hash = ?
  `).get(hashToken(token));

  if (!row || row.expires_at <= nowIso() || row.account_status !== 'active') {
    throw unauthenticated();
  }
  return row.user_id;
}

export function revokeUserSessions(db, userId) {
  db.prepare('DELETE FROM iam_sessions WHERE user_id = ?').run(userId);
}

// Revokes only the presented session, so signing out on one device leaves others signed in.
export function revokeSession(db, authorizationHeader) {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) return;
  const token = authorizationHeader.slice('Bearer '.length).trim();
  db.prepare('DELETE FROM iam_sessions WHERE token_hash = ?').run(hashToken(token));
}
