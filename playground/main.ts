import './styles.css';
import { el } from './ui/dom.js';
import { keysSection } from './ui/keys.js';
import { signSection } from './ui/sign.js';
import { transactionsSection } from './ui/transactions.js';
import { blocksSection } from './ui/blocks.js';
import { miningSection } from './ui/mining.js';
import { addressesSection } from './ui/addresses.js';
import { journeySection } from './ui/journey.js';
import { upgradeSection } from './ui/upgrade.js';
import { difficultySection } from './ui/difficulty.js';
import { taprootSection } from './ui/taproot.js';
import { timelocksSection } from './ui/timelocks.js';
import { htlcSection } from './ui/htlc.js';

function themeButton(): HTMLButtonElement {
  const button = el('button', {
    type: 'button', class: 'theme-toggle', 'aria-label': 'Dark theme', 'aria-pressed': 'false',
  });
  const preference = matchMedia('(prefers-color-scheme: dark)');
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem('mini-bitcoin-theme');
  } catch { /* Sandboxed storage may be unavailable. */ }
  const apply = (dark: boolean): void => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    button.setAttribute('aria-pressed', String(dark));
    button.textContent = dark ? '☀ Light' : '☾ Dark';
  };
  apply(chosen === 'dark' || (chosen !== 'light' && preference.matches));
  button.addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    chosen = dark ? 'dark' : 'light';
    apply(dark);
    try {
      localStorage.setItem('mini-bitcoin-theme', chosen);
    } catch { /* The current page still keeps the choice. */ }
  });
  preference.addEventListener('change', () => {
    if (chosen === null) apply(preference.matches);
  });
  return button;
}

function topbar(): HTMLElement {
  const links = [
    ['keys', 'Keys'], ['sign', 'Sign'], ['transaction', 'Transaction'],
    ['blocks', 'Blocks'], ['mine', 'Mine'], ['addresses', 'Addresses'], ['journey', 'Journey'],
    ['upgrade', 'Upgrade'], ['difficulty', 'Difficulty'], ['taproot', 'Taproot'],
    ['timelocks', 'Time locks'], ['htlc', 'Scripts & HTLCs'],
  ] as const;
  return el(
    'header',
    { class: 'topbar' },
    el(
      'a',
      { href: '#main', class: 'brand' },
      el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '₿'),
      'Mini Bitcoin Lab',
    ),
    el(
      'nav',
      { 'aria-label': 'Experiments' },
      ...links.map(([id, title]) => el('a', { href: `#${id}` }, title)),
    ),
    themeButton(),
  );
}

function hero(): HTMLElement {
  return el(
    'div',
    { class: 'hero' },
    el('p', { class: 'kicker' }, 'A hands-on protocol notebook'),
    el('h1', {}, 'Small code.', el('br'), 'Real Bitcoin.'),
    el(
      'p',
      { class: 'hero-copy' },
      'Everything here runs the TypeScript in src/: no crypto library does the math',
    ),
    el('p', { class: 'warning' }, 'Educational, variable-time code. Never type a real private key'),
    el(
      'div',
      { class: 'hero-tags' },
      el('span', {}, 'Handwritten hashes'),
      el('span', {}, 'Real mainnet fixtures'),
      el('span', {}, 'Offline by design'),
    ),
  );
}

function mount(): void {
  const sign = signSection();
  const keys = keysSection(sign.setKey);
  document.getElementById('app')!.append(
    topbar(),
    el(
      'main',
      { id: 'main' },
      hero(),
      keys,
      sign.element,
      transactionsSection(),
      blocksSection(),
      miningSection(),
      addressesSection(),
      journeySection(),
      upgradeSection(),
      difficultySection(),
      taprootSection(),
      timelocksSection(),
      htlcSection(),
    ),
    el(
      'footer',
      {},
      'Mini Bitcoin Lab · TypeScript, BigInt, and curiosity. ' +
        'Educational signature checks are not full consensus validation.',
    ),
  );
}
mount();
