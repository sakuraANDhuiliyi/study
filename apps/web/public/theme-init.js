// Intentionally synchronous: apply the saved appearance before the application or its CSS loads.
(() => {
  const key = 'zhixue.theme';
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const listeners = new Set();
  const valid = (value) => (value === 'light' || value === 'dark' ? value : 'system');
  function read() {
    try {
      return valid(localStorage.getItem(key));
    } catch {
      return 'system';
    }
  }
  let snapshot;
  function apply(preference) {
    const resolved = preference === 'system' ? (media.matches ? 'dark' : 'light') : preference;
    if (snapshot && snapshot.preference === preference && snapshot.resolved === resolved) return;
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    const canvas = resolved === 'dark' ? '#101522' : '#f5f7fb';
    root.style.backgroundColor = 'var(--ui-canvas, ' + canvas + ')';
    document.querySelector('meta[name="theme-color"]').content = canvas;
    snapshot = Object.freeze({ preference, resolved });
    listeners.forEach((listener) => listener());
  }
  window.zhixueTheme = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setPreference(value) {
      const preference = valid(value);
      try {
        localStorage.setItem(key, preference);
      } catch {
        // Keep the choice active for this document when storage is unavailable.
      }
      apply(preference);
    },
  };
  apply(read());
  const systemChanged = () => apply(snapshot.preference);
  if (media.addEventListener) media.addEventListener('change', systemChanged);
  else media.addListener(systemChanged);
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) apply(read());
  });
})();
