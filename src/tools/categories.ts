import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import {
  ServiceError,
  listCategories,
  createCategory,
  deleteCategory,
} from "../services/index.js";

export function registerCategoryTools(server: McpServer, db: Database) {
  // --- list_categories ---
  server.tool(
    "list_categories",
    "List all categories grouped by type (expense/income), with parent info",
    {},
    async () => {
      try {
        const result = await listCategories(db);
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(result, null, 2) },
          ],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `list_categories failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- create_category ---
  server.tool(
    "create_category",
    "Create a new category with a name, type (expense/income), and optional parent_id (one nesting level max)",
    {
      name: z.string().min(1).max(255).describe("Category name"),
      type: z
        .enum(["expense", "income"])
        .describe("Category type: expense or income"),
      parent_id: z
        .string()
        .uuid()
        .optional()
        .describe("Optional parent category ID (one nesting level max)"),
    },
    async ({ name, type, parent_id }) => {
      try {
        const result = await createCategory(db, { name, type, parent_id });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result),
            },
          ],
        };
      } catch (err) {
        if (err instanceof ServiceError) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: err.message }],
          };
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `create_category failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- delete_category ---
  server.tool(
    "delete_category",
    "Delete a category. Fails if transactions, budgets, or child categories reference it.",
    {
      id: z.string().uuid().describe("Category ID to delete"),
    },
    async ({ id }) => {
      try {
        const result = await deleteCategory(db, { id });
        return {
          content: [
            {
              type: "text" as const,
              text: result.message,
            },
          ],
        };
      } catch (err) {
        if (err instanceof ServiceError) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: err.message }],
          };
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `delete_category failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
