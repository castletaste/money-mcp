import { eq, count, desc } from "drizzle-orm";
import {
  settings,
  schemaVersion,
  transactions,
  categories,
} from "../db/schema.js";
import { ServiceError } from "./errors.js";
import type { Database, SetCurrencyParams, HealthCheckResult } from "./types.js";

export async function setCurrency(
  db: Database,
  params: SetCurrencyParams,
): Promise<{ currency: string }> {
  const code = params.currency.toUpperCase();
  if (!/^[A-Z]{1,10}$/.test(code)) {
    throw new ServiceError(
      "INVALID_INPUT",
      "Invalid currency code: must be 1-10 letters (e.g. USD, EUR, RUB)",
    );
  }

  await db
    .insert(settings)
    .values({ key: "default_currency", value: code })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: code },
    });

  return { currency: code };
}

export async function healthCheck(db: Database): Promise<HealthCheckResult> {
  const versionRows = await db
    .select({ version: schemaVersion.version })
    .from(schemaVersion)
    .orderBy(desc(schemaVersion.appliedAt))
    .limit(1);

  const txCount = await db.select({ count: count() }).from(transactions);
  const catCount = await db.select({ count: count() }).from(categories);

  const currencyRow = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, "default_currency"));

  return {
    status: "ok",
    schema_version:
      versionRows.length > 0 ? Number(versionRows[0].version) : null,
    default_currency:
      currencyRow.length > 0 ? currencyRow[0].value : null,
    transaction_count: txCount[0].count,
    category_count: catCount[0].count,
  };
}
