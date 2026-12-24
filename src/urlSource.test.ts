import { describe, expect, it } from 'vitest';
import { dataContractOf } from './model/code';
import { modelFromPastedJson } from './model/introspect';
import { contractFromFiles, fetchContractJson, fetchContractOrPackage, fileLabel, looksLikeUrl, toFetchableUrl, urlFromSource, urlSourceId } from './urlSource';

const RAW = 'https://raw.githubusercontent.com/PastaPastaPasta/yappr/429da9df940ff3196858982d4b7af81331180f3f/contracts/yappr-social-contract-v9.json';

describe('toFetchableUrl', () => {
  it('turns a GitHub page link into its raw file', () => {
    expect(
      toFetchableUrl('https://github.com/PastaPastaPasta/yappr/blob/429da9df940ff3196858982d4b7af81331180f3f/contracts/yappr-social-contract-v9.json'),
    ).toBe(RAW);
    // refs with a slash (branch names like beta5/contracts) keep their full path
    expect(toFetchableUrl('https://github.com/o/r/raw/beta5/contracts/c.json')).toBe('https://raw.githubusercontent.com/o/r/beta5/contracts/c.json');
  });

  it('keeps any other http(s) link and refuses other schemes', () => {
    expect(toFetchableUrl(RAW)).toBe(RAW);
    expect(() => toFetchableUrl('javascript:alert(1)')).toThrow(/http/);
    expect(() => toFetchableUrl('not a url')).toThrow(/not a valid URL/);
  });
});

describe('sources', () => {
  it('round-trips a link through a source id', () => {
    expect(urlFromSource(urlSourceId(RAW))).toBe(RAW);
    expect(urlFromSource('GWRSAVFMjXx8HpQFaNJMqBV7MBgMK4br5UESsB4S31Ec')).toBeUndefined();
  });

  it('tells a link from a contract id and names the file', () => {
    expect(looksLikeUrl(' https://x.test/c.json')).toBe(true);
    expect(looksLikeUrl('GWRSAVFMjXx8HpQFaNJMqBV7MBgMK4br5UESsB4S31Ec')).toBe(false);
    expect(fileLabel(RAW)).toBe('yappr-social-contract-v9');
  });
});

describe('fetchContractJson', () => {
  const respond = (body: string, status = 200) =>
    (async () => new Response(body, { status })) as unknown as typeof fetch;

  it('fetches the raw form of a GitHub link and parses it', async () => {
    let asked = '';
    const fetchImpl = (async (url: string) => {
      asked = url;
      return new Response('{"documentSchemas":{}}');
    }) as unknown as typeof fetch;
    await expect(fetchContractJson('https://github.com/o/r/blob/main/c.json', fetchImpl)).resolves.toEqual({ documentSchemas: {} });
    expect(asked).toBe('https://raw.githubusercontent.com/o/r/main/c.json');
  });

  it('explains HTTP errors, network or CORS failures and non-JSON bodies', async () => {
    await expect(fetchContractJson(RAW, respond('nope', 404))).rejects.toThrow(/HTTP 404/);
    const failing = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchContractJson(RAW, failing)).rejects.toThrow(/CORS/);
    await expect(fetchContractJson(RAW, respond('<html>'))).rejects.toThrow(/not JSON/);
  });
});

describe('packages of contracts with code', () => {
  const manifest = { modules: [], methods: [], predicates: [], capabilities: [] };
  const files: Record<string, unknown> = { 'contract.json': { documentSchemas: {} }, 'manifest.json': manifest, 'interface.json': { methods: [] } };
  const host = (has: Record<string, unknown>, missing = () => new Response('', { status: 404 })) =>
    (async (url: string) => {
      const file = has[new URL(url).pathname.split('/').pop()!];
      return file ? new Response(JSON.stringify(file)) : missing();
    }) as unknown as typeof fetch;

  it('should read the files beside a linked contract.json or manifest.json', async () => {
    const pkg = { contract: files['contract.json'], manifest, interface: files['interface.json'], build: undefined };
    await expect(fetchContractOrPackage('https://x.test/poll/contract.json', host(files))).resolves.toEqual(pkg);
    await expect(fetchContractOrPackage('https://x.test/poll/manifest.json', host(files))).resolves.toEqual(pkg);
    expect(fileLabel('https://x.test/poll/contract.json')).toBe('poll');
  });

  it('should read a contract.json without a manifest as an ordinary contract', async () => {
    const alone = { 'contract.json': files['contract.json'] };
    await expect(fetchContractOrPackage('https://x.test/contract.json', host(alone))).resolves.toEqual({ documentSchemas: {} });
    const page = () => new Response('<html>');
    await expect(fetchContractOrPackage('https://x.test/contract.json', host(alone, page))).resolves.toEqual({ documentSchemas: {} });
  });

  it('should keep a linked contract and say what could not be read beside it', async () => {
    const alone = { 'contract.json': files['contract.json'] };
    const broken = () => new Response('', { status: 503 });
    const refused = () => {
      throw new TypeError('Failed to fetch');
    };
    for (const missing of [broken, refused]) {
      const read = await fetchContractOrPackage('https://x.test/contract.json', host(alone, missing));
      expect(dataContractOf(read)).toEqual({ documentSchemas: {} });
      expect(modelFromPastedJson(read).notice).toContain('manifest.json');
    }
    const partial = await fetchContractOrPackage('https://x.test/manifest.json', host({ 'manifest.json': manifest }, broken));
    expect(modelFromPastedJson(partial)).toMatchObject({ code: { modules: [] }, notice: expect.stringContaining('contract.json (HTTP 503)') });
  });

  it('should read a linked manifest.json that holds the whole package', async () => {
    const whole = { contract: files['contract.json'], manifest };
    await expect(fetchContractOrPackage('https://x.test/manifest.json', host({ 'manifest.json': whole }))).resolves.toEqual(whole);
    const linked = await fetchContractOrPackage('https://x.test/contract.json', host({ 'contract.json': files['contract.json'], 'manifest.json': whole }));
    expect(linked).toMatchObject({ contract: files['contract.json'], manifest });
    expect(modelFromPastedJson(linked).code).toBeDefined();
  });

  it('should put picked files together', () => {
    const picked = Object.entries(files).map(([name, value]) => ({ name, text: JSON.stringify(value) }));
    expect(contractFromFiles([...picked, { name: 'a.wasm', text: 'x' }])).toMatchObject({ manifest });
    expect(contractFromFiles([picked[0]])).toEqual({ documentSchemas: {} });
    expect(() => contractFromFiles([picked[0], picked[2]])).toThrow(/manifest\.json/);
    expect(() => contractFromFiles([{ name: 'c.json', text: '{' }])).toThrow(/c\.json is not JSON/);
  });
});
