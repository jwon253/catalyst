import { extract } from "@/lib/extract";
import { isOwner } from "@/lib/auth";

/**
 * POST /api/extract  { "url": "https://x.com/<handle>/status/<id>" }
 * Returns artist, images and tags for the preview form. Owner only.
 */
export async function POST(request: Request) {
  if (!(await isOwner())) {
    return Response.json({ error: "Not authorised" }, { status: 401 });
  }

  let url: string;
  try {
    const body = await request.json();
    url = new URL(String(body?.url)).href;
  } catch {
    return Response.json({ error: "Send JSON like { \"url\": \"https://...\" }" }, { status: 400 });
  }

  try {
    return Response.json(await extract(url));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed";
    return Response.json({ error: message }, { status: 422 });
  }
}
