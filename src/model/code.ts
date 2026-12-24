// Contracts with code (DashVM, protocol version 17): the manifest of a
// version, read together with what a `cargo dash-contract build` package
// says beside it (interface.json: signatures, build.json: module sizes) and
// what a node says about a deployed contract (its state, buckets and jobs).
//
// Everything here is plain JSON; sdk/code.ts turns the SDK's answers into it.

import { compactNumber, formatCredits, formatDuration, type Chip } from './describe';
import type { ContractModel, Entity } from './types';

/** The chapter lives on the DashVM branch until dashpay/platform#7422 is merged and the book is published with it. */
export const CODE_BOOK = 'https://github.com/dashpay/platform/blob/feat/dashvm/book/src/smart-contracts/';

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
/** An integer, which the SDK's JSON writes as a string of digits over 2^53. */
const integer = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/** What a value is, in the SDK's words (`dash_sdk_contract::declare::Type`). */
export type CodeType = string | Json;

export interface CodeSignature {
  arguments: Array<{ name: string; type: CodeType }>;
  returns: CodeType;
  readOnly: boolean;
}

export interface CodeDeposits {
  credits: boolean;
  tokens: 'none' | 'any' | string[];
  bucket: string;
}

/** A method identities, contracts or scheduled calls run. */
export interface CodeMethod {
  name: string;
  module: string;
  export: string;
  callers: { identities: boolean; contracts: boolean; jobs: boolean };
  deposits: CodeDeposits;
  whileFrozen: boolean;
  /** From the package's interface.json; a node does not know it. */
  signature?: CodeSignature;
}

/** A function only the other modules of the version call. */
export interface CodeFunction {
  name: string;
  module: string;
  signature?: CodeSignature;
}

/** A function that judges what users write to a document type. */
export interface CodePredicate {
  documentType: string;
  actions: string[];
  module: string;
  export: string;
  maxUnits: number;
}

export interface CodeModule {
  name: string;
  /** SHA-256 of the module, in base64. */
  hash: string;
  /** The modules it calls. */
  dependencies: string[];
  methods: CodeMethod[];
  functions: CodeFunction[];
  predicates: CodePredicate[];
  bytes?: number;
  operators?: number;
}

export interface CodePolicy {
  update: string;
  noticeMs: number;
  receipts: 'keep' | 'discard' | { keepFor: number };
  deposits: CodeDeposits;
}

export interface CodeJob {
  id: string;
  method: string;
  targetContractId: string;
  dueAtMs?: number;
  periodMs?: number;
  payerBucket: string;
}

/** What a node says about the contract. */
export interface CodeRuntime {
  /** The version the manifest is of. */
  version: number;
  activeVersion?: number;
  lastVersion?: number;
  pending?: { version: number; activatesAtMs?: number };
  frozenByContract: boolean;
  frozenByNetwork: boolean;
  wiped: boolean;
  deprecated: boolean;
  unsupportedFromMs?: number;
  /** The longest notice the contract ever promised, which binds this version too. */
  noticeMs: number;
  /** Credits by bucket. */
  credits: Record<string, bigint>;
  jobs: CodeJob[];
  /** What there is more of than was read: 'buckets', 'jobs'. */
  more: string[];
}

export interface ContractCode {
  name?: string;
  abiVersion?: number;
  /** SHA-256 of the manifest, in base64. */
  manifestHash?: string;
  protocolVersion?: number;
  modules: CodeModule[];
  capabilities: string[];
  policy: CodePolicy;
  runtime?: CodeRuntime;
  /** The manifest as written. */
  manifest: Json;
}

/** The parts of a contract with code, each as its file in a package has it. */
export interface ContractPackage {
  contract?: Json;
  manifest: Json;
  interface?: Json;
  build?: Json;
  runtime?: Json;
}

/**
 * Where sdk/code.ts puts what a node said. No JSON can hold a symbol, so a file
 * cannot pass its own claims off as the state of the network.
 */
export const RUNTIME = Symbol('runtime');

const isManifest = (v: unknown): v is Json =>
  isObj(v) && Array.isArray(v.modules) && Array.isArray(v.methods) && Array.isArray(v.capabilities);

/**
 * The input as a contract with code: `{ contract, manifest, interface, build }`
 * (the files of a package in one object), what `cargo dash-contract inspect`
 * prints, or a manifest alone. Undefined for a contract without code.
 */
export function contractPackage(input: unknown): ContractPackage | undefined {
  if (isManifest(input)) return { manifest: input };
  if (!isObj(input) || !isManifest(input.manifest)) return undefined;
  const part = (v: unknown) => (isObj(v) ? v : undefined);
  return {
    contract: part(input.contract),
    manifest: input.manifest,
    interface: part(input.interface),
    build: part(input.build) ?? part(input.summary),
    runtime: part((input as { [RUNTIME]?: unknown })[RUNTIME]),
  };
}

/** The data contract in an input that may be a package, or a contract with a notice (urlSource.ts). */
export function dataContractOf(input: unknown): unknown {
  const pkg = contractPackage(input);
  if (pkg) return pkg.contract ?? { documentSchemas: {} };
  return isObj(input) && noticeOf(input) !== undefined ? input.contract : input;
}

/** What could not be read of a linked package. */
export const noticeOf = (input: unknown): string | undefined =>
  isObj(input) && typeof input.notice === 'string' ? input.notice : undefined;

function deposits(v: unknown): CodeDeposits {
  const d = isObj(v) ? v : {};
  return {
    credits: d.credits === true,
    tokens: d.tokens === 'any' ? 'any' : isObj(d.tokens) ? strings(d.tokens.listed) : 'none',
    bucket: text(d.bucket) || 'main',
  };
}

function signature(entry: Json): CodeSignature {
  return {
    arguments: objects(entry.arguments).map((a) => ({ name: text(a.name), type: (a.ty ?? 'any') as CodeType })),
    returns: (entry.returns ?? 'nothing') as CodeType,
    readOnly: entry.readOnly === true,
  };
}

function runtime(v: Json | undefined): CodeRuntime | undefined {
  if (!v) return undefined;
  const state = isObj(v.state) ? v.state : {};
  const info = isObj(v.info) ? v.info : {};
  const pending = isObj(state.pending) ? state.pending : undefined;
  // A bucket can have any name, also one that every object inherits.
  const credits: Record<string, bigint> = Object.create(null);
  for (const [bucket, amount] of Object.entries(isObj(v.credits) ? v.credits : {})) credits[bucket] = /^\d+$/.test(String(amount)) ? BigInt(String(amount)) : 0n;
  return {
    version: integer(v.version) ?? 0,
    activeVersion: integer(state.activeVersion),
    lastVersion: integer(state.lastVersion),
    pending: pending && { version: integer(pending.version) ?? 0, activatesAtMs: integer(pending.activatesAtMs) },
    frozenByContract: state.frozenByContract === true,
    frozenByNetwork: state.frozenByNetwork === true,
    wiped: state.wiped === true,
    deprecated: info.deprecated === true,
    unsupportedFromMs: integer(info.unsupportedFromMs),
    noticeMs: integer(state.noticeMs) ?? 0,
    credits,
    more: strings(v.more),
    jobs: Object.entries(isObj(v.jobs) ? v.jobs : {}).map(([id, j]) => {
      const job = isObj(j) ? j : {};
      return {
        id,
        method: text(job.method),
        targetContractId: text(job.targetContractId),
        dueAtMs: integer(job.dueAtMs),
        periodMs: integer(job.periodMs),
        payerBucket: text(job.payerBucket),
      };
    }),
  };
}

export function parseCode(pkg: ContractPackage): ContractCode {
  const m = pkg.manifest;
  const entries = objects(pkg.interface?.methods);
  // An entry has the name of the function its module exports. Two modules may
  // export internal functions of one name, and interface.json does not say
  // whose is whose: such a function stays without a signature.
  const signatureOf = (name: string, method: boolean) => {
    const found = entries.filter((e) => e.name === name && isObj(e.method) === method);
    return found.length === 1 ? signature(found[0]) : undefined;
  };

  const methods: CodeMethod[] = objects(m.methods).map((x) => {
    const callers = isObj(x.callers) ? x.callers : {};
    return {
      name: text(x.name),
      module: text(x.module),
      export: text(x.export),
      callers: { identities: callers.identities === true, contracts: callers.contracts === true, jobs: callers.jobs === true },
      deposits: deposits(x.deposits),
      whileFrozen: x.whileFrozen === true,
      signature: signatureOf(text(x.export), true),
    };
  });

  const predicates: CodePredicate[] = [];
  for (const x of objects(m.predicates)) {
    const p = { documentType: text(x.documentType), module: text(x.module), export: text(x.export), maxUnits: integer(x.maxUnits) ?? 0 };
    const same = predicates.find(
      (q) => q.documentType === p.documentType && q.module === p.module && q.export === p.export && q.maxUnits === p.maxUnits,
    );
    if (same) same.actions.push(text(x.action));
    else predicates.push({ ...p, actions: [text(x.action)] });
  }

  // build.json counts only for the modules it was written for: the files of a link or a pick can be of two builds.
  const built = isObj(pkg.build?.modules) ? pkg.build.modules : {};
  const sizeOf = (x: Json): Json | undefined => {
    const size = built[text(x.name)];
    return isObj(size) && size.hash === x.codeHash ? size : undefined;
  };
  const sameBuild = objects(m.modules).every(sizeOf);
  const policy = isObj(m.policy) ? m.policy : {};
  const keepFor = isObj(policy.receipts) ? integer(policy.receipts.keepFor) : undefined;
  return {
    name: text(pkg.interface?.name) || text(pkg.build?.name) || undefined,
    abiVersion: integer(m.abiVersion),
    manifestHash: (sameBuild && text(pkg.build?.manifestHash)) || undefined,
    protocolVersion: integer(pkg.build?.protocolVersion),
    modules: objects(m.modules).map((x) => {
      const name = text(x.name);
      const size = sizeOf(x);
      return {
        name,
        hash: text(x.codeHash),
        dependencies: strings(x.dependencies),
        methods: methods.filter((f) => f.module === name),
        functions: strings(x.exports).map((f) => ({ name: f, module: name, signature: signatureOf(f, false) })),
        predicates: predicates.filter((p) => p.module === name),
        bytes: integer(size?.bytes),
        operators: integer(size?.operators),
      };
    }),
    capabilities: strings(m.capabilities),
    policy: {
      update: text(policy.update) || 'owner',
      noticeMs: integer(policy.noticeMs) ?? 0,
      receipts: keepFor !== undefined ? { keepFor } : policy.receipts === 'discard' ? 'discard' : 'keep',
      deposits: deposits(policy.deposits),
    },
    runtime: runtime(pkg.runtime),
    manifest: m,
  };
}

export const codeMethods = (code: ContractCode): CodeMethod[] => code.modules.flatMap((m) => m.methods);

/** Whether only the contract's code creates documents of this type. */
const codeCreates = (code: ContractCode, entity: Entity): boolean =>
  entity.config.creationRestrictionMode === 2 && code.capabilities.includes('writeDocuments');

/** The model with its code, and with each document type told what the code does with it. */
export function withCode(model: ContractModel, code: ContractCode): ContractModel {
  const predicates = code.modules.flatMap((m) => m.predicates);
  return {
    ...model,
    code,
    entities: model.entities.map((entity) => {
      const guards = predicates.filter((p) => p.documentType === entity.name);
      const creates = codeCreates(code, entity);
      return creates || guards.length ? { ...entity, code: { creates, guards } } : entity;
    }),
  };
}

/** `i64`, `identifier[]`, `string?`, or the name of an object or a choice; `?` for what is no type. */
export function typeText(type: unknown): string {
  if (typeof type === 'string') return type === 'text' ? 'string' : type;
  if (!isObj(type)) return '?';
  const [kind, inner] = Object.entries(type)[0] ?? ['any', undefined];
  if (kind === 'list') return `${typeText(inner)}[]`;
  if (kind === 'optional') return `${typeText(inner)}?`;
  if (!isObj(inner)) return kind;
  if (kind === 'integer') return `${inner.signed === true ? 'i' : 'u'}${String(inner.bits)}`;
  if (kind === 'bytes') return typeof inner.length === 'number' ? `bytes[${inner.length}]` : 'bytes';
  return text(inner.name) || kind;
}

export interface NamedType {
  name: string;
  /** The members of an object, or the variants of a choice. */
  members: string[];
}

/** The objects and choices a signature names, with those they hold. */
export function namedTypes(signature: CodeSignature): NamedType[] {
  const found = new Map<string, NamedType>();
  const visit = (type: unknown) => {
    if (!isObj(type)) return;
    const [kind, inner] = Object.entries(type)[0] ?? [];
    if (kind === 'list' || kind === 'optional') visit(inner);
    if (!isObj(inner) || found.has(text(inner.name))) return;
    if (kind === 'object') {
      const fields = objects(inner.fields);
      found.set(text(inner.name), { name: text(inner.name), members: fields.map((f) => `${text(f.name)}: ${typeText(f.ty)}`) });
      fields.forEach((f) => visit(f.ty));
    } else if (kind === 'choice') {
      found.set(text(inner.name), { name: text(inner.name), members: strings(inner.variants) });
    }
  };
  signature.arguments.forEach((a) => visit(a.type));
  visit(signature.returns);
  return [...found.values()];
}

/** `(class: string, points: i64) → identifier`, or nothing when the signature is unknown. */
export function signatureText(s: CodeSignature | undefined): string {
  if (!s) return '';
  const args = s.arguments.map((a) => `${a.name}: ${typeText(a.type)}`).join(', ');
  return `(${args})${s.returns === 'nothing' ? '' : ` → ${typeText(s.returns)}`}`;
}

const CALLER_LABEL = { identities: 'users', contracts: 'contracts', jobs: 'scheduled calls' } as const;

export function callersText(callers: CodeMethod['callers']): string {
  const who = (Object.keys(CALLER_LABEL) as Array<keyof typeof CALLER_LABEL>).filter((k) => callers[k]).map((k) => CALLER_LABEL[k]);
  return who.length ? who.join(', ') : 'nobody';
}

/** What is taken in: `credits`, `credits and any token`; undefined for nothing. */
export function depositsText(d: CodeDeposits): string | undefined {
  const parts = [
    d.credits ? 'credits' : undefined,
    d.tokens === 'any' ? 'any token' : d.tokens !== 'none' && d.tokens.length ? `${d.tokens.length} listed token${d.tokens.length === 1 ? '' : 's'}` : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : undefined;
}

export function methodChips(method: CodeMethod): Chip[] {
  const out: Chip[] = [];
  const { identities, contracts, jobs } = method.callers;
  if (!(identities && contracts && jobs)) {
    const who = callersText(method.callers);
    out.push({ text: `${who} only`, detail: `Only ${who} may call it; any other caller is refused.`, tone: 'access', href: `${CODE_BOOK}writing-a-contract.md#methods` });
  }
  const taken = depositsText(method.deposits);
  if (taken) {
    out.push({
      text: `takes ${taken}`,
      detail: `A call may hand it ${taken}, which goes to the bucket ${method.deposits.bucket}.`,
      tone: 'money',
      href: `${CODE_BOOK}writing-a-contract.md#credits-and-tokens`,
    });
  }
  if (method.signature?.readOnly) out.push({ text: 'reads only', detail: 'It changes nothing.', tone: 'storage' });
  if (method.whileFrozen) {
    out.push({ text: 'while frozen', detail: 'It can be called while the contract has frozen itself.', tone: 'lifecycle', href: `${CODE_BOOK}network-control.md#freeze-and-unfreeze` });
  }
  return out;
}

/** Every capability a manifest can list, with what it lets the code do. */
export const CAPABILITIES: Record<string, { can: string; tone: Chip['tone'] }> = {
  readDocuments: { can: 'read documents of any contract', tone: 'storage' },
  writeDocuments: { can: "write this contract's own documents", tone: 'lifecycle' },
  credits: { can: 'hold credits and pay them out', tone: 'money' },
  tokens: { can: 'hold tokens and move them', tone: 'money' },
  issueTokens: { can: "mint, burn and freeze the contract's own tokens", tone: 'money' },
  callContracts: { can: 'call other contracts', tone: 'reference' },
  jobs: { can: 'schedule calls', tone: 'aggregate' },
  readPermissions: { can: 'read who holds a role or belongs to a group', tone: 'access' },
  randomness: { can: "use the network's randomness", tone: 'aggregate' },
  freeze: { can: 'freeze and unfreeze the contract itself', tone: 'lifecycle' },
};

const CAPABILITY_HREF = `${CODE_BOOK}deploying.md#the-workspace`;

export function capabilityChips(code: ContractCode): Chip[] {
  return code.capabilities.map((c) => ({
    text: c,
    detail: `The code may ${CAPABILITIES[c]?.can ?? `use ${c}`}.`,
    tone: CAPABILITIES[c]?.tone ?? 'neutral',
    href: CAPABILITY_HREF,
  }));
}

/** What the network refuses the code, because the manifest does not list it. */
export const missingCapabilities = (code: ContractCode): string[] => Object.keys(CAPABILITIES).filter((c) => !code.capabilities.includes(c));

const UPDATE_LABEL: Record<string, string> = {
  owner: 'the owner may deploy a new version',
  ownerWithContractApproval: 'the owner, with a manifest the code approved',
  never: 'nobody: this version is final',
};

const duration = (ms: number) => formatDuration(ms / 1000);

/** A block time, which a file can hold anything for. */
export function timeText(ms: number): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? String(ms) : date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

export function policyRows({ policy, runtime }: ContractCode): Array<{ label: string; value: string }> {
  const earlier = runtime && runtime.noticeMs > policy.noticeMs;
  const notice = earlier ? runtime.noticeMs : policy.noticeMs;
  const taken = depositsText(policy.deposits);
  return [
    { label: 'updates', value: UPDATE_LABEL[policy.update] ?? policy.update },
    { label: 'notice', value: notice ? `${duration(notice)} before a change${earlier ? ', as an earlier version promised' : ''}` : 'none promised' },
    {
      label: 'receipts',
      value: typeof policy.receipts === 'object' ? `kept for ${duration(policy.receipts.keepFor)}` : policy.receipts === 'keep' ? 'kept' : 'not kept',
    },
    { label: 'deposits outside a call', value: taken ? `${taken}, into ${policy.deposits.bucket}` : 'none taken' },
  ];
}

/** Which version is shown, and what stops it. */
export function runtimeChips(r: CodeRuntime): Chip[] {
  const out: Chip[] = [];
  const active = r.activeVersion === r.version;
  const href = `${CODE_BOOK}deploying.md#becoming-active`;
  if (active) out.push({ text: `v${r.version} active`, detail: 'The version calls run unless they name another one.', tone: 'reference', href });
  if (r.pending) {
    const { version, activatesAtMs } = r.pending;
    out.push(
      activatesAtMs === undefined
        ? { text: `v${version} waits for votes`, detail: 'It can activate once enough evonodes voted that they are ready to run it.', tone: 'lifecycle', href }
        : { text: `v${version} scheduled`, detail: `Enough evonodes are ready for it. It activates at ${timeText(activatesAtMs)}.`, tone: 'lifecycle', href },
    );
  }
  if (r.wiped) out.push({ text: 'wiped', detail: 'The network ended this contract: its code never runs again.', tone: 'moderation', href: `${CODE_BOOK}network-control.md#wipe` });
  if (r.frozenByNetwork) out.push({ text: 'frozen by the network', detail: 'The evonodes stopped it; no call runs.', tone: 'moderation', href: `${CODE_BOOK}network-control.md#freeze-and-unfreeze` });
  if (r.frozenByContract) out.push({ text: 'frozen by itself', detail: 'Only methods marked while frozen can be called.', tone: 'lifecycle', href: `${CODE_BOOK}network-control.md#freeze-and-unfreeze` });
  if (r.deprecated) out.push({ text: 'deprecated', detail: 'The owner warns against using this version.', tone: 'lifecycle', href: `${CODE_BOOK}deploying.md#old-versions` });
  if (r.unsupportedFromMs !== undefined) {
    out.push({ text: 'support ends', detail: `It can no longer be called from ${timeText(r.unsupportedFromMs)}.`, tone: 'lifecycle', href: `${CODE_BOOK}deploying.md#old-versions` });
  }
  return out;
}

/** Every bucket the manifest names or a node lists, with its credits when they are known. */
export function bucketRows(code: ContractCode): Array<{ bucket: string; from: string[]; credits?: string }> {
  const rows = new Map<string, string[]>();
  const add = (d: CodeDeposits, from: string) => {
    if (depositsText(d)) rows.set(d.bucket, [...(rows.get(d.bucket) ?? []), from]);
  };
  add(code.policy.deposits, 'deposits outside a call');
  for (const m of codeMethods(code)) add(m.deposits, m.name);
  for (const bucket of Object.keys(code.runtime?.credits ?? {})) if (!rows.has(bucket)) rows.set(bucket, []);
  return [...rows].map(([bucket, from]) => {
    const credits = code.runtime?.credits[bucket];
    return { bucket, from, credits: credits === undefined ? undefined : formatCredits(credits) };
  });
}

export function moduleSizeText(m: CodeModule): string | undefined {
  const parts = [
    m.bytes === undefined ? undefined : `${(m.bytes / 1000).toFixed(1)} KB`,
    m.operators === undefined ? undefined : `${m.operators.toLocaleString('en-US')} instructions`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

export const unitsText = (units: number): string => `${compactNumber(units)} units`;
