import {
  blockHash,
  checkProofOfWork,
  bitsToTarget,
  hash256,
  serializeWithoutWitness,
  txid,
  serializeHeader,
} from '../../src/index.js';
import type { Block } from '../../src/index.js';
import { blocks } from '../fixtures.js';
import { merkleLevels } from '../lib/merkle-levels.js';
import type { MerkleNode } from '../lib/merkle-levels.js';
import { annotateHeader } from '../lib/annotate.js';
import { btc, displayHex, leadingZeroBits, plural } from '../lib/format.js';
import { el, section, seal, dataRow } from './dom.js';
import { byteViewer } from './bytes.js';
import { witnessBlockView } from './segwit.js';

function treeNode(node: MerkleNode, position: number): HTMLElement {
  const hex = displayHex(node.hash, true);
  return el(
    'div',
    { class: `tree-node${node.duplicate ? ' duplicate' : ''}`, title: hex },
    el('span', { class: 'node-index' }, node.duplicate ? `copy of ${position - 1}` : `#${position}`),
    el('code', {}, `${hex.slice(0, 8)}…${hex.slice(-6)}`),
    el('span', { class: 'sr-only' }, `Full hash: ${hex}`),
  );
}

function treeNodes(level: readonly MerkleNode[]): HTMLElement {
  const row = el('div', { class: 'tree-nodes' });
  if (level.length === 1) {
    row.append(treeNode(level[0]!, 0));
    return row;
  }
  for (let position = 0; position < level.length; position += 2) {
    row.append(el(
      'div',
      {
        class: 'tree-pair',
        role: 'group',
        'aria-label': `Pair ${position / 2 + 1}: #${position} and #${position + 1}`,
      },
      treeNode(level[position]!, position),
      treeNode(level[position + 1]!, position + 1),
    ));
  }
  return row;
}

function tree(block: Block): HTMLElement {
  const levels = merkleLevels(block.transactions.map(tx => hash256(serializeWithoutWitness(tx))));
  const diagram = el('div', { class: 'merkle-tree', 'aria-label': 'Merkle tree, leaves to root' });
  levels.forEach((level, index) => {
    const label = index === 0 ? 'Transaction hashes'
      : index === levels.length - 1 ? 'Merkle root' : `Level ${index}`;
    diagram.append(el('div', { class: 'tree-level' }, el('h4', {}, label), treeNodes(level)));
    if (index < levels.length - 1) {
      diagram.append(el('p', { class: 'tree-arrow' }, '↓ pair adjacent hashes · double SHA-256'));
    }
  });
  const status = el('p');
  seal(
    status,
    displayHex(levels.at(-1)![0]!.hash) === displayHex(block.header.merkleRoot),
    'Merkle root differs from header',
  );
  return el(
    'div',
    {},
    el('h3', {}, 'Every transaction, one root'),
    el(
      'p',
      {},
      'Read left to right in pairs. Odd levels copy their last hash. All labels use display hash order.',
    ),
    diagram,
    el('p', {}, 'Computed root compared with header:'),
    status,
  );
}

function transactions(block: Block): HTMLElement {
  const body = el('tbody', {}, ...block.transactions.map(tx => {
    const hash = txid(tx);
    return el(
      'tr',
      {},
      el('th', { scope: 'row' }, el('abbr', { title: hash }, `${hash.slice(0, 10)}…${hash.slice(-8)}`)),
      el('td', {}, String(tx.inputs.length)),
      el('td', {}, String(tx.outputs.length)),
      el('td', {}, btc(tx.outputs.reduce((sum, output) => sum + output.value, 0n))),
    );
  }));
  return el(
    'div',
    { class: 'table-scroll', tabindex: '0', 'aria-label': 'Transactions, scroll horizontally if needed' },
    el(
      'table',
      {},
      el('caption', {}, `${block.transactions.length} ${plural(block.transactions.length, 'transaction')}`),
      el('thead', {}, el(
        'tr',
        {},
        ...['Txid', 'Inputs', 'Outputs', 'Total out'].map(value => el('th', { scope: 'col' }, value)),
      )),
      body,
    ),
  );
}

function blockView(block: Block): HTMLElement {
  const hash = blockHash(block.header);
  const zeros = leadingZeroBits(BigInt(`0x${hash}`));
  const required = leadingZeroBits(bitsToTarget(block.header.bits));
  const status = el('p');
  seal(status, checkProofOfWork(block.header), 'Hash does not meet the header target');
  const fields = annotateHeader(serializeHeader(block.header));
  return el(
    'div',
    {},
    el('div', { class: 'scene-panel' }, dataRow('Block hash', hash)),
    el(
      'div',
      { class: 'header-fields scene-panel' },
      ...fields.map(field => dataRow(field.label, field.detail)),
    ),
    byteViewer(serializeHeader(block.header), fields),
    el('h3', {}, 'Proof of work'),
    el(
      'p',
      {},
      `${zeros} leading zero ${plural(zeros, 'bit')} · target needs at least ${required}; ` +
        'the full numeric target is also checked.',
    ),
    el('meter', {
      min: '0',
      max: '256',
      value: String(zeros),
      'aria-label': `${zeros} leading zero ${plural(zeros, 'bit')} out of 256`,
    }),
    status,
    transactions(block),
    witnessBlockView(block),
    tree(block),
  );
}

function wireBlockTabs(tabs: HTMLButtonElement[], select: (index: number) => void): void {
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', event => {
      const next = event.key === 'ArrowRight' ? (i + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0
        : event.key === 'End' ? tabs.length - 1 : -1;
      if (next >= 0) {
        event.preventDefault();
        select(next);
        tabs[next]!.focus();
      }
    });
  });
}

export function blocksSection(): HTMLElement {
  const content = el('div', { id: 'block-panel', role: 'tabpanel', tabindex: '0' });
  const tabs = blocks.map(fixture => el(
    'button',
    { type: 'button', role: 'tab', id: `block-tab-${fixture.height}`, 'aria-controls': 'block-panel' },
    `Block ${fixture.height.toLocaleString('en-US')}`,
  ));
  const select = (index: number): void => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(index === i));
      tab.tabIndex = index === i ? 0 : -1;
    });
    content.setAttribute('aria-labelledby', tabs[index]!.id);
    content.replaceChildren(blockView(blocks[index]!.block));
  };
  wireBlockTabs(tabs, select);
  select(0);
  return section(
    'blocks',
    '04',
    'Explore the chain',
    'Five real mainnet blocks. Follow the merkle trees, then inspect block 620,394\'s witness commitment.',
    el(
      'div',
      { class: 'card' },
      el('div', { role: 'tablist', 'aria-label': 'Block height', class: 'tabs' }, ...tabs),
      content,
    ),
  );
}
