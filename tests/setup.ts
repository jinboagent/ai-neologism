// Point every test file at a throwaway in-memory database so the dev data at
// data/ai-neologism.db is never touched. Must run before src/lib/db.ts opens a handle.
process.env.NEOLOGISM_DB_PATH = ":memory:";

// Deterministic review threshold — src/lib/keys.ts reads this at module load.
process.env.REVIEW_THRESHOLD = "3";

// The per-address floors added with the 2026-12-20 data-protection review
// (read-ip / submit-ip / seeds-ip) would trip over the suite's shared "local"
// fingerprint, because vitest runs without VERCEL or TRUST_PROXY. Lift them
// out of the way for every file; the floors' own regression tests set them
// low for the duration of a test and restore these values afterwards.
process.env.READ_IP_PER_MIN ??= "100000";
process.env.SUBMIT_IP_PER_HOUR ??= "100000";
process.env.SEEDS_IP_PER_HOUR ??= "100000";
