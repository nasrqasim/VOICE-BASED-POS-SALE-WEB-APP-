export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // DB migrations run on first getDb() call in connection.ts
    // This ensures migrations run on cold start before any request
    const { getDb } = await import('./lib/db/connection');
    getDb(); // triggers runMigrations inside
  }
}
