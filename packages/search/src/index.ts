export { MAX_TAG_LENGTH, extractTags, normalizeTag, tagId } from "./tags.js";
export {
  isEmptyQuery,
  parseQuery,
  toFtsMatch,
  type ParsedQuery,
} from "./query.js";
export {
  DEFAULT_RESULT_LIMIT,
  SearchIndex,
  type SearchResult,
  type TagCount,
} from "./search-index.js";
