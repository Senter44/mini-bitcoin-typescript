import { el, liveSummary } from './dom.js';
import { displayHex, plural } from '../lib/format.js';
import type { Segment } from '../lib/annotate.js';

// Every swatch is AA against the fixed navy panel; labels make colour optional.
const COLORS: Readonly<Record<string, string>> = {
  version: '#ffcb85', 'input-count': '#79dddb', 'previous-txid': '#a7c8ff', vout: '#ffb2d6',
  'script-length': '#d6b9ff', scriptSig: '#a9e8a0', sequence: '#f0df91', 'output-count': '#78d4f3',
  value: '#ffb49e', scriptPubKey: '#cadbff', locktime: '#d6e0e5', 'previous-block': '#a7c8ff',
  'merkle-root': '#a9e8a0', timestamp: '#ffb2d6', bits: '#d6b9ff', nonce: '#79dddb',
  SEQUENCE: '#ffcb85', length: '#d6b9ff', 'INTEGER r': '#ffb49e', 'INTEGER s': '#a9e8a0',
};
export const fieldColor = (field: string): string => COLORS[field] ?? '#edf1f3';

function fieldTable(segments: readonly Segment[]): HTMLElement {
  const body = el('tbody');
  for (const segment of segments) {
    body.append(el(
      'tr',
      {},
      el('th', { scope: 'row' }, segment.label),
      el('td', {}, `${segment.start}–${segment.end} (end exclusive)`),
      el('td', {}, segment.detail),
    ));
  }
  return el(
    'details',
    {},
    el('summary', {}, `Field list (${segments.length} ${plural(segments.length, 'field')})`),
    el(
      'div',
      { class: 'table-scroll', tabindex: '0', 'aria-label': 'Field list, scroll horizontally if needed' },
      el(
        'table',
        {},
        el('caption', {}, 'The same byte fields in reading order'),
        el('thead', {}, el(
          'tr',
          {},
          ...['Field', 'Byte offsets', 'Decoded meaning'].map(value => el('th', { scope: 'col' }, value)),
        )),
        body,
      ),
    ),
  );
}

function moveFieldFocus(event: KeyboardEvent, index: number, buttons: HTMLButtonElement[]): void {
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? buttons.length - 1
    : event.key === 'ArrowRight' ? (index + 1) % buttons.length
    : event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length : -1;
  if (next < 0) return;
  event.preventDefault();
  buttons.forEach(button => button.tabIndex = -1);
  buttons[next]!.tabIndex = 0;
  buttons[next]!.focus();
}

function fieldButtons(
  bytes: Uint8Array,
  segments: readonly Segment[],
  show: (segment: Segment) => void,
): HTMLButtonElement[] {
  const buttons: HTMLButtonElement[] = [];
  segments.forEach((segment, index) => {
    const button = el(
      'button',
      {
        type: 'button',
        class: 'byte-segment',
        tabindex: index === 0 ? '0' : '-1',
        'aria-label': `${segment.label}: bytes ${segment.start}–${segment.end}`,
      },
      displayHex(bytes.slice(segment.start, segment.end)).match(/../gu)?.join(' ') ?? '(empty)',
    );
    button.style.color = fieldColor(segment.field);
    button.addEventListener('mouseenter', () => show(segment));
    button.addEventListener('focus', () => show(segment));
    button.addEventListener('click', () => {
      buttons.forEach(item => item.tabIndex = -1);
      button.tabIndex = 0;
      show(segment);
    });
    button.addEventListener('keydown', event => moveFieldFocus(event, index, buttons));
    buttons.push(button);
  });
  return buttons;
}

function fieldLegend(segments: readonly Segment[]): HTMLElement {
  const fields = [...new Set(segments.map(segment => segment.field))];
  return el(
    'div',
    { class: 'byte-legend', 'aria-label': 'Byte field colour legend' },
    ...fields.map(field => {
      const item = el('span', {}, field);
      item.style.color = fieldColor(field);
      return item;
    }),
  );
}

/** Roving tab stop: one entry point for the byte viewer, arrows move between fields. */
export function byteViewer(bytes: Uint8Array, segments: readonly Segment[]): HTMLElement {
  const panel = el('div', {
    class: 'byte-panel', role: 'group', 'aria-label': 'Byte fields; use arrow keys to move',
  });
  const detail = el('div', { class: 'byte-detail' });
  const summary = liveSummary();
  const show = (segment: Segment): void => {
    detail.style.color = fieldColor(segment.field);
    detail.replaceChildren(
      el('strong', {}, segment.label),
      el('p', {}, `Bytes ${segment.start}–${segment.end} (end exclusive)`),
      el('p', {}, segment.detail),
    );
    const count = segment.end - segment.start;
    summary.textContent = `${segment.label} selected: ${count} ${plural(count, 'byte')}. Details updated.`;
  };
  panel.append(...fieldButtons(bytes, segments, show));
  if (segments[0]) show(segments[0]);
  return el(
    'div',
    {},
    el('div', { class: 'byte-grid' }, panel, detail),
    summary,
    fieldLegend(segments),
    fieldTable(segments),
  );
}
