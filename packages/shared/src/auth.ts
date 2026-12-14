import { z } from "zod";
import { DB_NAME_PATTERN } from "./db-manager.js";

export const LoginInputSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
  database: z.string().trim().regex(DB_NAME_PATTERN, "Invalid database name").optional(),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;
