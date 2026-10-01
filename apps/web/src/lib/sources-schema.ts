import { z } from "zod";

export const SOURCE_ADAPTERS = ["greenhouse", "lever", "ashby", "bing", "company_crawl"] as const;

export type SourceAdapter = (typeof SOURCE_ADAPTERS)[number];

export function isSourceAdapter(value: string): value is SourceAdapter {
  return (SOURCE_ADAPTERS as readonly string[]).includes(value);
}

const pageLimit = z.coerce.number().int().min(1).max(50);

export const sourceParamsSchema: Record<SourceAdapter, z.ZodType> = {
  greenhouse: z.object({ board_token: z.string().min(1) }),
  lever: z.object({ company: z.string().min(1) }),
  ashby: z.object({ board_name: z.string().min(1) }),
  bing: z.object({
    query: z.string().min(1),
    max_results: z.coerce.number().int().min(1).max(50).optional(),
  }),
  company_crawl: z.object({
    url: z.url(),
    max_pages: pageLimit.optional(),
  }),
};

export function parseSourceParams(
  adapter: SourceAdapter,
  params: unknown,
): Record<string, unknown> {
  return sourceParamsSchema[adapter].parse(params) as Record<string, unknown>;
}
