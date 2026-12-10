import { hexToBytes, parseTransaction, verifyInput, serializeTransaction, txid } from '../../src/index.js';
import type { Transaction } from '../../src/index.js';
import { wtxid, weight, vsize } from '../../src/index.js';
import { amountExperiment } from './segwit.js';
import { spends } from '../fixtures.js';
import { annotateTransaction } from '../lib/annotate.js';
import { btc, parseBtc, plural } from '../lib/format.js';
import { byteViewer } from './bytes.js';
import { el, section, labeled, debounce, seal, dataRow, liveSummary } from './dom.js';

type TransactionPanels = Readonly<{
  picker: HTMLSelectElement;
  amount: HTMLInputElement;
  reset: HTMLButtonElement;
  baseline: HTMLElement;
  forged: HTMLElement;
  anatomy: HTMLElement;
  changedBytes: HTMLElement;
  summary: HTMLElement;
  spentAmount: HTMLElement;
}>;

function verifications(tx: Transaction, choice: number): Readonly<{ element: HTMLElement; summary: string }> {
  const list = el('div');
  let valid = 0;
  const inputs = spends[choice]!.inputs;
  for (const input of inputs) {
    const result = verifyInput(tx, input.index, parseTransaction(hexToBytes(input.prevRawHex)).tx);
    const status = el('span');
    seal(status, result.ok, result.ok ? '' : result.reason);
    if (result.ok) valid++;
    list.append(el('p', {}, `Input ${input.index} `, status));
  }
  return {
    element: list,
    summary: `${valid} of ${inputs.length} ${plural(inputs.length, 'signature')} valid.`,
  };
}

function forgeTransaction(ui: TransactionPanels, tx: Transaction, choice: number): void {
  ui.changedBytes.replaceChildren(el('summary', {}, 'Inspect the edited transaction bytes'));
  try {
    const value = parseBtc(ui.amount.value.trim());
    ui.amount.removeAttribute('aria-invalid');
    const edited = { ...tx, outputs: tx.outputs.map((output, i) => i === 0 ? { ...output, value } : output) };
    const result = verifications(edited, choice);
    ui.forged.replaceChildren(
      el(
        'p',
        {},
        value === tx.outputs[0]!.value
          ? 'Original amount: signatures remain valid.'
          : 'Output 0 changed: SIGHASH_ALL commits to every output.',
      ),
      result.element,
    );
    const bytes = serializeTransaction(edited);
    ui.changedBytes.append(byteViewer(bytes, annotateTransaction(bytes)));
    ui.summary.textContent = `Transaction checked: ${result.summary}`;
  } catch (error) {
    ui.amount.setAttribute('aria-invalid', 'true');
    const status = el('p');
    const reason = error instanceof Error ? error.message : 'Invalid amount';
    seal(status, false, reason);
    ui.forged.replaceChildren(status);
    ui.summary.textContent = `Invalid amount: ${reason}`;
  }
}

function wireTransactions(ui: TransactionPanels): void {
  let choice = 0;
  let tx = parseTransaction(hexToBytes(spends[0]!.rawHex)).tx;
  const forge = (): void => forgeTransaction(ui, tx, choice);
  const load = (): void => {
    choice = Number(ui.picker.value);
    tx = parseTransaction(hexToBytes(spends[choice]!.rawHex)).tx;
    const bytes = serializeTransaction(tx);
    ui.anatomy.replaceChildren(
      el('div', { class: 'scene-panel' }, dataRow('Original txid', txid(tx)),
        dataRow('Original wtxid', wtxid(tx)),
        dataRow('Size / weight / virtual size', `${bytes.length} bytes / ${weight(tx)} WU / ${vsize(tx)} vB`),
        el('p', {}, 'Witness bytes cost 1 weight unit; other bytes cost 4. ' +
          'Virtual size is weight / 4, rounded up.')),
      byteViewer(bytes, annotateTransaction(bytes)),
    );
    ui.baseline.replaceChildren(el('h3', {}, 'Original signatures'), verifications(tx, choice).element);
    const prevouts = spends[choice]!.inputs.map(input => {
      const prev = parseTransaction(hexToBytes(input.prevRawHex)).tx;
      return prev.outputs[tx.inputs[input.index]!.vout]!;
    });
    ui.spentAmount.replaceChildren(amountExperiment(tx, prevouts));
    ui.amount.value = btc(tx.outputs[0]!.value).replace(' BTC', '');
    forge();
  };
  ui.picker.addEventListener('change', load);
  ui.amount.addEventListener('input', debounce(forge));
  ui.reset.addEventListener('click', () => {
    ui.amount.value = btc(tx.outputs[0]!.value).replace(' BTC', '');
    forge();
  });
  load();
}

function transactionView(ui: TransactionPanels): HTMLElement {
  return section(
    'transaction',
    '03',
    'Take a real transaction apart',
    'Historic and SegWit spends. Explore the original bytes, then change an output ' +
      'and ask the real verifier to check again.',
    el(
      'div',
      { class: 'card' },
      labeled('Historic transaction', ui.picker),
      ui.anatomy,
      ui.baseline,
      ui.spentAmount,
      el(
        'div',
        { class: 'forge' },
        el('h3', {}, 'Forge it'),
        labeled('Output 0 amount (BTC)', ui.amount),
        ui.reset,
        ui.forged,
        ui.summary,
        ui.changedBytes,
      ),
    ),
  );
}

export function transactionsSection(): HTMLElement {
  const ui: TransactionPanels = {
    picker: el(
      'select',
      { id: 'spend-picker' },
      ...spends.map((spend, i) => el('option', { value: String(i) }, spend.label)),
    ),
    amount: el('input', { id: 'forge-amount', inputmode: 'decimal', autocomplete: 'off' }),
    reset: el('button', { type: 'button', class: 'secondary' }, 'Reset amount'),
    baseline: el('div'),
    forged: el('div'),
    anatomy: el('div'),
    changedBytes: el('details', {}, el('summary', {}, 'Inspect the edited transaction bytes')),
    summary: liveSummary(),
    spentAmount: el('div'),
  };
  wireTransactions(ui);
  return transactionView(ui);
}
