import { eq, and, gte, lt, lte, desc, inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import {
  transactions,
  transactionTags,
  categories,
  tags,
  settings,
} from "../db/schema.js";
import { isValidISODate } from "../lib/dateUtils.js";
import { ServiceError } from "./errors.js";
import type {
  Database,
  QueryRunner,
  AddTransactionParams,
  ListTransactionsParams,
  UpdateTransactionParams,
  TransactionResult,
  DeleteResult,
} from "./types.js";

// --- Helpers ---

export async function getDefaultCurrency(db: Database): Promise<string> {
  const row = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, "default_currency"));
  return row[0]?.value ?? "USD";
}

export async function resolveTagIds(
  db: QueryRunner,
  tagNames: string[],
): Promise<string[]> {
  const uniqueNames = [...new Set(tagNames)];
  for (const name of uniqueNames) {
    await db
      .insert(tags)
      .values({ id: uuidv7(), name })
      .onConflictDoNothing({ target: tags.name });
  }
  const rows = await db
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(inArray(tags.name, uniqueNames));
  const nameToId = new Map(rows.map((r) => [r.name, r.id]));
  const missing = uniqueNames.filter((n) => !nameToId.has(n));
  if (missing.length > 0) {
    throw new Error(
      `Failed to resolve tags: ${missing.join(", ")} (may have been deleted concurrently)`,
    );
  }
  return uniqueNames.map((n) => nameToId.get(n)!);
}

export async function linkTags(
  db: QueryRunner,
  transactionId: string,
  tagIds: string[],
): Promise<void> {
  if (tagIds.length === 0) return;
  await db
    .insert(transactionTags)
    .values(tagIds.map((tagId) => ({ transactionId, tagId })))
    .onConflictDoNothing();
}

export async function fetchTransactionWithDetails(
  db: Database,
  txId: string,
): Promise<TransactionResult> {
  const rows = await db
    .select({
      id: transactions.id,
      amount: transactions.amount,
      currency: transactions.currency,
      description: transactions.description,
      date: transactions.date,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      metadata: transactions.metadata,
      createdAt: transactions.createdAt,
      updatedAt: transactions.updatedAt,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(eq(transactions.id, txId));

  const tx = rows[0];
  if (!tx) {
    throw new Error(`Transaction not found: ${txId}`);
  }

  const tagRows = await db
    .select({ id: tags.id, name: tags.name })
    .from(transactionTags)
    .innerJoin(tags, eq(transactionTags.tagId, tags.id))
    .where(eq(transactionTags.transactionId, txId));

  return { ...tx, tags: tagRows };
}

// --- Service functions ---

export async function addTransaction(
  db: Database,
  params: AddTransactionParams,
): Promise<TransactionResult> {
  const currency = params.currency
    ? params.currency.toUpperCase()
    : await getDefaultCurrency(db);

  let categoryType: string | null = null;
  if (params.category_id) {
    const cat = await db
      .select({ id: categories.id, type: categories.type })
      .from(categories)
      .where(eq(categories.id, params.category_id));

    if (cat.length === 0) {
      throw new ServiceError(
        "NOT_FOUND",
        `Category not found: ${params.category_id}`,
      );
    }
    categoryType = cat[0].type;
  }

  const effectiveType = params.type ?? categoryType ?? "expense";
  const signedAmount =
    effectiveType === "income" ? params.amount : -params.amount;

  if (params.date && !isValidISODate(params.date)) {
    throw new ServiceError("INVALID_INPUT", "Invalid date: must be ISO 8601");
  }
  const txDate = params.date ? new Date(params.date) : new Date();
  const id = uuidv7();

  await db.transaction(async (tx) => {
    await tx.insert(transactions).values({
      id,
      categoryId: params.category_id ?? null,
      amount: signedAmount.toFixed(4),
      currency,
      description: params.description ?? null,
      date: txDate,
      metadata: params.metadata ?? {},
    });

    if (params.tags && params.tags.length > 0) {
      const tagIds = await resolveTagIds(tx, params.tags);
      await linkTags(tx, id, tagIds);
    }
  });

  return fetchTransactionWithDetails(db, id);
}

export async function listTransactions(
  db: Database,
  params: ListTransactionsParams,
): Promise<TransactionResult[]> {
  const conditions = [];

  if (params.date_from) {
    if (!isValidISODate(params.date_from)) {
      throw new ServiceError(
        "INVALID_INPUT",
        "Invalid date_from: must be ISO 8601",
      );
    }
    const fromDate = new Date(params.date_from);
    conditions.push(gte(transactions.date, fromDate));
  }
  if (params.date_to) {
    if (!isValidISODate(params.date_to)) {
      throw new ServiceError(
        "INVALID_INPUT",
        "Invalid date_to: must be ISO 8601",
      );
    }
    const toDate = new Date(params.date_to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(params.date_to)) {
      const exclusiveEnd = new Date(
        Date.UTC(
          toDate.getUTCFullYear(),
          toDate.getUTCMonth(),
          toDate.getUTCDate() + 1,
        ),
      );
      conditions.push(lt(transactions.date, exclusiveEnd));
    } else {
      conditions.push(lte(transactions.date, toDate));
    }
  }
  if (params.category_id) {
    conditions.push(eq(transactions.categoryId, params.category_id));
  }
  if (params.currency) {
    conditions.push(
      eq(transactions.currency, params.currency.toUpperCase()),
    );
  }

  if (params.tag) {
    const tagRow = await db
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.name, params.tag));

    if (tagRow.length === 0) {
      return [];
    }

    conditions.push(
      inArray(
        transactions.id,
        db
          .select({ id: transactionTags.transactionId })
          .from(transactionTags)
          .where(eq(transactionTags.tagId, tagRow[0].id)),
      ),
    );
  }

  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;

  const whereClause =
    conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select({
      id: transactions.id,
      amount: transactions.amount,
      currency: transactions.currency,
      description: transactions.description,
      date: transactions.date,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      metadata: transactions.metadata,
      createdAt: transactions.createdAt,
      updatedAt: transactions.updatedAt,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(whereClause)
    .orderBy(desc(transactions.date), desc(transactions.id))
    .limit(limit)
    .offset(offset);

  const txIds = rows.map((r) => r.id);
  let tagsByTxId: Map<
    string,
    Array<{ id: string; name: string }>
  > = new Map();

  if (txIds.length > 0) {
    const allTags = await db
      .select({
        transactionId: transactionTags.transactionId,
        tagId: tags.id,
        tagName: tags.name,
      })
      .from(transactionTags)
      .innerJoin(tags, eq(transactionTags.tagId, tags.id))
      .where(inArray(transactionTags.transactionId, txIds));

    for (const t of allTags) {
      if (!tagsByTxId.has(t.transactionId)) {
        tagsByTxId.set(t.transactionId, []);
      }
      tagsByTxId
        .get(t.transactionId)!
        .push({ id: t.tagId, name: t.tagName });
    }
  }

  return rows.map((r) => ({
    ...r,
    tags: tagsByTxId.get(r.id) ?? [],
  }));
}

export async function updateTransaction(
  db: Database,
  params: UpdateTransactionParams,
): Promise<TransactionResult> {
  const existing = await db
    .select({
      id: transactions.id,
      categoryId: transactions.categoryId,
      amount: transactions.amount,
    })
    .from(transactions)
    .where(eq(transactions.id, params.id));

  if (existing.length === 0) {
    throw new ServiceError(
      "NOT_FOUND",
      `Transaction not found: ${params.id}`,
    );
  }

  const hasAnyParam =
    params.amount !== undefined ||
    params.type !== undefined ||
    params.currency !== undefined ||
    params.category_id !== undefined ||
    params.description !== undefined ||
    params.date !== undefined ||
    params.tags !== undefined ||
    params.metadata !== undefined;

  if (!hasAnyParam) {
    throw new ServiceError("INVALID_INPUT", "No fields provided to update");
  }

  const updates: Record<string, unknown> = {};

  const effectiveCategoryId =
    params.category_id !== undefined
      ? params.category_id
      : existing[0].categoryId;

  if (
    params.amount !== undefined ||
    params.category_id !== undefined ||
    params.type !== undefined
  ) {
    let categoryType: string | null = null;
    if (effectiveCategoryId) {
      const cat = await db
        .select({ type: categories.type })
        .from(categories)
        .where(eq(categories.id, effectiveCategoryId));
      if (cat.length === 0) {
        throw new ServiceError(
          "NOT_FOUND",
          `Category not found: ${effectiveCategoryId}`,
        );
      }
      categoryType = cat[0].type;
    }

    const effectiveType = params.type ?? categoryType;

    if (params.amount !== undefined) {
      if (effectiveType !== null) {
        const signedAmount =
          effectiveType === "income" ? params.amount : -params.amount;
        updates.amount = signedAmount.toFixed(4);
      } else {
        const existingIsIncome = !existing[0].amount.startsWith("-");
        const signedAmount = existingIsIncome
          ? params.amount
          : -params.amount;
        updates.amount = signedAmount.toFixed(4);
      }
    } else if (
      (params.category_id !== undefined || params.type !== undefined) &&
      effectiveType !== null
    ) {
      const rawAmount = existing[0].amount;
      const absStr = rawAmount.startsWith("-")
        ? rawAmount.slice(1)
        : rawAmount;
      updates.amount = effectiveType === "income" ? absStr : `-${absStr}`;
    }
  }

  if (params.category_id !== undefined) {
    updates.categoryId = params.category_id;
  }
  if (params.currency !== undefined) {
    updates.currency = params.currency.toUpperCase();
  }
  if (params.description !== undefined) {
    updates.description = params.description;
  }
  if (params.date !== undefined) {
    if (!isValidISODate(params.date)) {
      throw new ServiceError("INVALID_INPUT", "Invalid date: must be ISO 8601");
    }
    updates.date = new Date(params.date);
  }
  if (params.metadata !== undefined) {
    updates.metadata = params.metadata;
  }

  const hasFieldUpdates = Object.keys(updates).length > 0;
  const hasTagUpdates = params.tags !== undefined;

  if (hasFieldUpdates || hasTagUpdates) {
    updates.updatedAt = new Date();
  }

  await db.transaction(async (tx) => {
    if (Object.keys(updates).length > 0) {
      await tx
        .update(transactions)
        .set(updates)
        .where(eq(transactions.id, params.id));
    }

    if (params.tags !== undefined) {
      await tx
        .delete(transactionTags)
        .where(eq(transactionTags.transactionId, params.id));

      if (params.tags.length > 0) {
        const tagIds = await resolveTagIds(tx, params.tags);
        await linkTags(tx, params.id, tagIds);
      }
    }
  });

  return fetchTransactionWithDetails(db, params.id);
}

export async function deleteTransaction(
  db: Database,
  params: { id: string },
): Promise<DeleteResult> {
  const tx = await db
    .select({
      id: transactions.id,
      description: transactions.description,
      amount: transactions.amount,
    })
    .from(transactions)
    .where(eq(transactions.id, params.id));

  if (tx.length === 0) {
    throw new ServiceError(
      "NOT_FOUND",
      `Transaction not found: ${params.id}`,
    );
  }

  await db.delete(transactions).where(eq(transactions.id, params.id));

  const descStr = tx[0].description ? ` "${tx[0].description}"` : "";

  return {
    deleted: true,
    id: params.id,
    message: `Deleted transaction${descStr} (${params.id}, amount: ${tx[0].amount})`,
  };
}
