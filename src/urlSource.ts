// Load a contract from a JSON file on the web: ?url=<link>, or a link typed
// into the contract id box. Parsed locally like pasted JSON; the SDK is not
// involved, so an unregistered contract (a file in a pull request, say) works.

import { contractPackage } from './model/code';

const PREFIX = 'url:';
/** Refuse anything larger: a contract is well under this. */
const MAX_BYTES = 5 * 1024 * 1024;
/** The files of a `cargo dash-contract build` package that a link may name. */
const PACKAGE_FILE = /^(?:contract|manifest)\.json$/;

export function urlSourceId(url: string): string {
  return `${PREFIX}${url}`;
}

/** The link a source selects ('url:<link>'), if any. */
export function urlFromSource(source: string): string | undefined {
  return source.startsWith(PREFIX) ? source.slice(PREFIX.length) : undefined;
}

export function looksLikeUrl(input: string): boolean {
  return /^https?:\/\//i.test(input.trim());
}

/**
 * The address to fetch for a link. GitHub page links (…/blob/<ref>/<path> and
 * …/raw/<ref>/<path>) become raw.githubusercontent.com links, since github.com
 * pages are HTML and do not allow cross-origin reads.
 */
export function toFetchableUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`"${input}" is not a valid URL.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Only http(s) links can be loaded, not ${url.protocol}`);
  }
  if (url.hostname === 'github.com') {
    const m = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return url.toString();
}

/** A short name for the file a link points at ('yappr-social-contract-v9'). */
export function fileLabel(input: string): string | undefined {
  try {
    const parts = new URL(input.trim()).pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (!last) return undefined;
    // The files of a package have the same names in every package: its directory tells them apart.
    const name = PACKAGE_FILE.test(last) && parts.length > 1 ? parts[parts.length - 2] : last;
    return decodeURIComponent(name).replace(/\.json$/i, '');
  } catch {
    return undefined;
  }
}

/** Fetch and parse a contract JSON file. */
export async function fetchContractJson(input: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  const url = toFetchableUrl(input);
  let res: Response;
  try {
    res = await fetchImpl(url, { credentials: 'omit' });
  } catch {
    throw new Error(
      `Could not fetch ${url}. The server may not allow cross-origin reads (CORS); raw.githubusercontent.com and gist.githubusercontent.com links work.`,
    );
  }
  if (!res.ok) throw new Error(`Could not fetch ${url}: HTTP ${res.status}.`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error(`${url} is larger than 5 MB; that is not a contract.`);
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    throw new Error(`${url} is not JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A file beside a linked one: undefined when there is none (a host may answer a missing file with a page). */
async function fetchSibling(url: URL, name: string, fetchImpl: typeof fetch): Promise<unknown> {
  const sibling = new URL(url);
  sibling.pathname = sibling.pathname.replace(/[^/]*$/, name);
  const res = await fetchImpl(sibling.toString(), { credentials: 'omit' });
  if (res.status >= 400 && res.status < 500 && res.status !== 429) return undefined;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error('larger than 5 MB');
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Fetch a contract JSON file, or the whole package when the link names
 * contract.json or manifest.json of one that `cargo dash-contract build` wrote.
 * A file beside it that cannot be read is no reason to refuse the linked one:
 * a notice says what is missing.
 */
export async function fetchContractOrPackage(input: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  const file = await fetchContractJson(input, fetchImpl);
  const url = new URL(toFetchableUrl(input));
  const name = url.pathname.split('/').pop() ?? '';
  const linked = contractPackage(file);
  if (!PACKAGE_FILE.test(name) || (linked && linked.manifest !== file)) return file;

  const unread: string[] = [];
  const beside = (sibling: string) =>
    fetchSibling(url, sibling, fetchImpl).catch((err: unknown) => {
      unread.push(`${sibling} (${err instanceof Error ? err.message : String(err)})`);
      return undefined;
    });
  const manifest = linked ? file : await beside('manifest.json');
  const found = contractPackage(manifest);
  const [contract, iface, build] = found
    ? await Promise.all([linked ? beside('contract.json') : file, beside('interface.json'), beside('build.json')])
    : [file];
  const notice = unread.length ? `Could not read ${unread.join(', ')} beside the linked file, so what it holds is not shown.` : undefined;
  if (!found) return notice ? { contract: file, notice } : file;
  return { contract, manifest: found.manifest, interface: iface ?? found.interface, build: build ?? found.build, notice };
}

/** The input a set of picked files makes: one JSON file as it is, or the files of a package together. */
export function contractFromFiles(files: Array<{ name: string; text: string }>): unknown {
  const parsed = files
    .filter((f) => f.name.toLowerCase().endsWith('.json'))
    .map((f) => {
      try {
        return { name: f.name, value: JSON.parse(f.text) as unknown };
      } catch (err) {
        throw new Error(`${f.name} is not JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  if (parsed.length === 0) throw new Error('Pick a contract JSON file, or the JSON files of a built package.');
  if (parsed.length === 1) return parsed[0].value;
  const part = (name: string) => parsed.find((f) => f.name === `${name}.json`)?.value;
  const pkg = { contract: part('contract'), manifest: part('manifest'), interface: part('interface'), build: part('build') };
  if (!contractPackage(pkg)) throw new Error('Several files are read as one package, which needs its manifest.json.');
  return pkg;
}
