// Initialize map once DOM is ready
document.addEventListener('DOMContentLoaded', function() {
    if (typeof initMapImplementation === 'function') {
        initMapImplementation();
    }
});
