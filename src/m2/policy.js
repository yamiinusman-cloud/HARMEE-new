import { validation } from '../kernel/errors.js';

// Field risk classes (FR-M2-017, FR-M2-018). The high-risk list is a controlled
// configuration decision; this is the proposed default.
export const LOW_RISK_FIELDS = ['publicPhone', 'publicEmail', 'websiteUrl'];
export const HIGH_RISK_FIELDS = ['recordName', 'streetAddress', 'landmark', 'location', 'openingHours', 'services'];
export const ALL_FIELDS = [...LOW_RISK_FIELDS, ...HIGH_RISK_FIELDS];

export const ORGANIZATION_TYPES = ['government', 'health_facility', 'pharmacy', 'hotel', 'attraction', 'business', 'institution'];
export const SOURCE_TYPES = ['verifier_visit', 'official_publication', 'organization_submission', 'provider'];
export const REPORT_TYPES = ['incorrect', 'outdated', 'closed', 'other'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+0-9 ()-]{7,20}$/;
const URL_PATTERN = /^https?:\/\/\S{3,500}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function requiredText(value, field, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw validation(`${field} must be text between ${min} and ${max} characters.`, field);
  }
  return value.trim();
}

export function optionalText(value, field, max) {
  if (value === undefined || value === null || value === '') return null;
  return requiredText(value, field, max);
}

export function classifyRisk(fields) {
  return fields.some((f) => HIGH_RISK_FIELDS.includes(f)) ? 'high' : 'low';
}

function pattern(value, field, re, label) {
  if (value === undefined || value === null) return null;
  const text = requiredText(value, field, 254);
  if (!re.test(text)) throw validation(`${field} must be ${label}.`, field);
  return text;
}

function normalizeLocation(v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object') throw validation('location must be an object or null.', 'location');
  const { latitude, longitude } = v;
  if (typeof latitude !== 'number' || latitude < -90 || latitude > 90
      || typeof longitude !== 'number' || longitude < -180 || longitude > 180) {
    throw validation('location needs numeric latitude (-90..90) and longitude (-180..180).', 'location');
  }
  // Editors can only supply approximate locations. Verifiers may confirm them.
  return { latitude, longitude, quality: 'approximate' };
}

function normalizeHours(v) {
  if (v === null) return [];
  if (!Array.isArray(v) || v.length > 7) throw validation('openingHours must be an array of at most 7 days.', 'openingHours');
  const seen = new Set();
  return v.map((d) => {
    if (!d || typeof d !== 'object') throw validation('Each opening-hours entry must be an object.', 'openingHours');
    if (!Number.isInteger(d.day) || d.day < 1 || d.day > 7) {
      throw validation('day must be an integer from 1 (Monday) to 7 (Sunday).', 'openingHours');
    }
    if (seen.has(d.day)) throw validation(`Duplicate entry for day ${d.day}.`, 'openingHours');
    seen.add(d.day);
    if (d.isClosed === true) return { day: d.day, isClosed: true, opens: null, closes: null };
    if (typeof d.opens !== 'string' || typeof d.closes !== 'string' || !TIME.test(d.opens) || !TIME.test(d.closes)) {
      throw validation('opens and closes must be HH:MM (24-hour).', 'openingHours');
    }
    if (d.opens >= d.closes) {
      throw validation('Overnight or zero-length hours are not supported; opens must be before closes.', 'openingHours');
    }
    return { day: d.day, isClosed: false, opens: d.opens, closes: d.closes };
  });
}

function normalizeServices(v) {
  if (v === null) return [];
  if (!Array.isArray(v) || v.length > 50) throw validation('services must be an array of at most 50 items.', 'services');
  return v.map((s) => {
    if (!s || typeof s !== 'object') throw validation('Each service must be an object.', 'services');
    return {
      name: requiredText(s.name, 'services.name', 240),
      description: optionalText(s.description, 'services.description', 2000),
      availabilityNote: optionalText(s.availabilityNote, 'services.availabilityNote', 500),
      requiredDocumentsNote: optionalText(s.requiredDocumentsNote, 'services.requiredDocumentsNote', 2000),
    };
  });
}

// Validates and normalizes a change set. Unknown fields are rejected, so status,
// verification, and version fields can never be set through an edit.
export function normalizeChanges(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('changes must be an object.', 'changes');
  const out = {};
  for (const key of Object.keys(raw)) {
    if (!ALL_FIELDS.includes(key)) throw validation(`${key} cannot be changed through this endpoint.`, key);
    const v = raw[key];
    switch (key) {
      case 'recordName': out[key] = requiredText(v, key, 240); break;
      case 'streetAddress': out[key] = optionalText(v, key, 300); break;
      case 'landmark': out[key] = optionalText(v, key, 500); break;
      case 'publicPhone': out[key] = pattern(v, key, PHONE, 'a phone number'); break;
      case 'publicEmail': out[key] = pattern(v, key, EMAIL, 'an email address'); break;
      case 'websiteUrl': out[key] = pattern(v, key, URL_PATTERN, 'an http or https URL'); break;
      case 'location': out[key] = normalizeLocation(v); break;
      case 'openingHours': out[key] = normalizeHours(v); break;
      case 'services': out[key] = normalizeServices(v); break;
      default: break;
    }
  }
  if (Object.keys(out).length === 0) throw validation('No changes were supplied.', 'changes');
  return out;
}
