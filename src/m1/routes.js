import * as identity from './identity.js';
import * as login from './login.js';
import { revokeSession } from '../kernel/auth.js';

// Route table for M1. Paths are the Phase 1 API surface (SAD 7.2, SRS 10.2).
export const m1Routes = [
  { method: 'POST', path: '/v1/auth/code', auth: false,
    handler: ({ db, body }) => login.requestCode(db, body) },
  { method: 'POST', path: '/v1/auth/session', auth: false,
    handler: ({ db, body, requestId }) => login.verifyCode(db, body, requestId) },
  { method: 'POST', path: '/v1/auth/signup', auth: false,
    handler: ({ db, body, requestId }) => identity.signup(db, body, requestId) },
  { method: 'POST', path: '/v1/me/sign-out', auth: true,
    handler: ({ db, authorization }) => { revokeSession(db, authorization); return { status: 200, body: { signedOut: true } }; } },
  { method: 'PUT', path: '/v1/me/preferences', auth: true,
    handler: ({ db, userId, body, requestId }) => identity.setPreferences(db, userId, body, requestId) },
  { method: 'GET', path: '/v1/me', auth: true,
    handler: ({ db, userId, requestId }) => identity.getProfile(db, userId, requestId) },
  { method: 'PUT', path: '/v1/me/address', auth: true,
    handler: ({ db, userId, body, requestId }) => identity.updateAddress(db, userId, body, requestId) },
  { method: 'PUT', path: '/v1/me/default-city', auth: true,
    handler: ({ db, userId, body, requestId }) => identity.setDefaultCity(db, userId, body, requestId) },
  { method: 'GET', path: '/v1/me/consents', auth: true,
    handler: ({ db, userId }) => identity.getConsents(db, userId) },
  { method: 'PUT', path: '/v1/me/consents', auth: true,
    handler: ({ db, userId, body, requestId }) => identity.recordConsent(db, userId, body, requestId) },
  { method: 'POST', path: '/v1/me/export', auth: true,
    handler: ({ db, userId, requestId }) => identity.requestExport(db, userId, requestId) },
  { method: 'DELETE', path: '/v1/me', auth: true,
    handler: ({ db, userId, requestId }) => identity.requestDeletion(db, userId, requestId) },
];
