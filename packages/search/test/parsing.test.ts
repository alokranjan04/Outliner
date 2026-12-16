import { describe, expect, it } from "vitest";
import { extractTags, normalizeTag, parseQuery, toFtsMatch } from "../src/index.js";

describe("extractTags", () => {
  it("finds inline tags case-insensitively, once each, in order", () => {
    expect(extractTags("Call bank #Finance and #urgent #URGENT today")).toEqual([
      "finance",
      "urgent",
    ]);
  });

  it("accepts any language, digits, _ and -", () => {
    expect(extractTags("#café #日本 #q3_goals #follow-up")).toEqual([
      "café",
      "日本",
      "q3_goals",
      "follow-up",
    ]);
  });

  it("ignores # glued to a word, entities, doubles and trailing hyphens", () => {
    expect(extractTags("a#b &#38; ## #- see example.com/page#anchor")).toEqual([]);
    expect(extractTags("#todo- done")).toEqual(["todo"]);
  });

  it("caps tag length", () => {
    expect(extractTags(`#${"x".repeat(100)}`)[0]).toHaveLength(64);
  });
});

describe("normalizeTag", () => {
  it("lower-cases, strips # and rejects empty labels", () => {
    expect(normalizeTag("#Urgent")).toBe("urgent");
    expect(normalizeTag("#")).toBeNull();
    expect(normalizeTag("-x")).toBeNull();
  });
});

describe("parseQuery and toFtsMatch", () => {
  it("separates words from tags and drops punctuation-only words", () => {
    expect(parseQuery('  plan "café"  #Urgent -- #urgent ')).toEqual({
      terms: ["plan", "café"],
      tags: ["urgent"],
    });
  });

  it("quotes every term so FTS5 operators can't be injected", () => {
    expect(toFtsMatch(["a", 'say"hi', "OR", "NEAR(x"])).toBe(
      '"a"* AND "say""hi"* AND "OR"* AND "NEAR(x"*',
    );
  });
});
