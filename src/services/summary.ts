import { and, gte, lt, lte, eq, sql as dsql } from "drizzle-orm";
import { transactions, categories } from "../db/schema.js";
import { isValidISODate } from "../lib/dateUtils.js";
import { ServiceError } from "./errors.js";
import type { Database, SummaryParams, SummaryResult } from "./types.js";

export async function getSummary(
  db: Database,
  params: SummaryParams,
): Promise<SummaryResult> {
  if (!isValidISODate(params.date_from)) {
    throw new ServiceError(
      "INVALID_INPUT",
      "Invalid date_from: must be ISO 8601",
    );
  }
  if (!isValidISODate(params.date_to)) {
    throw new ServiceError(
      "INVALID_INPUT",
      "Invalid date_to: must be ISO 8601",
    );
  }

  const fromDate = new Date(params.date_from);
  const toDate = new Date(params.date_to);

  const dateCondition = /^\d{4}-\d{2}-\d{2}$/.test(params.date_to)
    ? lt(
        transactions.date,
        new Date(
          Date.UTC(
            toDate.getUTCFullYear(),
            toDate.getUTCMonth(),
            toDate.getUTCDate() + 1,
          ),
        ),
      )
    : lte(transactions.date, toDate);

  const conditions = [gte(transactions.date, fromDate), dateCondition];

  if (params.category_id) {
    conditions.push(eq(transactions.categoryId, params.category_id));
  }

  const whereClause = and(...conditions);

  const rows = await db
    .select({
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      categoryType: categories.type,
      currency: transactions.currency,
      totalAmount: dsql<string>`sum(${transactions.amount})`,
      txCount: dsql<number>`count(*)::int`,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(whereClause)
    .groupBy(
      transactions.categoryId,
      categories.name,
      categories.type,
      transactions.currency,
    );

  const categoryBreakdown = rows.map((r) => ({
    categoryId: r.categoryId,
    categoryName: r.categoryName,
    categoryType: r.categoryType,
    currency: r.currency,
    total: Number(r.totalAmount).toFixed(4),
    count: r.txCount,
    average: (Number(r.totalAmount) / r.txCount).toFixed(4),
  }));

  const currencyTotals: Record<
    string,
    { income: number; expenses: number; net: number; count: number }
  > = {};

  for (const row of rows) {
    const currency = row.currency;
    if (!currencyTotals[currency]) {
      currencyTotals[currency] = {
        income: 0,
        expenses: 0,
        net: 0,
        count: 0,
      };
    }
    const amount = Number(row.totalAmount);
    currencyTotals[currency].count += row.txCount;
    currencyTotals[currency].net += amount;
    if (amount > 0) {
      currencyTotals[currency].income += amount;
    } else {
      currencyTotals[currency].expenses += amount;
    }
  }

  const totals = Object.entries(currencyTotals).map(
    ([currency, data]) => ({
      currency,
      income: data.income.toFixed(4),
      expenses: Math.abs(data.expenses).toFixed(4),
      net: data.net.toFixed(4),
      count: data.count,
    }),
  );

  return {
    period: {
      from: params.date_from,
      to: params.date_to,
    },
    categoryBreakdown,
    totals,
  };
}
