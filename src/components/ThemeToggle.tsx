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
  const { theme, setTheme } = useTheme();
  useEffect(() => setMounted(true), []);

  if (!mounted) return <div className='w-10 h-10' />;

  const selected =
    appearances.find((option) => option.value === theme) ?? appearances[0];
  const Icon = selected.icon;
  return (
    <label
      title={`外观：${selected.label}`}
      className='relative flex h-10 w-10 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-200/50 focus-within:ring-2 dark:text-gray-300 dark:hover:bg-gray-700/50'
    >
      <Icon aria-hidden='true' className='h-6 w-6' />
      <select
        aria-label='外观'
        value={selected.value}
        onChange={(event) => {
          const next = event.target.value;
          if ('startViewTransition' in document) {
            (
              document as Document & {
                startViewTransition: (update: () => void) => unknown;
              }
            ).startViewTransition(() => setTheme(next));
          } else {
            setTheme(next);
          }
        }}
        className='absolute inset-0 h-full w-full cursor-pointer opacity-0'
      >
        {appearances.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
