// Tests run outside a React Server Components build, where the real "server-only" package throws on import.
// Vitest swaps it for this empty module (see vitest.config.ts); Next still enforces the real one in the app.
export {};
