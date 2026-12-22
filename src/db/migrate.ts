import path from "node:path";
import { Pool } from "@neondatabase/serverless";
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import * as schema from "@/db/schema";
import { parseServerEnv, requireDirectDatabaseUrl } from "@/lib/env";

export async function runMigrations(
  directConnectionUrl?: string,
  migrationsFolder: string = path.join(process.cwd(), "drizzle"),
): Promise<void> {
  const url =
    directConnectionUrl ??
    requireDirectDatabaseUrl(parseServerEnv(process.env as Record<string, string | undefined>));

  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  await runMigrations();
  console.info("[db:migrate] PostgreSQL migrations applied successfully.");
}

const isEntryPoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]?.replace(/\\/g, "/").endsWith("src/db/migrate.ts"));

if (isEntryPoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown migration error";
    console.error(`[db:migrate] Failed: ${message}`);
    process.exit(1);
  });
}
