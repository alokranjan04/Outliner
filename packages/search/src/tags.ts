/** Longest tag label kept; longer runs are cut here. */
export const MAX_TAG_LENGTH = 64;

// `#` + letters/digits/_/-, not glued to a preceding letter, digit, `_`, `&`
// or `#` (so `a#b`, `&#38;` and `##` aren't tags).
const TAG_PATTERN = /(?<![\p{L}\p{N}_&#])#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/gu;

/**
 * Normalizes a tag label: Unicode NFC, lower case, no leading `#`, no
 * trailing `-`, at most {@link MAX_TAG_LENGTH} characters. Returns `null`
 * when nothing usable is left.
 */
export function normalizeTag(label: string): string | null {
  const normalized = label
    .normalize("NFC")
    .replace(/^#/, "")
    .toLowerCase()
    .slice(0, MAX_TAG_LENGTH)
    .replace(/-+$/, "");
  return /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u.test(normalized) ? normalized : null;
}

/** The distinct normalized tags written in `content`, in first-use order. */
export function extractTags(content: string): string[] {
  const tags = new Set<string>();
  for (const match of content.normalize("NFC").matchAll(TAG_PATTERN)) {
    const tag = normalizeTag(match[1]!);
    if (tag !== null) {
      tags.add(tag);
    }
  }
  return [...tags];
}

/** Stable tag id within a Space, so the same label always maps to one row. */
export function tagId(spaceId: string, label: string): string {
  return `${spaceId}#${label}`;
}
