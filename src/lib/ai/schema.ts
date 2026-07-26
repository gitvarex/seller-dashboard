import { z } from 'zod';
import { CONDITION_VALUES } from '../enums';

/**
 * The shape we ask Gemini for. This doubles as the response JSON schema (via
 * z.toJSONSchema) and as the runtime validator for what comes back — the model
 * is constrained by the schema, but never trusted to have honored it.
 */

export const itemSpecificSchema = z.object({
  name: z.string().min(1).max(60),
  value: z.string().min(1).max(200),
});

export const listingDraftSchema = z.object({
  /** eBay caps titles at 80 characters; the prompt asks the model to fill it. */
  title: z.string().min(1).max(80),
  description: z.string().min(1).max(4000),
  brand: z.string().max(80).nullable(),
  productName: z.string().max(160).nullable(),
  category: z.string().max(120),
  condition: z.enum(CONDITION_VALUES),
  conditionNotes: z.string().max(600),
  itemSpecifics: z.array(itemSpecificSchema).max(24),
  keywords: z.array(z.string().min(1).max(60)).max(15),
  /** The query to hand the comps researcher — the model knows the item best. */
  searchQuery: z.string().min(1).max(120),
  estimatedValueLow: z.number().nonnegative().nullable(),
  estimatedValueHigh: z.number().nonnegative().nullable(),
  estimatedWeightOz: z.number().positive().max(4000).nullable(),
  /**
   * Things the seller must verify in person — the model is looking at photos,
   * not holding the item. Surfaced in the UI rather than buried.
   */
  uncertainties: z.array(z.string().max(240)).max(8),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']),
});

export type ListingDraft = z.infer<typeof listingDraftSchema>;
export type ItemSpecific = z.infer<typeof itemSpecificSchema>;

/**
 * Gemini's structured-output mode wants plain JSON Schema. Zod emits a
 * `$schema` key and `additionalProperties` that the API rejects, so strip them.
 */
export function listingDraftJsonSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(listingDraftSchema, { target: 'draft-7' });
  return stripUnsupported(raw) as Record<string, unknown>;
}

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (!node || typeof node !== 'object') return node;

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === '$schema' || key === 'additionalProperties' || key === 'exclusiveMinimum') {
      continue;
    }
    out[key] = stripUnsupported(value);
  }
  return out;
}

/** Convert the array form the model returns into the record form we store. */
export function specificsToRecord(specifics: ItemSpecific[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { name, value } of specifics) {
    const key = name.trim();
    if (key && !(key in out)) out[key] = value.trim();
  }
  return out;
}
