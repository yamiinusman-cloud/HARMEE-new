-- Reference data (DDD section 5, ref schema). Mirrors the starter DDL.
CREATE TABLE ref_regions (
  region_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE ref_cities (
  city_id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL REFERENCES ref_regions(region_id),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE ref_subcities (
  subcity_id TEXT PRIMARY KEY,
  city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (city_id, code)
);
CREATE TABLE ref_kebeles (
  kebele_id TEXT PRIMARY KEY,
  subcity_id TEXT NOT NULL REFERENCES ref_subcities(subcity_id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  UNIQUE (subcity_id, code)
);
