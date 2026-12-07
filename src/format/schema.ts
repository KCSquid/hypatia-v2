import { z } from "zod";

/** Current on-disk / in-DB data format. Bump FORMAT_VERSION and add a step in
 *  migrate.ts whenever this shape changes. */
export const FORMAT_NAME = "hypatia";
export const FORMAT_VERSION = 2;

export const lineSchema = z.object({
  id: z.string().min(1),
  latex: z.string(),
});

export const mathBlockSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("math"),
  lines: z.array(lineSchema).min(1),
});

export const textBlockSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("text"),
  text: z.string(),
});

export const dividerBlockSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("divider"),
});

export const blockSchema = z.discriminatedUnion("kind", [
  mathBlockSchema,
  textBlockSchema,
  dividerBlockSchema,
]);

export const pageSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  blocks: z.array(blockSchema),
});

export const fileV2Schema = z.union([
  z.object({
    format: z.literal(FORMAT_NAME),
    version: z.literal(FORMAT_VERSION),
    page: pageSchema,
  }),
  z.object({
    format: z.literal(FORMAT_NAME),
    version: z.literal(FORMAT_VERSION),
    pages: z.array(pageSchema),
  }),
]);

export type Line = z.infer<typeof lineSchema>;
export type MathBlock = z.infer<typeof mathBlockSchema>;
export type TextBlock = z.infer<typeof textBlockSchema>;
export type DividerBlock = z.infer<typeof dividerBlockSchema>;
export type Block = z.infer<typeof blockSchema>;
export type PageV2 = z.infer<typeof pageSchema>;
export type FileV2 = z.infer<typeof fileV2Schema>;

export function newId(): string {
  return crypto.randomUUID();
}
