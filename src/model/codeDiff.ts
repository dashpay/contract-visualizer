// What a new version of a contract's code changes for those who use it, as
// `cargo dash-contract check --against` judges it: a method that is gone or
// different breaks the contracts and scheduled calls that name it.

import { codeMethods, signatureText, type CodeFunction, type CodeMethod, type CodeModule, type CodePredicate, type ContractCode } from './code';
import type { Change, ChangeKind, KeyChange } from './diff';
import { sameJson } from './updateRules';

/** Keys of `DiffStatus.code`; 'code' is the contract's code as a whole. */
export const moduleKey = (name: string) => `module:${name}`;
export const methodKey = (name: string) => `method:${name}`;
export const functionKey = (f: CodeFunction) => `function:${f.module}.${f.name}`;
export const predicateKey = (p: CodePredicate) => `predicate:${p.documentType}.${p.module}.${p.export}`;

const BREAKS: Partial<Record<ChangeKind, string>> = {
  removed: 'Contracts and scheduled calls that call it fail once the new version is active.',
  changed: 'Contracts and scheduled calls that call it the old way may fail once the new version is active.',
};

function changed(before: Record<string, unknown>, after: Record<string, unknown>): KeyChange[] {
  return Object.keys({ ...before, ...after })
    .filter((key) => !sameJson(before[key], after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

/** A method as its callers see it. The module that implements it may change without them noticing. */
const methodFace = (m: CodeMethod, signatures: boolean) => ({
  signature: signatures && m.signature ? signatureText(m.signature) : undefined,
  types: signatures ? m.signature : undefined,
  callers: m.callers,
  deposits: m.deposits,
  whileFrozen: m.whileFrozen,
});

interface Part {
  key: string;
  node: string;
  title: string;
  face: Record<string, unknown>;
}

export function diffCode(
  base: ContractCode | undefined,
  head: ContractCode | undefined,
): { changes: Change[]; status: Record<string, ChangeKind>; merged?: ContractCode } {
  const changes: Change[] = [];
  const status: Record<string, ChangeKind> = {};
  if (!base && !head) return { changes, status };
  // A node does not know signatures: compare them only when both sides have them.
  const signatures = [base, head].every((c) => !c || codeMethods(c).every((m) => m.signature));

  const compare = (before: Part[], after: Part[], note?: (kind: ChangeKind) => string | undefined) => {
    const old = new Map(before.map((p) => [p.key, p]));
    const now = new Map(after.map((p) => [p.key, p]));
    for (const [key, part] of new Map([...now, ...[...old].filter(([k]) => !now.has(k))])) {
      const b = old.get(key);
      const a = now.get(key);
      const keys = b && a ? changed(b.face, a.face).filter((k) => k.key !== 'types' || sameJson(b.face.signature, a.face.signature)) : [];
      if (b && a && !keys.length) continue;
      const kind: ChangeKind = !b ? 'added' : !a ? 'removed' : 'changed';
      status[key] = kind;
      changes.push({ id: key, kind, scope: 'code', target: key, node: part.node, title: part.title, keys, refusals: [], note: note?.(kind) });
    }
  };

  const whole = (c: ContractCode | undefined): Part[] =>
    c ? [{ key: 'code', node: 'code:', title: 'code', face: { capabilities: c.capabilities, ...Object.fromEntries(Object.entries(c.policy).map(([k, v]) => [`policy.${k}`, v])) } }] : [];
  const modules = (c: ContractCode | undefined): Part[] =>
    (c?.modules ?? []).map((m) => ({ key: moduleKey(m.name), node: `module:${m.name}`, title: `module ${m.name}`, face: { hash: m.hash, dependencies: m.dependencies } }));
  const methods = (c: ContractCode | undefined): Part[] =>
    (c ? codeMethods(c) : []).map((m) => ({ key: methodKey(m.name), node: `module:${m.module}`, title: `method ${m.name}`, face: methodFace(m, signatures) }));
  const functions = (c: ContractCode | undefined): Part[] =>
    (c?.modules ?? []).flatMap((m) => m.functions).map((f) => ({
      key: functionKey(f),
      node: `module:${f.module}`,
      title: `function ${f.module}.${f.name}`,
      face: { signature: signatures && f.signature ? signatureText(f.signature) : undefined },
    }));
  const predicates = (c: ContractCode | undefined): Part[] =>
    (c?.modules ?? []).flatMap((m) => m.predicates).map((p) => ({
      key: predicateKey(p),
      node: `module:${p.module}`,
      title: `predicate ${p.export} on ${p.documentType}`,
      face: { actions: p.actions, maxUnits: p.maxUnits },
    }));

  compare(whole(base), whole(head), () =>
    base?.policy.update === 'never' && head ? 'The base says that nobody may replace it, so the network refuses another version.' : undefined,
  );
  compare(modules(base), modules(head));
  compare(methods(base), methods(head), (kind) => BREAKS[kind]);
  compare(functions(base), functions(head));
  compare(predicates(base), predicates(head));

  return { changes, status, merged: head && base ? mergeCode(base, head, status) : (head ?? base) };
}

/** The head's code with what it removed put back, for the canvas to draw as removed. */
function mergeCode(base: ContractCode, head: ContractCode, status: Record<string, ChangeKind>): ContractCode {
  const gone = (key: string) => status[key] === 'removed';
  const names = new Set(head.modules.map((m) => m.name));
  const modules: CodeModule[] = head.modules.map((m) => {
    const old = base.modules.find((b) => b.name === m.name);
    if (!old) return m;
    return {
      ...m,
      methods: [...m.methods, ...old.methods.filter((x) => gone(methodKey(x.name)))],
      functions: [...m.functions, ...old.functions.filter((x) => gone(functionKey(x)))],
      predicates: [...m.predicates, ...old.predicates.filter((x) => gone(predicateKey(x)))],
    };
  });
  // A method that moved out of a removed module is drawn where it is now.
  const removed = base.modules.filter((m) => !names.has(m.name)).map((m) => ({ ...m, methods: m.methods.filter((x) => gone(methodKey(x.name))) }));
  return { ...head, modules: [...modules, ...removed] };
}
