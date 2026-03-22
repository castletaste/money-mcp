import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import {
  ServiceError,
  setBudget,
  getBudgetStatus,
  deleteBudget,
} from "../services/index.js";

export function registerBudgetTools(server: McpServer, db: Database) {
  // --- set_budget ---
  server.tool(
    "set_budget",
    "Set or update a monthly budget for a category. If a budget already exists for the same category and start_date, it is updated.",
    {
      category_id: z.string().uuid().describe("Category ID to budget"),
      amount: z
        .number()
        .positive()
        .finite()
        .describe("Budget amount (positive number)"),
      start_date: z
        .string()
        .describe(
          "Budget start date (YYYY-MM-DD). Defines the month this budget applies to.",
        ),
    },
    async (params) => {
      try {
        const result = await setBudget(db, params);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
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
              text: `set_budget failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- get_budget_status ---
  server.tool(
    "get_budget_status",
    "Check budget vs actual spending for a given month. Returns budget amount, actual spend, remaining, and percentage used. Multi-currency aware.",
    {
      month: z
        .string()
        .optional()
        .describe(
          "Month to check (YYYY-MM format). Defaults to current month.",
        ),
      category_id: z
        .string()
        .uuid()
        .optional()
        .describe("Filter by category ID"),
    },
    async (params) => {
      try {
        const result = await getBudgetStatus(db, params);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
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
              text: `get_budget_status failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- delete_budget ---
  server.tool(
    "delete_budget",
    "Delete a budget by ID (hard delete).",
    {
      id: z.string().uuid().describe("Budget ID to delete"),
    },
    async (params) => {
      try {
        const result = await deleteBudget(db, { id: params.id });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ deleted: true, id: params.id }, null, 2),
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
              text: `delete_budget failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
