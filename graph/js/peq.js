'use strict';

import { createLogGrid } from './dsp.js';

export const DEFAULT_FS = 48000;

export const PEQ_TYPES = [
    { value: 'PK', label: 'PK (Peaking)' },
    { value: 'LSQ', label: 'LSQ (Low Shelf)' },
    { value: 'HSQ', label: 'HSQ (High Shelf)' }
];

// Standard 127-band fine-grained GraphicEQ frequencies used by Wavelet / AutoEq (20 Hz - 20 kHz)
export const WAVELET_127_FREQS = [
    20, 21, 22, 23, 24, 26, 27, 29, 30, 32, 34, 36, 38, 40, 43, 45, 48, 50, 53, 56,
    59, 63, 66, 70, 74, 78, 83, 87, 92, 97, 103, 109, 115, 121, 128, 136, 143, 151,
    160, 169, 178, 188, 199, 210, 222, 235, 248, 262, 277, 292, 309, 326, 345, 364,
    385, 406, 429, 453, 479, 506, 534, 565, 596, 630, 665, 703, 743, 784, 829, 875,
    924, 977, 1032, 1090, 1151, 1216, 1284, 1357, 1433, 1514, 1599, 1689, 1784, 1885,
    1991, 2103, 2221, 2347, 2479, 2618, 2766, 2921, 3086, 3260, 3443, 3637, 3842, 4058,
    4287, 4528, 4783, 5052, 5337, 5637, 5955, 6290, 6644, 7018, 7414, 7831, 8272, 8738,
    9230, 9749, 10298, 10878, 11490, 12137, 12821, 13543, 14305, 15110, 15961, 16860,
    17809, 18812, 19871
];

/**
 * Computes RBJ Audio EQ Cookbook digital biquad coefficients at sample rate fs.
 * @param {'PK'|'LSQ'|'HSQ'} type
 * @param {number} freq
 * @param {number} gainDb
 * @param {number} q
 * @param {number} [fs=48000]
 */
export function computeBiquadCoeffs(type, freq, gainDb, q, fs = DEFAULT_FS) {
    if (
        !Number.isFinite(freq) || freq <= 0 || freq >= fs * 0.499 ||
        !Number.isFinite(gainDb) || Math.abs(gainDb) < 1e-9 ||
        !Number.isFinite(q) || q <= 0
    ) {
        return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
    }

    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / fs;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * q);

    let b0, b1, b2, a0, a1, a2;

    if (type === 'LSQ') {
        const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cosW0 + twoSqrtAAlpha);
        b1 = 2 * A * ((A - 1) - (A + 1) * cosW0);
        b2 = A * ((A + 1) - (A - 1) * cosW0 - twoSqrtAAlpha);
        a0 = (A + 1) + (A - 1) * cosW0 + twoSqrtAAlpha;
        a1 = -2 * ((A - 1) + (A + 1) * cosW0);
        a2 = (A + 1) + (A - 1) * cosW0 - twoSqrtAAlpha;
    } else if (type === 'HSQ') {
        const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cosW0 + twoSqrtAAlpha);
        b1 = -2 * A * ((A - 1) + (A + 1) * cosW0);
        b2 = A * ((A + 1) + (A - 1) * cosW0 - twoSqrtAAlpha);
        a0 = (A + 1) - (A - 1) * cosW0 + twoSqrtAAlpha;
        a1 = 2 * ((A - 1) - (A + 1) * cosW0);
        a2 = (A + 1) - (A - 1) * cosW0 - twoSqrtAAlpha;
    } else {
        // PK (Peaking)
        b0 = 1 + alpha * A;
        b1 = -2 * cosW0;
        b2 = 1 - alpha * A;
        a0 = 1 + alpha / A;
        a1 = -2 * cosW0;
        a2 = 1 - alpha / A;
    }

    return {
        b0: b0 / a0,
        b1: b1 / a0,
        b2: b2 / a0,
        a0: 1,
        a1: a1 / a0,
        a2: a2 / a0
    };
}

/**
 * Evaluates the magnitude response (in dB) of a biquad at frequency `freq` using
 * the numerically stable sin²(w/2) form.
 */
export function biquadMagnitudeDb(c, freq, fs = DEFAULT_FS) {
    const w = (2 * Math.PI * freq) / fs;
    const sinHalf = Math.sin(w * 0.5);
    const phi = sinHalf * sinHalf;

    const bSum = c.b0 + c.b1 + c.b2;
    const aSum = c.a0 + c.a1 + c.a2;

    const num =
        bSum * bSum -
        4 * (c.b0 * c.b1 + 4 * c.b0 * c.b2 + c.b1 * c.b2) * phi +
        16 * c.b0 * c.b2 * phi * phi;
    const den =
        aSum * aSum -
        4 * (c.a0 * c.a1 + 4 * c.a0 * c.a2 + c.a1 * c.a2) * phi +
        16 * c.a0 * c.a2 * phi * phi;

    if (den <= 0 || num <= 0) return 0;
    return 10 * Math.log10(num / den);
}

/**
 * Precomputes biquad coefficients for all enabled filters in a PEQ bank.
 * @param {Array<{enabled?: boolean, type: string, freq: number, gain: number, q: number}>} filters
 * @param {number} [fs=48000]
 */
export function compilePEQBank(filters, fs = DEFAULT_FS) {
    const compiled = [];
    for (const f of filters || []) {
        if (f.enabled === false) continue;
        if (!Number.isFinite(f.gain) || Math.abs(f.gain) < 1e-9) continue;
        compiled.push(computeBiquadCoeffs(f.type || 'PK', Number(f.freq), Number(f.gain), Number(f.q), fs));
    }
    return compiled;
}

/**
 * Evaluates total PEQ gain in dB at a given frequency.
 */
export function evaluatePEQAtFreq(compiledBank, freq, fs = DEFAULT_FS) {
    let total = 0;
    for (const c of compiledBank) {
        total += biquadMagnitudeDb(c, freq, fs);
    }
    return total;
}

/**
 * Applies a PEQ filter list to curve points (FR, Target, or Preference Bounds).
 */
export function applyPEQToPoints(points, filters, keys = ['db'], fs = DEFAULT_FS) {
    if (!points || points.length === 0) return [];
    const bank = compilePEQBank(filters, fs);
    if (bank.length === 0) return points.map(p => ({ ...p }));

    return points.map(p => {
        const delta = evaluatePEQAtFreq(bank, p.freq, fs);
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] += delta;
        }
        return out;
    });
}

/**
 * Computes the recommended negative preamp (dB) so the combined PEQ never exceeds 0 dB.
 */
export function computePreampDb(filters, fs = DEFAULT_FS) {
    const bank = compilePEQBank(filters, fs);
    if (bank.length === 0) return 0;

    const grid = createLogGrid(20, 20000, 48);
    let maxGain = 0;
    for (const f of grid) {
        const g = evaluatePEQAtFreq(bank, f, fs);
        if (g > maxGain) maxGain = g;
    }
    if (maxGain <= 0) return 0;
    return -Math.ceil(maxGain * 10) / 10;
}

/**
 * Exports filters in Equalizer APO text format.
 */
export function exportEqualizerAPO(filters, { fs = DEFAULT_FS } = {}) {
    const preamp = computePreampDb(filters, fs);
    const lines = [`Preamp: ${preamp.toFixed(1)} dB`];

    (filters || []).forEach((f, idx) => {
        const stateStr = f.enabled === false ? 'OFF' : 'ON';
        const typeStr = ['PK', 'LSQ', 'HSQ'].includes(f.type) ? f.type : 'PK';
        const freq = Math.round(Number(f.freq) * 10) / 10;
        const gain = Number(f.gain || 0).toFixed(1);
        const q = Number(f.q || 1).toFixed(2);
        lines.push(`Filter ${idx + 1}: ${stateStr} ${typeStr} Fc ${freq} Hz Gain ${gain} dB Q ${q}`);
    });

    return lines.join('\n');
}

/**
 * Parses Equalizer APO Filter lines into filter objects.
 */
export function parseEqualizerAPO(text) {
    if (typeof text !== 'string') return [];
    const filters = [];
    const lines = text.split(/\r?\n/);

    for (const raw of lines) {
        const line = raw.trim();
        if (!line || !/^Filter\s+\d*\s*:/i.test(line)) continue;

        const m = line.match(
            /^Filter\s+\d*\s*:\s*(ON|OFF)\s+(PK|LSQ|LSC|HSQ|HSC)\s+Fc\s+([0-9.]+)\s*(?:Hz)?\s+Gain\s+([+-]?[0-9.]+)\s*(?:dB)?\s+Q\s+([0-9.]+)/i
        );
        if (!m) continue;

        let type = m[2].toUpperCase();
        if (type === 'LSC') type = 'LSQ';
        if (type === 'HSC') type = 'HSQ';

        const freq = parseFloat(m[3]);
        const gain = parseFloat(m[4]);
        const q = parseFloat(m[5]);
        if (!Number.isFinite(freq) || !Number.isFinite(gain) || !Number.isFinite(q)) continue;

        filters.push({
            enabled: m[1].toUpperCase() === 'ON',
            type,
            freq,
            gain,
            q
        });
    }

    return filters;
}

/**
 * Exports filters in Wavelet GraphicEQ format (127 fine-grained log-spaced bands).
 * Normalizes peak to <= 0.0 dB by default (standard Wavelet/AutoEq behavior).
 */
export function exportWaveletGraphicEQ(filters, { normalizeZeroPeak = true, fs = DEFAULT_FS } = {}) {
    const bank = compilePEQBank(filters, fs);
    const values = WAVELET_127_FREQS.map(f => evaluatePEQAtFreq(bank, f, fs));

    let shift = 0;
    if (normalizeZeroPeak) {
        const maxVal = Math.max(0, ...values);
        if (maxVal > 0) shift = -maxVal;
    }

    const pairs = WAVELET_127_FREQS.map((f, i) => {
        const v = values[i] + shift;
        const clean = Math.abs(v) < 0.05 ? 0 : v;
        return `${f} ${clean.toFixed(1)}`;
    });

    return `GraphicEQ: ${pairs.join('; ')}`;
}
