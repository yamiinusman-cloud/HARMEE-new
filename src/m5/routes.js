import * as miniapp from './miniapp.js';

export const m5Routes = [
  { method: 'POST', path: '/v1/operator/mini-apps', auth: true,
    handler: ({ db, userId, body, requestId }) => miniapp.submitMiniApp(db, userId, body, requestId) },
  { method: 'POST', path: '/v1/operator/mini-apps/:miniAppId/versions', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.addVersion(db, userId, params.miniAppId, body, requestId) },
  { method: 'GET', path: '/v1/operator/mini-apps', auth: true,
    handler: ({ db, userId }) => miniapp.myMiniApps(db, userId) },
  { method: 'GET', path: '/v1/operator/mini-apps/:miniAppId', auth: true,
    handler: ({ db, userId, params }) => miniapp.getOperatorView(db, userId, params.miniAppId) },

  { method: 'GET', path: '/v1/review/queue', auth: true,
    handler: ({ db, userId }) => miniapp.reviewQueue(db, userId) },
  { method: 'GET', path: '/v1/review/mini-apps/:miniAppId/versions/:versionId', auth: true,
    handler: ({ db, userId, params }) => miniapp.reviewVersion(db, userId, params.miniAppId, params.versionId) },
  { method: 'POST', path: '/v1/review/mini-apps/:miniAppId/versions/:versionId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.decideVersion(db, userId, params.miniAppId, params.versionId, body, requestId) },
  { method: 'POST', path: '/v1/review/mini-apps/:miniAppId/suspend', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.suspend(db, userId, params.miniAppId, body, requestId) },
  { method: 'POST', path: '/v1/review/mini-apps/:miniAppId/remove', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.remove(db, userId, params.miniAppId, body, requestId) },

  { method: 'GET', path: '/v1/mini-apps', auth: 'optional',
    handler: ({ db, userId, query }) => miniapp.catalog(db, userId, query) },
  { method: 'GET', path: '/v1/me/mini-app-grants', auth: true,
    handler: ({ db, userId }) => miniapp.listGrants(db, userId) },
  { method: 'PUT', path: '/v1/me/mini-app-grants/:miniAppId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.setGrant(db, userId, params.miniAppId, body, requestId) },
  { method: 'POST', path: '/v1/mini-apps/:miniAppId/bridge/:method', auth: true,
    handler: ({ db, userId, params, body, requestId }) => miniapp.bridgeCall(db, userId, params.miniAppId, params.method, body, requestId) },
];
