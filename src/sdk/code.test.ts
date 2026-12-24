import { describe, expect, it } from 'vitest';
import scoreBoard from '../examples/score-board.json';
import { parseCode } from '../model/code';
import { modelFromPastedJson } from '../model/introspect';
import { fetchCode, withDeployedCode } from './code';
import { contractJsonForSdk } from './local';

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Answers as the SDK gives them: bytes and bigints. */
function sdk(state: unknown, version = 17) {
  const manifest = {
    ...scoreBoard.manifest,
    modules: scoreBoard.manifest.modules.map((m) => ({ ...m, codeHash: bytes(m.codeHash) })),
    predicates: scoreBoard.manifest.predicates.map((p) => ({ ...p, maxUnits: BigInt(p.maxUnits) })),
  };
  const asked: Array<Record<string, unknown>> = [];
  const answers: Record<string, unknown> = {
    state,
    versions: { 2: { manifest, deployedAtMs: 1n, deprecated: false } },
    buckets: ['main', 'prizes'],
    credits: { main: 7n, prizes: 2n ** 60n },
    jobs: { job1: { method: 'score.add', dueAtMs: 5n, payerBucket: 'main' } },
  };
  return {
    asked,
    version: () => version,
    smartContracts: {
      query: async (q: Record<string, unknown>) => {
        asked.push(q);
        return answers[q.$type as string];
      },
    },
  };
}

describe('fetchCode', () => {
  it('should read the active version and what the contract holds', async () => {
    const node = sdk({ activeVersion: 2, lastVersion: 2, pending: undefined });
    const fetched = await fetchCode(node, 'id');
    expect(node.asked).toContainEqual({ contractId: 'id', $type: 'versions', limit: 1, startAfter: 1 });
    expect(node.asked).toContainEqual({ contractId: 'id', $type: 'credits', buckets: ['main', 'prizes'] });
    const code = parseCode(fetched as Parameters<typeof parseCode>[0]);
    expect(code.modules[1].hash).toBe(scoreBoard.manifest.modules[1].codeHash);
    expect(code.modules[1].predicates[0].maxUnits).toBe(500000);
    expect(code.runtime).toMatchObject({ version: 2, activeVersion: 2, credits: { main: 7n, prizes: 2n ** 60n }, more: [], jobs: [{ id: 'job1', dueAtMs: 5 }] });
    expect(() => JSON.stringify(fetched)).not.toThrow();
  });

  it('should say when there is more than one page', async () => {
    const node = sdk({ activeVersion: 2 });
    const query = node.smartContracts.query;
    const buckets = Array.from({ length: 100 }, (_, i) => `b${i}`);
    node.smartContracts.query = async (q) => (q.$type === 'buckets' ? buckets : query(q));
    expect((await fetchCode(node, 'id'))?.runtime.more).toEqual(['buckets']);
  });

  it('should show the version that waits when none runs yet', async () => {
    const fetched = await fetchCode(sdk({ activeVersion: undefined, pending: { version: 2 } }), 'id');
    expect(fetched?.runtime.version).toBe(2);
  });

  it('should find no code without asking on an older network or with an older SDK', async () => {
    const old = sdk({ activeVersion: 2 }, 16);
    expect(await fetchCode(old, 'id')).toBeUndefined();
    expect(old.asked).toEqual([]);
    expect(await fetchCode({ version: () => 17 }, 'id')).toBeUndefined();
    expect(await fetchCode(sdk(undefined), 'id')).toBeUndefined();
  });
});

describe('withDeployedCode', () => {
  it('should put the code and its state beside the contract', async () => {
    const model = modelFromPastedJson(await withDeployedCode(sdk({ activeVersion: 2 }), 'id', scoreBoard.contract));
    expect(model.entities).toHaveLength(3);
    expect(model.code?.runtime?.version).toBe(2);
  });

  it('should still show the contract when a query about its code fails', async () => {
    const node = sdk({ activeVersion: 2 });
    node.smartContracts.query = async () => {
      throw new Error('no answer');
    };
    const model = modelFromPastedJson(await withDeployedCode(node, 'id', scoreBoard.contract));
    expect(model.entities).toHaveLength(3);
    expect(model.code).toBeUndefined();
    expect(model.notice).toContain('no answer');
  });
});

describe('contractJsonForSdk', () => {
  const documentSchemas = { a: { properties: { b: { type: 'string', enum: ['$contractId'] } } } };

  it('should name a contract that has no id yet, and leave a registered one and a bare map of types as they are', () => {
    const tokens = { 0: { admin: '$contractId' } };
    const built = contractJsonForSdk({ contract: { documentSchemas: {}, tokens }, manifest: scoreBoard.manifest });
    expect(built.tokens).toEqual({ 0: { admin: built.id } });
    expect(contractJsonForSdk({ id: 'x', documentSchemas }).documentSchemas).toEqual(documentSchemas);
    expect(contractJsonForSdk(documentSchemas).documentSchemas).toEqual(documentSchemas);
  });
});
