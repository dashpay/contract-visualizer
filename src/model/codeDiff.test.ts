import { describe, expect, it } from 'vitest';
import scoreBoard from '../examples/score-board.json';
import { diffContracts } from './diff';

const head = structuredClone(scoreBoard) as typeof scoreBoard;
const { manifest } = head;
manifest.modules[0].codeHash = 'other';
manifest.methods = manifest.methods.filter((m) => m.name !== 'score.high');
manifest.methods.find((m) => m.name === 'score.create')!.callers.contracts = false;
manifest.predicates = manifest.predicates.filter((p) => p.action === 'create');
manifest.capabilities = [...manifest.capabilities, 'credits'];

describe('diffCode', () => {
  const diff = diffContracts(scoreBoard, head);

  it('should find what changed in the code', () => {
    expect(diff.status.code).toEqual({
      code: 'changed',
      'module:points': 'changed',
      'method:score.create': 'changed',
      'method:score.high': 'removed',
      'predicate:comment.replace': 'removed',
    });
    expect(diff.changes.every((c) => c.scope === 'code')).toBe(true);
  });

  it('should warn about methods others may call', () => {
    const notes = diff.changes.filter((c) => c.note).map((c) => c.target);
    expect(notes).toEqual(['method:score.create', 'method:score.high']);
  });

  it('should keep a removed method in the union the canvas draws', () => {
    const names = diff.merged.code!.modules[1].methods.map((m) => m.name);
    expect(names).toContain('score.high');
    expect(diff.head.code!.modules[1].methods.map((m) => m.name)).not.toContain('score.high');
  });

  it('should find nothing between a package and itself', () => {
    expect(diffContracts(scoreBoard, scoreBoard).changes).toEqual([]);
  });

  it('should call all code added when the base has none', () => {
    const added = diffContracts(scoreBoard.contract, scoreBoard);
    expect(new Set(Object.values(added.status.code))).toEqual(new Set(['added']));
    expect(added.merged.code).toBeDefined();
  });

  it('should compare a deployed version, which has no signatures, with a package', () => {
    const deployed = { contract: scoreBoard.contract, manifest: scoreBoard.manifest };
    const diff = diffContracts(deployed, scoreBoard);
    expect(diff.changes).toEqual([]);
    expect(diff.uncompared).toEqual(['The arguments and results of 7 methods are not compared, as not both sides know them.']);
    expect(diffContracts(scoreBoard, scoreBoard).uncompared).toEqual([]);
  });

  it('should not call code removed or added that a side does not know', () => {
    const lost = diffContracts(scoreBoard, scoreBoard.contract);
    expect(lost.changes).toEqual([]);
    expect(lost.uncompared[0]).toContain('The head does not include the code');
    expect(lost.merged.code).toBeDefined();
    const unread = diffContracts({ contract: scoreBoard.contract, notice: 'no manifest' }, scoreBoard);
    expect(unread.changes).toEqual([]);
    expect(unread.uncompared[0]).toContain('The code of the base could not be read');
  });

  it('should say when the base is final', () => {
    const final = structuredClone(scoreBoard);
    final.manifest.policy.update = 'never';
    expect(diffContracts(final, scoreBoard).summary.refused).toBe(1);

    const rebuilt = structuredClone(final);
    rebuilt.manifest.modules[0].codeHash = 'other';
    const diff = diffContracts(final, rebuilt);
    expect(diff.summary.refused).toBe(1);
    expect(diff.changes.find((c) => c.target === 'code')!.refusals[0].code).toBe(41606);
    expect(diffContracts(final, final).changes).toEqual([]);
  });

  /** The status of the code after one edit of the score board. */
  const after = (edit: (copy: typeof scoreBoard) => void) => {
    const copy = structuredClone(scoreBoard);
    edit(copy);
    return diffContracts(scoreBoard, copy);
  };

  it('should compare each action a predicate judges on its own', () => {
    const edited = after((c) => {
      c.manifest.predicates[0].maxUnits = 1;
    });
    expect(edited.status.code).toEqual({ 'predicate:comment.create': 'changed' });
    const [module] = edited.merged.code!.modules.filter((m) => m.predicates.length);
    expect(module.predicates.map((p) => p.actions)).toEqual([['create'], ['replace']]);
  });

  it('should compare the signatures both sides have', () => {
    const edited = after((c) => {
      c.interface.methods = c.interface.methods.filter((m) => m.name !== 'score.high');
      c.interface.methods.find((m) => m.name === 'score.add')!.returns = 'bool';
    });
    expect(edited.status.code).toEqual({ 'method:score.add': 'changed' });
  });

  it('should see a change inside a named type', () => {
    const edited = after((c) => {
      const total = c.interface.methods.find((m) => m.name === 'score.total') as unknown as { returns: { object: { fields: unknown[] } } };
      total.returns.object.fields.pop();
    });
    expect(edited.changes.map((c) => c.keys.map((k) => k.key))).toEqual([['types']]);
  });

  it('should report another implementation without warning the callers', () => {
    const edited = after((c) => {
      c.manifest.methods.find((m) => m.name === 'score.total')!.export = 'score.high';
      c.interface.methods = [];
    });
    expect(edited.changes.map((c) => [c.target, c.note])).toEqual([['method:score.total', undefined]]);
  });
});
