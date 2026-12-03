import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Loader2 } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'ember' | 'quiet' | 'ghost' | 'danger';

export function Button({ variant = 'quiet', busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-ink text-paper hover:-translate-y-px active:translate-y-0',
    ember: 'bg-ember text-ember-ink hover:-translate-y-px active:translate-y-0 shadow-[0_6px_20px_-10px_var(--color-ember)]',
    quiet: 'bg-surface text-ink border border-rule hover:border-ink-3',
    ghost: 'text-ink-2 hover:text-ink hover:bg-sunk',
    danger: 'bg-err text-paper hover:-translate-y-px',
  };
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx(
        'inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium whitespace-nowrap',
        'transition-[transform,background-color,border-color,color] duration-150 ease-out-soft',
        'disabled:pointer-events-none disabled:opacity-45',
        styles[variant],
        className,
      )}
    >
      {busy && <Loader2 size={14} className="animate-spin" />}
      {children}
    </button>
  );
}

export function CopyButton({ text, onCopied, label = 'Copy', variant = 'primary' }: { text: string; onCopied?: () => void; label?: string; variant?: Variant }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant={done ? 'ember' : variant}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        onCopied?.();
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
      {done ? 'Copied' : label}
    </Button>
  );
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ember' | 'moss' | 'amber' }) {
  const t = {
    neutral: 'bg-sunk text-ink-2',
    ember: 'bg-ember-soft text-ember',
    moss: 'bg-moss-soft text-moss',
    amber: 'bg-amber-soft text-amber',
  }[tone];
  return <span className={cx('inline-flex h-[22px] items-center rounded-md px-2 font-mono text-[10.5px] uppercase tracking-[0.06em]', t)}>{children}</span>;
}

export function PlatformMark({ platform, size = 18 }: { platform: 'linkedin' | 'x'; size?: number }) {
  return platform === 'x' ? (
    <span title="X" style={{ width: size, height: size }} className="inline-grid shrink-0 place-items-center rounded-[5px] bg-ink text-paper">
      <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="currentColor" aria-hidden><path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.2h1.7L7.4 4.74H5.58L16.67 19.2Z" /></svg>
    </span>
  ) : (
    <span title="LinkedIn" style={{ width: size, height: size }} className="inline-grid shrink-0 place-items-center rounded-[5px] bg-linkedin text-white">
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="currentColor" aria-hidden><path d="M6.94 8.5H3.56V20h3.38V8.5ZM5.25 3A1.97 1.97 0 1 0 5.25 7a1.97 1.97 0 0 0 0-3.94ZM20.44 13.4c0-3.1-1.66-5.15-4.5-5.15-1.6 0-2.62.86-3.06 1.65V8.5H9.5V20h3.38v-6.1c0-1.6.6-2.73 2.03-2.73 1.38 0 1.95 1.07 1.95 2.73V20h3.38l.2-6.6Z" /></svg>
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-ember' : 'bg-rule')}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 600, damping: 38 }}
        className={cx('absolute top-[3px] size-4 rounded-full bg-surface shadow-sm', checked ? 'right-[3px]' : 'left-[3px]')}
      />
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-[12px] leading-snug text-ink-3">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-[10px] border border-rule bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-ink-3 transition-colors focus:border-ink-3 focus:outline-none';

export function SectionHead({ kicker, title, aside }: { kicker: string; title: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-6 border-b border-rule pb-4">
      <div>
        <div className="kicker mb-2">{kicker}</div>
        <h2 className="font-display text-[22px] leading-tight">{title}</h2>
      </div>
      {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="grid gap-2.5" aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="skeleton h-3" style={{ width: `${[92, 78, 64, 85][i % 4]}%`, animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

export function Callout({ tone = 'neutral', title, children, action }: { tone?: 'neutral' | 'warn' | 'error'; title: string; children?: ReactNode; action?: ReactNode }) {
  const t = { neutral: 'border-rule bg-surface', warn: 'border-amber/40 bg-amber-soft/50', error: 'border-err/40 bg-err-soft/50' }[tone];
  return (
    <div className={cx('rounded-2xl border p-5', t)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="font-medium">{title}</div>
          {children && <div className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{children}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded-md bg-sunk px-1.5 py-0.5 font-mono text-[12px] text-ink select-all">{children}</code>;
}

// ---------- Toasts ----------
const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string }[]>([]);
  const push = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 grid -translate-x-1/2 gap-2" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6 }}
              className="rounded-full bg-ink px-4 py-2.5 text-[13px] font-medium text-paper shadow-[0_12px_32px_-12px_rgba(0,0,0,.5)]"
            >
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
