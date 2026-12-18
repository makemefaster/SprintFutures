// Escapes user-provided strings (names, categories, bibs) before injecting into HTML
export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Generates a collision-safe string ID
export function makeId() {
    return typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Downloads an array of row objects as a CSV file
export function downloadCsv(filename, headers, rows) {
    const escapeCell = (val) => {
        const s = val === null || val === undefined ? '' : String(val);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
        headers.map(escapeCell).join(','),
        ...rows.map(r => r.map(escapeCell).join(','))
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

// Keeps venue TVs and commissaire tablets awake during racing
export async function enableWakeLock() {
    if (!('wakeLock' in navigator)) return;
    let lock = null;
    const requestLock = async () => {
        try {
            lock = await navigator.wakeLock.request('screen');
        } catch (_) { /* Ignore battery-saver restrictions */ }
    };
    await requestLock();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') requestLock();
    });
}
