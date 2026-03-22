import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import { ServiceError, setCurrency, healthCheck } from "../services/index.js";

export function registerUtilTools(server: McpServer, db: Database) {
  // --- set_currency ---
  server.tool(
    "set_currency",
    "Set the default currency for new transactions (e.g. USD, EUR, RUB)",
    {
      currency: z
        .string()
        .min(1)
        .describe("Currency code (e.g. USD, EUR, RUB)"),
    },
    async ({ currency }) => {
      try {
        const result = await setCurrency(db, { currency });
        return {
          content: [
            {
              type: "text" as const,
              text: `Default currency set to ${result.currency}`,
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
              text: `set_currency failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- health_check ---
  server.tool(
    "health_check",
    "Check database connection status, schema version, and basic statistics",
    {},
    async () => {
      try {
        const result = await healthCheck(db);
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
              text: `Health check failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
