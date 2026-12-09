// Profile state
let profileData = null;

// Initialize profile
async function initProfile() {
    loadUserProfile();
    renderSavedPlaces();
    setupProfileEventListeners();
}

// The profile is kept only in this browser; there is no server-side account. Only a display name is stored.
const PROFILE_KEY = 'community-profile';
// Fields older versions stored; removed from the saved profile on load
const RETIRED_PROFILE_KEYS = ['email', 'phone', 'language', 'notifications', 'visibility', 'avatar'];

// Load the profile from localStorage, deleting fields this version no longer keeps
function loadUserProfile() {
    const saved = readStoredJSON(PROFILE_KEY, {});
    const stored = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    if (RETIRED_PROFILE_KEYS.some(key => key in stored)) {
        RETIRED_PROFILE_KEYS.forEach(key => delete stored[key]);
        try {
            localStorage.setItem(PROFILE_KEY, JSON.stringify(stored));
        } catch {
            // storage blocked: nothing was saved, so nothing to migrate
        }
    }
    profileData = { name: typeof stored.name === 'string' ? stored.name : '' };
    populateProfileUI();
}

// Populate the UI with profile data
function populateProfileUI() {
    if (!profileData) return;
    const userName = document.getElementById('user-name');
    const fullName = document.getElementById('full-name');
    if (userName) userName.textContent = profileData.name.trim() || 'Guest';
    if (fullName) fullName.value = profileData.name;
}

// Set up event listeners
function setupProfileEventListeners() {
    document.getElementById('settings-form')?.addEventListener('submit', handleProfileUpdate);
    document.querySelector('.export-data-btn')?.addEventListener('click', handleExportData);
    document.querySelector('.clear-data-btn')?.addEventListener('click', handleClearData);
}

// Handle profile update
function handleProfileUpdate(event) {
    if (event) event.preventDefault();
    const updates = { name: document.getElementById('full-name')?.value || '' };

    try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(updates));
        profileData = updates;
        populateProfileUI();
        showSuccess('Profile updated successfully');
    } catch (error) {
        console.error('Error updating profile:', error);
        showError('Failed to save profile on this device. Please try again.');
    }
}

// List saved places with a Remove button each; focus moves to a sensible place after a removal
function renderSavedPlaces(focusIndex) {
    const container = document.getElementById('saved-places-list');
    if (!container) return;
    const places = savedPlaces();
    if (places.length === 0) {
        renderState(container, {
            type: 'empty',
            title: 'No saved places',
            message: 'Use Save on a listing in the resource finder to keep it here.'
        });
        return;
    }
    const list = document.createElement('ul');
    list.className = 'saved-places-list';
    places.forEach(place => {
        const item = document.createElement('li');
        item.className = 'saved-place';
        item.innerHTML = `
            <div>
                <h3>${escapeHTML(place.name)}</h3>
                <p class="saved-place-address">${escapeHTML(place.address)}</p>
            </div>
            <button type="button" class="secondary">Remove<span class="sr-only"> ${escapeHTML(place.name)}</span></button>
        `;
        item.querySelector('button').addEventListener('click', () => handleRemovePlace(place, places.indexOf(place)));
        list.appendChild(item);
    });
    container.replaceChildren(list);
    container.setAttribute('aria-busy', 'false');
    if (focusIndex !== undefined) {
        const buttons = list.querySelectorAll('button');
        buttons[Math.min(focusIndex, buttons.length - 1)]?.focus();
    }
}

function handleRemovePlace(place, index) {
    if (!removeSavedPlace(savedPlaceKey(place))) {
        showError(`Couldn't remove ${place.name} on this device.`);
        return;
    }
    renderSavedPlaces(index);
    const remaining = savedPlaces().length;
    if (remaining === 0) document.getElementById('saved-places-heading')?.focus();
    const status = document.getElementById('saved-places-status');
    if (status) status.textContent = `Removed ${place.name}. ${remaining} saved ${remaining === 1 ? 'place' : 'places'}.`;
}

// Give a modal dialog semantics, move focus into it, close on Escape and restore focus
function openModal(modal, titleId) {
    const trigger = document.activeElement;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', titleId);
    document.body.appendChild(modal);
    modal.querySelector('input, button')?.focus();

    const close = () => {
        modal.remove();
        if (trigger && trigger.focus) trigger.focus();
    };
    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
    });
    return close;
}

// Download what this device stores about the user as a JSON file
function handleExportData() {
    const data = {
        exportedAt: new Date().toISOString(),
        profile: { name: profileData ? profileData.name : '' },
        savedPlaces: savedPlaces()
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'community-data.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

// Remove the profile, saved places and sent-message ids from this browser (the theme choice stays)
const CLEARABLE_KEYS = [PROFILE_KEY, 'savedResources', 'community-sent-ids'];

function handleClearData() {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content">
            <h2 id="clear-modal-title">Clear my data from this device</h2>
            <p>This removes your profile, saved places and chat history markers from this browser. It can't be undone.</p>
            <div class="modal-actions">
                <button type="button" class="cancel-btn">Cancel</button>
                <button type="button" class="confirm-clear-btn submit-btn">Clear data</button>
            </div>
        </div>
    `;

    const closeModal = openModal(modal, 'clear-modal-title');

    modal.querySelector('.cancel-btn').addEventListener('click', closeModal);
    modal.querySelector('.confirm-clear-btn').addEventListener('click', () => {
        try {
            CLEARABLE_KEYS.forEach(key => localStorage.removeItem(key));
        } catch {
            closeModal();
            showError('Could not clear data on this device.');
            return;
        }
        closeModal();
        profileData = { name: '' };
        populateProfileUI();
        renderSavedPlaces();
        showSuccess('Cleared from this device');
    });
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', initProfile);
