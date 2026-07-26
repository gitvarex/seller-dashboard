import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  listingDraftJsonSchema,
  listingDraftSchema,
  type ListingDraft,
} from './schema';
import { CONDITION_LABELS } from '../enums';

/**
 * Gemini-backed listing generation.
 *
 * The model sees the item photos and any hints the seller typed, and returns a
 * structured draft. Everything it produces is a *draft*: the UI shows it in
 * editable fields and surfaces `uncertainties` prominently, because a model
 * looking at photos cannot verify authenticity, function, or hidden damage.
 */

export class AiNotConfiguredError extends Error {
  constructor() {
    super(
      'GEMINI_API_KEY is not set. Add it to .env (get one at https://aistudio.google.com/apikey) ' +
        'and restart the dev server.',
    );
    this.name = 'AiNotConfiguredError';
  }
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

function client(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AiNotConfiguredError();
  return new GoogleGenAI({ apiKey });
}

export function aiModelName(): string {
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

const SYSTEM_INSTRUCTION = `
You are a listing assistant for a secondhand-goods reseller. You look at photos
of one item and produce marketplace listing copy.

Rules you must follow:

1. Describe ONLY what is visible in the photos or stated in the seller's notes.
   Never invent a model number, size, material, capacity, or year you cannot
   read or clearly identify.
2. If you cannot determine something, leave the field null or omit the item
   specific. Do not guess and do not write "unknown" into a value field.
3. Never assert authenticity. Do not write "authentic", "genuine", "100% real",
   or similar. If a brand's logo is visible, you may name the brand as what the
   item is marked as, and add an entry to "uncertainties" noting the seller
   should verify it.
4. Never claim an item is tested, working, complete, or unworn unless the
   seller's notes say so. Default to describing the visible condition only.
5. Disclose every flaw you can see — scuffs, stains, cracks, missing parts,
   fading, pilling, chips. Buyers open cases over undisclosed damage; a flaw in
   the description is cheaper than a return.
6. "uncertainties" is the list of things the seller must check in hand before
   listing. Be specific and actionable ("Confirm the size on the interior tag",
   not "check details").

Title rules:
- Maximum 80 characters. Aim for 70-80; unused characters are wasted search
  surface.
- Front-load the terms a buyer types: Brand, Product line, Model, key
  attributes (size, color, capacity), then item type.
- No ALL CAPS words, no "L@@K", no "RARE", no punctuation spam, no emoji.
- Do not repeat a word.

Description rules:
- Plain text, no markdown, no HTML. Short paragraphs or a simple list.
- Lead with what the item is, then condition specifics, then what's included.
- State measurements only if they are visible or given. No shipping promises,
  no return policy, no contact information.

Pricing:
- estimatedValueLow/High is a rough secondhand resale range in USD based on
  what the item is. Leave both null if you don't recognize the item well
  enough to estimate. Real comps are researched separately.

searchQuery:
- The phrase a reseller would type to find sold comparables. Brand + model +
  key variant, no condition words, no filler. Example: "Nike Air Max 90
  Essential mens 10.5".

condition must be one of:
${Object.entries(CONDITION_LABELS)
  .map(([k, v]) => `  ${k} — ${v}`)
  .join('\n')}
`.trim();

export interface PhotoInput {
  /** Raw image bytes. */
  data: Buffer | Uint8Array;
  mimeType: string;
}

export interface GenerateListingOptions {
  photos: PhotoInput[];
  /** Anything the seller already knows: brand, size, flaws, "tested working". */
  notes?: string;
  /** Optional nudge toward a category when photos are ambiguous. */
  categoryHint?: string;
}

export interface GenerateListingResult {
  draft: ListingDraft;
  model: string;
}

export async function generateListingDraft(
  options: GenerateListingOptions,
): Promise<GenerateListingResult> {
  const { photos, notes, categoryHint } = options;

  if (photos.length === 0) {
    throw new Error('At least one photo is required to generate a listing.');
  }

  const model = aiModelName();
  const ai = client();

  const promptLines = [
    `Generate a marketplace listing for the item in ${
      photos.length === 1 ? 'this photo' : `these ${photos.length} photos`
    }.`,
    'All photos show the same single item from different angles.',
  ];
  if (categoryHint?.trim()) {
    promptLines.push(`The seller says this is roughly in the category: ${categoryHint.trim()}`);
  }
  if (notes?.trim()) {
    promptLines.push(
      '',
      "Seller's notes — treat these as facts you may state in the listing:",
      notes.trim(),
    );
  } else {
    promptLines.push(
      '',
      'The seller provided no notes, so you have no confirmation that the item ' +
        'has been tested or is complete. Describe only visible condition.',
    );
  }

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          { text: promptLines.join('\n') },
          ...photos.map((p) => ({
            inlineData: {
              mimeType: p.mimeType,
              data: Buffer.from(p.data).toString('base64'),
            },
          })),
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseJsonSchema: listingDraftJsonSchema(),
      temperature: 0.4,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Gemini returned an empty response. Try again or use fewer photos.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Gemini returned malformed JSON. Try again.');
  }

  const result = listingDraftSchema.safeParse(parsed);
  if (!result.success) {
    // Structured output should prevent this, but a schema violation must not
    // silently become a half-populated listing.
    const issue = result.error.issues[0];
    throw new Error(
      `Gemini's response didn't match the expected shape (${issue.path.join('.') || 'root'}: ${issue.message}).`,
    );
  }

  return { draft: enforceTitleLimit(result.data), model };
}

/**
 * Belt and braces: the schema caps the title at 80 chars, but if a model ever
 * slips past it, truncate on a word boundary rather than rejecting the whole
 * generation.
 */
function enforceTitleLimit(draft: ListingDraft): ListingDraft {
  if (draft.title.length <= 80) return draft;
  const cut = draft.title.slice(0, 80);
  const lastSpace = cut.lastIndexOf(' ');
  return { ...draft, title: (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim() };
}

/**
 * Rewrite an existing listing for a specific marketplace's audience and limits.
 * Used by the cross-list flow so a Mercari listing doesn't read like eBay copy.
 */
export async function adaptListingCopy(input: {
  title: string;
  description: string;
  marketplaceName: string;
  titleLimit: number;
  descriptionLimit: number;
  guidance: string;
}): Promise<{ title: string; description: string }> {
  const ai = client();

  const response = await ai.models.generateContent({
    model: aiModelName(),
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: [
              `Rewrite this listing for ${input.marketplaceName}.`,
              '',
              `Title (max ${input.titleLimit} characters): ${input.title}`,
              '',
              `Description (max ${input.descriptionLimit} characters):`,
              input.description,
              '',
              `${input.marketplaceName} guidance: ${input.guidance}`,
              '',
              'Keep every factual claim and disclosed flaw from the original.',
              'Do not add claims that are not already present. Do not add',
              'shipping, returns, or contact information.',
            ].join('\n'),
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['title', 'description'],
      },
      temperature: 0.3,
    },
  });

  const text = response.text;
  if (!text) throw new Error('Gemini returned an empty response.');

  const parsed = z
    .object({ title: z.string().min(1), description: z.string().min(1) })
    .safeParse(JSON.parse(text));

  if (!parsed.success) {
    throw new Error('Gemini returned an unexpected shape while adapting copy.');
  }

  return {
    title: parsed.data.title.slice(0, input.titleLimit),
    description: parsed.data.description.slice(0, input.descriptionLimit),
  };
}
