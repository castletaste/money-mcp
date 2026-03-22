import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import { ServiceError, getSummary } from "../services/index.js";

export function registerSummaryTools(server: McpServer, db: Database) {
  server.tool(
    "get_summary",
    "Get a financial summary for a date range: expenses grouped by category, totals and averages per currency. Multi-currency aware (no cross-currency conversion).",
    {
      date_from: z
        .string()
        .describe("Start date (ISO 8601, inclusive, required)"),
      date_to: z.string().describe("End date (ISO 8601, inclusive, required)"),
      category_id: z
        .string()
        .uuid()
        .optional()
        .describe("Filter by category ID"),
    },
    async (params) => {
      try {
        const result = await getSummary(db, params);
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
              text: `get_summary failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
