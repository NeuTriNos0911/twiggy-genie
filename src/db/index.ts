import { neon, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeonHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleNeonServerless } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { requireDatabaseUrl } from "@/lib/env";

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

let cachedHttpDb: AppDatabase | null = null;
let cachedPool: Pool | null = null;
let cachedPoolDb: AppDatabase | null = null;
let dbOverride: AppDatabase | null = null;

/**
 * Allows tests to inject an isolated PostgreSQL instance (e.g. PGlite or fresh Neon Pool)
 * and reset module-level handles to simulate application restarts cleanly.
 */
export function setDbOverride(override: AppDatabase | null): void {
  dbOverride = override;
}

/**
 * Stateless Neon HTTP Drizzle client for one-shot serverless queries (zero persistent sockets).
 */
export function getHttpDb(connectionString?: string): AppDatabase {
  if (dbOverride) {
    return dbOverride;
  }
  if (connectionString) {
    return drizzleNeonHttp(neon(connectionString), { schema });
  }
  if (!cachedHttpDb) {
    cachedHttpDb = drizzleNeonHttp(neon(requireDatabaseUrl()), { schema });
  }
  return cachedHttpDb;
}

/**
 * Neon WebSocket Pool Drizzle client supporting interactive PostgreSQL transactions (`db.transaction`).
 */
export function getDb(connectionString?: string): AppDatabase {
  if (dbOverride) {
    return dbOverride;
  }
  if (connectionString) {
    const pool = new Pool({ connectionString });
    return drizzleNeonServerless(pool, { schema });
  }
  if (!cachedPoolDb) {
    cachedPool = new Pool({ connectionString: requireDatabaseUrl() });
    cachedPoolDb = drizzleNeonServerless(cachedPool, { schema });
  }
  return cachedPoolDb;
}

/**
 * Closes any cached Neon WebSocket Pool and clears module-level database singletons
 * (used in shutdown hooks and restart persistence tests).
 */
export async function closeDbConnections(): Promise<void> {
  const poolToClose = cachedPool;
  cachedHttpDb = null;
  cachedPool = null;
  cachedPoolDb = null;
  if (poolToClose) {
    await poolToClose.end();
  }
}

export { schema };
