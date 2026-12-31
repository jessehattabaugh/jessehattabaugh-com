-- Application-wide upstream reverse-geocoding throttle (one row per upstream origin).
CREATE TABLE IF NOT EXISTS geocode_rate_limit (
	key          TEXT    PRIMARY KEY,
	next_allowed INTEGER NOT NULL
);
