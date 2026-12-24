import { describe, expect, it } from 'vitest';
import scoreBoard from '../examples/score-board.json';
import dpns from '../examples/dpns.json';
import {
  bucketRows,
  codeMethods,
  contractPackage,
  dataContractOf,
  methodChips,
  missingCapabilities,
  namedTypes,
  parseCode,
  policyRows,
  runtimeChips,
  signatureText,
  typeText,
} from './code';
import { documentTypeChips } from './describe';
import { modelFromPastedJson } from './introspect';

const code = parseCode(contractPackage(scoreBoard)!);
const method = (name: string) => codeMethods(code).find((m) => m.name === name)!;

/** The score board's manifest with other methods and policy. */
const variant = (change: Record<string, unknown>) => parseCode({ manifest: { ...scoreBoard.manifest, ...change } });

describe('contractPackage', () => {
  it('should read a package, a manifest alone and what `inspect` prints', () => {
    expect(contractPackage(scoreBoard)?.contract).toBe(scoreBoard.contract);
    expect(contractPackage(scoreBoard.manifest)).toEqual({ manifest: scoreBoard.manifest });
    expect(contractPackage({ summary: scoreBoard.build, manifest: scoreBoard.manifest })?.build).toBe(scoreBoard.build);
  });

  it('should not take the state of the network from a file', () => {
    expect(contractPackage({ ...scoreBoard, runtime: { version: 1, state: { activeVersion: 1 } } })?.runtime).toBeUndefined();
  });

  it('should leave a contract without code alone', () => {
    expect(contractPackage(dpns)).toBeUndefined();
    expect(dataContractOf(dpns)).toBe(dpns);
    expect(modelFromPastedJson(dpns).code).toBeUndefined();
  });
});

describe('parseCode', () => {
  it('should put methods, functions and predicates under their modules', () => {
    const [points, scores] = code.modules;
    expect(points).toMatchObject({ name: 'points', dependencies: [], methods: [], bytes: 37595, operators: 14080 });
    expect(points.functions.map((f) => f.name)).toEqual(['add_points']);
    expect(scores.dependencies).toEqual(['points']);
    expect(scores.methods).toHaveLength(7);
    expect(scores.predicates).toEqual([{ documentType: 'comment', actions: ['create', 'replace'], module: 'scores', export: 'polite', maxUnits: 500000 }]);
  });

  it('should take signatures from interface.json', () => {
    expect(signatureText(method('score.create').signature)).toBe('(class: string, points: i64) → identifier');
    expect(signatureText(method('score.add').signature)).toBe('(id: identifier, delta: i64)');
    expect(signatureText(code.modules[0].functions[0].signature)).toBe('(current: i64, delta: i64, limit: i64) → i64');
    expect(namedTypes(method('score.total').signature!)).toEqual([{ name: 'CountAndSum', members: ['count: u64', 'sum: i128'] }]);
  });

  it('should show methods without signatures when only the manifest is known', () => {
    expect(codeMethods(variant({})).every((m) => m.signature === undefined)).toBe(true);
    expect(signatureText(undefined)).toBe('');
  });

  it('should not take sizes and hashes from another build', () => {
    const build = structuredClone(scoreBoard.build);
    build.modules.points.hash = 'other';
    const mixed = parseCode({ manifest: scoreBoard.manifest, build });
    expect(mixed.manifestHash).toBeUndefined();
    expect(mixed.modules.map((m) => m.bytes)).toEqual([undefined, 103390]);
    expect(code.manifestHash).toBe(scoreBoard.build.manifestHash);
  });

  it('should keep a bucket of any name', () => {
    const credits = JSON.parse('{"__proto__":"17"}') as Record<string, unknown>;
    const c = parseCode({ manifest: scoreBoard.manifest, runtime: { version: 1, credits } });
    expect(bucketRows(c).map((r) => [r.bucket, r.credits?.split(' ')[0]])).toEqual([['__proto__', '17']]);
  });

  it('should not guess between two internal functions of one name', () => {
    const entry = { name: 'f', method: null, arguments: [], returns: 'bool', readOnly: true };
    const module = (name: string) => ({ name, codeHash: name, exports: ['f'], dependencies: [] });
    const twice = parseCode({ manifest: { ...scoreBoard.manifest, modules: [module('a'), module('b')] }, interface: { methods: [entry, entry] } });
    expect(twice.modules.map((m) => m.functions[0].signature)).toEqual([undefined, undefined]);
  });
});

describe('typeText', () => {
  it('should name every type', () => {
    expect(typeText('text')).toBe('string');
    expect(typeText({ list: { optional: 'identifier' } })).toBe('identifier?[]');
    expect(typeText({ bytes: { length: 32 } })).toBe('bytes[32]');
    expect(typeText({ bytes: { length: null } })).toBe('bytes');
    expect(typeText({ choice: { name: 'Color', variants: ['red'] } })).toBe('Color');
  });
});

describe('describing the code', () => {
  const deposits = { credits: true, tokens: { listed: ['a', 'b'] }, bucket: 'prizes' };
  const callers = { identities: false, contracts: false, jobs: true };

  it('should say who may call a method and what a call may hand it', () => {
    const c = variant({ methods: [{ name: 'close', module: 'scores', export: 'close', callers, deposits, whileFrozen: true }] });
    expect(methodChips(codeMethods(c)[0]).map((x) => x.text)).toEqual(['scheduled calls only', 'takes credits and 2 listed tokens', 'while frozen']);
    expect(methodChips(method('score.total')).map((x) => x.text)).toEqual(['reads only']);
    expect(bucketRows(c)).toEqual([{ bucket: 'prizes', from: ['close'], credits: undefined }]);
  });

  it('should read the policy', () => {
    const policy = { update: 'never', noticeMs: 86400000, receipts: { keepFor: 2592000000 }, deposits };
    expect(policyRows(variant({ policy })).map((r) => r.value)).toEqual([
      'nobody: this version is final',
      '1d before a change',
      'kept for 30d',
      'credits and 2 listed tokens, into prizes',
    ]);
  });

  it('should list what the network refuses the code', () => {
    expect(missingCapabilities(code)).toEqual(['credits', 'tokens', 'issueTokens', 'jobs', 'readPermissions', 'randomness', 'freeze']);
  });

  it('should tell the document types what the code does with them', () => {
    const chips = (type: string) => documentTypeChips(modelFromPastedJson(scoreBoard).entities.find((e) => e.name === type)!).map((c) => c.text);
    expect(chips('score')).toContain('code creates');
    expect(chips('comment')).toContain('code judges create, replace');
  });

  it('should say what a node knows about the version', () => {
    const state = { activeVersion: 2, lastVersion: 3, pending: { version: 3, activatesAtMs: null }, frozenByNetwork: true };
    const c = parseCode({ manifest: scoreBoard.manifest, runtime: { version: 2, state, info: { deprecated: true }, credits: { main: '9007199254740993' }, jobs: {} } });
    expect(runtimeChips(c.runtime!).map((x) => x.text)).toEqual(['v2 active', 'v3 waits for votes', 'frozen by the network', 'deprecated']);
    // Over 2^53: a number would round it.
    expect(bucketRows(c)[0].credits).toMatch(/^9,007,199,254,740,993 credits/);
  });

  it('should tell a version that waits for votes from one that is scheduled', () => {
    const state = { pending: { version: 1, activatesAtMs: 1800000000000 } };
    const c = parseCode({ manifest: scoreBoard.manifest, runtime: { version: 1, state } });
    const [chip] = runtimeChips(c.runtime!);
    expect(chip.text).toBe('v1 scheduled');
    expect(chip.detail).toContain('2027-01-15 08:00:00 UTC');
  });

  it('should show the notice an earlier version promised', () => {
    const c = parseCode({ manifest: scoreBoard.manifest, runtime: { version: 2, state: { activeVersion: 2, noticeMs: 86400000 } } });
    expect(policyRows(c)[1].value).toBe('1d before a change, as an earlier version promised');
  });

  it('should survive parts that are no types and no times', () => {
    const methods = [{ name: 'count', method: {}, returns: { list: null }, arguments: [{ name: 'a', ty: { object: { name: 'A', fields: [{ name: 'b' }] } } }] }];
    const c = parseCode({
      manifest: { ...scoreBoard.manifest, methods: [{ name: 'count', module: 'scores', export: 'count' }] },
      interface: { methods },
      runtime: { version: 1, state: { activeVersion: 1 }, info: { unsupportedFromMs: 1e300 } },
    });
    const s = codeMethods(c)[0].signature!;
    expect(signatureText(s)).toBe('(a: A) → ?[]');
    expect(namedTypes(s)).toEqual([{ name: 'A', members: ['b: ?'] }]);
    expect(() => runtimeChips(c.runtime!)).not.toThrow();
  });
});
