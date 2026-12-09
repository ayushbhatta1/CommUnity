document.addEventListener('DOMContentLoaded', () => {
    loadPosts();
    const more = document.getElementById('older-posts');
    more.addEventListener('click', async () => {
        more.disabled = true;
        try { await loadPosts(true); } finally { more.disabled = false; }
    });
});
