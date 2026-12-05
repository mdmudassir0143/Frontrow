/** LinkedIn and X have their own dark mode, independent of the OS. Read it from the page. */
export function pageIsDark(): boolean {
  for (const el of [document.body, document.documentElement]) {
    const m = getComputedStyle(el).backgroundColor.match(/\d+(\.\d+)?/g);
    if (!m || (m[3] !== undefined && +m[3] === 0)) continue; // transparent: try the next one
    const [r, g, b] = m.map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
  }
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

/** What Frontrow should look like on this page: your choice, or the site's theme when on Auto. */
export function frontrowIsDark(pref: 'auto' | 'light' | 'dark'): boolean {
  return pref === 'auto' ? pageIsDark() : pref === 'dark';
}
