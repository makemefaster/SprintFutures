export function generateCategoryHeats(riders, { mode = 'sprint', selectedCat = 'ALL', sizePref = 3 }) {
    const categories = selectedCat === 'ALL'
        ? [...new Set(riders.map(r => (r.cat || 'General').trim()))].sort()
        : [selectedCat];

    const heats = [];
    const skipped = [];
    let heatIndex = 0;

    const nextHeatName = () => {
        // Supports >26 heats cleanly (Heat A ... Heat Z, Heat AA ...)
        let n = heatIndex++;
        let label = '';
        do {
            label = String.fromCharCode(65 + (n % 26)) + label;
            n = Math.floor(n / 26) - 1;
        } while (n >= 0);
        return `Heat ${label}`;
    };

    categories.forEach(cat => {
        const pool = riders
            .filter(r => (r.cat || 'General').trim() === cat)
            .slice()
            .sort((a, b) => (a.time ?? 999) - (b.time ?? 999));

        const minRiders = mode === 'keirin' ? 3 : 2;
        if (pool.length < minRiders) {
            if (pool.length > 0) skipped.push(`${cat} (${pool.length})`);
            return;
        }

        if (mode === 'keirin') {
            // Balanced Keirin splits (max 6 per heat, avoids 6+1 or 6+2)
            const numHeats = Math.ceil(pool.length / 6);
            const baseSize = Math.floor(pool.length / numHeats);
            const remainder = pool.length % numHeats;

            for (let i = 0; i < numHeats; i++) {
                const count = baseSize + (i < remainder ? 1 : 0);
                heats.push({
                    name: nextHeatName(),
                    catName: cat,
                    startTime: '',
                    riders: pool.splice(0, count).map(r => ({ ...r, status: '' })),
                    res: []
                });
            }
        } else {
            // Sprint (2-up or 3-up)
            while (pool.length > 0) {
                let s = sizePref;
                if (sizePref === 3 && pool.length === 4) s = 2; // Split 4 into 2+2 instead of 3+1
                if (pool.length === 2) s = 2;
                if (pool.length === 1 && heats.length > 0) {
                    heats[heats.length - 1].riders.push({ ...pool.shift(), status: '' });
                    continue;
                }
                heats.push({
                    name: nextHeatName(),
                    catName: cat,
                    startTime: '',
                    riders: pool.splice(0, s).map(r => ({ ...r, status: '' })),
                    res: []
                });
            }
        }
    });

    return { heats, skipped };
}

export function advanceRound(heats, mode = 'sprint') {
    // Group heat indices by category so riders never cross into another category
    const byCat = {};
    heats.forEach((h, idx) => {
        const cat = h.catName || 'General';
        (byCat[cat] ??= []).push(idx);
    });

    const nextRiders = heats.map(() => []);

    Object.values(byCat).forEach(indices => {
        indices.forEach((heatIdx, posInCat) => {
            const h = heats[heatIdx];
            const isFirstHeat = posInCat === 0;
            const isLastHeat = posInCat === indices.length - 1;

            // Active finishers first, followed by DNS/DSQ at the bottom of the heat
            const orderedIds = [
                ...(h.res || []),
                ...h.riders.filter(r => !(h.res || []).includes(r.id)).map(r => r.id)
            ];

            orderedIds.forEach((rid, place) => {
                const rider = h.riders.find(x => String(x.id) === String(rid));
                if (!rider) return;
                const cleanRider = { ...rider, status: '' }; // Reset per-round DNS/DSQ flag

                const promoteCount = mode === 'keirin' ? 2 : 1;
                const relegateCount = mode === 'keirin' ? 2 : 1;
                const relegateStart = Math.max(promoteCount, orderedIds.length - relegateCount);

                if (place < promoteCount) {
                    const target = isFirstHeat ? heatIdx : indices[posInCat - 1];
                    nextRiders[target].push(cleanRider);
                } else if (place >= relegateStart) {
                    const target = isLastHeat ? heatIdx : indices[posInCat + 1];
                    nextRiders[target].push(cleanRider);
                } else {
                    nextRiders[heatIdx].push(cleanRider);
                }
            });
        });
    });

    return heats.map((h, i) => ({
        name: h.name,
        catName: h.catName,
        startTime: '',
        riders: nextRiders[i],
        res: []
    }));
}

export function computeStandings(heats) {
    const byCat = {};
    heats.forEach(h => {
        const cat = h.catName || 'General';
        (byCat[cat] ??= []).push(h);
    });

    const results = [];
    Object.entries(byCat).forEach(([cat, catHeats]) => {
        let rank = 1;
        catHeats.forEach(h => {
            const placed = (h.res || [])
                .map(rid => h.riders.find(r => String(r.id) === String(rid)))
                .filter(Boolean);
            const unplaced = h.riders.filter(r => !(h.res || []).includes(r.id));

            [...placed, ...unplaced].forEach(r => {
                results.push({
                    ...r,
                    cat,
                    rank: rank++,
                    heatName: h.name
                });
            });
        });
    });
    return results;
}
