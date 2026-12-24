// What a new version of a contract's code changes for those who use it, as
// `cargo dash-contract check --against` judges it: a method that is gone or
// different breaks the contracts and scheduled calls that name it.

import { CODE_BOOK, codeMethods, signatureText, type CodeFunction, type CodePredicate, type CodeSignature, type ContractCode } from './code';
import type { Change, ChangeKind, KeyChange } from './diff';
import { sameJson, type Refusal } from './updateRules';

type Status = Record<string, ChangeKind>;

/** Keys of `DiffStatus.code`; 'code' is the contract's code as a whole. */
export const moduleKey = (name: string) => `module:${name}`;
export const methodKey = (name: string) => `method:${name}`;
export const functionKey = (f: CodeFunction) => `function:${f.module}.${f.name}`;
/** A manifest has one predicate at most for each action on a document type. */
export const guardKey = (documentType: string, action: string) => `predicate:${documentType}.${action}`;

/** The status of a predicate's row, which stands for all actions it judges in the same way. */
export function predicateStatus(p: CodePredicate, status: Status | undefined): ChangeKind | undefined {
  const all = new Set(p.actions.map((a) => status?.[guardKey(p.documentType, a)]));
  return all.size > 1 ? 'changed' : [...all][0];
}

const BREAKS: Partial<Record<ChangeKind, string>> = {
  removed: 'Contracts and scheduled calls that call it fail once the new version is active.',
  changed: 'Contracts and scheduled calls that call it the old way may fail once the new version is active.',
};

const FINAL: Refusal = {
  severity: 'refused',
  code: 41606,
  error: 'ContractManagementNotAllowedError',
  rule: 'the policy of the base says that nobody may replace it.',
  href: `${CODE_BOOK}deploying.md#the-workspace`,
};

interface Part {
  key: string;
  node: string;
  title: string;
  face: Record<string, unknown>;
  signature?: CodeSignature;
}

function changedKeys(before: Part, after: Part): KeyChange[] {
  const out = Object.keys({ ...before.face, ...after.face })
    .filter((key) => !sameJson(before.face[key], after.face[key]))
    .map((key) => ({ key, before: before.face[key], after: after.face[key] }) as KeyChange);
  // A node does not know signatures: they are compared where both sides have them.
  const [b, a] = [before.signature, after.signature];
  if (b && a && !sameJson(b, a)) {
    const [from, to] = [signatureText(b), signatureText(a)];
    // The same names can stand for objects with other members.
    out.push(from !== to ? { key: 'signature', before: from, after: to } : { key: 'types', before: b, after: a });
  }
  return out;
}

const whole = (c: ContractCode): Part[] => [
  { key: 'code', node: 'code:', title: 'code', face: { capabilities: c.capabilities, ...Object.fromEntries(Object.entries(c.policy).map(([k, v]) => [`policy.${k}`, v])) } },
];
const modules = (c: ContractCode): Part[] =>
  c.modules.map((m) => ({ key: moduleKey(m.name), node: `module:${m.name}`, title: `module ${m.name}`, face: { hash: m.hash, dependencies: m.dependencies } }));
const methods = (c: ContractCode): Part[] =>
  codeMethods(c).map((m) => ({
    key: methodKey(m.name),
    node: `module:${m.module}`,
    title: `method ${m.name}`,
    face: { callers: m.callers, deposits: m.deposits, whileFrozen: m.whileFrozen, implementation: `${m.module}.${m.export}` },
    signature: m.signature,
  }));
const functions = (c: ContractCode): Part[] =>
  c.modules.flatMap((m) =>
    m.functions.map((f) => ({ key: functionKey(f), node: `module:${m.name}`, title: `function ${m.name}.${f.name}`, face: {}, signature: f.signature })),
  );
const predicates = (c: ContractCode): Part[] =>
  c.modules.flatMap((m) =>
    m.predicates.flatMap((p) =>
      p.actions.map((action) => ({
        key: guardKey(p.documentType, action),
        node: `module:${m.name}`,
        title: `predicate on ${action} of ${p.documentType}`,
        face: { implementation: `${p.module}.${p.export}`, maxUnits: p.maxUnits },
      })),
    ),
  );

export interface CodeDiff {
  changes: Change[];
  status: Status;
  merged?: ContractCode;
  /** What could not be compared, in sentences: no change there does not mean that it is the same. */
  uncompared: string[];
}

/** `baseUnread`: the base may have code that could not be read. */
export function diffCode(base: ContractCode | undefined, head: ContractCode | undefined, baseUnread = false): CodeDiff {
  const changes: Change[] = [];
  const status: Status = {};
  // A contract never loses its code, so a head without any only does not say what it is.
  if (base && !head) return { changes, status, merged: base, uncompared: ['The head does not include the code of the contract, so the code is not compared.'] };
  if (head && !base && baseUnread) return { changes, status, merged: head, uncompared: ['The code of the base could not be read, so the code is not compared.'] };

  for (const parts of [whole, modules, methods, functions, predicates]) {
    const old = new Map((base ? parts(base) : []).map((p) => [p.key, p]));
    const now = new Map((head ? parts(head) : []).map((p) => [p.key, p]));
    for (const [key, part] of new Map([...old, ...now])) {
      const b = old.get(key);
      const a = now.get(key);
      const keys = b && a ? changedKeys(b, a) : [];
      if (b && a && !keys.length) continue;
      const kind: ChangeKind = !b ? 'added' : !a ? 'removed' : 'changed';
      status[key] = kind;
      // Which function implements a method is nothing its callers notice.
      const noticed = kind !== 'changed' || keys.some((k) => k.key !== 'implementation');
      changes.push({
        id: key,
        kind,
        scope: 'code',
        target: key,
        node: part.node,
        title: part.title,
        keys,
        refusals: [],
        note: parts === methods && noticed ? BREAKS[kind] : undefined,
      });
    }
  }

  // Any change at all makes another version, which a final one does not allow.
  if (changes.length && base?.policy.update === 'never') {
    let code = changes.find((c) => c.target === 'code');
    if (!code) {
      code = { id: 'code', kind: 'changed', scope: 'code', target: 'code', node: 'code:', title: 'code', keys: [], refusals: [] };
      changes.unshift(code);
      status.code = 'changed';
    }
    code.refusals.push(FINAL);
  }
  const before = new Map((base ? codeMethods(base) : []).map((m) => [m.name, m]));
  const unknown = (head ? codeMethods(head) : []).filter((m) => {
    const old = before.get(m.name);
    return old && !(old.signature && m.signature);
  }).length;
  const uncompared = unknown
    ? [`The arguments and results of ${unknown} method${unknown === 1 ? ' are' : 's are'} not compared, as not both sides know them.`]
    : [];
  return { changes, status, merged: head && base ? mergeCode(base, head, status) : head, uncompared };
}

/** The head's code with what it removed put back, for the canvas to draw as removed. */
function mergeCode(base: ContractCode, head: ContractCode, status: Status): ContractCode {
  const gone = (key: string) => status[key] === 'removed';
  const removed = new Map(
    base.modules.map((m) => [
      m.name,
      {
        ...m,
        methods: m.methods.filter((x) => gone(methodKey(x.name))),
        functions: m.functions.filter((x) => gone(functionKey(x))),
        predicates: m.predicates
          .map((p) => ({ ...p, actions: p.actions.filter((a) => gone(guardKey(p.documentType, a))) }))
          .filter((p) => p.actions.length),
      },
    ]),
  );
  const kept = head.modules.map((m) => {
    const old = removed.get(m.name);
    removed.delete(m.name);
    return old
      ? { ...m, methods: [...m.methods, ...old.methods], functions: [...m.functions, ...old.functions], predicates: [...m.predicates, ...old.predicates] }
      : m;
  });
  return { ...head, modules: [...kept, ...removed.values()] };
}
