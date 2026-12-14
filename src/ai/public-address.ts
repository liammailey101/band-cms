import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Reference sites are opened by Band CMS's own server browser (#209), so an
 * address must never reach Band CMS's own machines or private networks: only
 * http(s) addresses on the public internet are fetched, judged by where the
 * name actually leads.
 */

/** Finds every address a host name leads to. */
export type Lookup = (host: string) => Promise<string[]>;

export const systemLookup: Lookup = async (host) => (await dnsLookup(host, { all: true, verbatim: true })).map((found) => found.address);

/** An address typed by a Designer, if it could be a public web page: http(s), no sign-in details, not a private name or address. */
export function webAddressOf(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = hostOf(url);
  if (!host.includes(".") && isIP(host) === 0) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (isIP(host) !== 0 && !isPublicIp(host)) return null;
  return url;
}

/** Whether every address the URL's host leads to is on the public internet. */
export async function leadsToPublicAddresses(url: URL, lookup: Lookup = systemLookup): Promise<boolean> {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = hostOf(url);
  if (isIP(host) !== 0) return isPublicIp(host);
  try {
    const addresses = await lookup(host);
    return addresses.length > 0 && addresses.every(isPublicIp);
  } catch {
    return false;
  }
}

/** The host without IPv6 brackets or a trailing dot. */
function hostOf(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

/** Whether an IP address is on the public internet (not loopback, private, link-local, shared, multicast or reserved). */
export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPublicIpv4(address);
  if (version !== 6) return false;
  const lower = address.toLowerCase();
  // An IPv4 address written as IPv6 is judged as itself.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPublicIpv4(mapped[1]);
  const words = expandIpv6(lower);
  if (!words) return false;
  if (words.every((w) => w === 0)) return false; // ::
  if (words.slice(0, 7).every((w) => w === 0) && words[7] === 1) return false; // ::1
  if (words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff) return false; // mapped, other spellings
  if (words.slice(0, 6).every((w) => w === 0)) return false; // IPv4-compatible
  if (words[0] === 0x64 && words[1] === 0xff9b) return false; // NAT64
  const first = words[0];
  if ((first & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
  if ((first & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((first & 0xffc0) === 0xfec0) return false; // site-local fec0::/10
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (first === 0x2001 && words[1] === 0x0db8) return false; // documentation
  if (first === 0x2002) return false; // 6to4 can wrap a private IPv4 address
  if (first === 0x2001 && words[1] === 0) return false; // Teredo
  return (first & 0xe000) === 0x2000; // only global unicast 2000::/3
}

function isPublicIpv4(address: string) {
  const [a, b, c] = address.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // shared (carrier-grade NAT)
  if (a === 169 && b === 254) return false; // link-local, incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // protocol assignments, documentation
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // documentation
  if (a === 203 && b === 0 && c === 113) return false; // documentation
  return a < 224; // multicast and reserved above
}

/** The eight 16-bit words of an IPv6 address, or null if it can't be read. */
function expandIpv6(address: string): number[] | null {
  const withoutZone = address.split("%")[0];
  // A trailing dotted IPv4 part is two words.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(withoutZone);
  const text = dotted ? withoutZone.slice(0, dotted.index) + ((+dotted[1] << 8) | +dotted[2]).toString(16) + ":" + ((+dotted[3] << 8) | +dotted[4]).toString(16) : withoutZone;
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":").map((w) => parseInt(w, 16)) : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const words = [...head, ...Array(Math.max(missing, 0)).fill(0), ...tail];
  return words.some((w) => Number.isNaN(w) || w < 0 || w > 0xffff) ? null : words;
}
