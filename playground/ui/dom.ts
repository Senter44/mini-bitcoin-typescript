type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  for (const child of children) {
    if (typeof child === 'string') {
      const text = document.createTextNode('');
      text.textContent = child;
      element.append(text);
    } else element.append(child);
  }
  return element;
}

export const textBytes = (value: string): Uint8Array => new TextEncoder().encode(value);

export function debounce(action: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(action, 150);
  };
}

export function liveSummary(): HTMLElement {
  return el('p', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true' });
}

export function section(
  id: string,
  number: string,
  title: string,
  description: string,
  ...children: Node[]
): HTMLElement {
  return el(
    'section',
    { id, 'aria-labelledby': `${id}-title` },
    el('p', { class: 'kicker' }, `Experiment ${number}`),
    el('h2', { id: `${id}-title` }, title),
    el('p', { class: 'intro' }, description),
    ...children,
  );
}

export function labeled(label: string, input: HTMLElement): HTMLElement {
  return el('div', { class: 'control' }, el('label', { for: input.id }, label), input);
}

export function dataRow(label: string, value: string): HTMLElement {
  return el('div', { class: 'data-row' }, el('span', { class: 'data-label' }, label), el('code', {}, value));
}

export function seal(target: HTMLElement, valid: boolean, reason = ''): void {
  target.className = `seal ${valid ? 'valid' : 'invalid'}`;
  target.textContent = valid ? '✓ valid' : `✗ invalid — ${reason}`;
}
