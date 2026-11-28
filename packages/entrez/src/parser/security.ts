/** Which addresses the parser will take a DTD or schema from: the port's `verify_security`, and the URL handling under it. */
import { AttributeError, ValueError, pyRepr } from "@biolibs/core";

/** The two parts of a URL the parser looks at, as Python's `urlparse` reports them. */
export interface UrlParts {
  /** The scheme, lower-cased; empty when the URL has none. */
  scheme: string;
  /** The host name, lower-cased; null when the URL has none. */
  hostname: string | null;
}

/**
 * The scheme and host name of a URL, as `urllib.parse.urlparse` finds them.
 *
 * @param url - The URL.
 * @returns Its scheme and host name.
 * @example
 * ```ts
 * urlParts("https://www.ncbi.nlm.nih.gov/dtd/esearch.dtd");   // { scheme: "https", hostname: "www.ncbi.nlm.nih.gov" }
 * urlParts("esearch.dtd");                                    // { scheme: "", hostname: null }
 * ```
 */
export function urlParts(url: string): UrlParts {
  // Python strips leading control characters and spaces, and drops tabs and line ends wherever they are.
  let rest = url.replace(/^[\u0000- ]+/, "").replace(/[\t\r\n]/g, "");
  let scheme = "";
  const colon = rest.indexOf(":");
  if (colon > 0 && /^[A-Za-z][A-Za-z0-9+.-]*$/.test(rest.slice(0, colon))) {
    scheme = rest.slice(0, colon).toLowerCase();
    rest = rest.slice(colon + 1);
  }
  if (!rest.startsWith("//")) return { scheme, hostname: null };
  const netloc = rest.slice(2).split(/[/?#]/, 1)[0]!;
  // Python refuses a host with one square bracket and not the other before anyone asks what the host is.
  if (netloc.includes("[") !== netloc.includes("]")) throw new ValueError("Invalid IPv6 URL");
  const hostinfo = netloc.slice(netloc.lastIndexOf("@") + 1);
  const bracket = /^\[([^\]]*)\]/.exec(hostinfo);
  const hostname = bracket !== null ? bracket[1]! : hostinfo.split(":", 1)[0]!;
  return { scheme, hostname: hostname === "" ? null : hostname.toLowerCase() };
}

/**
 * Refuse a URL that is not a secure one at NCBI: the port's `verify_security`.
 *
 * @param url - The URL of a DTD or schema.
 * @param verifyHostname - Whether the host must be under `nlm.nih.gov`. A DTD named by another DTD that was
 *   itself trusted is not held to that.
 * @throws ValueError if the URL is not `https`, or its host is not NCBI's when that is being checked.
 * @throws AttributeError if the host is being checked and the URL has none, as Python does.
 * @example
 * ```ts
 * verifySecurity("https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/esearch.dtd");   // passes
 * ```
 */
export function verifySecurity(url: string, verifyHostname = true): void {
  const { scheme, hostname } = urlParts(url);
  if (scheme !== "https") throw new ValueError(`Expected secure URL to NCBI, found ${pyRepr(url)}`);
  if (!verifyHostname) return;
  if (hostname === null) throw new AttributeError("'NoneType' object has no attribute 'endswith'");
  if (!hostname.endsWith(".nlm.nih.gov")) throw new ValueError(`Expected secure URL to NCBI, found ${pyRepr(url)}`);
}

/**
 * Python's `os.path.dirname` for a URL: everything before the last slash, without trailing slashes.
 *
 * @param path - The URL.
 * @returns Its directory.
 */
export function dirname(path: string): string {
  const head = path.slice(0, path.lastIndexOf("/") + 1);
  return head !== "" && !/^\/+$/.test(head) ? head.replace(/\/+$/, "") : head;
}

/**
 * Python's `os.path.basename` for a URL: everything after the last slash.
 *
 * @param path - The URL.
 * @returns Its file name.
 */
export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
