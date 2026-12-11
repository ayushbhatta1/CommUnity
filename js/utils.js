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

// Location saved for this tab, or null when missing or unreadable
function storedLocation() {
    try {
        const loc = JSON.parse(sessionStorage.getItem('userLocation'));
        return loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng) ? loc : null;
    } catch {
        return null;
    }
}

// Saved places: [{ id, osmType, name, address, type }], keyed by `${osmType}/${id}` because node and
// way ids can collide. Entries from older versions (bare ids or names) don't have this shape and are dropped.
const SAVED_RESOURCES_KEY = 'savedResources';

function isSavedPlace(item) {
    return Boolean(item) && typeof item === 'object' &&
        typeof item.id === 'string' && /^\d+$/.test(item.id) &&
        (item.osmType === 'node' || item.osmType === 'way') &&
        typeof item.name === 'string' && typeof item.address === 'string' && typeof item.type === 'string';
}

function savedPlaceKey(place) {
    return `${place.osmType}/${place.id}`;
}

function savedPlaces() {
    const saved = readStoredJSON(SAVED_RESOURCES_KEY, []);
    return Array.isArray(saved) ? saved.filter(isSavedPlace) : [];
}

function writeSavedPlaces(places) {
    try {
        localStorage.setItem(SAVED_RESOURCES_KEY, JSON.stringify(places));
        return true;
    } catch {
        return false;
    }
}

// Save a resource from the API; returns 'saved', 'exists' or 'failed'
function savePlace(resource) {
    const place = {
        id: String(resource?.id ?? ''),
        osmType: resource?.osmType,
        name: String(resource?.name || 'Resource'),
        address: String(resource?.address || ''),
        type: String(resource?.type || '')
    };
    if (!isSavedPlace(place)) return 'failed';
    const saved = savedPlaces();
    if (saved.some(p => savedPlaceKey(p) === savedPlaceKey(place))) return 'exists';
    saved.push(place);
    return writeSavedPlaces(saved) ? 'saved' : 'failed';
}

// Remove a saved place by its `${osmType}/${id}` key; returns false when storage is blocked
function removeSavedPlace(key) {
    return writeSavedPlaces(savedPlaces().filter(p => savedPlaceKey(p) !== key));
}

// Save a resource and tell the user what happened
function bookmarkResource(resource) {
    const name = String(resource.name || 'Resource');
    const result = savePlace(resource);
    if (result === 'saved') showSuccess(`Saved ${name} to your places`);
    else if (result === 'exists') showSuccess(`${name} is already saved`);
    else showError(`Couldn't save ${name} on this device.`);
}

// Show a modal dialog: dialog semantics, focus moves inside and Tab stays inside, Escape closes,
// and focus returns to whatever opened it. Returns the close function.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function openModal(modal, titleId) {
    const opener = document.activeElement;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', titleId);
    document.body.appendChild(modal);
    modal.querySelector(FOCUSABLE)?.focus();

    // On document while open, so Escape and Tab still work if focus ever leaves the dialog
    const onKeydown = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        } else if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll(FOCUSABLE);
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first) return;
            if (!modal.contains(document.activeElement)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    };
    const close = () => {
        document.removeEventListener('keydown', onKeydown);
        modal.remove();
        if (opener && opener.focus) opener.focus();
    };
    document.addEventListener('keydown', onKeydown);
    return close;
}

// Set a status line's text only when it changes, so screen readers announce one line, not the whole list
function setStatusText(id, text) {
    const status = document.getElementById(id);
    if (status && status.textContent !== text) status.textContent = text;
}

// Open a URL in a new tab without giving it access to this page
function openExternal(url) {
    window.open(url, '_blank', 'noopener,noreferrer');
}

// Display name from the on-device profile, or "Guest"
function profileName() {
    const profile = readStoredJSON('community-profile', {});
    const name = profile && typeof profile.name === 'string' ? profile.name.trim() : '';
    return name || 'Guest';
}

// Digits for a tel: link (first number only, keeps a leading +), or '' when it isn't a phone number
function telDigits(phone) {
    const first = String(phone ?? '').split(/[;,/]/)[0].trim();
    const digits = first.replace(/[^\d]/g, '');
    if (digits.length < 7) return '';
    return (first.startsWith('+') ? '+' : '') + digits;
}

const DETAIL_ICONS = {
    place: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    hours: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};

// One labelled detail line: decorative icon, visible label, escaped value (or a tel: link for phones)
function detailLine(kind, label, value) {
    const icon = `<svg class="icon-svg icon-sm" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DETAIL_ICONS[kind]}</svg>`;
    const digits = kind === 'phone' ? telDigits(value) : '';
    const text = digits ? `<a href="tel:${digits}">${escapeHTML(value)}</a>` : escapeHTML(value);
    return `${icon}<span class="detail-label">${escapeHTML(label)}:</span> ${text}`;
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
    window.detailLine = detailLine;
    window.storedLocation = storedLocation;
    window.savedPlaces = savedPlaces;
    window.savedPlaceKey = savedPlaceKey;
    window.removeSavedPlace = removeSavedPlace;
    window.bookmarkResource = bookmarkResource;
    window.openExternal = openExternal;
    window.openModal = openModal;
    window.setStatusText = setStatusText;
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
    module.exports = { escapeHTML, telDigits, storedLocation, bookmarkResource, detailLine, savedPlaces, savePlace, removeSavedPlace, savedPlaceKey, buildStateMarkup, messageForStatus, RATE_LIMIT_MESSAGE };
}
