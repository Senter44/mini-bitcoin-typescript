import {
  N,
  sign,
  verify,
  sha256,
  publicKeyFromPrivate,
  encodeDER,
  bytesToHex,
  isLowS,
} from '../../src/index.js';
import type { Signature } from '../../src/index.js';
import { plural } from '../lib/format.js';
import { el, section, labeled, debounce, textBytes, dataRow, seal } from './dom.js';
import { byteViewer } from './bytes.js';

function derView(signature: Signature): HTMLElement {
  const bytes = encodeDER(signature);
  const rEnd = 4 + bytes[3]!;
  const parts = [
    [0, 1, 'SEQUENCE', 'SEQUENCE'],
    [1, 2, 'length', 'Sequence length'],
    [2, rEnd, 'INTEGER r', 'INTEGER r'],
    [rEnd, bytes.length, 'INTEGER s', 'INTEGER s'],
  ] as const;
  return byteViewer(bytes, parts.map(([start, end, field, label]) => ({
    start,
    end,
    field,
    label,
    detail: label === 'SEQUENCE' ? '0x30: DER sequence tag'
      : label === 'Sequence length' ? `${bytes[1]} content ${plural(bytes[1]!, 'byte')}`
      : `${label}: tag 02, byte length, then the positive big-endian integer (with sign padding if needed)`,
  })));
}

type SignPanels = Readonly<{
  message: HTMLTextAreaElement;
  edited: HTMLTextAreaElement;
  other: HTMLInputElement;
  result: HTMLElement;
  output: HTMLElement;
}>;

function signView(ui: SignPanels): HTMLElement {
  return section(
    'sign',
    '02',
    'Sign it. Then change it.',
    'A deterministic signature binds a message to the key above. ' +
      'Even one changed character breaks the check.',
    el(
      'div',
      { class: 'grid' },
      el('div', { class: 'card' }, labeled('Message to sign', ui.message), ui.output),
      el(
        'div',
        { class: 'card' },
        el('h3', {}, 'Verifier'),
        labeled('Editable message to verify', ui.edited),
        el('label', { class: 'switch', for: 'other-key' }, ui.other, "Use someone else's key"),
        ui.result,
      ),
    ),
  );
}

export function signSection(): Readonly<{ element: HTMLElement; setKey: (value: bigint) => void }> {
  const message = el('textarea', { id: 'sign-message', rows: '2' }, 'hello bitcoin');
  const edited = el('textarea', { id: 'verify-message', rows: '2' }, 'hello bitcoin');
  const other = el('input', { id: 'other-key', type: 'checkbox', role: 'switch' });
  const result = el('div', { 'aria-live': 'polite', role: 'status' });
  const output = el('div');
  let key = 1n;
  let signature = sign(sha256(textBytes(message.value)), key);
  const check = (): void => {
    const q = publicKeyFromPrivate(other.checked ? key % (N - 1n) + 1n : key);
    seal(
      result,
      verify(signature, sha256(textBytes(edited.value)), q),
      'Signature does not match this message and public key',
    );
  };
  const update = (): void => {
    const hash = sha256(textBytes(message.value));
    signature = sign(hash, key);
    edited.value = message.value;
    output.replaceChildren(
      el(
        'div',
        { class: 'scene-panel' },
        dataRow('SHA-256(message)', bytesToHex(hash)),
        dataRow('r', signature.r.toString(16)),
        dataRow('s', signature.s.toString(16)),
      ),
      el('p', { class: 'valid' }, isLowS(signature) ? 'low-s ✓' : 'high-s'),
      derView(signature),
    );
    check();
  };
  message.addEventListener('input', debounce(update));
  edited.addEventListener('input', debounce(check));
  other.addEventListener('change', debounce(check));
  update();
  return {
    element: signView({ message, edited, other, result, output }),
    setKey(value: bigint): void {
      key = value;
      update();
    },
  };
}
