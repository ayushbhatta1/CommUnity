// Profile state
let profileData = null;

// Initialize profile
async function initProfile() {
    await loadUserProfile();
    setupProfileEventListeners();
}

// The profile is kept only in this browser; there is no server-side account.
const PROFILE_KEY = 'community-profile';
const DEFAULT_PROFILE = {
    name: '',
    email: '',
    phone: '',
    language: 'en',
    avatar: '/assets/default-avatar.svg',
    notifications: { email: true, jobs: true, community: true },
    visibility: 'public'
};

// Load user data from localStorage
async function loadUserProfile() {
    const saved = readStoredJSON(PROFILE_KEY, {});
    profileData = { ...DEFAULT_PROFILE, ...saved, avatar: DEFAULT_PROFILE.avatar };
    populateProfileUI();
}

// Populate the UI with profile data
function populateProfileUI() {
    if (!profileData) return;

    // Update profile header (HTML uses user-name / user-email)
    const profilePicture = document.getElementById('profile-picture');
    const userName = document.getElementById('user-name');
    const userEmail = document.getElementById('user-email');

    if (profilePicture) profilePicture.src = profileData.avatar;
    if (userName) userName.textContent = profileData.name || 'Guest';
    if (userEmail) userEmail.textContent = profileData.email || "Sign-in isn't available in this demo, so your profile stays on this device.";

    // Fill form fields
    const fullName = document.getElementById('full-name');
    const email = document.getElementById('email');
    const phone = document.getElementById('phone');
    const language = document.getElementById('language');

    if (fullName) fullName.value = profileData.name || '';
    if (email) email.value = profileData.email || '';
    if (phone) phone.value = profileData.phone || '';
    if (language) language.value = profileData.language;

    // Notification checkboxes
    if (profileData.notifications) {
        const emailNotif = document.getElementById('email-notifications');
        const jobAlerts = document.getElementById('job-alerts');
        const communityUpdates = document.getElementById('community-updates');
        if (emailNotif) emailNotif.checked = profileData.notifications.email;
        if (jobAlerts) jobAlerts.checked = profileData.notifications.jobs;
        if (communityUpdates) communityUpdates.checked = profileData.notifications.community;
    }

    // Privacy
    const visibility = document.getElementById('profile-visibility');
    if (visibility && profileData.visibility) visibility.value = profileData.visibility;
}

// Set up event listeners
function setupProfileEventListeners() {
    // Save settings button
    document.getElementById('settings-form')?.addEventListener('submit', handleProfileUpdate);

    // Change avatar
    const changeAvatarBtn = document.querySelector('.change-avatar-btn');
    changeAvatarBtn?.addEventListener('click', handleAvatarChange);

    document.querySelector('.export-data-btn')?.addEventListener('click', handleExportData);
    document.querySelector('.clear-data-btn')?.addEventListener('click', handleClearData);
}

// Show or clear the error message tied to a field via aria-describedby
function setFieldError(input, message) {
    const error = document.getElementById(`${input.id}-error`);
    if (error) {
        error.textContent = message;
        error.hidden = !message;
    }
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
}

// Email and phone are optional, but must look valid when filled in. Focuses the first bad field.
function validateProfileForm() {
    const email = document.getElementById('email');
    const phone = document.getElementById('phone');
    const problems = [];
    if (email) {
        const bad = email.value.trim() !== '' && !email.checkValidity();
        setFieldError(email, bad ? 'Enter an email address like name@example.com, or leave it blank.' : '');
        if (bad) problems.push(email);
    }
    if (phone) {
        const digits = phone.value.replace(/\D/g, '');
        const bad = phone.value.trim() !== '' && (digits.length < 7 || /[^\d\s()+.-]/.test(phone.value));
        setFieldError(phone, bad ? 'Enter a phone number using digits, spaces, ( ), + or -, or leave it blank.' : '');
        if (bad) problems.push(phone);
    }
    problems[0]?.focus();
    return problems.length === 0;
}

// Handle profile update
async function handleProfileUpdate(event) {
    if (event) event.preventDefault();
    if (!validateProfileForm()) return;

    const updates = {
        name: document.getElementById('full-name')?.value,
        email: document.getElementById('email')?.value,
        phone: document.getElementById('phone')?.value,
        language: document.getElementById('language')?.value,
        notifications: {
            email: document.getElementById('email-notifications')?.checked || false,
            jobs: document.getElementById('job-alerts')?.checked || false,
            community: document.getElementById('community-updates')?.checked || false
        },
        visibility: document.getElementById('profile-visibility')?.value
    };

    try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(updates));
        profileData = { ...DEFAULT_PROFILE, ...updates };
        populateProfileUI();
        showSuccess('Profile updated successfully');
    } catch (error) {
        console.error('Error updating profile:', error);
        showError('Failed to save profile on this device. Please try again.');
    }
}

// Handle avatar change
function handleAvatarChange() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';

    input.onchange = (event) => {
        const file = event.target.files[0];
        if (!file) return;

        const objectUrl = URL.createObjectURL(file);
        const profilePicture = document.getElementById('profile-picture');
        if (profilePicture) profilePicture.src = objectUrl;
        showSuccess('Profile picture updated');
    };

    input.click();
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
        profile: readStoredJSON(PROFILE_KEY, {}),
        savedResources: savedResourceIds()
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

// Remove the profile, saved resources and sent-message ids from this browser (the theme choice stays)
const CLEARABLE_KEYS = [PROFILE_KEY, 'savedResources', 'community-sent-ids'];

function handleClearData() {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content">
            <h2 id="clear-modal-title">Clear my data from this device</h2>
            <p>This removes your profile, saved resources and chat history markers from this browser. It can't be undone.</p>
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
        profileData = { ...DEFAULT_PROFILE };
        populateProfileUI();
        showSuccess('Cleared from this device');
    });
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', initProfile);
