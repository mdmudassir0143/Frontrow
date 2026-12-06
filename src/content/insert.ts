// Put a draft into the site's comment/reply box. You still review it and press Post yourself.

/** Insert text at the end of a contenteditable box the way typing would, so the site's editor sees it. */
export async function insertIntoEditor(editor: HTMLElement, text: string): Promise<boolean> {
  editor.focus();
  await tick(60);
  const before = (editor.innerText || '').trim();
  // Caret to the end; keep anything you already typed.
  const sel = getSelection();
  sel?.selectAllChildren(editor);
  sel?.collapseToEnd();
  const piece = before ? ` ${text}` : text;
  document.execCommand('insertText', false, piece);
  await tick(250);
  const after = (editor.innerText || '').trim();
  // X's editor sometimes inserts twice the first time after the page loads: remove the extra copy.
  if (after === `${before}${piece}${piece}`.trim()) {
    const range = rangeForLast(editor, piece.length);
    if (range) {
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.execCommand('delete');
      await tick(150);
    }
  }
  // X's editor can also drop the last character(s): add back whatever is missing at the end.
  const expected = `${before}${piece}`.trim();
  const now = (editor.innerText || '').trim();
  if (now !== expected && expected.startsWith(now) && now.length >= before.length) {
    sel?.selectAllChildren(editor);
    sel?.collapseToEnd();
    document.execCommand('insertText', false, expected.slice(now.length));
    await tick(150);
  }
  const done = (editor.innerText || '').trim() === expected || (editor.innerText || '').includes(text.slice(0, Math.min(30, text.length)));
  editor.focus();
  return done;
}

function rangeForLast(root: HTMLElement, chars: number): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const last = nodes[nodes.length - 1];
  if (!last) return null;
  const range = document.createRange();
  range.setEnd(last, last.length);
  let remaining = chars;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.length >= remaining) { range.setStart(n, n.length - remaining); return range; }
    remaining -= n.length;
  }
  return null;
}

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait for an element to appear (e.g. the comment box after opening it). */
export async function waitFor<T extends Element>(find: () => T | null | undefined, ms = 3000): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const el = find();
    if (el) return el;
    await tick(100);
  }
  return null;
}
