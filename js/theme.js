// Theme: light/dark with a manual override stored in localStorage.
// Loaded in <head> without defer so the saved theme applies before first paint.
(function () {
    const STORAGE_KEY = 'community-theme';
    const THEME_COLORS = { light: '#faf7f2', dark: '#141312' };
    const root = document.documentElement;
    const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function storedTheme() {
        try {
            const value = localStorage.getItem(STORAGE_KEY);
            return value === 'light' || value === 'dark' ? value : null;
        } catch (e) {
            return null; // storage blocked (private mode)
        }
    }

    // The attribute comes first, so the toggle keeps switching when localStorage is blocked
    function activeTheme() {
        const current = root.dataset.theme;
        if (current === 'light' || current === 'dark') return current;
        return storedTheme() || (media && media.matches ? 'dark' : 'light');
    }

    function syncMeta(theme) {
        // Both scheme-specific tags follow a manual choice; with no choice they keep their media queries.
        const manual = storedTheme();
        document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
            const scheme = meta.getAttribute('media') && meta.getAttribute('media').includes('dark') ? 'dark' : 'light';
            meta.setAttribute('content', THEME_COLORS[manual ? theme : scheme]);
        });
    }

    function syncToggles(theme) {
        const dark = theme === 'dark';
        document.querySelectorAll('.theme-toggle').forEach(btn => {
            btn.setAttribute('data-theme', theme);
            btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
            btn.title = btn.getAttribute('aria-label');
        });
    }

    function apply() {
        const manual = storedTheme();
        if (manual) root.setAttribute('data-theme', manual);
        else root.removeAttribute('data-theme');
        const theme = activeTheme();
        syncMeta(theme);
        syncToggles(theme);
    }

    function toggle() {
        const next = activeTheme() === 'dark' ? 'light' : 'dark';
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch (e) {
            root.setAttribute('data-theme', next); // not persisted, but still switch
            syncToggles(next);
            return;
        }
        apply();
    }

    apply();
    if (media && media.addEventListener) media.addEventListener('change', apply);
    document.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll('.theme-toggle').forEach(btn => btn.addEventListener('click', toggle));
        apply();
    });

    window.theme = { toggle, activeTheme };
})();
