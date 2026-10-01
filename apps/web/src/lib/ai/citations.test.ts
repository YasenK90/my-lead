import { describe, expect, it } from "vitest";
import { sanitizeCitations } from "./citations";

describe("sanitizeCitations", () => {
  it("keeps http and https citations", () => {
    const kept = sanitizeCitations([
      { claim: "a", sourceUrl: "https://example.com/x" },
      { claim: "b", sourceUrl: "http://example.org" },
    ]);
    expect(kept).toHaveLength(2);
  });

  it("rejects non-http schemes even when they parse as valid URLs", () => {
    const kept = sanitizeCitations([
      { claim: "keep", sourceUrl: "https://example.com" },
      { claim: "js", sourceUrl: "javascript:alert(1)" },
      { claim: "ftp", sourceUrl: "ftp://files.example.com/doc" },
      { claim: "file", sourceUrl: "file:///etc/passwd" },
      { claim: "data", sourceUrl: "data:text/html,x" },
      { claim: "mailto", sourceUrl: "mailto:jane@example.com" },
    ]);
    expect(kept.map((c) => c.claim)).toEqual(["keep"]);
  });

  it("rejects malformed URLs", () => {
    const kept = sanitizeCitations([
      { claim: "bad", sourceUrl: "not a url" },
      { claim: "empty", sourceUrl: "" },
      { claim: "relative", sourceUrl: "/relative/path" },
      { claim: "keep", sourceUrl: "https://example.com" },
    ]);
    expect(kept.map((c) => c.claim)).toEqual(["keep"]);
  });
});
