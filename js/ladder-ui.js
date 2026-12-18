import { db } from '../firebase-config.js';
import { ref, onValue, set, update } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";
import { escapeHtml, downloadCsv, enableWakeLock } from './utils.js';
import { generateCategoryHeats, advanceRound, computeStandings } from './ladder-engine.js';

export function initLadderPage({ mode, totalRounds }) {
    enableWakeLock();

    const params = new URLSearchParams(window.location.search);
    const eventID = params.get('event');
    const isAdmin = params.get('auth') === 'admin';

    if (isAdmin) document.body.classList.add('admin-mode');
    document.getElementById('eventTag').innerText = eventID ? eventID.toUpperCase() : "DEMO";

    // Wire up navigation links with active eventID
    document.querySelectorAll('[data-nav]').forEach(link => {
        const target = link.getAttribute('data-nav');
        const url = new URL(target, window.location.href);
        if (eventID) url.searchParams.set('event', eventID);
        if (isAdmin && target !== 'live.html') url.searchParams.set('auth', 'admin');
        link.href = url.toString();
    });

    let riders = [];
    let heats = [];
    let history = [];
    let roundCounter = 1;
    let manualPhase = false;

    const basePath = `events/${eventID}/${mode}`;

    function showPhase(id) {
        ['phase-qualifying', 'phase-racing', 'phase-standings'].forEach(p => {
            document.getElementById(p).classList.add('hidden');
        });
        document.getElementById(id).classList.remove('hidden');
    }

    function updateCategoryDropdown() {
        const cats = [...new Set(riders.map(r => (r.cat || '').trim()).filter(Boolean))].sort();
        const select = document.getElementById('categoryFilter');
        const current = select.value;
        select.innerHTML = '<option value="ALL">All Categories</option>' +
            cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
        if ([...select.options].some(o => o.value === current)) select.value = current;
    }

    function renderQualifyingTable() {
        const tb = document.getElementById('riderTable');
        const sorted = riders.slice().sort((a, b) => (a.time ?? 999) - (b.time ?? 999));
        if (sorted.length === 0) {
            tb.innerHTML = `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">No riders imported yet. Add riders in the Dashboard first.</td></tr>`;
            return;
        }
        tb.innerHTML = sorted.map((r, i) => `
            <tr class="border-b border-slate-50 last:border-0">
                <td class="px-4 py-2 text-slate-500">${i + 1}</td>
                <td class="px-4 py-2 font-mono text-slate-500">${escapeHtml(r.bib || '-')}</td>
                <td class="px-4 py-2 font-bold text-slate-800">${escapeHtml(r.name)}</td>
                <td class="px-4 py-2 text-slate-600 text-xs uppercase">${escapeHtml(r.cat || '-')}</td>
                <td class="px-4 py-2 font-mono text-blue-600">${r.time === 999 || !r.time ? '-' : escapeHtml(r.time)}</td>
            </tr>
        `).join('');
    }

    function renderHeats() {
        const container = document.getElementById('heatsContainer');
        document.getElementById('roundBadge').innerText = `Round ${roundCounter} of ${totalRounds}`;

        container.innerHTML = heats.map((h, hi) => {
            const catLabel = h.catName
                ? `<span class="bg-black/30 px-2 py-0.5 rounded text-[0.6rem] uppercase tracking-wider ml-2">${escapeHtml(h.catName)}</span>`
                : '';

            const timeControl = isAdmin
                ? `<input type="time" value="${escapeHtml(h.startTime || '')}" onchange="window.ladderActions.setHeatTime(${hi}, this.value)" class="bg-slate-700 text-white text-xs px-2 py-0.5 rounded border border-slate-600" title="Scheduled Start Time">`
                : (h.startTime ? `<span class="text-xs text-green-300 font-mono">⏰ ${escapeHtml(h.startTime)}</span>` : '');

            const clearBtn = isAdmin && ((h.res && h.res.length > 0) || h.riders.some(r => r.status))
                ? `<button onclick="window.ladderActions.clearHeat(${hi})" class="text-[0.65rem] bg-slate-700 hover:bg-red-600 text-slate-200 px-2 py-0.5 rounded transition">Undo</button>`
                : '';

            const rows = h.riders.map(r => {
                const idx = (h.res || []).findIndex(id => String(id) === String(r.id));
                const isInactive = r.status === 'DNS' || r.status === 'DSQ';
                let cls = isAdmin && !isInactive ? 'hover:bg-slate-50 cursor-pointer transition' : '';
                let statusBadge = '';

                if (isInactive) {
                    cls = 'bg-slate-100 opacity-60';
                    statusBadge = `<span class="text-[0.65rem] font-bold px-1.5 py-0.5 rounded ${r.status === 'DSQ' ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-600'}">${r.status}</span>`;
                } else if (idx !== -1) {
                    const promoteCount = mode === 'keirin' ? 2 : 1;
                    const activeCount = h.riders.filter(x => !x.status).length;
                    const relegateStart = Math.max(promoteCount, activeCount - promoteCount);

                    if (roundCounter < totalRounds) {
                        if (idx < promoteCount) {
                            cls = 'pos-top';
                            statusBadge = '<span class="text-green-800 font-bold text-xs">⬆️ UP</span>';
                        } else if (idx >= relegateStart) {
                            cls = 'pos-bot';
                            statusBadge = '<span class="text-red-800 font-bold text-xs">⬇️ DOWN</span>';
                        } else {
                            cls = 'pos-mid';
                            statusBadge = '<span class="text-yellow-800 font-bold text-xs">↔️ STAY</span>';
                        }
                    } else if (idx === 0) {
                        cls = 'bg-yellow-100 border-l-4 border-yellow-400';
                    }
                }

                const bibBadge = r.bib
                    ? `<span class="bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded text-xs font-mono mr-2">#${escapeHtml(r.bib)}</span>`
                    : '';

                const adminStatusBtns = isAdmin ? `
                    <div class="flex items-center gap-1 ml-2" onclick="event.stopPropagation()">
                        <button onclick="window.ladderActions.toggleStatus(${hi}, '${escapeHtml(r.id)}', 'DNS')" class="text-[0.6rem] px-1.5 py-0.5 rounded border ${r.status === 'DNS' ? 'bg-slate-700 text-white border-slate-700' : 'text-slate-400 border-slate-200 hover:border-slate-400'}">DNS</button>
                        <button onclick="window.ladderActions.toggleStatus(${hi}, '${escapeHtml(r.id)}', 'DSQ')" class="text-[0.6rem] px-1.5 py-0.5 rounded border ${r.status === 'DSQ' ? 'bg-red-600 text-white border-red-600' : 'text-slate-400 border-slate-200 hover:border-red-400'}">DSQ</button>
                    </div>` : '';

                const placePill = idx !== -1
                    ? `<span class="bg-slate-800 text-white w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold">${idx + 1}</span>`
                    : '';

                return `
                    <div class="rider-select p-3 flex justify-between items-center ${cls}" onclick="window.ladderActions.recordPlace(${hi}, '${escapeHtml(r.id)}')">
                        <div class="flex items-center min-w-0">
                            ${bibBadge}
                            <span class="text-slate-800 font-medium truncate ${isInactive ? 'line-through' : ''}">${escapeHtml(r.name)}</span>
                        </div>
                        <div class="flex items-center space-x-2 flex-shrink-0">
                            ${placePill}
                            ${statusBadge}
                            ${adminStatusBtns}
                        </div>
                    </div>`;
            }).join('');

            return `
                <div class="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
                    <div class="bg-slate-800 text-white p-3 flex justify-between items-center gap-2">
                        <div class="flex items-center min-w-0"><span class="font-bold">${escapeHtml(h.name)}</span> ${catLabel}</div>
                        <div class="flex items-center gap-2">${timeControl} ${clearBtn}</div>
                    </div>
                    <div class="divide-y divide-slate-100">${rows}</div>
                </div>`;
        }).join('');
    }

    function renderStandings() {
        const tb = document.getElementById('resultsBody');
        const standings = computeStandings(heats);
        tb.innerHTML = standings.map(r => `
            <tr class="border-b border-slate-50">
                <td class="px-4 py-3 font-bold text-slate-700">${r.rank}</td>
                <td class="px-4 py-3 font-mono text-slate-500">${escapeHtml(r.bib || '-')}</td>
                <td class="px-4 py-3 font-medium text-slate-800">${escapeHtml(r.name)} ${r.status ? `<span class="text-xs text-red-500">(${escapeHtml(r.status)})</span>` : ''}</td>
                <td class="px-4 py-3 text-xs uppercase text-slate-500">${escapeHtml(r.cat || '-')}</td>
                <td class="px-4 py-3 font-mono text-blue-600">${r.time === 999 || !r.time ? '-' : escapeHtml(r.time)}</td>
            </tr>
        `).join('');
    }

    // Actions exposed to UI
    window.ladderActions = {
        generateHeats() {
            if (!isAdmin) return;
            const selectedCat = document.getElementById('categoryFilter').value;
            const sizeEl = document.getElementById('heatSizeSelector');
            const sizePref = sizeEl ? parseInt(sizeEl.value, 10) : 6;

            const { heats: generated, skipped } = generateCategoryHeats(riders, { mode, selectedCat, sizePref });
            if (generated.length === 0) {
                return alert(`Not enough riders to generate ${mode} heats.${skipped.length ? ' Skipped: ' + skipped.join(', ') : ''}`);
            }
            if (skipped.length > 0 && !confirm(`The following categories have too few riders and will be skipped:\n${skipped.join(', ')}\n\nContinue anyway?`)) {
                return;
            }

            heats = generated;
            history = [];
            roundCounter = 1;
            manualPhase = false;
            set(ref(db, basePath), { heats, history, roundCounter, isFinished: false, lastUpdate: Date.now() });
        },

        recordPlace(hi, rid) {
            if (!isAdmin) return;
            const h = heats[hi];
            const rider = h.riders.find(r => String(r.id) === String(rid));
            if (!rider || rider.status === 'DNS' || rider.status === 'DSQ') return;

            const current = (h.res || []).map(String);
            const updated = current.includes(String(rid))
                ? current.filter(x => x !== String(rid))
                : [...current, String(rid)];

            // Targeted update prevents clobbering concurrent heat taps
            update(ref(db, `${basePath}/heats/${hi}`), { res: updated });
        },

        toggleStatus(hi, rid, statusType) {
            if (!isAdmin) return;
            const h = heats[hi];
            const updatedRiders = h.riders.map(r => {
                if (String(r.id) !== String(rid)) return r;
                return { ...r, status: r.status === statusType ? '' : statusType };
            });
            const updatedRes = (h.res || []).filter(id => String(id) !== String(rid));
            update(ref(db, `${basePath}/heats/${hi}`), { riders: updatedRiders, res: updatedRes });
        },

        setHeatTime(hi, timeVal) {
            if (!isAdmin) return;
            update(ref(db, `${basePath}/heats/${hi}`), { startTime: timeVal });
        },

        clearHeat(hi) {
            if (!isAdmin) return;
            const clearedRiders = heats[hi].riders.map(r => ({ ...r, status: '' }));
            update(ref(db, `${basePath}/heats/${hi}`), { res: [], riders: clearedRiders });
        },

        finishRound() {
            if (!isAdmin) return;
            for (const h of heats) {
                const activeCount = h.riders.filter(r => r.status !== 'DNS' && r.status !== 'DSQ').length;
                if ((h.res || []).length < activeCount) {
                    return alert(`Please finish placing all active riders in ${h.name} (${h.catName || 'General'}) first.`);
                }
            }

            const nextHistory = [...history, {
                round: roundCounter,
                timestamp: Date.now(),
                heats: JSON.parse(JSON.stringify(heats))
            }];

            if (roundCounter >= totalRounds) {
                set(ref(db, basePath), { heats, history: nextHistory, roundCounter, isFinished: true, lastUpdate: Date.now() });
                return;
            }

            const nextHeats = advanceRound(heats, mode);
            set(ref(db, basePath), {
                heats: nextHeats,
                history: nextHistory,
                roundCounter: roundCounter + 1,
                isFinished: false,
                lastUpdate: Date.now()
            });
        },

        endEventEarly() {
            if (!isAdmin || !confirm("End event now and publish current standings?")) return;
            set(ref(db, basePath), { heats, history, roundCounter, isFinished: true, earlyEnd: true, lastUpdate: Date.now() });
        },

        wipeEvent() {
            if (!isAdmin || !confirm(`Reset ${mode.toUpperCase()} heats and history? (Imported riders will be kept)`)) return;
            manualPhase = false;
            set(ref(db, basePath), { heats: [], history: [], roundCounter: 1, isFinished: false, lastUpdate: Date.now() });
        },

        forcePhase(phaseId) {
            manualPhase = true;
            showPhase(phaseId);
            if (phaseId === 'phase-qualifying') renderQualifyingTable();
        },

        exportResultsCsv() {
            const standings = computeStandings(heats);
            const rows = standings.map(r => [r.rank, r.bib || '', r.name, r.cat || '', r.time === 999 ? '' : r.time, r.status || 'OK']);
            downloadCsv(`${eventID || 'event'}-${mode}-results.csv`, ['Rank', 'Bib', 'Name', 'Category', 'Qualifying Time', 'Status'], rows);
        }
    };

    // Firebase Sync
    if (eventID) {
        onValue(ref(db, `events/${eventID}/riders`), snap => {
            riders = snap.val() || [];
            updateCategoryDropdown();
            if (!manualPhase && heats.length === 0 && history.length === 0) renderQualifyingTable();
        });

        onValue(ref(db, basePath), snap => {
            const data = snap.val();
            if (data) {
                heats = (data.heats || []).map(h => ({ ...h, riders: h.riders || [], res: h.res || [] }));
                history = data.history || [];
                roundCounter = data.roundCounter || 1;
                updateCategoryDropdown();

                if (!manualPhase) {
                    if (data.isFinished) {
                        showPhase('phase-standings');
                        renderStandings();
                    } else if (heats.length > 0) {
                        showPhase('phase-racing');
                        renderHeats();
                    } else {
                        showPhase('phase-qualifying');
                        renderQualifyingTable();
                    }
                }
            } else {
                renderQualifyingTable();
                showPhase('phase-qualifying');
            }
        });
    }
}
