import { useEffect, useRef, useState } from 'react';
import { contractFromFiles } from '../urlSource';

interface Props {
  /** `read` gives the parsed input, or throws what is wrong with it. */
  onApply: (read: () => unknown) => void;
  onClose: () => void;
  error?: string;
}

export function PasteContractModal({ onApply, onClose, error }: Props) {
  const [text, setText] = useState('');
  // Counts the picks of files, and the closing of the dialog: a read that is no longer the latest applies nothing.
  const pick = useRef(0);
  useEffect(
    () => () => {
      pick.current += 1;
    },
    [],
  );

  const openFiles = async (list: FileList) => {
    const mine = ++pick.current;
    const apply = (read: () => unknown) => {
      if (pick.current === mine) onApply(read);
    };
    try {
      const files = await Promise.all(
        [...list].map(async (f) => ({
          name: f.name,
          text: await f.text().catch(() => {
            throw new Error(`${f.name} could not be read.`);
          }),
        })),
      );
      apply(() => contractFromFiles(files));
    } catch (err) {
      apply(() => {
        throw err;
      });
    }
  };

  return (
    <div className="cv-modal-scrim" onClick={onClose}>
      <div className="cv-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Paste contract JSON">
        <div className="cv-modal-head">
          <h2>Paste or open contract JSON</h2>
          <button type="button" className="cv-inspector-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="cv-muted">
          Paste a full contract (with a <code>documentSchemas</code> block) or a bare{' '}
          <code>{'{ docType: { properties, indices } }'}</code> map. For a contract with code, open the JSON files of its package together (
          <code>contract.json</code>, <code>manifest.json</code>, <code>interface.json</code>, <code>build.json</code>), or paste its manifest.
          Nothing is sent anywhere: this is parsed locally. For a file on the web, put its link in the contract id box instead (or open{' '}
          <code>?url=&lt;link&gt;</code>).
        </p>
        <textarea
          className="cv-mono"
          value={text}
          spellCheck={false}
          placeholder='{ "testCase": { "properties": { … }, "indices": [ … ] } }'
          onChange={(e) => setText(e.target.value)}
        />
        {error && <p className="cv-error" role="alert">
            {error}
          </p>}
        <div className="cv-modal-actions">
          <button type="button" className="cv-primary" disabled={!text.trim()} onClick={() => onApply(() => JSON.parse(text) as unknown)}>
            Render
          </button>
          <label className="cv-file-button">
            Open files…
            <input
              type="file"
              accept=".json,application/json"
              multiple
              onChange={(e) => {
                if (e.target.files?.length) void openFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
