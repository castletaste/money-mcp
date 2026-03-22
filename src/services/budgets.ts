import { and, eq, gte, lt, inArray, sql as dsql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { budgets, categories, transactions } from "../db/schema.js";
import { isValidISODate } from "../lib/dateUtils.js";
import { ServiceError } from "./errors.js";
import type {
  Database,
  SetBudgetParams,
  BudgetResult,
  BudgetStatusParams,
  BudgetStatusResult,
  DeleteResult,
} from "./types.js";

export async function setBudget(
  db: Database,
  params: SetBudgetParams,
): Promise<BudgetResult> {
  const [cat] = await db
    .select({ id: categories.id, type: categories.type })
    .from(categories)
    .where(eq(categories.id, params.category_id))
    .limit(1);

  if (!cat) {
    throw new ServiceError(
      "NOT_FOUND",
      `Category ${params.category_id} not found`,
    );
  }

  if (cat.type !== "expense") {
    throw new ServiceError(
      "CONSTRAINT_VIOLATION",
      `Budgets can only be set on expense categories, not income categories`,
    );
  }

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(params.start_date) ||
    !isValidISODate(params.start_date)
  ) {
    throw new ServiceError(
      "INVALID_INPUT",
      "Invalid start_date: must be ISO 8601 (YYYY-MM-DD)",
    );
  }

  const parsedDate = new Date(params.start_date);
  const normalizedStartDate = `${parsedDate.getUTCFullYear()}-${String(parsedDate.getUTCMonth() + 1).padStart(2, "0")}-01`;

  const newId = uuidv7();
  const [row] = await db
    .insert(budgets)
    .values({
      id: newId,
      categoryId: params.category_id,
      amount: params.amount.toFixed(4),
      period: "monthly",
      startDate: normalizedStartDate,
    })
    .onConflictDoUpdate({
      target: [budgets.categoryId, budgets.startDate],
      set: { amount: params.amount.toFixed(4) },
    })
    .returning();

  const action = row.id === newId ? "created" : "updated";

  return { ...row, _action: action };
}

export async function getBudgetStatus(
  db: Database,
  params: BudgetStatusParams,
): Promise<BudgetStatusResult> {
  let year: number;
  let month: number;

  if (params.month) {
    if (!/^\d{4}-\d{2}$/.test(params.month)) {
      throw new ServiceError(
        "INVALID_INPUT",
        "Invalid month format: expected YYYY-MM",
      );
    }
    const parts = params.month.split("-");
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10);
    if (month < 1 || month > 12) {
      throw new ServiceError(
        "INVALID_INPUT",
        "Invalid month: must be between 01 and 12",
      );
    }
  } else {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth() + 1;
  }

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));

  const monthStartStr = monthStart.toISOString().slice(0, 10);
  const monthEndStr = monthEnd.toISOString().slice(0, 10);

  const budgetConditions = [
    gte(budgets.startDate, monthStartStr),
    lt(budgets.startDate, monthEndStr),
  ];
  if (params.category_id) {
    budgetConditions.push(eq(budgets.categoryId, params.category_id));
  }

  const budgetRows = await db
    .select({
      id: budgets.id,
      categoryId: budgets.categoryId,
      categoryName: categories.name,
      amount: budgets.amount,
      period: budgets.period,
      startDate: budgets.startDate,
    })
    .from(budgets)
    .innerJoin(categories, eq(budgets.categoryId, categories.id))
    .where(and(...budgetConditions));

  const monthStr = `${year}-${String(month).padStart(2, "0")}`;

  if (budgetRows.length === 0) {
    return {
      month: monthStr,
      budgets: [],
      message: "No budgets found",
    };
  }

  const categoryIds = budgetRows.map((b) => b.categoryId);

  const spendingRows = await db
    .select({
      categoryId: transactions.categoryId,
      currency: transactions.currency,
      totalSpent: dsql<string>`sum(abs(${transactions.amount}))`,
    })
    .from(transactions)
    .where(
      and(
        inArray(transactions.categoryId, categoryIds),
        gte(transactions.date, monthStart),
        lt(transactions.date, monthEnd),
        lt(transactions.amount, "0"),
      ),
    )
    .groupBy(transactions.categoryId, transactions.currency);

  const spendingMap: Record<string, Record<string, number>> = {};
  for (const row of spendingRows) {
    if (!row.categoryId) continue;
    if (!spendingMap[row.categoryId]) {
      spendingMap[row.categoryId] = {};
    }
    spendingMap[row.categoryId][row.currency] = Number(row.totalSpent);
  }

  const statuses = budgetRows.map((budget) => {
    const spending = spendingMap[budget.categoryId] ?? {};
    const budgetAmount = Number(budget.amount);

    const currencies = Object.entries(spending).map(
      ([currency, spent]) => ({
        currency,
        spent: spent.toFixed(4),
        remaining: (budgetAmount - spent).toFixed(4),
        percentUsed: ((spent / budgetAmount) * 100).toFixed(1),
        overBudget: spent > budgetAmount,
      }),
    );

    return {
      budgetId: budget.id,
      categoryId: budget.categoryId,
      categoryName: budget.categoryName,
      budgetAmount: budgetAmount.toFixed(4),
      period: budget.period,
      currencies,
    };
  });

  return {
    month: monthStr,
    budgets: statuses,
  };
}

export async function deleteBudget(
  db: Database,
  params: { id: string },
): Promise<DeleteResult> {
  const [existing] = await db
    .select({ id: budgets.id })
    .from(budgets)
    .where(eq(budgets.id, params.id))
    .limit(1);

  if (!existing) {
    throw new ServiceError(
      "NOT_FOUND",
      `Budget ${params.id} not found`,
    );
  }

  await db.delete(budgets).where(eq(budgets.id, params.id));

  return { deleted: true, id: params.id, message: `Deleted budget ${params.id}` };
}
