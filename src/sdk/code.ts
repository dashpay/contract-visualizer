// What a node says about a contract's code, as plain JSON (model/code.ts
// reads it). Needs an SDK with `smartContracts`, which comes with protocol
// version 17; with an older one, or on an older network, a contract simply
// shows without code.

import { RUNTIME } from '../model/code';

const FIRST_PROTOCOL_VERSION = 17;
/** How many buckets and scheduled calls are read: a node's largest page. The model says when there may be more. */
const PAGE = 100;

interface SmartContracts {
  query: (query: Record<string, unknown>) => Promise<unknown>;
}

type Json = Record<string, unknown>;

/** The SDK's answer as JSON: bytes in base64, a bigint as a number, or as digits when it is too large for one. */
function toJson(value: unknown): unknown {
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  if (value instanceof Uint8Array) return btoa(Array.from(value, (b) => String.fromCharCode(b)).join(''));
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), toJson(v)]));
  if (Array.isArray(value)) return value.map(toJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  return value;
}

/**
 * The manifest of the version calls run (or of the one that waits, when none runs yet) and what the contract holds.
 * Call it after another query: an SDK only learns the network's protocol version from its first answer.
 */
export async function fetchCode(sdk: object, contractId: string): Promise<{ manifest: unknown; runtime: Json } | undefined> {
  const { smartContracts, version } = sdk as { smartContracts?: SmartContracts; version: () => number };
  if (!smartContracts || version.call(sdk) < FIRST_PROTOCOL_VERSION) return undefined;
  const ask = async (query: Json) => toJson(await smartContracts.query({ contractId, ...query }));

  const state = (await ask({ $type: 'state' })) as Json | undefined;
  if (!state) return undefined;
  const pending = state.pending as Json | null | undefined;
  const shown = (state.activeVersion ?? pending?.version) as number | null | undefined;
  if (shown == null) return undefined;

  const [versions, buckets, jobs] = await Promise.all([
    ask({ $type: 'versions', limit: 1, ...(shown > 0 ? { startAfter: shown - 1 } : {}) }) as Promise<Json>,
    ask({ $type: 'buckets', limit: PAGE }) as Promise<string[]>,
    ask({ $type: 'jobs', limit: PAGE }) as Promise<Json>,
  ]);
  const info = versions[shown] as Json | undefined;
  if (!info) throw new Error(`The network did not return version ${shown} of the contract's code.`);
  const credits = buckets.length ? await ask({ $type: 'credits', buckets }) : {};
  const more = [buckets.length === PAGE && 'buckets', Object.keys(jobs).length === PAGE && 'jobs'].filter(Boolean);
  const { manifest, ...rest } = info;
  return { manifest, runtime: { version: shown, state, info: rest, credits, jobs, more } };
}

/**
 * A registered contract's JSON with its code, when it has any. The contract is
 * already read by then, so a query about the code that fails only leaves a notice.
 */
export async function withDeployedCode(sdk: object, contractId: string, contract: Json): Promise<Json> {
  try {
    const code = await fetchCode(sdk, contractId);
    return code ? { contract, manifest: code.manifest, [RUNTIME]: code.runtime } : contract;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { contract, notice: `Could not read whether the contract has code, so none is shown: ${reason}` };
  }
}
