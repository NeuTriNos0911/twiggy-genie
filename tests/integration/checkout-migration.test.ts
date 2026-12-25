import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("upgrades an existing cart with safe defaults and preserves its identity", async () => {
  const database = new PGlite();
  try {
    for (const migration of [
      "0000_glorious_sugar_man",
      "0001_superb_the_phantom",
      "0002_spotty_stone_men",
    ]) {
      await database.exec(fs.readFileSync(`drizzle/${migration}.sql`, "utf8"));
    }
    const user = await database.query<{ id: string }>(
      "INSERT INTO users (name, is_eval) VALUES ('Migration regression', true) RETURNING id",
    );
    const original = await database.query<{ id: string }>(
      "INSERT INTO carts (user_id) VALUES ($1) RETURNING id",
      [user.rows[0]!.id],
    );
    await database.exec(fs.readFileSync("drizzle/0003_checkout_constraints.sql", "utf8"));
    const migrated = await database.query<{
      id: string;
      stated_allergens: string[];
      order_budget_paise: number | null;
    }>("SELECT id, stated_allergens, order_budget_paise FROM carts");
    expect(migrated.rows).toEqual([
      { id: original.rows[0]!.id, stated_allergens: [], order_budget_paise: null },
    ]);
    await expect(database.query("UPDATE carts SET order_budget_paise = -1")).rejects.toThrow();
  } finally {
    await database.close();
  }
});
