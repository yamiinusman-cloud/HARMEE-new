import * as discovery from './discovery.js';

export const m3Routes = [
  { method: 'GET', path: '/v1/discover', auth: 'optional',
    handler: ({ db, userId, query }) => discovery.discover(db, userId, query) },
  { method: 'GET', path: '/v1/map/features', auth: false,
    handler: ({ db, query }) => discovery.mapFeatures(db, query) },
  { method: 'GET', path: '/v1/directory/records/:recordId/directions', auth: false,
    handler: ({ db, params }) => discovery.directions(db, params.recordId) },
];
