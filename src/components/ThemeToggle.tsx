import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import type { Settings } from '@/lib/types';
import { cx } from './dashboard/ui';

/** Sun/moon switch. Shows what you'll switch TO. */
export function ThemeToggle({ settingsTheme, className }: { settingsTheme?: Settings['theme']; className?: string }) {
  const [now, , toggle] = useTheme(settingsTheme);
  const next = now === 'dark' ? 'light' : 'dark';
  return (
    <button
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={cx('inline-grid size-8 place-items-center rounded-[9px] text-ink-2 transition-colors hover:bg-sunk hover:text-ink', className)}
    >
      {now === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
