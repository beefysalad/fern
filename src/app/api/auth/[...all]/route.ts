import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

// Cache Components requires the default Node.js runtime and rejects runtime exports.
export const { GET, POST } = toNextJsHandler(auth);
