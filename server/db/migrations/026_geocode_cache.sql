-- Shared reverse-geocoding cache keyed by 2-decimal (~1.1 km) coordinate bucket.
CREATE TABLE IF NOT EXISTS geocode_cache (
	coord_key  TEXT    PRIMARY KEY,
	label      TEXT,
	updated_at INTEGER NOT NULL
);
