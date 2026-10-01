import { describe, expect, it } from "vitest";

import {
  decideMerge,
  domainFromUrl,
  emailLocalPart,
  normalizeEmail,
  normalizeName,
} from "./normalize";

describe("normalizeEmail", () => {
  it("lowercases and trims", () => {
    expect(normalizeEmail("  Jane.Doe@Example.COM ")).toBe("jane.doe@example.com");
  });

  it("rejects missing, empty, and non-email values", () => {
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
});

describe("normalizeName", () => {
  it("collapses whitespace and lowercases", () => {
    expect(normalizeName("  Jane   Doe\t")).toBe("jane doe");
  });

  it("returns empty string for missing values", () => {
    expect(normalizeName(null)).toBe("");
    expect(normalizeName("  ")).toBe("");
  });
});

describe("domainFromUrl", () => {
  it("extracts hostname without www", () => {
    expect(domainFromUrl("https://www.Acme.io/about?x=1")).toBe("acme.io");
    expect(domainFromUrl("http://acme.io")).toBe("acme.io");
  });

  it("returns null for invalid input", () => {
    expect(domainFromUrl("not a url")).toBeNull();
    expect(domainFromUrl("")).toBeNull();
    expect(domainFromUrl(null)).toBeNull();
  });
});

describe("emailLocalPart", () => {
  it("splits before the at sign", () => {
    expect(emailLocalPart("jane.doe@example.com")).toBe("jane.doe");
    expect(emailLocalPart("no-at-sign")).toBe("no-at-sign");
  });
});

describe("decideMerge decision table", () => {
  it("skips when the (adapter, externalId) source record already exists", () => {
    expect(
      decideMerge({
        sameSourceRecord: true,
        emailLeadId: "lead_email",
        nameDomainLeadId: "lead_named",
      }),
    ).toBe("skip");
  });

  it("attaches to the lead matched by normalized email, even if name+domain also matches", () => {
    expect(
      decideMerge({
        sameSourceRecord: false,
        emailLeadId: "lead_email",
        nameDomainLeadId: "lead_named",
      }),
    ).toBe("attach");
  });

  it("attaches to the lead matched by name+domain when there is no email match", () => {
    expect(
      decideMerge({ sameSourceRecord: false, emailLeadId: null, nameDomainLeadId: "lead_named" }),
    ).toBe("attach");
  });

  it("creates a new lead when nothing matches", () => {
    expect(
      decideMerge({ sameSourceRecord: false, emailLeadId: null, nameDomainLeadId: null }),
    ).toBe("create");
  });

  it("source-record skip wins over email attach (re-running the same job)", () => {
    expect(
      decideMerge({ sameSourceRecord: true, emailLeadId: "lead_email", nameDomainLeadId: null }),
    ).toBe("skip");
  });
});
