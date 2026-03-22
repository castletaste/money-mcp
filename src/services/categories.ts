import { eq, count } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { categories, transactions, budgets } from "../db/schema.js";
import { ServiceError } from "./errors.js";
import type {
  Database,
  CreateCategoryParams,
  CategoryResult,
  ListCategoriesResult,
  DeleteResult,
} from "./types.js";

export async function listCategories(
  db: Database,
): Promise<ListCategoriesResult[]> {
  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      type: categories.type,
      parentId: categories.parentId,
      createdAt: categories.createdAt,
    })
    .from(categories)
    .orderBy(categories.type, categories.name);

  const byId = new Map(rows.map((r) => [r.id, r]));

  const grouped: Record<string, typeof rows> = {};
  for (const row of rows) {
    if (!grouped[row.type]) grouped[row.type] = [];
    grouped[row.type].push(row);
  }

  return Object.entries(grouped).map(([type, cats]) => ({
    type,
    categories: cats.map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parentId ?? null,
      parentName: c.parentId
        ? (byId.get(c.parentId)?.name ?? null)
        : null,
    })),
  }));
}

export async function createCategory(
  db: Database,
  params: CreateCategoryParams,
): Promise<CategoryResult> {
  if (params.parent_id) {
    const parent = await db
      .select({
        id: categories.id,
        type: categories.type,
        parentId: categories.parentId,
      })
      .from(categories)
      .where(eq(categories.id, params.parent_id));

    if (parent.length === 0) {
      throw new ServiceError(
        "NOT_FOUND",
        `Parent category not found: ${params.parent_id}`,
      );
    }

    const parentRow = parent[0]!;

    if (parentRow.parentId) {
      throw new ServiceError(
        "CONSTRAINT_VIOLATION",
        "Cannot nest more than one level deep. The specified parent already has a parent.",
      );
    }

    if (parentRow.type !== params.type) {
      throw new ServiceError(
        "CONSTRAINT_VIOLATION",
        `Type mismatch: parent category is "${parentRow.type}" but child type is "${params.type}". Subcategories must have the same type as their parent.`,
      );
    }
  }

  const id = uuidv7();
  const inserted = await db
    .insert(categories)
    .values({ id, name: params.name, type: params.type, parentId: params.parent_id ?? null })
    .onConflictDoNothing({ target: categories.name })
    .returning({ id: categories.id });

  if (inserted.length === 0) {
    const existing = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.name, params.name));
    throw new ServiceError(
      "ALREADY_EXISTS",
      `Category with name "${params.name}" already exists (id: ${existing[0]?.id ?? "unknown"})`,
    );
  }

  return {
    id: inserted[0].id,
    name: params.name,
    type: params.type,
    parentId: params.parent_id ?? null,
  };
}

export async function deleteCategory(
  db: Database,
  params: { id: string },
): Promise<DeleteResult> {
  const cat = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.id, params.id));

  if (cat.length === 0) {
    throw new ServiceError("NOT_FOUND", `Category not found: ${params.id}`);
  }

  const txCount = await db
    .select({ count: count() })
    .from(transactions)
    .where(eq(transactions.categoryId, params.id));

  const txRefCount = Number(txCount[0]?.count ?? 0);
  if (txRefCount > 0) {
    throw new ServiceError(
      "CONSTRAINT_VIOLATION",
      `Cannot delete category "${cat[0].name}": ${txRefCount} transaction(s) still reference it. Remove or reassign them first.`,
    );
  }

  const budgetCount = await db
    .select({ count: count() })
    .from(budgets)
    .where(eq(budgets.categoryId, params.id));

  const budgetRefCount = Number(budgetCount[0]?.count ?? 0);
  if (budgetRefCount > 0) {
    throw new ServiceError(
      "CONSTRAINT_VIOLATION",
      `Cannot delete category "${cat[0].name}": ${budgetRefCount} budget(s) still reference it. Delete them first.`,
    );
  }

  const children = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.parentId, params.id));

  if (children.length > 0) {
    throw new ServiceError(
      "CONSTRAINT_VIOLATION",
      `Cannot delete category "${cat[0].name}": it has ${children.length} child category/categories. Delete them first.`,
    );
  }

  await db.delete(categories).where(eq(categories.id, params.id));

  return {
    deleted: true,
    id: params.id,
    message: `Deleted category "${cat[0].name}" (${params.id})`,
  };
}
