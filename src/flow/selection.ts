import { createContext, useContext } from 'react';
import type { Entity, ExternalNode, Field, Index, Relationship } from '../model/types';
import type { CodeFunction, CodeMethod, CodeModule, CodePredicate, ContractCode } from '../model/code';
import { functionKey, guardKey, methodKey, moduleKey } from '../model/codeDiff';
import type { RecordField, TypeModeration } from '../model/moderation';

export type Selection =
  | { kind: 'entity'; entity: Entity }
  | { kind: 'field'; entity: Entity; field: Field }
  | { kind: 'index'; entity: Entity; index: Index }
  | { kind: 'constraint'; entity: Entity; name: string; rule: unknown }
  | { kind: 'relationship'; relationship: Relationship }
  | { kind: 'external'; node: ExternalNode }
  | { kind: 'record'; entity: Entity; moderation: TypeModeration; fields: RecordField[]; referrers: string[] }
  | { kind: 'code' }
  | { kind: 'module'; module: CodeModule }
  | { kind: 'method'; method: CodeMethod }
  | { kind: 'function'; fn: CodeFunction }
  | { kind: 'predicate'; predicate: CodePredicate }
  | null;

/** Stable callback context so custom nodes can open the inspector without
 *  threading callbacks through node data (which would churn on every change). */
export const SelectionContext = createContext<(sel: Selection) => void>(() => {});

export function useSelect(): (sel: Selection) => void {
  return useContext(SelectionContext);
}

/** The part of a contract's code a key of codeDiff.ts names. */
export function selectCode(code: ContractCode, key: string): Selection {
  for (const module of code.modules) {
    if (moduleKey(module.name) === key) return { kind: 'module', module };
    const method = module.methods.find((m) => methodKey(m.name) === key);
    if (method) return { kind: 'method', method };
    const fn = module.functions.find((f) => functionKey(f) === key);
    if (fn) return { kind: 'function', fn };
    const predicate = module.predicates.find((p) => p.actions.some((a) => guardKey(p.documentType, a) === key));
    if (predicate) return { kind: 'predicate', predicate };
  }
  return { kind: 'code' };
}
