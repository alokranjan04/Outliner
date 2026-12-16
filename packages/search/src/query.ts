import { normalizeTag } from "./tags.js";

export interface ParsedQuery {
  /** Words to match as prefixes in node text. */
  readonly terms: readonly string[];
  /** Normalized tag labels every result must carry. */
  readonly tags: readonly string[];
}

/**
 * Splits what the user typed into text words and `#tags`. Quotes are
 * ignored; words with no letters or digits are dropped because the index
 * can't match them.
 */
export function parseQuery(input: string): ParsedQuery {
  const terms: string[] = [];
  const tags: string[] = [];
  for (const raw of input.normalize("NFC").split(/\s+/u)) {
    const word = raw.replace(/["“”]/gu, "");
    if (word.startsWith("#")) {
      const tag = normalizeTag(word);
      if (tag !== null && !tags.includes(tag)) {
        tags.push(tag);
      }
    } else if (/[\p{L}\p{N}]/u.test(word)) {
      terms.push(word);
    }
  }
  return { terms, tags };
}

export function isEmptyQuery(query: ParsedQuery): boolean {
  return query.terms.length === 0 && query.tags.length === 0;
}

/**
 * An FTS5 MATCH expression requiring every term as a prefix. Each term is a
 * quoted string, so user input can never inject FTS5 operators.
 */
export function toFtsMatch(terms: readonly string[]): string {
  return terms.map((term) => `"${term.replace(/"/g, '""')}"*`).join(" AND ");
}
