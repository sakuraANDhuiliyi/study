import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
type Appearance = { preference: ThemePreference; resolved: 'light' | 'dark' };
declare global {
  interface Window {
    zhixueTheme: {
      getSnapshot(): Appearance;
      subscribe(listener: () => void): () => void;
      setPreference(preference: ThemePreference): void;
    };
  }
}

export function useAppearance() {
  const store = window.zhixueTheme;
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
