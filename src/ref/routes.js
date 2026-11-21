import { nowIso } from '../kernel/time.js';

// Public reference data for client pickers. Read-only.
export const refRoutes = [
  { method: 'GET', path: '/v1/reference', auth: false,
    handler: ({ db }) => {
      const regions = db.prepare('SELECT code, name FROM ref_regions WHERE is_active = 1 ORDER BY name').all();
      const cities = db.prepare(`SELECT c.code, c.name, r.code AS region_code FROM ref_cities c
        JOIN ref_regions r ON r.region_id = c.region_id WHERE c.is_active = 1 ORDER BY c.name`).all()
        .map((c) => ({ code: c.code, name: c.name, regionCode: c.region_code }));
      const subcities = db.prepare(`SELECT s.code, s.name, c.code AS city_code FROM ref_subcities s
        JOIN ref_cities c ON c.city_id = s.city_id WHERE s.is_active = 1 ORDER BY s.name`).all()
        .map((s) => ({ code: s.code, name: s.name, cityCode: s.city_code }));
      const kebeles = db.prepare(`SELECT k.code, k.name, s.code AS subcity_code FROM ref_kebeles k
        JOIN ref_subcities s ON s.subcity_id = k.subcity_id WHERE k.is_active = 1 ORDER BY k.name`).all()
        .map((k) => ({ code: k.code, name: k.name, subcityCode: k.subcity_code }));
      const categories = db.prepare(`SELECT code, name, staleness_days FROM ref_categories
        WHERE is_active = 1 ORDER BY sort_order, name`).all()
        .map((c) => ({ code: c.code, name: c.name, stalenessDays: c.staleness_days }));
      return { status: 200, body: { regions, cities, subcities, kebeles, categories, generatedAt: nowIso() } };
    } },
];
