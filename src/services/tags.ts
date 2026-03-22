import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { tags } from "../db/schema.js";
import { ServiceError } from "./errors.js";
import type { Database, TagResult, TagWithTimestamp, DeleteResult } from "./types.js";

export async function listTags(db: Database): Promise<TagWithTimestamp[]> {
  return db
    .select({
      id: tags.id,
      name: tags.name,
      createdAt: tags.createdAt,
    })
    .from(tags)
    .orderBy(tags.name);
}

export async function createTag(
  db: Database,
  params: { name: string },
): Promise<TagResult> {
  const id = uuidv7();
  const inserted = await db
    .insert(tags)
    .values({ id, name: params.name })
    .onConflictDoNothing({ target: tags.name })
    .returning({ id: tags.id });

  if (inserted.length === 0) {
    const existing = await db
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.name, params.name));
    throw new ServiceError(
      "ALREADY_EXISTS",
      `Tag with name "${params.name}" already exists (id: ${existing[0]?.id ?? "unknown"})`,
    );
  }

  return { id: inserted[0].id, name: params.name };
}

export async function deleteTag(
  db: Database,
  params: { id: string },
): Promise<DeleteResult> {
  const tag = await db
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(eq(tags.id, params.id));

  if (tag.length === 0) {
    throw new ServiceError("NOT_FOUND", `Tag not found: ${params.id}`);
  }

  await db.delete(tags).where(eq(tags.id, params.id));

  return {
    deleted: true,
    id: params.id,
    message: `Deleted tag "${tag[0].name}" (${params.id})`,
  };
}
