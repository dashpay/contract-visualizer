import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { predicateHandle, type CodeNodeData, type ModuleNodeData } from './diagramToFlow';
import { useSelect } from './selection';
import { Chips, MARK } from './EntityNode';
import { callersText, capabilityChips, codeMethods, methodChips, moduleSizeText, policyRows, runtimeChips, signatureText, unitsText } from '../model/code';
import { functionKey, methodKey, moduleKey, predicateKey } from '../model/codeDiff';
import type { ChangeKind } from '../model/diff';
import { truncateMiddle } from '../format';
import type { ReactNode } from 'react';

function Mark({ status }: { status?: ChangeKind }) {
  return status ? <span className="cv-diff-mark">{MARK[status]}</span> : null;
}

/** The class of a node in compare mode: its status, or dimmed when nothing in it changed. */
const nodeStatus = (diff: Record<string, ChangeKind> | undefined, status: ChangeKind | undefined, touched: boolean) =>
  !diff ? '' : status ? `cv-entity-${status}` : touched ? 'cv-entity-changed' : 'cv-entity-unchanged';

function Row({ status, onOpen, children }: { status?: ChangeKind; onOpen: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`cv-code-row ${status ? `cv-row-${status}` : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      {children}
    </button>
  );
}

/** One WebAssembly module: what it offers, what it judges and what the other modules call. */
function ModuleNodeImpl({ data }: NodeProps) {
  const { module, diff } = data as ModuleNodeData;
  const select = useSelect();
  const size = moduleSizeText(module);
  const status = diff?.[moduleKey(module.name)];
  const touched = [
    ...module.methods.map((m) => methodKey(m.name)),
    ...module.functions.map(functionKey),
    ...module.predicates.map(predicateKey),
  ].some((key) => diff?.[key]);
  // Who may call them is said once when it is the same for all.
  const callers = new Set(module.methods.map((m) => callersText(m.callers)));
  const sameCallers = callers.size === 1;
  return (
    <div className={`cv-entity cv-code ${nodeStatus(diff, status, touched)}`}>
      <Handle type="target" position={Position.Left} id="in" className="cv-handle cv-handle-code" />
      <Handle type="source" position={Position.Right} id="out" className="cv-handle cv-handle-code" />
      <button
        type="button"
        className="cv-entity-head cv-code-head"
        onClick={(e) => {
          e.stopPropagation();
          select({ kind: 'module', module });
        }}
      >
        <span className="cv-entity-name">
          <Mark status={status} />
          {module.name}
        </span>
        <span className="cv-stereotype">«code module»</span>
      </button>
      <div className="cv-code-sub cv-muted">
        {size ? `${size} · ` : ''}
        <span className="cv-mono" title={`SHA-256 ${module.hash}`}>
          {truncateMiddle(module.hash, 6, 5)}
        </span>
      </div>
      {module.methods.length > 0 && (
        <div className="cv-code-section">
          <div className="cv-section-head">methods{sameCallers ? ` · for ${[...callers][0]}` : ''}</div>
          {module.methods.map((m) => (
            <Row key={m.name} status={diff?.[methodKey(m.name)]} onOpen={() => select({ kind: 'method', method: m })}>
              <span className="cv-code-line">
                <Mark status={diff?.[methodKey(m.name)]} />
                <span className="cv-code-name">{m.name}</span>
                <span className="cv-code-signature">{signatureText(m.signature)}</span>
              </span>
              <Chips chips={methodChips(m).filter((c) => !sameCallers || c.tone !== 'access')} className="cv-chips-index" />
            </Row>
          ))}
        </div>
      )}
      {module.functions.length > 0 && (
        <div className="cv-code-section">
          <div className="cv-section-head" title="Only the other modules of this version can call these">
            for other modules
          </div>
          {module.functions.map((f) => (
            <Row key={f.name} status={diff?.[functionKey(f)]} onOpen={() => select({ kind: 'function', fn: f })}>
              <span className="cv-code-line">
                <Mark status={diff?.[functionKey(f)]} />
                <span className="cv-code-name">{f.name}</span>
                <span className="cv-code-signature">{signatureText(f.signature)}</span>
              </span>
            </Row>
          ))}
        </div>
      )}
      {module.predicates.length > 0 && (
        <div className="cv-code-section">
          <div className="cv-section-head" title="Functions that judge what users write to a document type">
            predicates
          </div>
          {module.predicates.map((p) => (
            <Row key={predicateKey(p)} status={diff?.[predicateKey(p)]} onOpen={() => select({ kind: 'predicate', predicate: p })}>
              <span className="cv-code-line">
                <Mark status={diff?.[predicateKey(p)]} />
                <span className="cv-code-name">{p.export}</span>
                <span className="cv-code-signature">
                  judges {p.actions.join(', ')} of {p.documentType} · ≤ {unitsText(p.maxUnits)}
                </span>
              </span>
              <Handle type="source" position={Position.Right} id={predicateHandle(p)} className="cv-handle cv-handle-field cv-handle-code" />
            </Row>
          ))}
        </div>
      )}
    </div>
  );
}

/** The contract's code as a whole: its version, what it may ask the network for, and its policy. */
function CodeNodeImpl({ data }: NodeProps) {
  const { code, diff } = data as CodeNodeData;
  const select = useSelect();
  const status = diff?.code;
  const methods = codeMethods(code).length;
  return (
    <div className={`cv-entity cv-code ${nodeStatus(diff, status, false)}`}>
      <Handle type="source" position={Position.Right} id="out" className="cv-handle cv-handle-code" />
      <button
        type="button"
        className="cv-entity-head cv-code-head"
        onClick={(e) => {
          e.stopPropagation();
          select({ kind: 'code' });
        }}
      >
        <span className="cv-entity-name">
          <Mark status={status} />
          {code.name ?? 'contract code'}
        </span>
        <span className="cv-stereotype">«smart contract»</span>
      </button>
      <div className="cv-code-sub cv-muted">
        {methods} method{methods === 1 ? '' : 's'} in {code.modules.length} module{code.modules.length === 1 ? '' : 's'}
      </div>
      {code.runtime && (
        <div className="cv-entity-chips">
          <Chips chips={runtimeChips(code.runtime)} />
        </div>
      )}
      <div className="cv-section-head">the code may</div>
      <div className="cv-code-capabilities">
        {code.capabilities.length ? <Chips chips={capabilityChips(code)} /> : <span className="cv-muted">only compute</span>}
      </div>
      <div className="cv-code-section">
        <div className="cv-section-head">policy</div>
        {policyRows(code.policy).map((r) => (
          <div key={r.label} className="cv-code-policy">
            <span className="cv-muted">{r.label}</span>
            <span>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export const ModuleNode = memo(ModuleNodeImpl);
export const CodeNode = memo(CodeNodeImpl);
