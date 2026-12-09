// App State Management
const state = {
    currentPage: 'home',
    user: {
        name: 'Guest',
        email: ''
    },
    language: 'en'
};

// DOM Elements
const elements = {
    menuToggle: document.querySelector('.menu-toggle'),
    bottomNav: document.querySelector('.bottom-nav'),
    mainContent: document.querySelector('.main-content'),
    postsFeed: document.getElementById('posts-list'),
    createPostBtn: document.querySelector('.create-post-btn')
};

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    initializeApp();
});

// Initialize App
function initializeApp() {
    try {
        const savedLanguage = localStorage.getItem('language');
        if (savedLanguage) state.language = savedLanguage;
    } catch {
        // storage blocked: keep the default language
    }
    state.user.name = profileName();
    setupEventListeners();
    registerServiceWorker();
}

// Register Service Worker
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js')
            .then(reg => console.log('Service worker registered:', reg.scope))
            .catch(err => console.error('Service worker registration failed:', err));
    }
}

// Setup Event Listeners
function setupEventListeners() {
    // Menu Toggle
    elements.menuToggle?.addEventListener('click', toggleMenu);

    // Bottom Navigation
    elements.bottomNav?.addEventListener('click', (e) => {
        const navItem = e.target.closest('.nav-item');
        if (navItem) {
            const page = navItem.dataset.page;
            if (page) {
                navigateTo(page);
            }
        }
    });

    // Create Post Button
    elements.createPostBtn?.addEventListener('click', showCreatePostModal);
}

// Toggle Menu
function toggleMenu() {
    const mainNav = document.querySelector('.main-nav');
    const toggle = document.querySelector('.menu-toggle');
    if (mainNav) {
        const isOpen = mainNav.classList.toggle('menu-open');
        toggle?.setAttribute('aria-expanded', String(isOpen));
    }
}

// Navigation
function navigateTo(page) {
    state.currentPage = page;
    updateActiveNavItem();
}

function updateActiveNavItem() {
    document.querySelectorAll('.nav-item').forEach(item => {
        const current = item.dataset.page === state.currentPage;
        item.classList.toggle('active', current);
        if (current) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });
}


// Post Management
function showCreatePostModal() {
    const triggerEl = document.activeElement; // Remember what triggered the modal

    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'create-post-title');
    modal.innerHTML = `
        <div class="modal-content">
            <h2 id="create-post-title">Create Post</h2>
            <form id="create-post-form">
                <label for="post-textarea" class="sr-only">Post content</label>
                <textarea id="post-textarea" placeholder="What's on your mind?" required></textarea>
                <div class="modal-actions">
                    <button type="button" class="cancel-btn">Cancel</button>
                    <button type="submit" class="submit-btn">Post</button>
                </div>
            </form>
        </div>
    `;

    document.body.appendChild(modal);

    // Move focus into the modal
    const textarea = modal.querySelector('textarea');
    textarea.focus();

    // Close helper — removes modal and restores focus
    function closeModal() {
        modal.remove();
        if (triggerEl && triggerEl.focus) triggerEl.focus();
    }

    // Escape key closes modal + focus trap
    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
            return;
        }

        // Focus trap: keep Tab within modal
        if (e.key === 'Tab') {
            const focusableEls = modal.querySelectorAll(
                'textarea, button, [tabindex]:not([tabindex="-1"])'
            );
            const firstEl = focusableEls[0];
            const lastEl = focusableEls[focusableEls.length - 1];

            if (e.shiftKey && document.activeElement === firstEl) {
                e.preventDefault();
                lastEl.focus();
            } else if (!e.shiftKey && document.activeElement === lastEl) {
                e.preventDefault();
                firstEl.focus();
            }
        }
    });

    // Cancel button
    modal.querySelector('.cancel-btn')?.addEventListener('click', closeModal);

    // Form submit
    modal.querySelector('#create-post-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const content = textarea.value.trim();
        if (!content) return;

        try {
            const response = await fetch('/api/posts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    author: profileName(),
                    content
                })
            });
            if (response.ok) {
                closeModal();
                showSuccess('Post created successfully!');
                loadPosts();
            } else {
                showError(messageForStatus(response.status, 'Failed to create post. Please try again.'));
            }
        } catch (error) {
            showError(messageForStatus(undefined, 'Failed to create post. Please try again.'));
        }
    });

    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
}

// Data Loading Functions
async function loadPosts() {
    const container = document.getElementById('posts-list');
    renderState(container, { type: 'loading', title: 'Loading posts…' });
    try {
        const response = await fetch('/api/posts');
        if (!response.ok) throw httpError(response);
        const data = await response.json();
        state.posts = data;
        displayPosts(data);
    } catch (error) {
        console.error('Error loading posts:', error);
        renderState(container, {
            type: 'error',
            title: 'Posts didn\'t load',
            message: messageForStatus(error.status, 'We couldn\'t load community posts. Check your connection and try again.'),
            actionLabel: 'Retry',
            onAction: loadPosts
        });
    }
}

// Display Functions
function displayPosts(posts) {
    const container = document.getElementById('posts-list');
    if (!container) return;

    if (!posts || posts.length === 0) {
        renderState(container, {
            type: 'empty',
            title: 'No posts yet',
            message: 'Be the first to share something with the community.',
            actionLabel: 'Create a post',
            onAction: showCreatePostModal
        });
        return;
    }

    container.setAttribute('aria-busy', 'false');
    container.innerHTML = posts.map(post => `
        <article class="post-card">
            <div class="post-header">
                <div class="post-avatar" aria-hidden="true">${escapeHTML(post.author[0])}</div>
                <div>
                    <h3>${escapeHTML(post.author)}</h3>
                    <span class="post-time">${new Date(post.date).toLocaleDateString()}</span>
                </div>
            </div>
            <div class="post-content">${escapeHTML(post.content)}</div>
            <div class="post-actions">
                <button type="button" class="post-action-btn"><span aria-hidden="true">&#128077;</span> ${Number(post.likes) || 0}<span class="sr-only"> likes, like this post</span></button>
                <button type="button" class="post-action-btn"><span aria-hidden="true">&#128172;</span> ${Number(post.comments) || 0}<span class="sr-only"> comments, comment on this post</span></button>
                <button type="button" class="post-action-btn"><span aria-hidden="true">&#128260;</span> Share</button>
            </div>
        </article>
    `).join('');
}

// Export for use in other modules
window.app = {
    state,
    navigateTo,
    showError,
    showSuccess
};
