import { z } from "zod";

export const MAX_SEARCH_QUERY_LENGTH = 200;

const ARABIC_CHAR_MAP: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ة: "ه",
  ى: "ي",
  ؤ: "و",
  ئ: "ي",
};

/**
 * Pure normalization mirroring Postgres `public.sm_normalize_search`:
 * 1. NFD decomposition + strip Latin combining diacritics (`\u0300-\u036f`), then NFC
 * 2. Lowercase
 * 3. Strip Arabic Tashkeel (`\u064B-\u065F`, `\u0670`) and Tatweel (`\u0640`)
 * 4. Normalize Alef variants, Taa Marbuta, Alef Maqsura, Waw Hamza, and Ya Hamza
 * 5. Collapse whitespace and trim
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[أإآٱةىؤئ]/g, (ch) => ARABIC_CHAR_MAP[ch] ?? ch)
    .replace(/\s+/g, " ")
    .trim();
}

export const GlobalSearchHitSchema = z.object({
  appApiName: z.string(),
  appLabel: z.string(),
  modelApiName: z.string(),
  modelLabel: z.string(),
  recordId: z.string().uuid(),
  displayLabel: z.string(),
  matchedField: z.string(),
  matchedValue: z.string(),
  score: z.number(),
});

export type GlobalSearchHit = z.infer<typeof GlobalSearchHitSchema>;

export const GlobalSearchResponseSchema = z.object({
  query: z.string(),
  data: z.array(GlobalSearchHitSchema),
});

export type GlobalSearchResponse = z.infer<typeof GlobalSearchResponseSchema>;
