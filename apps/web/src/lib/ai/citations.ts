export type Citation = { claim: string; sourceUrl: string };

export function sanitizeCitations(input: Citation[]): Citation[] {
  return input.filter((citation) => {
    try {
      const url = new URL(citation.sourceUrl);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  });
}
