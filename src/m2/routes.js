import * as admin from './admin.js';
import * as applications from './applications.js';
import * as directory from './directory.js';
import * as verification from './verification.js';

// Auth modes: true = session required; 'optional' = session used if presented; false = public.
export const m2Routes = [
  { method: 'POST', path: '/v1/admin/organizations', auth: true,
    handler: ({ db, userId, body, requestId }) => admin.createOrganization(db, userId, body, requestId) },
  { method: 'POST', path: '/v1/admin/organizations/:organizationId/records', auth: true,
    handler: ({ db, userId, params, body, requestId }) => admin.createRecord(db, userId, params.organizationId, body, requestId) },

  { method: 'POST', path: '/v1/org/applications', auth: true,
    handler: ({ db, userId, body, requestId }) => applications.submitApplication(db, userId, body, requestId) },
  { method: 'GET', path: '/v1/me/org-applications', auth: true,
    handler: ({ db, userId }) => applications.myApplications(db, userId) },
  { method: 'GET', path: '/v1/admin/organization-applications', auth: true,
    handler: ({ db, userId, query }) => applications.listApplications(db, userId, query) },
  { method: 'POST', path: '/v1/admin/organization-applications/:applicationId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => applications.decideApplication(db, userId, params.applicationId, body, requestId) },

  { method: 'GET', path: '/v1/directory/search', auth: 'optional',
    handler: ({ db, userId, query }) => directory.searchRecords(db, userId, query) },
  { method: 'GET', path: '/v1/directory/records/:recordId', auth: 'optional',
    handler: ({ db, userId, params }) => directory.getRecord(db, params.recordId, userId) },
  { method: 'GET', path: '/v1/me/organizations', auth: true,
    handler: ({ db, userId }) => directory.myOrganizations(db, userId) },
  { method: 'GET', path: '/v1/admin/organizations', auth: true,
    handler: ({ db, userId }) => directory.listOrganizationsForAdmin(db, userId) },
  { method: 'POST', path: '/v1/directory/records/:recordId/updates', auth: true,
    handler: ({ db, userId, params, body, requestId }) => directory.submitUpdate(db, userId, params.recordId, body, requestId) },
  { method: 'POST', path: '/v1/directory/records/:recordId/reports', auth: true,
    handler: ({ db, userId, params, body, requestId }) => directory.submitReport(db, userId, params.recordId, body, requestId) },
  { method: 'POST', path: '/v1/directory/claims', auth: true,
    handler: ({ db, userId, body, requestId }) => directory.submitClaim(db, userId, body, requestId) },

  { method: 'GET', path: '/v1/verify/queue', auth: true,
    handler: ({ db, userId }) => verification.getQueue(db, userId) },
  { method: 'POST', path: '/v1/verify/records/:recordId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => verification.verifyRecord(db, userId, params.recordId, body, requestId) },
  { method: 'GET', path: '/v1/verify/updates/:updateId', auth: true,
    handler: ({ db, userId, params }) => verification.getUpdate(db, userId, params.updateId) },
  { method: 'POST', path: '/v1/verify/updates/:updateId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => verification.decideUpdate(db, userId, params.updateId, body, requestId) },
  { method: 'POST', path: '/v1/verify/reports/:reportId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => verification.decideReport(db, userId, params.reportId, body, requestId) },
  { method: 'POST', path: '/v1/verify/claims/:claimId', auth: true,
    handler: ({ db, userId, params, body, requestId }) => verification.decideClaim(db, userId, params.claimId, body, requestId) },
];
