// Resource finder functionality

const RESOURCES_PER_CATEGORY = 20; // Max items shown per category before "Show More"

// Build API URL with location if available
function resourceApiUrl(extra) {
    const params = new URLSearchParams(extra);
    // Use location from mapsState if available, or from stored coords
    const loc = (window.mapsState && window.mapsState.userLocation) || storedLocation();
    if (loc) {
        params.set('lat', loc.lat);
        params.set('lng', loc.lng);
    }
    const distSelect = document.getElementById('distance');
    if (distSelect) {
        const miles = Number(distSelect.value) || 5;
        params.set('radius', Math.round(miles * 1609));
    }
    const typeSelect = document.getElementById('resource-type');
    if (typeSelect && typeSelect.value) {
        params.set('type', typeSelect.value);
    }
    return `/api/resources?${params}`;
}

const categoryLists = {
    food: 'food-bank-results',
    housing: 'housing-results',
    healthcare: 'health-results',
    employment: 'training-results',
    clothing: 'clothing-results'
};
let pendingSearch;

function renderListings(resources, isSample) {
    Object.entries(categoryLists).forEach(([type, id]) => {
        const container = document.getElementById(id);
        container.replaceChildren();
        const items = resources.filter(resource => resource.type === type);
        for (const resource of items.slice(0, RESOURCES_PER_CATEGORY)) {
            container.append(createResourceItem(resource, isSample));
        }

        if (items.length > RESOURCES_PER_CATEGORY) {
            const more = document.createElement('button');
            more.className = 'load-more-btn';
            more.textContent = `Show ${items.length - RESOURCES_PER_CATEGORY} more`;
            more.addEventListener('click', () => {
                more.remove();
                const shown = items.slice(RESOURCES_PER_CATEGORY).map(resource => createResourceItem(resource, isSample));
                container.append(...shown);
                // The button is gone; move focus to the first new item so it isn't dropped to <body>
                shown[0].setAttribute('tabindex', '-1');
                shown[0].focus();
            });
            container.append(more);
        }
    });
    displayResourceResults(resources, isSample);
}

// Offer a wider search when nothing was found nearby
function emptyResultsState() {
    const distance = document.getElementById('distance');
    const next = distance && distance.selectedIndex < distance.options.length - 1
        ? distance.options[distance.selectedIndex + 1]
        : null;
    return {
        type: 'empty',
        title: 'No services found',
        message: next
            ? 'No services found within this distance. Try a larger radius.'
            : 'No services found nearby. Try another search word, service type, or location.',
        actionLabel: next ? `Search ${next.textContent.toLowerCase()}` : undefined,
        onAction: () => {
            distance.value = next.value;
            populateResources();
        }
    };
}

function errorState(error) {
    let message = 'We couldn\'t reach the directory. Check your connection and try again.';
    if (error.status === 503) {
        message = 'Live listings from OpenStreetMap aren\'t available right now. Please try again in a few minutes.';
    }
    return {
        type: 'error',
        title: 'Listings didn\'t load',
        message: messageForStatus(error.status, message),
        actionLabel: 'Retry',
        onAction: populateResources
    };
}

// Last API response, keyed by its URL (lat/lng/radius/type). Text search filters it locally.
let lastResponse = null;

// Update the live status line only when its text changes, so it isn't re-announced on every keystroke
function setStatus(text) {
    const status = document.getElementById('results-status');
    if (status.textContent !== text) status.textContent = text;
}

async function populateResources() {
    const url = resourceApiUrl();
    const region = document.querySelector('.results-section');
    if (lastResponse && lastResponse.url === url) {
        pendingSearch?.abort();
        pendingSearch = null;
        region?.setAttribute('aria-busy', 'false');
        showResults(lastResponse);
        return;
    }

    pendingSearch?.abort();
    const controller = new AbortController();
    pendingSearch = controller;
    const stateBox = document.getElementById('resource-state');
    region?.setAttribute('aria-busy', 'true');
    setStatus('Loading listings…');
    renderListings([], false);
    renderState(stateBox, { type: 'loading', title: 'Loading listings…' });

    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw httpError(response);
        const resources = await response.json();
        if (controller.signal.aborted) return;
        const source = response.headers.get('X-Resource-Source');
        if (!['sample', 'openstreetmap'].includes(source)) throw new Error('Unknown listing source');
        lastResponse = { url, resources, isSample: source === 'sample' };
        showResults(lastResponse);
    } catch (error) {
        if (controller.signal.aborted) return;
        setStatus('The directory could not load.');
        renderState(stateBox, errorState(error));
    } finally {
        if (pendingSearch === controller) region?.setAttribute('aria-busy', 'false');
    }
}

// Filter a response by the search box text and render it
function showResults({ resources, isSample }) {
    const stateBox = document.getElementById('resource-state');
    const search = document.getElementById('resource-search').value.trim().toLowerCase();
    // Use category names and common search terms alongside providers' own descriptions.
    const categoryWords = {
        food: ['food', 'comida', 'alimentos', 'खाना', 'खाद्य'],
        housing: ['housing', 'vivienda', 'albergue', 'आवास','आश्रय'],
        healthcare: ['health', 'salud', 'clínica', 'स्वास्थ्य'],
        employment: ['jobs', 'empleo', 'trabajo', 'रोजगार','काम'],
        clothing: ['clothing', 'ropa', 'लुगा']
    };
    const filtered = resources.filter(resource =>
        [resource.name, resource.description, resource.address, ...(categoryWords[resource.type] || []), ...(resource.services || [])]
            .some(value => String(value || '').toLowerCase().includes(search))
    );
    stateBox.replaceChildren();
    stateBox.setAttribute('aria-busy', 'false');
    renderListings(filtered, isSample);
    const count = filtered.length;
    if (isSample) {
        setStatus(`Sample directory · ${count} example listing${count === 1 ? '' : 's'}. Set a location to search for nearby services.`);
    } else if (count) {
        setStatus(`${count} OpenStreetMap listing${count === 1 ? '' : 's'}. Contact the provider to confirm hours and availability.`);
    } else {
        setStatus('No matching OpenStreetMap listings.');
    }
    if (!count) {
        renderState(stateBox, isSample ? {
            type: 'empty',
            title: 'No matches',
            message: 'No example listings match your search. Enter a city or zip code above to search for real services nearby.'
        } : emptyResultsState());
    }
}

// Create a resource item element
function createResourceItem(resource, isSample) {
    const item = document.createElement('div');
    item.className = 'resource-item';
    item.setAttribute('role', 'listitem');

    const services = resource.services || [];

    item.innerHTML = `
        <h4>${escapeHTML(resource.name)}</h4>
        <p>${escapeHTML(resource.address)}</p>
        <div class="details">
            <span>${detailLine('phone', 'Phone', resource.phone || 'Not available')}</span>
            <span>${detailLine('hours', 'Hours', resource.hours || 'Hours not available')}</span>
            ${resource.distance ? `<span>${detailLine('place', 'Distance', resource.distance)}</span>` : ''}
        </div>
        ${services.length > 0 ? `
        <div class="services">
            ${services.map(service => `<span class="service-tag">${escapeHTML(service)}</span>`).join('')}
        </div>` : ''}
        <div class="actions">
            <button class="directions-btn">Get Directions</button>
            <button class="secondary save-btn">Save</button>
        </div>
    `;

    item.querySelector('.directions-btn').addEventListener('click', () => openDirections(String(resource.address || '')));
    item.querySelector('.save-btn').addEventListener('click', () => bookmarkResource(resource));

    if (isSample) {
        item.querySelector('.actions').remove();
        item.querySelector('.details').textContent = 'Example listing';
    }
    // Open/closed answer with its source and last-checked date, in Nepali when the question is
    if (resource.schedule || resource.source) {
        const status = document.createElement('p');
        status.className = 'resource-status';
        const query = document.getElementById('resource-search')?.value;
        status.textContent = statusLine(resource, new Date(), labelLanguage(query, navigator.language));
        item.querySelector('.details').after(status);
    }
    return item;
}

// Open directions in Google Maps
function openDirections(address) {
    openExternal(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`);
}

document.addEventListener('DOMContentLoaded', () => {
    populateResources();
    const search = document.getElementById('resource-search');
    search.addEventListener('input', debounce(populateResources, 300));
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') populateResources();
    });
    document.querySelector('.search-section .search-btn').addEventListener('click', populateResources);
    document.getElementById('resource-type').addEventListener('change', populateResources);
    document.getElementById('distance').addEventListener('change', populateResources);
});
