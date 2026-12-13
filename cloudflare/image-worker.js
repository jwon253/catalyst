// Cloudflare Worker that shows Catalyst's images from the private R2 bucket.
// Setup: paste into a Worker, then add an R2 bucket binding named IMAGES that
// points to the catalyst-pins bucket. Read-only: it can't change or list files.

const IMAGE_PATH = /^(originals|thumbs)\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/;

const worker = {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const key = new URL(request.url).pathname.slice(1);
    if (!IMAGE_PATH.test(key)) return new Response("Not found", { status: 404 });

    const object =
      request.method === "HEAD"
        ? await env.IMAGES.head(key)
        : await env.IMAGES.get(key, { onlyIf: request.headers });
    if (!object) return new Response("Not found", { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("ETag", object.httpEtag);
    // Files never change (a new image gets a new name), so browsers keep them for a year.
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Robots-Tag", "noindex");

    if (request.method === "HEAD") {
      headers.set("Content-Length", String(object.size));
      return new Response(null, { headers });
    }
    // No body means the browser's saved copy is still good.
    return "body" in object && object.body
      ? new Response(object.body, { headers })
      : new Response(null, { status: 304, headers });
  },
};

export default worker;
