/** A button that is only an icon, for the lists that the page makes as it goes. */

/** `drawn` is one of the symbols in index.html. The words are for whoever cannot see it, or does not know it. */
export function iconButton(drawn: string, words: string): HTMLButtonElement {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.classList.add('icon');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#icon-${drawn}`);
  icon.append(use);
  const made = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: words, title: words });
  made.append(icon);
  return made;
}
