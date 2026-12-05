(function initThemeRuntime() {
  const THEME_MODE_KEY = (window.AppStorageKeys && window.AppStorageKeys.themeMode) || 'alena_grass_theme_mode_v1';
  const SUPPORTED_MODES = new Set(['dark', 'light', 'system', 'soft-dark', 'high-contrast', 'warm']);
  const themeModeSelect = document.getElementById('themeModeSelect');
  const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function getSystemTheme() {
    return mediaQuery && mediaQuery.matches ? 'dark' : 'light';
  }

  function resolveTheme(mode) {
    if (mode === 'light') return 'light';
    if (mode === 'system') return getSystemTheme();
    if (mode === 'soft-dark' || mode === 'high-contrast' || mode === 'warm') return mode;
    return 'dark';
  }

  function readStoredMode() {
    try {
      const raw = localStorage.getItem(THEME_MODE_KEY);
      if (SUPPORTED_MODES.has(raw)) return raw;
    } catch (e) {
      // Ignore storage access errors and fallback to current DOM mode.
    }

    const domMode = document.documentElement.getAttribute('data-theme-mode');
    if (SUPPORTED_MODES.has(domMode)) return domMode;

    const domTheme = document.documentElement.getAttribute('data-theme');
    if (domTheme === 'light' || domTheme === 'dark') return domTheme;

    return 'dark';
  }

  function persistMode(mode) {
    try {
      localStorage.setItem(THEME_MODE_KEY, mode);
    } catch (e) {
      // Ignore storage write errors.
    }
  }

  function applyThemeMode(mode, persist) {
    const safeMode = SUPPORTED_MODES.has(mode) ? mode : 'dark';
    const resolved = resolveTheme(safeMode);
    document.documentElement.setAttribute('data-theme-mode', safeMode);
    document.documentElement.setAttribute('data-theme', resolved);

    if (themeModeSelect) themeModeSelect.value = safeMode;
    if (persist) persistMode(safeMode);
  }

  const initialMode = readStoredMode();
  applyThemeMode(initialMode, false);

  if (themeModeSelect) {
    themeModeSelect.value = initialMode;
    themeModeSelect.addEventListener('change', () => {
      applyThemeMode(themeModeSelect.value, true);
    });
  }

  if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', () => {
      const mode = document.documentElement.getAttribute('data-theme-mode') || 'dark';
      if (mode === 'system') applyThemeMode('system', false);
    });
  }
})();
