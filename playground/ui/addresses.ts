import { ADDRESS_PRESETS, readAddress } from '../lib/addresses.js';
import type { AddressDetails } from '../lib/addresses.js';
import { el, section, labeled, debounce, dataRow, liveSummary } from './dom.js';

function addressView(match: AddressDetails): HTMLElement {
  return el('div', { class: 'scene-panel' },
    dataRow('Network', match.network),
    dataRow('Type', match.type),
    dataRow('Witness version', match.version === null ? 'Not applicable' : String(match.version)),
    dataRow(match.type === 'witness' ? 'Program' : 'Hash', match.payload),
    dataRow('scriptPubKey', match.scriptPubKey),
    dataRow('Checksum', match.checksum),
  );
}

function updateAddress(input: HTMLInputElement, output: HTMLElement, summary: HTMLElement): void {
  const result = readAddress(input.value);
  if (!result.ok) {
    input.setAttribute('aria-invalid', 'true');
    output.replaceChildren(el('p', { class: 'seal invalid' }, result.error));
    summary.textContent = result.error;
    return;
  }
  input.removeAttribute('aria-invalid');
  output.replaceChildren(...result.matches.map(addressView));
  if (result.matches.length > 1) {
    output.prepend(el('p', {}, 'Testnet and regtest share legacy prefixes; this string is valid on both.'));
  }
  summary.textContent = `Valid ${result.matches[0]!.type} address: ` +
    result.matches.map(match => match.network).join(' and ');
}

export function addressesSection(): HTMLElement {
  const input = el('input', {
    id: 'read-address', value: ADDRESS_PRESETS[0]!.address,
    autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
  });
  const output = el('div');
  const summary = liveSummary();
  const update = (): void => updateAddress(input, output, summary);
  input.addEventListener('input', debounce(update));
  const presets = ADDRESS_PRESETS.map(preset => {
    const button = el('button', { type: 'button', class: 'secondary' }, preset.label);
    button.addEventListener('click', () => {
      input.value = preset.address;
      update();
    });
    return button;
  });
  update();
  return section('addresses', '06', 'Read an address',
    'Decode legacy, SegWit and Taproot addresses on all three networks. Change a character to catch a typo.',
    el('div', { class: 'card' },
      el('div', { class: 'tabs' }, ...presets),
      labeled('Bitcoin address', input),
      output,
      summary,
      el('p', {}, 'The genesis and Hal Finney presets are P2PKH forms of their historic P2PK keys. ' +
        'Their original P2PK outputs have no address.'),
    ),
  );
}
