import { getPipelineBoard } from "@/lib/pipeline";

export async function GET() {
  return Response.json(await getPipelineBoard());
}
