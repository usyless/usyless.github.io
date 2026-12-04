'use strict';

export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;
export const DEFAULT_PIVOT_FREQ = 1000;

/**
 * Parses a CSV or TXT frequency response (freq, dB) into sorted, deduplicated points.
 * @param {string} text
 * @returns {Array<{freq: number, db: number}>}
 */
export function parseFRData(text) {
    if (typeof text !== 'string') return [];
    const points = [];
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;

        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 2) continue;

        const freq = Number(parts[0]);
        const db = Number(parts[1]);
        if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(db)) continue;

        points.push({ freq, db });
    }

    if (points.length === 0) return [];

    points.sort((a, b) => a.freq - b.freq);

    const deduped = [];
    for (const pt of points) {
        if (deduped.length > 0 && deduped[deduped.length - 1].freq === pt.freq) {
            deduped[deduped.length - 1] = pt;
        } else {
            deduped.push(pt);
        }
    }
    return deduped;
}

/**
 * Parses a CSV or TXT preference bound target (freq, db, upper_db, lower_db).
 * @param {string} text
 * @returns {Array<{freq: number, db: number, upper: number, lower: number}>}
 */
export function parsePreferenceBounds(text) {
    if (typeof text !== 'string') return [];
    const points = [];
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;

        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 4) continue;

        const freq = Number(parts[0]);
        const db = Number(parts[1]);
        const boundA = Number(parts[2]);
        const boundB = Number(parts[3]);
        if (
            !Number.isFinite(freq) || freq <= 0 ||
            !Number.isFinite(db) ||
            !Number.isFinite(boundA) ||
            !Number.isFinite(boundB)
        ) {
            continue;
        }

        const upper = Math.max(boundA, boundB);
        const lower = Math.min(boundA, boundB);
        points.push({ freq, db, upper, lower });
    }

    if (points.length === 0) return [];

    points.sort((a, b) => a.freq - b.freq);

    const deduped = [];
    for (const pt of points) {
        if (deduped.length > 0 && deduped[deduped.length - 1].freq === pt.freq) {
            deduped[deduped.length - 1] = pt;
        } else {
            deduped.push(pt);
        }
    }
    return deduped;
}

/**
 * Strips common FR file extensions (.csv, .txt).
 * @param {string} filename
 * @returns {string}
 */
export function stripExtension(filename) {
    return String(filename || '').replace(/\.(csv|txt|tsv|fr)$/i, '').trim();
}

/**
 * Detects an explicit or potential L/R channel suffix from a filename stem.
 * Returns { stem, explicitBase, explicitChannel, suffixBase, suffixChannel }.
 * @param {string} filename
 */
export function parseChannelInfo(filename) {
    const stem = stripExtension(filename);

    // Explicit separator: "HD600 L", "HD600_R", "HD600-L", "HD600.R"
    let m = stem.match(/^(.*?)[\s_\-.]+([LR])$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: true
        };
    }

    // Parenthesized or bracketed: "HD600 (L)", "HD600[R]"
    m = stem.match(/^(.*?)\s*[\(\[]([LR])[\)\]]$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: true
        };
    }

    // Direct trailing L or R without separator (e.g. "HD600L" / "HD600R")
    // Only paired when the opposite-channel counterpart with the exact same base exists.
    m = stem.match(/^(.+)([LR])$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: false
        };
    }

    return {
        stem,
        base: stem,
        channel: null,
        explicit: false
    };
}

/**
 * Checks whether two filenames form an L/R pair.
 * Returns { baseName, leftIsFirst } if they match, or null otherwise.
 * @param {string} nameA
 * @param {string} nameB
 */
export function matchLRPair(nameA, nameB) {
    const infoA = parseChannelInfo(nameA);
    const infoB = parseChannelInfo(nameB);

    if (!infoA.channel || !infoB.channel) return null;
    if (infoA.channel === infoB.channel) return null;
    if (infoA.base.toLowerCase() !== infoB.base.toLowerCase()) return null;

    return {
        baseName: infoA.base,
        leftIsFirst: infoA.channel === 'L'
    };
}

/**
 * Binary-search log-frequency linear interpolation.
 * Returns null if freq is outside [points[0].freq, points[n-1].freq] unless clamp=true.
 * @param {Array<Object>} points
 * @param {number} freq
 * @param {string} [key='db']
 * @param {boolean} [clamp=false]
 * @returns {number|null}
 */
export function interpolateLogX(points, freq, key = 'db', clamp = false) {
    const n = points.length;
    if (n === 0 || !Number.isFinite(freq) || freq <= 0) return null;
    if (n === 1) return clamp || points[0].freq === freq ? points[0][key] : null;

    if (freq <= points[0].freq) {
        return (clamp || freq === points[0].freq) ? points[0][key] : null;
    }
    if (freq >= points[n - 1].freq) {
        return (clamp || freq === points[n - 1].freq) ? points[n - 1][key] : null;
    }

    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].freq <= freq) lo = mid;
        else hi = mid;
    }

    const p0 = points[lo];
    const p1 = points[hi];
    const logF = Math.log2(freq);
    const log0 = Math.log2(p0.freq);
    const log1 = Math.log2(p1.freq);
    const t = log1 === log0 ? 0 : (logF - log0) / (log1 - log0);
    return p0[key] + t * (p1[key] - p0[key]);
}

/**
 * Generates a logarithmic frequency grid between minFreq and maxFreq at given PPO.
 * @param {number} [minFreq=20]
 * @param {number} [maxFreq=20000]
 * @param {number} [ppo=48]
 * @returns {number[]}
 */
export function createLogGrid(minFreq = MIN_FREQ, maxFreq = MAX_FREQ, ppo = 48) {
    const freqs = [];
    const octaves = Math.log2(maxFreq / minFreq);
    const steps = Math.max(1, Math.round(octaves * ppo));
    for (let i = 0; i <= steps; i++) {
        const f = minFreq * Math.pow(2, (octaves * i) / steps);
        freqs.push(f);
    }
    return freqs;
}

/**
 * Averages two channel curves (L and R) in dB on a common 48 PPO logarithmic grid
 * over their overlapping frequency range.
 * @param {Array<{freq: number, db: number}>} leftPoints
 * @param {Array<{freq: number, db: number}>} rightPoints
 * @param {number} [ppo=48]
 * @returns {Array<{freq: number, db: number}>}
 */
export function averageChannelCurves(leftPoints, rightPoints) {
    if (!leftPoints.length || !rightPoints.length) return [];

    const minF = Math.max(leftPoints[0].freq, rightPoints[0].freq);
    const maxF = Math.min(leftPoints[leftPoints.length - 1].freq, rightPoints[rightPoints.length - 1].freq);
    if (minF > maxF) return [];

    const freqSet = new Set();
    for (const p of leftPoints) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    for (const p of rightPoints) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    const freqs = Array.from(freqSet).sort((a, b) => a - b);

    const result = [];
    for (const freq of freqs) {
        const lDb = interpolateLogX(leftPoints, freq, 'db', false);
        const rDb = interpolateLogX(rightPoints, freq, 'db', false);
        if (lDb !== null && rDb !== null) {
            result.push({ freq, db: (lDb + rDb) * 0.5 });
        }
    }
    return result;
}

/**
 * Applies a linear dB/octave tilt pivoted at pivotFreq (default 1000 Hz).
 * @param {Array<Object>} points
 * @param {number} tiltDbPerOct
 * @param {number} [pivotFreq=1000]
 * @param {string[]} [keys=['db']]
 * @returns {Array<Object>}
 */
export function applyTilt(points, tiltDbPerOct, pivotFreq = DEFAULT_PIVOT_FREQ, keys = ['db']) {
    if (!tiltDbPerOct || !Number.isFinite(tiltDbPerOct) || !points.length) {
        return points.map(p => ({ ...p }));
    }
    const safePivot = pivotFreq > 0 ? pivotFreq : DEFAULT_PIVOT_FREQ;
    return points.map(p => {
        const delta = tiltDbPerOct * Math.log2(p.freq / safePivot);
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] += delta;
        }
        return out;
    });
}

/**
 * Subtracts targetPoints (interpolated in log-freq) from points.
 * @param {Array<Object>} points
 * @param {Array<{freq: number, db: number}>} targetPoints
 * @param {string[]} [keys=['db']]
 * @returns {Array<Object>}
 */
export function applyCompensation(points, targetPoints, keys = ['db']) {
    if (!targetPoints || targetPoints.length === 0) {
        return points.map(p => ({ ...p }));
    }
    const result = [];
    for (const p of points) {
        const tDb = interpolateLogX(targetPoints, p.freq, 'db', false);
        if (tDb === null) continue;
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] -= tDb;
        }
        result.push(out);
    }
    return result;
}

/**
 * Applies fractional-octave Gaussian smoothing in log2-frequency space.
 * Spacing-weighted so non-uniformly sampled files smooth accurately.
 * @param {Array<Object>} points
 * @param {number} octFraction e.g. 1/12 for 1/12-octave smoothing, 0 for none
 * @param {string[]} [keys=['db']]
 * @returns {Array<Object>}
 */
export function applySmoothing(points, octFraction, keys = ['db']) {
    const n = points.length;
    if (!octFraction || octFraction <= 0 || n < 3) {
        return points.map(p => ({ ...p }));
    }

    const logFreqs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        logFreqs[i] = Math.log2(points[i].freq);
    }

    // Trapezoidal log-frequency interval weights
    const dx = new Float64Array(n);
    dx[0] = Math.max(1e-6, logFreqs[1] - logFreqs[0]);
    dx[n - 1] = Math.max(1e-6, logFreqs[n - 1] - logFreqs[n - 2]);
    for (let i = 1; i < n - 1; i++) {
        dx[i] = Math.max(1e-6, 0.5 * (logFreqs[i + 1] - logFreqs[i - 1]));
    }

    // Gaussian with FWHM = octFraction
    const sigma = octFraction / 2.354820045;
    const invTwoSigmaSq = 1 / (2 * sigma * sigma);
    const maxRadius = Math.max(octFraction * 1.5, sigma * 3);

    const result = new Array(n);
    for (let i = 0; i < n; i++) {
        const center = logFreqs[i];
        const sums = {};
        for (const k of keys) sums[k] = 0;
        let wSum = 0;

        // Walk left
        for (let j = i; j >= 0; j--) {
            const dist = center - logFreqs[j];
            if (dist > maxRadius) break;
            const w = Math.exp(-(dist * dist) * invTwoSigmaSq) * dx[j];
            wSum += w;
            for (const k of keys) sums[k] += points[j][k] * w;
        }
        // Walk right
        for (let j = i + 1; j < n; j++) {
            const dist = logFreqs[j] - center;
            if (dist > maxRadius) break;
            const w = Math.exp(-(dist * dist) * invTwoSigmaSq) * dx[j];
            wSum += w;
            for (const k of keys) sums[k] += points[j][k] * w;
        }

        const out = { ...points[i] };
        if (wSum > 0) {
            for (const k of keys) out[k] = sums[k] / wSum;
        }
        result[i] = out;
    }

    return result;
}

/**
 * Computes the normalization dB offset for a curve.
 * @param {Array<{freq: number, db: number}>} points
 * @param {'none'|'freq'|'average'} mode
 * @param {{freq?: number, avgMinFreq?: number, avgMaxFreq?: number, refDb?: number}} options
 * @returns {number}
 */
export function computeNormalizationOffset(points, mode, options = {}) {
    if (!points.length || mode === 'none') return 0;

    const refDb = Number.isFinite(options.refDb) ? options.refDb : 0;

    if (mode === 'freq') {
        const targetFreq = Number.isFinite(options.freq) && options.freq > 0 ? options.freq : 1000;
        const val = interpolateLogX(points, targetFreq, 'db', true);
        return val === null ? 0 : refDb - val;
    }

    if (mode === 'average') {
        const minF = Math.max(MIN_FREQ, Number.isFinite(options.avgMinFreq) ? options.avgMinFreq : 300);
        const maxF = Math.min(MAX_FREQ, Number.isFinite(options.avgMaxFreq) ? options.avgMaxFreq : 3000);
        const lo = Math.min(minF, maxF);
        const hi = Math.max(minF, maxF);

        if (lo === hi) {
            const val = interpolateLogX(points, lo, 'db', true);
            return val === null ? 0 : refDb - val;
        }

        // Sample uniformly in log-frequency space for true perceptual octave-weighted average
        const sampleCount = 128;
        const logLo = Math.log2(lo);
        const logHi = Math.log2(hi);
        let sum = 0;
        let count = 0;
        for (let i = 0; i <= sampleCount; i++) {
            const f = Math.pow(2, logLo + ((logHi - logLo) * i) / sampleCount);
            const v = interpolateLogX(points, f, 'db', false);
            if (v !== null) {
                sum += v;
                count++;
            }
        }
        if (count === 0) {
            // Fallback to average of all available points
            let s = 0;
            for (const p of points) s += p.db;
            return refDb - s / points.length;
        }
        return refDb - sum / count;
    }

    return 0;
}

/**
 * Adds a constant dB offset to specified keys of each point.
 * @param {Array<Object>} points
 * @param {number} offsetDb
 * @param {string[]} [keys=['db']]
 * @returns {Array<Object>}
 */
export function applyOffset(points, offsetDb, keys = ['db']) {
    if (!offsetDb || !Number.isFinite(offsetDb)) {
        return points.map(p => ({ ...p }));
    }
    return points.map(p => {
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] += offsetDb;
        }
        return out;
    });
}

/**
 * Evaluates a curve item through the full processing pipeline:
 * 1. Raw points (or L+R averaged points)
 * 2. Item tilt (pivoted at 1 kHz)
 * 3. Optional compensation against another Target or FR (using that source's raw + own tilt)
 * 4. Global tilt (pivoted at 1 kHz)
 * 5. Fractional-octave smoothing
 * 6. Global normalization + per-item dB offset
 *
 * @param {Object} item
 * @param {Map<string, Object>} itemsById
 * @param {Object} settings
 * @returns {Array<Object>}
 */
export function evaluateCurve(item, itemsById, settings) {
    if (!item || !item.points || item.points.length === 0) return [];

    const keys = item.kind === 'preference' ? ['db', 'upper', 'lower'] : ['db'];
    const pivot = settings.tiltPivotFreq || DEFAULT_PIVOT_FREQ;

    // 1 & 2. Raw + item's own tilt
    let pts = applyTilt(item.points, item.tilt || 0, pivot, keys);

    // 3. Compensation (allowed for FR and preference bounds; targets can also compensate if desired)
    if (item.compensationId && item.compensationId !== item.id) {
        const compSource = itemsById.get(item.compensationId);
        if (compSource && compSource.points && compSource.points.length > 0) {
            const compPts = applyTilt(compSource.points, compSource.tilt || 0, pivot, ['db']);
            pts = applyCompensation(pts, compPts, keys);
        }
    }

    // 4. Global tilt
    if (settings.globalTilt) {
        pts = applyTilt(pts, settings.globalTilt, pivot, keys);
    }

    // 5. Smoothing
    const shouldSmooth = item.kind === 'fr' || settings.smoothTargets;
    if (shouldSmooth && settings.smoothing > 0) {
        pts = applySmoothing(pts, settings.smoothing, keys);
    }

    // 6. Normalization + per-item dB offset
    const normOffset = computeNormalizationOffset(pts, settings.normMode, {
        freq: settings.normFreq,
        avgMinFreq: settings.normAvgMin,
        avgMaxFreq: settings.normAvgMax,
        refDb: settings.normRefDb
    });
    const totalOffset = normOffset + (Number(item.offsetDb) || 0);
    pts = applyOffset(pts, totalOffset, keys);

    return pts;
}
