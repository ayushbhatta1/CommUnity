// Shared utilities for CommUnity

function escapeHTML(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Read JSON from localStorage; returns fallback when missing, corrupt or storage is blocked
function readStoredJSON(key, fallback) {
    try {
        const value = JSON.parse(localStorage.getItem(key));
        return value === null || value === undefined ? fallback : value;
    } catch {
        return fallback;
    }
}

// Display name from the on-device profile, or "Guest"
function profileName() {
    const profile = readStoredJSON('community-profile', {});
    const name = profile && typeof profile.name === 'string' ? profile.name.trim() : '';
    return name || 'Guest';
}

// Create a notification with ARIA live region, dismiss button, and auto-dismiss
function createNotification(message, type) {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.setAttribute('role', type === 'error' ? 'alert' : 'status');
    notification.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');

    const text = document.createElement('span');
    text.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '&times;';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.className = 'notification-close';
    closeBtn.addEventListener('click', () => notification.remove());

    notification.appendChild(text);
    notification.appendChild(closeBtn);
    document.body.appendChild(notification);

    // Auto-dismiss after 5 seconds; pause on hover/focus
    let timeoutId = setTimeout(() => notification.remove(), 5000);
    notification.addEventListener('mouseenter', () => clearTimeout(timeoutId));
    notification.addEventListener('mouseleave', () => {
        timeoutId = setTimeout(() => notification.remove(), 3000);
    });
    notification.addEventListener('focusin', () => clearTimeout(timeoutId));
    notification.addEventListener('focusout', () => {
        timeoutId = setTimeout(() => notification.remove(), 3000);
    });
}

function showError(message) {
    createNotification(message, 'error');
}

function showSuccess(message) {
    createNotification(message, 'success');
}

// ---------------------------------------------------------------------------
// Loading / empty / error states
// ---------------------------------------------------------------------------

const RATE_LIMIT_MESSAGE = "You're doing that a lot. Please wait a minute and try again.";

// Plain-language message for a failed API call. `status` is undefined for network errors.
function messageForStatus(status, fallback) {
    if (status === 429) return RATE_LIMIT_MESSAGE;
    if (status === undefined && typeof navigator !== 'undefined' && navigator.onLine === false) {
        return "You're offline. Check your internet connection and try again.";
    }
    return fallback || 'Something went wrong. Please try again.';
}

// Error carrying the HTTP status, so callers can pick the right message
function httpError(response) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    return error;
}

const STATE_ICONS = {
    empty: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>'
};

// Pure: returns the markup for a state. All text is escaped.
function buildStateMarkup({ type, title, message, actionLabel } = {}) {
    if (type === 'loading') {
        const card = '<div class="skeleton-card" aria-hidden="true">' +
            '<span class="skeleton-line skeleton-line-title"></span>' +
            '<span class="skeleton-line"></span>' +
            '<span class="skeleton-line skeleton-line-short"></span></div>';
        return `<div class="state state-loading"><p class="sr-only">${escapeHTML(title || 'Loading…')}</p>${card.repeat(3)}</div>`;
    }
    const kind = type === 'error' ? 'error' : 'empty';
    const icon = `<svg class="state-icon" aria-hidden="true" focusable="false" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${STATE_ICONS[kind]}</svg>`;
    return `<div class="state state-${kind}">${icon}` +
        (title ? `<p class="state-title">${escapeHTML(title)}</p>` : '') +
        (message ? `<p class="state-message">${escapeHTML(message)}</p>` : '') +
        (actionLabel ? `<button type="button" class="state-action">${escapeHTML(actionLabel)}</button>` : '') +
        '</div>';
}

// Render a state into a container and wire its action button
function renderState(container, options = {}) {
    if (!container) return;
    container.innerHTML = buildStateMarkup(options);
    container.setAttribute('aria-busy', String(options.type === 'loading'));
    const action = container.querySelector('.state-action');
    if (action && typeof options.onAction === 'function') {
        action.addEventListener('click', options.onAction);
    }
}

// ---------------------------------------------------------------------------
// Offline banner
// ---------------------------------------------------------------------------
function initOfflineBanner() {
    const banner = document.createElement('div');
    banner.className = 'offline-banner';
    banner.setAttribute('role', 'status');
    banner.textContent = "You're offline. Showing saved pages, so some information may be out of date.";
    const update = () => { banner.hidden = navigator.onLine !== false; };
    update();
    const main = document.querySelector('main');
    if (main) main.before(banner);
    else document.body.prepend(banner);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
}

// Expose globally for all scripts
if (typeof window !== 'undefined') {
    window.escapeHTML = escapeHTML;
    window.debounce = debounce;
    window.readStoredJSON = readStoredJSON;
    window.profileName = profileName;
    window.showError = showError;
    window.showSuccess = showSuccess;
    window.renderState = renderState;
    window.buildStateMarkup = buildStateMarkup;
    window.messageForStatus = messageForStatus;
    window.httpError = httpError;
    window.RATE_LIMIT_MESSAGE = RATE_LIMIT_MESSAGE;
    document.addEventListener('DOMContentLoaded', initOfflineBanner);
}

// Node (tests)
/* global module */
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { escapeHTML, buildStateMarkup, messageForStatus, RATE_LIMIT_MESSAGE };
}
