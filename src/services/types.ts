import type { Database } from "../db/connection.js";

// Re-export Database for convenience
export type { Database };

// Type that accepts both Database and PgTransaction for use in helpers
export type QueryRunner = Pick<
  Database,
  "insert" | "select" | "update" | "delete"
>;

// --- Transactions ---

export interface AddTransactionParams {
  amount: number;
  type?: "expense" | "income";
  currency?: string;
  category_id?: string;
  description?: string;
  date?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface ListTransactionsParams {
  date_from?: string;
  date_to?: string;
  category_id?: string;
  tag?: string;
  currency?: string;
  limit?: number;
  offset?: number;
}

export interface UpdateTransactionParams {
  id: string;
  amount?: number;
  type?: "expense" | "income";
  currency?: string;
  category_id?: string | null;
  description?: string | null;
  date?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface TransactionResult {
  id: string;
  amount: string;
  currency: string;
  description: string | null;
  date: Date;
  categoryId: string | null;
  categoryName: string | null;
  tags: Array<{ id: string; name: string }>;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeleteResult {
  deleted: true;
  id: string;
  message: string;
}

// --- Categories ---

export interface CreateCategoryParams {
  name: string;
  type: "expense" | "income";
  parent_id?: string;
}

export interface CategoryResult {
  id: string;
  name: string;
  type: string;
  parentId: string | null;
}

export interface ListCategoriesResult {
  type: string;
  categories: Array<{
    id: string;
    name: string;
    parentId: string | null;
    parentName: string | null;
  }>;
}

// --- Tags ---

export interface TagResult {
  id: string;
  name: string;
}

export interface TagWithTimestamp {
  id: string;
  name: string;
  createdAt: Date;
}

// --- Summary ---

export interface SummaryParams {
  date_from: string;
  date_to: string;
  category_id?: string;
}

export interface SummaryResult {
  period: { from: string; to: string };
  categoryBreakdown: Array<{
    categoryId: string | null;
    categoryName: string | null;
    categoryType: string | null;
    currency: string;
    total: string;
    count: number;
    average: string;
  }>;
  totals: Array<{
    currency: string;
    income: string;
    expenses: string;
    net: string;
    count: number;
  }>;
}

// --- Budgets ---

export interface SetBudgetParams {
  category_id: string;
  amount: number;
  start_date: string;
}

export interface BudgetResult {
  id: string;
  categoryId: string;
  amount: string;
  period: string;
  startDate: string;
  createdAt: Date;
  _action: "created" | "updated";
}

export interface BudgetStatusParams {
  month?: string;
  category_id?: string;
}

export interface BudgetStatusResult {
  month: string;
  budgets: Array<{
    budgetId: string;
    categoryId: string;
    categoryName: string;
    budgetAmount: string;
    period: string;
    currencies: Array<{
      currency: string;
      spent: string;
      remaining: string;
      percentUsed: string;
      overBudget: boolean;
    }>;
  }>;
  message?: string;
}

// --- Utils ---

export interface SetCurrencyParams {
  currency: string;
}

export interface HealthCheckResult {
  status: string;
  schema_version: number | null;
  default_currency: string | null;
  transaction_count: number;
  category_count: number;
}
