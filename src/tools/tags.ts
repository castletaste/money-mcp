import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Database } from "../db/connection.js";
import { ServiceError, listTags, createTag, deleteTag } from "../services/index.js";

export function registerTagTools(server: McpServer, db: Database) {
  // --- list_tags ---
  server.tool("list_tags", "List all tags", {}, async () => {
    try {
      const result = await listTags(db);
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
            text: `list_tags failed: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }
  });

  // --- create_tag ---
  server.tool(
    "create_tag",
    "Create a new tag with a unique name",
    {
      name: z.string().min(1).max(255).describe("Tag name (must be unique)"),
    },
    async ({ name }) => {
      try {
        const result = await createTag(db, { name });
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
              text: `create_tag failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );

  // --- delete_tag ---
  server.tool(
    "delete_tag",
    "Delete a tag and all its transaction associations (CASCADE)",
    {
      id: z.string().uuid().describe("Tag ID to delete"),
    },
    async ({ id }) => {
      try {
        const result = await deleteTag(db, { id });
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
              text: `delete_tag failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  );
}
