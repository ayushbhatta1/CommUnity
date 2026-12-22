// Open/closed status for a resource with a published schedule.
//
// Schedule contract (all fields required unless marked optional):
//   source         URL the hours were read from
//   last_verified  'YYYY-MM-DD' the hours were last checked against the source
//   schedule.timezone   IANA zone, e.g. 'America/Los_Angeles'
//   schedule.weekly     { mon: [['09:00','17:00']], tue: [...], ... } (missing day = closed)
//   schedule.exceptions optional [{ date: 'YYYY-MM-DD', closed: true, reason }] or
//                       [{ date, hours: [['10:00','12:00']], reason }]; a dated exception beats weekly hours

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Labels for this flow only. Nepali (ne) strings: needs native-speaker review.
const STATUS_LABELS = {
    en: { open: 'Open', closedToday: 'Closed today', closedNow: 'Closed now', unknown: 'Hours not on file', source: 'Source', lastChecked: 'Last checked' },
    ne: { open: 'खुला', closedToday: 'आज बन्द', closedNow: 'अहिले बन्द', unknown: 'समय उपलब्ध छैन', source: 'स्रोत', lastChecked: 'पछिल्लो जाँच' }
};

// Nepali labels when the question is written in Devanagari or the browser prefers Nepali
function labelLanguage(query, browserLanguage) {
    return /[\u0900-\u097F]/.test(query || '') || /^ne\b/i.test(browserLanguage || '') ? 'ne' : 'en';
}

// Local date ('YYYY-MM-DD'), weekday key and 'HH:MM' for an instant in a time zone
function localParts(at, timeZone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(at).map(p => [p.type, p.value]));
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        day: DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)],
        time: `${parts.hour}:${parts.minute}`
    };
}

// { open: true|false|null, reason, source, last_verified, closedAllDay }; open is null when no schedule is on file
function resourceStatus(resource, at = new Date()) {
    const result = { source: resource.source || null, last_verified: resource.last_verified || null };
    const schedule = resource.schedule;
    if (!schedule || !schedule.timezone || !schedule.weekly) {
        return { ...result, open: null, reason: 'No verified hours on file', closedAllDay: false };
    }
    const { date, day, time } = localParts(at, schedule.timezone);
    const exception = (schedule.exceptions || []).find(e => e.date === date);
    if (exception && exception.closed) {
        return { ...result, open: false, reason: exception.reason || 'Closed on this date', closedAllDay: true };
    }
    const hours = exception && exception.hours ? exception.hours : schedule.weekly[day] || [];
    if (!hours.length) return { ...result, open: false, reason: 'Not open on this day', closedAllDay: true };
    const open = hours.some(([from, to]) => time >= from && time < to);
    const text = hours.map(([from, to]) => `${from}–${to}`).join(', ');
    const reason = (exception ? `${exception.reason || 'Special hours'}: ` : 'Regular hours: ') + text;
    return { ...result, open, reason, closedAllDay: false };
}

// One-line answer, e.g. "Closed today · Holiday closure · Source: https://… · Last checked: 2026-12-01"
function statusLine(resource, at, lang = 'en') {
    const labels = STATUS_LABELS[lang] || STATUS_LABELS.en;
    const s = resourceStatus(resource, at);
    const state = s.open === null ? labels.unknown : s.open ? labels.open : s.closedAllDay ? labels.closedToday : labels.closedNow;
    return [state, s.reason, `${labels.source}: ${s.source || '—'}`, `${labels.lastChecked}: ${s.last_verified || '—'}`].join(' · ');
}

if (typeof window !== 'undefined') {
    window.resourceStatus = resourceStatus;
    window.statusLine = statusLine;
    window.labelLanguage = labelLanguage;
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { resourceStatus, statusLine, labelLanguage, STATUS_LABELS };
}
