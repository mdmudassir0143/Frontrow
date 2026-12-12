import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Plus, X as XIcon } from 'lucide-react';
import { cx } from './ui';

export type OptionGroup = { group: string; items: string[] };

/**
 * A searchable multi-select dropdown. Picks show as chips; type to filter, Enter to pick or add your
 * own, Backspace on an empty box removes the last chip. The value is a plain string (comma- or
 * line-separated) so it stores and prompts exactly like the text fields it replaces.
 */
export function MultiSelect({ id, value, onChange, options, sep = 'comma', placeholder = 'Choose or type your own', invalid, max }: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: (string | OptionGroup)[];
  /** How picks are stored: "a, b" or one per line. */
  sep?: 'comma' | 'line';
  placeholder?: string;
  invalid?: boolean;
  /** Most picks allowed (pillars: 5). */
  max?: number;
}) {
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const selected = useMemo(() => split(value, sep), [value, sep]);
  const has = (x: string) => selected.some((s) => s.toLowerCase() === x.toLowerCase());
  const full = !!max && selected.length >= max;

  // Options grouped, filtered by what you type; your own picks that aren't options are listed too.
  const groups = useMemo(() => {
    const norm: OptionGroup[] = [];
    const loose = options.filter((o): o is string => typeof o === 'string');
    if (loose.length) norm.push({ group: '', items: loose });
    norm.push(...options.filter((o): o is OptionGroup => typeof o !== 'string'));
    const known = new Set(norm.flatMap((g) => g.items.map((i) => i.toLowerCase())));
    const custom = selected.filter((s) => !known.has(s.toLowerCase()));
    if (custom.length) norm.unshift({ group: 'Yours', items: custom });
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    return norm
      .map((g) => ({ ...g, items: g.items.filter((i) => {
        const k = i.toLowerCase();
        if (seen.has(k) || (q && !k.includes(q))) return false;
        seen.add(k);
        return true;
      }) }))
      .filter((g) => g.items.length);
  }, [options, selected, query]);

  const typed = clean(query, sep);
  const canAdd = !!typed && !has(typed) && !groups.some((g) => g.items.some((i) => i.toLowerCase() === typed.toLowerCase()));
  // Keyboard order: "Add …" first (when shown), then the options as listed.
  const flat = [...(canAdd ? [`\u0000${typed}`] : []), ...groups.flatMap((g) => g.items)];

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, listId]);

  const commit = (items: string[]) => onChange(items.join(sep === 'line' ? '\n' : ', '));
  const toggle = (item: string) => {
    if (has(item)) commit(selected.filter((s) => s.toLowerCase() !== item.toLowerCase()));
    else if (!full) commit([...selected, item]);
  };
  const pick = (entry: string) => {
    if (entry.startsWith('\u0000')) { if (!full) commit([...selected, entry.slice(1)]); setQuery(''); }
    else toggle(entry);
    input.current?.focus();
  };

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(flat.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && flat[active]) pick(flat[active]);
      else if (typed) pick(`\u0000${typed}`);
      else setOpen(true);
    } else if (e.key === ',' && sep === 'comma' && typed) { e.preventDefault(); pick(has(typed) ? typed : `\u0000${typed}`); }
    else if (e.key === 'Backspace' && !query && selected.length) commit(selected.slice(0, -1));
    else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
    else if (e.key === 'Tab') setOpen(false);
  }

  let n = canAdd ? 1 : 0; // running index for ids while rendering groups
  return (
    <div ref={wrap} className="relative">
      <div
        onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus(); setOpen(true); } }}
        className={cx(
          'flex min-h-[42px] w-full cursor-text flex-wrap items-center gap-1.5 rounded-[10px] border bg-surface py-1.5 pr-9 pl-2 transition-colors',
          open ? 'border-ink-3' : invalid ? 'border-amber/70' : 'border-rule hover:border-ink-3',
        )}
      >
        <AnimatePresence initial={false}>
          {selected.map((s) => (
            <motion.span
              key={s}
              layout
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.12 }}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-ember-soft py-1 pr-1 pl-2 text-[12.5px] font-medium text-ember"
            >
              <span className="truncate">{s}</span>
              <button
                type="button"
                aria-label={`Remove ${s}`}
                onClick={() => toggle(s)}
                className="grid size-4 place-items-center rounded hover:bg-ember/15"
              >
                <XIcon size={11} strokeWidth={2.5} />
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && flat.length ? `${listId}-${active}` : undefined}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder={selected.length ? (full ? `Up to ${max}` : 'Add more…') : placeholder}
          className="h-7 min-w-[120px] flex-1 bg-transparent px-1 text-[14px] text-ink placeholder:text-ink-3 focus:outline-none"
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? 'Close options' : 'Show options'}
          onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); input.current?.focus(); }}
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-sunk hover:text-ink"
        >
          <ChevronDown size={15} className={cx('transition-transform duration-150', open && 'rotate-180')} />
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.ul
            id={listId}
            role="listbox"
            aria-multiselectable
            initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.12 }}
            className="absolute z-40 mt-1.5 max-h-[300px] w-full overflow-auto rounded-xl border border-rule bg-surface p-1.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,.35)]"
          >
            {canAdd && (
              <li
                id={`${listId}-0`}
                role="option"
                aria-selected={false}
                onMouseDown={(e) => { e.preventDefault(); pick(`\u0000${typed}`); }}
                onMouseEnter={() => setActive(0)}
                className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13.5px]', active === 0 && 'bg-sunk')}
              >
                <Plus size={14} className="text-ember" /> Add “<span className="font-medium">{typed}</span>”
              </li>
            )}
            {groups.map((g) => (
              <li key={g.group || '_'} role="presentation">
                {g.group && <div className="kicker px-2.5 pt-2.5 pb-1">{g.group}</div>}
                <ul role="presentation">
                  {g.items.map((item) => {
                    const i = n++;
                    const on = has(item);
                    const off = !on && full;
                    return (
                      <li
                        key={item}
                        id={`${listId}-${i}`}
                        role="option"
                        aria-selected={on}
                        aria-disabled={off}
                        onMouseDown={(e) => { e.preventDefault(); if (!off) pick(item); }}
                        onMouseEnter={() => setActive(i)}
                        className={cx(
                          'flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[13.5px]',
                          off ? 'cursor-not-allowed text-ink-3' : 'cursor-pointer',
                          active === i && !off && 'bg-sunk',
                        )}
                      >
                        <span className={cx(on && 'font-medium')}>{item}</span>
                        {on && <Check size={14} className="shrink-0 text-ember" />}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
            {!flat.length && <li className="px-2.5 py-2 text-[13px] text-ink-3">No matches</li>}
            {full && <li className="px-2.5 pt-2 pb-1 text-[12px] text-ink-3">You've picked {max}. Remove one to choose another.</li>}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function split(v: string, sep: 'comma' | 'line') {
  return v.split(sep === 'line' ? /\n+/ : /[,\n;]+/).map((x) => x.trim()).filter(Boolean);
}

/** One pick: no separators inside it, so it stores and reads back as one item. */
function clean(q: string, sep: 'comma' | 'line') {
  return (sep === 'comma' ? q.replace(/[,;]/g, ' ') : q).replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * One-click starters for a free-text field. A template's first [blank] is selected after inserting,
 * so you can type straight over it.
 */
export function Starters({ targetId, items, value, onChange, label = 'Try a template' }: {
  targetId: string; items: { label: string; text: string }[]; value: string; onChange: (v: string) => void; label?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] text-ink-3">{label}:</span>
      {items.map(({ label: name, text: t }) => (
        <button
          key={name}
          title={t}
          type="button"
          onClick={() => {
            const cur = value.trim();
            const next = !cur ? t : `${cur}\n${t}`;
            onChange(next);
            requestAnimationFrame(() => {
              const el = document.getElementById(targetId) as HTMLTextAreaElement | HTMLInputElement | null;
              if (!el) return;
              el.focus();
              const start = next.indexOf('[', next.length - t.length);
              const end = start >= 0 ? next.indexOf(']', start) + 1 : next.length;
              el.setSelectionRange(start >= 0 ? start : next.length, start >= 0 ? end : next.length);
            });
          }}
          className="rounded-full border border-rule px-2.5 py-1 text-[12px] text-ink-2 transition-colors hover:border-ink-3 hover:text-ink"
        >
          {name}
        </button>
      ))}
    </div>
  );
}
