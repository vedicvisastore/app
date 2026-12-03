/**
 * Give every product a SKU made from its name (src/lib/sku.ts), oldest product first.
 * Dry run by default (prints old → new); `--apply` writes it in one transaction.
 *   DATABASE_URL=… npx tsx scripts/regen-skus.ts [--apply]
 * Past orders keep the SKU they were placed with (order_items.sku is a snapshot).
 */
import postgres from "postgres";
import { uniqueSku } from "../src/lib/sku";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const apply = process.argv.includes("--apply");
const sql = postgres(url, { max: 1, ssl: /neon\.tech/.test(url) ? "require" : undefined });

async function main() {
  const rows = await sql<{ id: number; name: string; sku: string }[]>`select id, name, sku from products order by id`;
  const taken = new Set<string>();
  const plan = rows.map((r) => ({ ...r, next: uniqueSku(r.name, taken) }));
  const changes = plan.filter((p) => p.next !== p.sku);
  for (const p of plan) console.log(`${p.sku.padEnd(24)} → ${p.next.padEnd(24)} ${p.name}`);
  console.log(`${changes.length} of ${rows.length} SKUs change${apply ? "" : " (dry run; add --apply to save)"}`);

  if (apply && changes.length) {
    await sql.begin(async (tx) => {
      // Two steps so a new SKU that another product still has can't clash mid-way.
      for (const p of changes) await tx`update products set sku = ${`TMP-${p.id}`} where id = ${p.id}`;
      for (const p of changes) await tx`update products set sku = ${p.next}, updated_at = now() where id = ${p.id}`;
    });
    console.log("saved");
  }
  await sql.end();
}
main();
