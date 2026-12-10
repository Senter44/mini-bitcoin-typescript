import { N, sha256, bytesToBigInt, publicKeyFromPrivate, encodePoint, bytesToHex } from '../../src/index.js';
import { el, section, labeled, debounce, textBytes, dataRow, liveSummary } from './dom.js';
import { keyAddresses } from '../lib/addresses.js';

function keyView(
  key: bigint,
  point: ReturnType<typeof publicKeyFromPrivate>,
  direct: boolean,
  compressed: string,
): Node[] {
  const derivation = direct
    ? 'Direct scalar d. With d = 1, Q is the generator G.'
    : 'Toy derivation: SHA-256(text) mod (N−1) + 1';
  const parity = point.y % 2n === 0n ? 'even' : 'odd';
  const addresses = keyAddresses(key);
  return [
    el('p', {}, derivation),
    dataRow('d (hex)', key.toString(16).padStart(64, '0')),
    dataRow('Q.x', point.x.toString(16).padStart(64, '0')),
    dataRow('Q.y', point.y.toString(16).padStart(64, '0')),
    el('p', {}, 'Compressed key · 33 bytes'),
    el('code', { class: 'key-bytes' }, el('mark', {}, compressed.slice(0, 2)), compressed.slice(2)),
    el('p', {}, `${compressed.slice(0, 2)} prefix: y is ${parity}. The remaining 32 bytes are x.`),
    dataRow('P2PKH (compressed)', addresses.legacy),
    dataRow('P2PKH (uncompressed)', addresses.uncompressed),
    dataRow('P2WPKH (SegWit)', addresses.segwit),
    el('p', { class: 'warning' }, 'Toy key: never fund it. Never type a real private key.'),
    dataRow('WIF (compressed)', addresses.wif),
  ];
}

export function keysSection(onKey: (key: bigint) => void): HTMLElement {
  const input = el('input', {
    id: 'key-words', value: 'mini bitcoin', autocomplete: 'off', spellcheck: 'false',
  });
  const output = el('div', { class: 'scene-panel' });
  const summary = liveSummary();
  const update = (): void => {
    const numeric = /^\d+$/u.test(input.value) ? BigInt(input.value) : 0n;
    const direct = numeric >= 1n && numeric < N;
    const key = direct ? numeric : bytesToBigInt(sha256(textBytes(input.value))) % (N - 1n) + 1n;
    const point = publicKeyFromPrivate(key);
    const compressed = bytesToHex(encodePoint(point));
    output.replaceChildren(...keyView(key, point, direct, compressed));
    summary.textContent = `Public key updated: compressed ${compressed.slice(0, 8)}…${compressed.slice(-4)}`;
    onKey(key);
  };
  input.addEventListener('input', debounce(update));
  update();
  return section(
    'keys',
    '01',
    'A secret becomes a point',
    'Try 1 to see the generator. Try words to make an educational key.',
    el(
      'div',
      { class: 'card' },
      labeled('Toy words or a whole-number private scalar', input),
      output,
      summary,
    ),
  );
}
