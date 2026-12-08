'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';

const appearances = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

export function ThemeToggle() {
  const [mounted, setMounted] = useState(false);
  const { theme, systemTheme, setTheme } = useTheme();
  useEffect(() => setMounted(true), []);

  if (!mounted) return <div className='w-10 h-10' />;

  const index = Math.max(0, appearances.findIndex(option => option.value === theme));
  const selected = appearances[index];
  // 从跟随系统切到手动时，第一次点击就能看到配色变化。
  const step = systemTheme === 'light' ? -1 : 1;
  const next = appearances[(index + step + appearances.length) % appearances.length];
  const Icon = selected.icon;
  const label = `当前外观：${selected.label}，点击切换为${next.label}`;

  return (
    <button
      type='button'
      title={label}
      aria-label={label}
      onClick={() => setTheme(next.value)}
      className='flex h-10 w-10 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-200/50 focus-visible:ring-2 dark:text-gray-300 dark:hover:bg-gray-700/50'
    >
      <Icon aria-hidden='true' className='h-6 w-6' />
    </button>
  );
}
