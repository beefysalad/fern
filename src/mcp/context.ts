import type { z } from "zod";
import type { McpArea } from "@/lib/fern/api-token";
import type { McpAuth } from "@/server/api-tokens";

export type { McpAuth };

/** One MCP tool as plain data: the server (Task 6) registers these; nothing here imports the MCP SDK. */
export type ToolDef = {
  name: string;
  description: string;
  /** The token area that must be granted to call the tool; null means any token. */
  area: McpArea | null;
  write: boolean;
  input: z.ZodRawShape;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (auth: McpAuth, args: any) => Promise<unknown>;
};
