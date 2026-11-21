import { createHash } from 'node:crypto';
import { AppError, notAllowed, validation } from '../kernel/errors.js';
import { nowIso } from '../kernel/time.js';
import { getDefaultCityId } from '../m1/identity.js';
import { effectiveStatus, PUBLIC_STATUSES, readDetail } from '../m2/read.js';
import { distanceMetres, parseCoordinate } from './geo.js';

// Device location is used for this request only. Nothing here writes coordinates
// supplied by the client to the database (SAD 4.3, FR-M3-004).
const CANDIDATE_LIMIT = 500;
const LOCATION_QUALITY_NOTICE = {
  verified: null,
  approximate: 'Approximate location. It may not be the exact entrance.',
  unknown: 'No location on record.',
};

function resolveCity(db, userId, q) {
  const code = q.get('city');
  if (code) {
    const city = db.prepare('SELECT city_id, code, name FROM ref_cities WHERE code = ? AND is_active = 1').get(code);
    if (!city) throw validation('Unknown city.', 'city');
    return { city, filterSource: 'explicit' };
  }
  const id = userId ? getDefaultCityId(db, userId) : null;
  if (id) return { city: db.prepare('SELECT city_id, code, name FROM ref_cities WHERE city_id = ?').get(id), filterSource: 'default' };
  throw new AppError(400, 'CITY_REQUIRED', 'Provide a city to search.', { field: 'city' });
}

function parseLocation(q) {
  try {
    const lat = parseCoordinate(q.get('lat'), 'lat', -90, 90);
    const lng = parseCoordinate(q.get('lng'), 'lng', -180, 180);
    if ((lat === null) !== (lng === null)) throw validation('lat and lng must be supplied together.', 'lat');
    const radius = q.get('radiusM') === null ? null : Number(q.get('radiusM'));
    if (radius !== null && (!Number.isFinite(radius) || radius <= 0 || radius > 50000)) {
      throw validation('radiusM must be between 1 and 50000.', 'radiusM');
    }
    return lat === null ? null : { lat, lng, radius };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw validation(err.message, err.field);
  }
}

// Nearby and list discovery. Records without a point stay in list results but are
// never given a distance and are placed after located records (FR-M3-005, FR-M3-007).
export function discover(db, userId, q) {
  const { city, filterSource } = resolveCity(db, userId, q);
  const location = parseLocation(q);
  const category = q.get('category');
  const text = q.get('q')?.trim().toLowerCase();
  const limit = Number(q.get('limit') ?? 20);
  const offset = Number(q.get('offset') ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw validation('limit must be 1 to 50.', 'limit');
  if (!Number.isInteger(offset) || offset < 0) throw validation('offset must be 0 or more.', 'offset');

  const rows = db.prepare(`
    SELECT r.record_id, r.record_name, r.landmark, r.latitude, r.longitude, r.location_quality,
           r.status, r.staleness_deadline, c.code AS category_code, c.name AS category_name
    FROM directory_records r JOIN ref_categories c ON c.category_id = r.category_id
    WHERE r.city_id = ? AND r.status IN ('published','stale')
      AND (? IS NULL OR c.code = ?)
    ORDER BY r.record_name, r.record_id LIMIT ?`)
    .all(city.city_id, category ?? null, category ?? null, CANDIDATE_LIMIT);

  const now = nowIso();
  let items = rows
    .filter((r) => !text || r.record_name.toLowerCase().includes(text)
      || (r.landmark ?? '').toLowerCase().includes(text))
    .map((r) => {
      const hasPoint = r.latitude !== null;
      const distance = location && hasPoint
        ? Math.round(distanceMetres(location.lat, location.lng, r.latitude, r.longitude)) : null;
      return {
        recordId: r.record_id,
        name: r.record_name,
        category: { code: r.category_code, name: r.category_name },
        landmark: r.landmark,
        effectiveStatus: effectiveStatus(r, now),
        locationQuality: r.location_quality,
        locationNotice: LOCATION_QUALITY_NOTICE[r.location_quality] ?? null,
        mapPinnable: hasPoint,
        distanceMetres: distance,
      };
    });

  if (location && location.radius !== null) {
    items = items.filter((i) => i.distanceMetres !== null && i.distanceMetres <= location.radius);
  }
  if (location) {
    items.sort((a, b) => (a.distanceMetres ?? Infinity) - (b.distanceMetres ?? Infinity) || a.name.localeCompare(b.name));
  }

  return {
    status: 200,
    body: {
      filteredCity: { code: city.code, name: city.name },
      filterSource,
      locationUsed: location !== null,
      limit,
      offset,
      total: items.length,
      items: items.slice(offset, offset + limit),
    },
  };
}

// GeoJSON for the map layer. Only pinnable records appear as features (FR-M3-007).
// Approximate locations carry a notice so they are not shown as exact (FR-M3-013).
export function mapFeatures(db, q) {
  const code = q.get('city');
  const city = code ? db.prepare('SELECT city_id, code FROM ref_cities WHERE code = ? AND is_active = 1').get(code) : null;
  if (!city) throw validation('city is required and must be known.', 'city');
  const bboxRaw = q.get('bbox');
  let bbox = null;
  if (bboxRaw !== null) {
    const parts = bboxRaw.split(',').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))
        || parts[0] >= parts[2] || parts[1] >= parts[3]) {
      throw validation('bbox must be minLng,minLat,maxLng,maxLat.', 'bbox');
    }
    bbox = { minLng: parts[0], minLat: parts[1], maxLng: parts[2], maxLat: parts[3] };
  }

  const rows = db.prepare(`
    SELECT r.record_id, r.record_name, r.latitude, r.longitude, r.location_quality, r.status,
           r.staleness_deadline, c.code AS category_code
    FROM directory_records r JOIN ref_categories c ON c.category_id = r.category_id
    WHERE r.city_id = ? AND r.status IN ('published','stale')`).all(city.city_id);

  const now = nowIso();
  const features = [];
  let missing = 0;
  for (const r of rows) {
    if (r.latitude === null) { missing += 1; continue; }
    if (bbox && (r.longitude < bbox.minLng || r.longitude > bbox.maxLng
        || r.latitude < bbox.minLat || r.latitude > bbox.maxLat)) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
      properties: {
        recordId: r.record_id,
        name: r.record_name,
        category: r.category_code,
        locationQuality: r.location_quality,
        effectiveStatus: effectiveStatus(r, now),
        locationNotice: LOCATION_QUALITY_NOTICE[r.location_quality] ?? null,
      },
    });
  }

  const body = {
    type: 'FeatureCollection',
    features,
    meta: { city: city.code, missingLocationCount: missing, generatedAt: now },
  };
  const etag = `"${createHash('sha256').update(JSON.stringify(features)).digest('hex').slice(0, 32)}"`;
  return { status: 200, body, headers: { etag } };
}

// Directions handoff. Only verified, located records get directions (FR-M3-008, FR-M3-009).
// The app opens the link in the device's own maps app; no routing engine is embedded.
export function directions(db, recordId) {
  const d = readDetail(db, recordId);
  if (!d || !PUBLIC_STATUSES.includes(d.status)) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  if (!d.location) throw new AppError(409, 'NO_LOCATION', 'This record has no location on record.');
  if (!d.provenance.isVerified) throw notAllowed('NOT_VERIFIED', 'Directions are available only for verified records.');
  const { latitude, longitude, quality } = d.location;
  return {
    status: 200,
    body: {
      destination: { name: d.name, latitude, longitude, locationQuality: quality },
      locationNotice: LOCATION_QUALITY_NOTICE[quality] ?? null,
      links: { geo: `geo:${latitude},${longitude}?q=${latitude},${longitude}(${encodeURIComponent(d.name)})` },
    },
  };
}
