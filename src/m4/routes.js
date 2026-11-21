import * as offline from './offline.js';
import * as sync from './sync.js';

export const m4Routes = [
  { method: 'POST', path: '/v1/offline/estimate', auth: true,
    handler: ({ db, userId, body }) => offline.estimate(db, userId, body) },
  { method: 'POST', path: '/v1/offline/packages', auth: true,
    handler: ({ db, userId, body, requestId }) => offline.createPackage(db, userId, body, requestId) },
  { method: 'GET', path: '/v1/offline/packages', auth: true,
    handler: ({ db, userId }) => offline.listPackages(db, userId) },
  { method: 'GET', path: '/v1/offline/packages/:packageId', auth: true,
    handler: ({ db, userId, params }) => offline.getPackage(db, userId, params.packageId) },
  { method: 'DELETE', path: '/v1/offline/packages/:packageId', auth: true,
    handler: ({ db, userId, params, requestId }) => offline.deletePackage(db, userId, params.packageId, requestId) },

  { method: 'GET', path: '/v1/me/favorites', auth: true,
    handler: ({ db, userId }) => offline.listFavorites(db, userId) },
  { method: 'PUT', path: '/v1/me/favorites/:recordId', auth: true,
    handler: ({ db, userId, params }) => offline.addFavorite(db, userId, params.recordId) },
  { method: 'DELETE', path: '/v1/me/favorites/:recordId', auth: true,
    handler: ({ db, userId, params }) => offline.removeFavorite(db, userId, params.recordId) },

  { method: 'GET', path: '/v1/me/notes', auth: true,
    handler: ({ db, userId, query }) => offline.listNotes(db, userId, query) },
  { method: 'POST', path: '/v1/me/notes', auth: true,
    handler: ({ db, userId, body }) => offline.createNote(db, userId, body) },
  { method: 'PUT', path: '/v1/me/notes/:noteId', auth: true,
    handler: ({ db, userId, params, body }) => offline.updateNote(db, userId, params.noteId, body) },

  { method: 'POST', path: '/v1/sync', auth: true,
    handler: ({ db, userId, body, requestId }) => sync.sync(db, userId, body, requestId) },
];
