import { describe, expect, it } from "vitest";

import {
  buildTokenMap,
  extractTemplateTokens,
  renderTemplate,
  validateTemplateTokens,
} from "./template";

const LEAD = { name: "Jane Marie Doe", title: "VP Engineering", email: "jane@acme.example" };
const COMPANY = {
  name: "Acme Corp",
  domain: "acme.example",
  industry: "Software",
  location: "Berlin, DE",
  website: "https://acme.example",
};
const SETTINGS = {
  footer: { name: "Sam Sender", address: "1 Main St", unsubscribeBaseUrl: "https://u.example" },
};

describe("buildTokenMap", () => {
  it("splits names and flattens company + footer fields", () => {
    const tokens = buildTokenMap(LEAD, COMPANY, SETTINGS);
    expect(tokens.first_name).toBe("Jane");
    expect(tokens.last_name).toBe("Doe");
    expect(tokens.full_name).toBe("Jane Marie Doe");
    expect(tokens.company).toBe("Acme Corp");
    expect(tokens.title).toBe("VP Engineering");
    expect(tokens.domain).toBe("acme.example");
    expect(tokens.sender_name).toBe("Sam Sender");
    expect(tokens.sender_address).toBe("1 Main St");
  });

  it("falls back to empty strings when optional data is missing", () => {
    const tokens = buildTokenMap(
      { name: "Cher", title: null, email: null },
      null,
      { footer: { name: "", address: "", unsubscribeBaseUrl: "" } },
    );
    expect(tokens.first_name).toBe("Cher");
    expect(tokens.last_name).toBe("");
    expect(tokens.company).toBe("");
    expect(tokens.email).toBe("");
  });
});

describe("template token validation", () => {
  it("extracts unique tokens including spaced variants", () => {
    expect(
      extractTemplateTokens("Hi {{first_name}}, it's {{ first_name }} at {{company}}"),
    ).toEqual(["first_name", "company"]);
  });

  it("reports unknown tokens but accepts known and reserved send-time tokens", () => {
    const tokens = buildTokenMap(LEAD, COMPANY, SETTINGS);
    const missing = validateTemplateTokens(
      ["Hello {{first_name}} {{unknown_token}} {{unsubscribe_url}}"],
      tokens,
    );
    expect(missing).toEqual(["unknown_token"]);
  });

  it("returns no missing tokens for a fully resolvable template", () => {
    const tokens = buildTokenMap(LEAD, COMPANY, SETTINGS);
    expect(
      validateTemplateTokens(["{{company}} {{sender_address}}"], tokens),
    ).toEqual([]);
  });
});

describe("renderTemplate", () => {
  it("replaces known tokens and leaves unknown + reserved tokens literal", () => {
    const tokens = buildTokenMap(LEAD, COMPANY, SETTINGS);
    const rendered = renderTemplate(
      "Hi {{first_name}} at {{company}} — {{not_a_token}} {{unsubscribe_url}}",
      tokens,
    );
    expect(rendered).toBe("Hi Jane at Acme Corp — {{not_a_token}} {{unsubscribe_url}}");
  });
});
