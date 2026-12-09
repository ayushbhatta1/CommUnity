// App State Management
const state = {
    currentPage: 'home',
    user: {
        name: 'Guest',
        email: ''
    }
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
    const modal = document.createElement('div');
    modal.className = 'modal';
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

    const closeModal = openModal(modal, 'create-post-title');
    const textarea = modal.querySelector('textarea');

    // Cancel button
    modal.querySelector('.cancel-btn')?.addEventListener('click', closeModal);

    // Form submit
    modal.querySelector('#create-post-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const content = textarea.value.trim();
        const submitBtn = modal.querySelector('.submit-btn');
        // Stay enabled (disabling drops focus out of the dialog); ignore submits while one is in flight
        if (!content || submitBtn.getAttribute('aria-disabled') === 'true') return;

        submitBtn.setAttribute('aria-disabled', 'true');
        try {
            const response = await fetch('/api/posts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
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
        } finally {
            submitBtn.setAttribute('aria-disabled', 'false');
        }
    });

    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
}

// Data Loading Functions
async function loadPosts(append = false) {
    const container = document.getElementById('posts-list');
    renderState(container, { type: 'loading', title: 'Loading posts…' });
    setStatusText('posts-status', 'Loading posts…');
    try {
        const before = append && state.posts.length ? '&before=' + state.posts.at(-1).id : '';
        const response = await fetch('/api/posts?limit=20' + before);
        if (!response.ok) throw httpError(response);
        const data = await response.json();
        state.posts = append ? [...state.posts, ...data] : data;
        displayPosts(state.posts);
        document.getElementById('older-posts').hidden = data.length < 20;
    } catch (error) {
        console.error('Error loading posts:', error);
        setStatusText('posts-status', 'Posts didn\'t load.');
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

    const count = posts ? posts.length : 0;
    setStatusText('posts-status', count === 0 ? 'No posts yet.' : `${count} post${count === 1 ? '' : 's'}`);
    if (count === 0) {
        renderState(container, {
            type: 'empty',
            title: 'No posts yet',
            message: 'Members can share local updates here.'
        });
        return;
    }

    container.setAttribute('aria-busy', 'false');
    container.innerHTML = posts.map(post => `
        <article class="post-card">
            <div class="post-header">
                <div class="post-avatar" aria-hidden="true">${escapeHTML(post.author[0])}</div>
                <div>
                    <h3>${escapeHTML(post.author)}</h3><span>@${escapeHTML(post.handle)}</span>
                    <span class="post-time">${new Date(post.date).toLocaleDateString()}</span>
                </div>
            </div>
            <div class="post-content">${escapeHTML(post.content)}</div>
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
