import { useEffect, useState } from 'react';
import type { ThemeMode } from '../types/models';
import { getOrInitSettings, updateSettings } from '../db/database';

const STORAGE_KEY = 'calisma_defteri_theme';

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.colorScheme = isDark ? 'dark' : 'light';
    root.style.backgroundColor = isDark ? '#0a0a0a' : '#f8fafc';

    // Keep browser system bar theme-color strictly in sync with the active in-app theme
    const themeColor = isDark ? '#171717' : '#ffffff';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.removeAttribute('media');
    meta.content = themeColor;

    window.localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    void getOrInitSettings().then((s) => {
      if (s.theme === 'dark' || s.theme === 'light') {
        setThemeState(s.theme);
      }
    });
  }, []);

  const setTheme = async (next: ThemeMode) => {
    setThemeState(next);
    await updateSettings({ theme: next });
  };

  const toggleTheme = () => {
    void setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  return { theme, setTheme, toggleTheme };
}
