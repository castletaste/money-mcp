import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import {
  ServiceError,
  addTransaction,
  listTransactions,
  updateTransaction,
  deleteTransaction,
} from "../services/index.js";

export function registerTransactionTools(server: McpServer, db: Database) {
  // --- add_transaction ---
  server.tool(
    "add_transaction",
    "Record an expense or income transaction. Expenses are stored with negative amount. Tags are created on-the-fly if they don't exist.",
    {
      amount: z
        .number()
        .positive()
        .finite()
        .describe(
          "Transaction amount (always positive; sign is determined by category type or explicit type param)",
        ),
      type: z
        .enum(["expense", "income"])
        .optional()
        .describe(
          "Transaction type. Overrides category type for sign convention. Required when no category_id is provided and transaction is income.",
        ),
      currency: z
        .string()
        .optional()
        .describe("Currency code (defaults to user's default currency)"),
      category_id: z.string().uuid().optional().describe("Category ID"),
      description: z.string().optional().describe("Transaction description"),
      date: z
        .string()
        .optional()
        .describe("Transaction date (ISO 8601, defaults to now)"),
      tags: z
        .array(z.string())
        .optional()
        .describe("Tag names (created on-the-fly if not existing)"),
      metadata: z
        .record(z.string(), z.any())
        .optional()
        .describe("Arbitrary JSON metadata"),
    },
    async (params) => {
      try {
        const result = await addTransaction(db, params);
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(result, null, 2) },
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
              text: `add_transaction failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- list_transactions ---
  server.tool(
    "list_transactions",
    "List transactions with optional filters: date range, category, tag, currency. Supports pagination with limit/offset.",
    {
      date_from: z
        .string()
        .optional()
        .describe("Start date (ISO 8601, inclusive)"),
      date_to: z.string().optional().describe("End date (ISO 8601, inclusive)"),
      category_id: z
        .string()
        .uuid()
        .optional()
        .describe("Filter by category ID"),
      tag: z.string().optional().describe("Filter by tag name"),
      currency: z.string().optional().describe("Filter by currency code"),
      limit: z
        .number()
        .int()
        .positive()
        .max(1000)
        .optional()
        .describe("Max number of results (default 50, max 1000)"),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Number of results to skip (default 0)"),
    },
    async (params) => {
      try {
        const result = await listTransactions(db, params);
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(result, null, 2) },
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
              text: `list_transactions failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- update_transaction ---
  server.tool(
    "update_transaction",
    "Update a transaction. Supports partial updates of any field including tags.",
    {
      id: z.string().uuid().describe("Transaction ID to update"),
      amount: z
        .number()
        .positive()
        .finite()
        .optional()
        .describe(
          "New amount (positive; sign determined by category type or explicit type param)",
        ),
      type: z
        .enum(["expense", "income"])
        .optional()
        .describe(
          "Transaction type. Overrides category type for sign convention. Useful when updating transactions without a category.",
        ),
      currency: z.string().optional().describe("New currency code"),
      category_id: z
        .string()
        .uuid()
        .nullable()
        .optional()
        .describe("New category ID (null to remove category)"),
      description: z.string().nullable().optional().describe("New description"),
      date: z.string().optional().describe("New date (ISO 8601)"),
      tags: z
        .array(z.string())
        .optional()
        .describe("Replace all tags with these tag names"),
      metadata: z
        .record(z.string(), z.any())
        .optional()
        .describe("Replace metadata"),
    },
    async (params) => {
      try {
        const result = await updateTransaction(db, params);
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(result, null, 2) },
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
              text: `update_transaction failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- delete_transaction ---
  server.tool(
    "delete_transaction",
    "Delete a transaction (hard delete). Associated tag links are removed via CASCADE.",
    {
      id: z.string().uuid().describe("Transaction ID to delete"),
    },
    async ({ id }) => {
      try {
        const result = await deleteTransaction(db, { id });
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
              text: `delete_transaction failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
