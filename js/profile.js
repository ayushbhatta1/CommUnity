const PROFILE_KEY = 'community-profile';

function displayMember(member) {
    document.getElementById('member-access').hidden = Boolean(member);
    document.getElementById('member-settings').hidden = !member;
    document.getElementById('user-name').textContent = member?.name || 'Guest';
    document.getElementById('profile-note').textContent = member ? '@' + member.handle : 'Sign in to post updates and send private messages.';
    document.getElementById('full-name').value = member?.name || '';
}

async function memberRequest(url, method = 'GET', body) {
    const options = { method };
    if (body) {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(body);
    }
    const response = await fetch(url, options);
    if (response.status === 204) return;
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
}

async function initProfile() {
    const status = document.getElementById('access-status');
    renderSavedPlaces();
    document.querySelector('.export-data-btn').addEventListener('click', handleExportData);
    document.querySelector('.clear-data-btn').addEventListener('click', handleClearData);
    document.getElementById('member-form').addEventListener('submit', async event => {
        event.preventDefault();
        const button = event.submitter;
        const form = event.currentTarget;
        if (form.getAttribute('aria-busy') === 'true') return;
        form.setAttribute('aria-busy', 'true');
        try {
            const {member} = await memberRequest('/api/session/' + (button?.value || 'login'), 'POST', {
                handle: document.getElementById('member-handle').value,
                password: document.getElementById('member-password').value
            });
            form.reset();
            status.textContent = '';
            displayMember(member);
            document.getElementById('full-name').focus();
        } catch (error) { status.textContent = error.message; }
        finally { form.setAttribute('aria-busy', 'false'); }
    });
    document.getElementById('settings-form').addEventListener('submit', async event => {
        event.preventDefault();
        try {
            displayMember(await memberRequest('/api/user/profile', 'PUT', { name: document.getElementById('full-name').value }));
            showSuccess('Display name saved.');
        } catch (error) { showError(error.message); }
    });
    document.getElementById('sign-out').addEventListener('click', async () => {
        try {
            await memberRequest('/api/session/logout', 'POST', {});
            displayMember(null);
            document.getElementById('member-handle').focus();
        } catch (error) { showError(error.message); }
    });
    try { displayMember((await memberRequest('/api/session')).member); }
    catch { status.textContent = 'Your account could not be loaded. Refresh to retry.'; }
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

// Download what this device stores about the user as a JSON file
function handleExportData() {
    const data = {
        exportedAt: new Date().toISOString(),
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
            <p>This clears saved places and old local profile data from this browser. It can't be undone.</p>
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
        renderSavedPlaces();
        showSuccess('Cleared from this device');
    });
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', initProfile);
