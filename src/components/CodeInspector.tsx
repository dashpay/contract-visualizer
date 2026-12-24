import type { ReactNode } from 'react';
import {
  bucketRows,
  callersText,
  CAPABILITIES,
  capabilityChips,
  CODE_BOOK,
  codeMethods,
  depositsText,
  methodChips,
  missingCapabilities,
  moduleSizeText,
  namedTypes,
  policyRows,
  runtimeChips,
  signatureText,
  timeText,
  typeText,
  unitsText,
  type CodeSignature,
  type ContractCode,
} from '../model/code';
import { formatDuration } from '../model/describe';
import type { Selection } from '../flow/selection';
import { ChipList, Section } from './InspectorPanel';
import { JsonView } from './JsonView';

function Rows({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="cv-constraints">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SignatureView({ signature }: { signature: CodeSignature | undefined }) {
  if (!signature) {
    return <p className="cv-muted">Its arguments are not known: the network stores only the name. The interface.json of the package has them.</p>;
  }
  const named = namedTypes(signature);
  return (
    <>
      <Section title="arguments">
        {signature.arguments.length ? (
          <Rows rows={signature.arguments.map((a) => [a.name, <code>{typeText(a.type)}</code>])} />
        ) : (
          <p className="cv-muted">none</p>
        )}
      </Section>
      <Section title="returns">
        <p>
          <code>{typeText(signature.returns)}</code>
        </p>
      </Section>
      {named.length > 0 && (
        <Section title="types">
          <ul className="cv-explain">
            {named.map((t) => (
              <li key={t.name}>
                <code>{t.name}</code> <span className="cv-muted cv-mono">{t.members.join(', ')}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function CodeView({ code }: { code: ContractCode }) {
  const missing = missingCapabilities(code);
  const buckets = bucketRows(code);
  const methods = codeMethods(code);
  const about: Array<[string, ReactNode]> = [];
  if (code.runtime?.lastVersion !== undefined) about.push(['version', `${code.runtime.version} of ${code.runtime.lastVersion}`]);
  if (code.protocolVersion !== undefined) about.push(['built for protocol', code.protocolVersion]);
  if (code.abiVersion !== undefined) about.push(['ABI version', code.abiVersion]);
  if (code.manifestHash) about.push(['manifest hash', <span className="cv-mono cv-break">{code.manifestHash}</span>]);
  return (
    <>
      <h2>{code.name ?? 'contract code'}</h2>
      <p className="cv-muted">
        WebAssembly every validator runs · {methods.length} methods in {code.modules.length} module{code.modules.length === 1 ? '' : 's'}{' '}
        <a href={`${CODE_BOOK}overview.md`} target="_blank" rel="noreferrer" className="cv-book">
          book ↗
        </a>
      </p>
      {code.runtime && <ChipList chips={runtimeChips(code.runtime)} />}
      <Rows rows={about} />
      <Section title="the code may">
        <ChipList chips={capabilityChips(code)} />
        {missing.length > 0 && (
          <p className="cv-muted">
            The network refuses anything else: it cannot {missing.map((c) => CAPABILITIES[c].can).join('; ')}.
          </p>
        )}
      </Section>
      <Section title="policy">
        <Rows rows={policyRows(code).map((r) => [r.label, r.value])} />
      </Section>
      {buckets.length > 0 && (
        <Section title={code.runtime?.more.includes('buckets') ? `the first ${buckets.length} buckets` : 'buckets'}>
          <Rows
            rows={buckets.map((b) => [b.bucket, b.credits ?? (b.from.length ? `from ${b.from.join(', ')}` : '')])}
          />
        </Section>
      )}
      {code.runtime && code.runtime.jobs.length > 0 && (
        <Section title={code.runtime.more.includes('jobs') ? `the first ${code.runtime.jobs.length} scheduled calls` : 'scheduled calls'}>
          <ul className="cv-explain">
            {code.runtime.jobs.map((j) => (
              <li key={j.id}>
                <code>{j.method}</code>
                {j.dueAtMs !== undefined ? ` at ${timeText(j.dueAtMs)}` : ''}
                {j.periodMs ? `, every ${formatDuration(j.periodMs / 1000)}` : ''}, paid from <code>{j.payerBucket}</code>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="methods">
        <ul className="cv-explain">
          {methods.map((m) => (
            <li key={m.name}>
              <code>{m.name}</code> <span className="cv-muted cv-mono">{signatureText(m.signature)}</span>
            </li>
          ))}
        </ul>
      </Section>
      <JsonView value={code.manifest} title="JSON of the manifest" />
    </>
  );
}

/** Details of a contract's code, or of one of its parts. */
export function CodeInspector({ selection, code }: { selection: NonNullable<Selection>; code: ContractCode }) {
  if (selection.kind === 'code') return <CodeView code={code} />;

  if (selection.kind === 'module') {
    const { module } = selection;
    const size = moduleSizeText(module);
    const users = code.modules.filter((m) => m.dependencies.includes(module.name)).map((m) => m.name);
    return (
      <>
        <h2 className="cv-mono">{module.name}</h2>
        <p className="cv-muted">
          code module{size ? ` · ${size}` : ''}{' '}
          <a href={`${CODE_BOOK}writing-a-contract.md#modules-and-other-contracts`} target="_blank" rel="noreferrer" className="cv-book">
            book ↗
          </a>
        </p>
        <Rows
          rows={[
            ['calls', module.dependencies.join(', ') || 'no other module'],
            ['called by', users.join(', ') || 'no other module'],
            ['methods', module.methods.length],
            ['predicates', module.predicates.length],
          ]}
        />
        <Section title="SHA-256">
          <p className="cv-mono cv-break">{module.hash}</p>
          <p className="cv-muted">The same source and toolchain give the same bytes, so this hash is what to compare a deployed contract by.</p>
        </Section>
      </>
    );
  }

  if (selection.kind === 'method') {
    const { method } = selection;
    return (
      <>
        <h2 className="cv-mono">{method.name}</h2>
        <p className="cv-muted">method · module {method.module}</p>
        <Rows
          rows={[
            ['who may call it', callersText(method.callers)],
            ['a call may hand it', depositsText(method.deposits) ?? 'nothing'],
          ]}
        />
        <ChipList chips={methodChips(method)} />
        <SignatureView signature={method.signature} />
      </>
    );
  }

  if (selection.kind === 'function') {
    return (
      <>
        <h2 className="cv-mono">{selection.fn.name}</h2>
        <p className="cv-muted">function of the module {selection.fn.module}, which only the other modules of this version call</p>
        <SignatureView signature={selection.fn.signature} />
      </>
    );
  }

  if (selection.kind === 'predicate') {
    const { predicate: p } = selection;
    return (
      <>
        <h2 className="cv-mono">{p.export}</h2>
        <p className="cv-muted">predicate · module {p.module}</p>
        <p>
          Decides whether a user may {p.actions.join(', ')} a <code>{p.documentType}</code> document, as a part of the user's own transaction. It reads
          and never writes; an error refuses the write.{' '}
          <a href={`${CODE_BOOK}writing-a-contract.md#deciding-what-users-write`} target="_blank" rel="noreferrer" className="cv-book">
            book ↗
          </a>
        </p>
        <Rows rows={[['the writer pays up to', unitsText(p.maxUnits)]]} />
        <p className="cv-muted">The contract's own writes are not judged, and nor are the actions of moderators or the expiry of a document.</p>
      </>
    );
  }
  return null;
}
