import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// Private, loopback, link-local and other non-public ranges. Blocking these
// stops the server being used to probe your own network or cloud metadata
// endpoints (SSRF).
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
// Note: don't add "::ffff:0:0/96" here. Node's BlockList matches IPv4
// addresses against it, which would block every IPv4 host. IPv4-mapped IPv6
// addresses are unwrapped and checked against the IPv4 rules instead.
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, prefix, "ipv6");

export function isBlockedAddress(address: string) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], "ipv4");
  return blocked.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

async function assertPublicHost(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  for (const { address } of addrs) {
    if (isBlockedAddress(address)) {
      throw new Error("URL points to a private network address");
    }
  }
}

const MAX_REDIRECTS = 4;
const USER_AGENT = "Mozilla/5.0 (compatible; CatalystBot/0.1)";

/** fetch() for user-supplied URLs: SSRF checks on every redirect hop, plus a timeout. */
export async function safeFetch(
  input: string,
  { accept, timeoutMs = 10_000 }: { accept: string; timeoutMs?: number },
): Promise<{ url: string; res: Response }> {
  let url = new URL(input);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublicHost(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": USER_AGENT, Accept: accept },
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
    return { url: url.href, res };
  }
  throw new Error("Too many redirects");
}

/**
 * Reads a response body up to maxBytes.
 * With truncate=false (for images) a larger body throws instead of being cut off.
 */
export async function readBody(res: Response, maxBytes: number, truncate = false): Promise<Buffer> {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      if (!truncate) throw new Error(`File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Fetches a public web page as text (capped at 3 MB). */
export async function safeFetchText(input: string): Promise<{ url: string; text: string }> {
  const { url, res } = await safeFetch(input, { accept: "text/html,application/xhtml+xml" });
  const body = await readBody(res, 3 * 1024 * 1024, true);
  return { url, text: body.toString("utf8") };
}
