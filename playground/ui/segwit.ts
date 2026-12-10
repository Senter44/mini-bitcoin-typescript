import {
  bytesToHex, blockWeight, checkWitnessCommitment, witnessMerkleRoot, hash256, concat, verifySpend,
} from '../../src/index.js';
import type { Block, Transaction, TxOutput } from '../../src/index.js';
import { el, labeled, dataRow, seal, debounce, liveSummary } from './dom.js';
import { btc, parseBtc } from '../lib/format.js';

export function witnessBlockView(block: Block): HTMLElement {
  const root = witnessMerkleRoot(block);
  const coinbase = block.transactions[0]!;
  const stored = coinbase.outputs.filter(o => o.scriptPubKey.length >= 38
    && bytesToHex(o.scriptPubKey.slice(0, 6)) === '6a24aa21a9ed').at(-1);
  const reserved = coinbase.inputs[0]!.witness[0];
  const computed = reserved ? bytesToHex(hash256(concat(root, reserved))) : 'Not required (no witness)';
  const result = checkWitnessCommitment(block);
  const status = el('p');
  seal(status, result.ok, result.ok ? '' : result.reason);
  return el('div', { class: 'scene-panel' }, el('h3', {}, 'Witness commitment'),
    dataRow('Block weight', `${blockWeight(block)} WU`),
    dataRow('Witness merkle root (internal byte order)', bytesToHex(root)),
    dataRow('Stored', stored ? bytesToHex(stored.scriptPubKey.slice(6, 38)) : 'No commitment'),
    dataRow('Computed', computed), status);
}

function amountResults(tx: Transaction, prevouts: readonly TxOutput[], index: number, value: bigint) {
  const results = prevouts.map((prevout, i) =>
    verifySpend(tx, i, i === index ? { ...prevout, value } : prevout));
  const rows = results.map((result, i) => {
    const status = el('span');
    seal(status, result.ok, result.ok ? '' : result.reason);
    return el('p', {}, `Input ${i} (${tx.inputs[i]!.witness.length ? 'SegWit' : 'legacy'}) `, status);
  });
  return { rows, valid: results.filter(result => result.ok).length };
}

export function amountExperiment(tx: Transaction, prevouts: readonly TxOutput[]): HTMLElement {
  const picker = el('select', { id: 'spent-input' }, ...tx.inputs.map((input, i) =>
    el('option', { value: String(i) }, `Input ${i}: ${input.witness.length ? 'SegWit' : 'legacy'}`)));
  const amount = el('input', { id: 'spent-amount', inputmode: 'decimal', autocomplete: 'off' });
  const result = el('div');
  const summary = liveSummary();
  const reset = el('button', { type: 'button', class: 'secondary' }, 'Reset spent amount');
  const run = (): void => {
    try {
      const value = parseBtc(amount.value.trim());
      amount.removeAttribute('aria-invalid');
      const checked = amountResults(tx, prevouts, Number(picker.value), value);
      result.replaceChildren(...checked.rows);
      summary.textContent = `${checked.valid} of ${tx.inputs.length} signatures valid with supplied amounts.`;
    } catch (error) {
      amount.setAttribute('aria-invalid', 'true');
      const reason = error instanceof Error ? error.message : 'Invalid amount';
      result.replaceChildren(el('p', {}, reason));
      summary.textContent = reason;
    }
  };
  const load = (): void => {
    amount.value = btc(prevouts[Number(picker.value)]!.value).replace(' BTC', ''); run();
  };
  picker.addEventListener('change', load);
  reset.addEventListener('click', load);
  amount.addEventListener('input', debounce(run));
  load();
  return el('div', { class: 'forge' }, el('h3', {}, 'Change the spent amount'),
    el('p', {}, 'BIP 143 signs the input amount: changing it invalidates that SegWit input. ' +
      'Legacy signatures do not sign this amount and remain valid. Transaction bytes stay the same.'),
    labeled('Input to experiment with', picker), labeled('Spent output amount (BTC)', amount),
    reset, result, summary);
}
