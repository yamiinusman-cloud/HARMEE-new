import { randomUUID } from 'node:crypto';
import { nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';

// Idempotent: existing codes keep their IDs.
// Subcity and kebele codes are looked up by code alone, so the reference source
// must keep them globally unique. Region, city, and subcity codes must be unique too.
export function loadReferenceData(db, data) {
  withTransaction(db, () => {
    const ts = nowIso();
    for (const cat of data.categories ?? []) {
      db.prepare(`INSERT OR IGNORE INTO ref_categories (category_id, code, name, staleness_days, is_active, sort_order)
                  VALUES (?, ?, ?, ?, 1, 0)`).run(randomUUID(), cat.code, cat.name, cat.stalenessDays);
    }
    for (const r of data.regions ?? []) {
      db.prepare(`INSERT OR IGNORE INTO ref_regions (region_id, code, name, is_active, created_at, updated_at)
                  VALUES (?, ?, ?, 1, ?, ?)`).run(randomUUID(), r.code, r.name, ts, ts);
    }
    for (const c of data.cities ?? []) {
      const region = db.prepare('SELECT region_id FROM ref_regions WHERE code = ?').get(c.regionCode);
      db.prepare(`INSERT OR IGNORE INTO ref_cities (city_id, region_id, code, name, is_active, created_at, updated_at)
                  VALUES (?, ?, ?, ?, 1, ?, ?)`).run(randomUUID(), region.region_id, c.code, c.name, ts, ts);
    }
    for (const s of data.subcities ?? []) {
      const city = db.prepare('SELECT city_id FROM ref_cities WHERE code = ?').get(s.cityCode);
      db.prepare(`INSERT OR IGNORE INTO ref_subcities (subcity_id, city_id, code, name, is_active, created_at, updated_at)
                  VALUES (?, ?, ?, ?, 1, ?, ?)`).run(randomUUID(), city.city_id, s.code, s.name, ts, ts);
    }
    for (const k of data.kebeles ?? []) {
      const sub = db.prepare('SELECT subcity_id FROM ref_subcities WHERE code = ?').get(k.subcityCode);
      db.prepare(`INSERT OR IGNORE INTO ref_kebeles (kebele_id, subcity_id, code, name, is_active, created_at)
                  VALUES (?, ?, ?, ?, 1, ?)`).run(randomUUID(), sub.subcity_id, k.code, k.name, ts);
    }
  });
}
