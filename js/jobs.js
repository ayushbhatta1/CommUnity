// Jobs state management
const jobsState = {
    jobs: [],
    filters: {
        type: '',
        sortBy: 'relevance'
    }
};

// Initialize jobs page
async function initJobsPage() {
    document.getElementById('job-type')?.addEventListener('change', handleJobTypeChange);
    document.getElementById('sort-by')?.addEventListener('change', handleSortChange);
    document.querySelector('.update-profile-btn')?.addEventListener('click', handleProfileUpdate);

    await loadJobsFromAPI();
}

// Load jobs from API
async function loadJobsFromAPI() {
    const jobsList = document.getElementById('job-results');
    renderState(jobsList, { type: 'loading', title: 'Loading jobs…' });
    try {
        const params = new URLSearchParams();
        if (jobsState.filters.type) params.set('type', jobsState.filters.type);
        if (jobsState.filters.sortBy !== 'relevance') params.set('sort', jobsState.filters.sortBy);

        const response = await fetch(`/api/jobs?${params}`);
        if (!response.ok) throw httpError(response);
        const data = await response.json();
        jobsState.jobs = data;
        displayJobs();
    } catch (error) {
        console.error('Error loading jobs:', error);
        renderState(jobsList, {
            type: 'error',
            title: 'Jobs didn\'t load',
            message: messageForStatus(error.status, 'We couldn\'t load job listings. Check your connection and try again.'),
            actionLabel: 'Retry',
            onAction: loadJobsFromAPI
        });
    }
}

// Handle job type filter change
function handleJobTypeChange(event) {
    jobsState.filters.type = event.target.value;
    loadJobsFromAPI();
}

// Handle sort change
function handleSortChange(event) {
    jobsState.filters.sortBy = event.target.value;
    loadJobsFromAPI();
}

// Handle profile update
function handleProfileUpdate() {
    showSuccess('Profile updated successfully!');
}

// Display jobs in the UI
function displayJobs() {
    const jobsList = document.getElementById('job-results');
    if (!jobsList) return;

    jobsList.innerHTML = '';
    jobsList.setAttribute('aria-busy', 'false');

    if (jobsState.jobs.length === 0) {
        const filtered = Boolean(jobsState.filters.type);
        renderState(jobsList, {
            type: 'empty',
            title: 'No jobs found',
            message: filtered
                ? 'No jobs match this job type. Try showing all types.'
                : 'There are no job listings right now. Please check back soon.',
            actionLabel: filtered ? 'Show all job types' : undefined,
            onAction: () => {
                const select = document.getElementById('job-type');
                if (select) select.value = '';
                jobsState.filters.type = '';
                loadJobsFromAPI();
            }
        });
        return;
    }

    jobsState.jobs.forEach(job => {
        const jobCard = document.createElement('article');
        jobCard.className = 'job-card';
        jobCard.innerHTML = `
            <h3>${escapeHTML(job.title)}</h3>
            <p class="company">${escapeHTML(job.company)}</p>
            <p class="location">${escapeHTML(job.location)}</p>
            <p class="type">${escapeHTML(job.type)}</p>
            <p class="salary">${escapeHTML(job.salary)}</p>
            <p class="description">${escapeHTML(job.description)}</p>
            <div class="requirements">
                ${job.requirements.map(req => `<span class="tag">${escapeHTML(req)}</span>`).join('')}
            </div>
            <button type="button" class="apply-btn">Apply Now<span class="sr-only"> for ${escapeHTML(job.title)}</span></button>
        `;
        jobsList.appendChild(jobCard);
    });
}

// Initialize the page when the DOM is loaded
document.addEventListener('DOMContentLoaded', initJobsPage);
