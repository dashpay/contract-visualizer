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
      'predicate:comment.scores.polite': 'changed',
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
    expect(diffContracts(deployed, scoreBoard).changes).toEqual([]);
  });

  it('should say when the base is final', () => {
    const final = structuredClone(scoreBoard);
    final.manifest.policy.update = 'never';
    const change = diffContracts(final, scoreBoard).changes.find((c) => c.target === 'code')!;
    expect(change.note).toContain('nobody may replace it');
  });
});
