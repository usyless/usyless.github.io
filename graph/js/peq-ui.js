'use strict';

import {
    PEQ_TYPES,
    computePreampDb,
    exportEqualizerAPO,
    parseEqualizerAPO,
    exportWaveletGraphicEQ
} from './peq.js';
import { createPopup } from './popups.js';

function defaultBands() {
    return [
        { enabled: true, type: 'LSQ', freq: 105, gain: 0, q: 0.71 },
        { enabled: true, type: 'PK', freq: 1000, gain: 0, q: 1.41 },
        { enabled: true, type: 'HSQ', freq: 8000, gain: 0, q: 0.71 }
    ];
}

function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyWithFeedback(button, text) {
    const orig = button.textContent;
    try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied!';
    } catch {
        button.textContent = 'Copy failed';
    }
    setTimeout(() => {
        button.textContent = orig;
    }, 1200);
}

export function initPEQPanel(state) {
    const peqSidebar = document.getElementById('peqSidebar');
    const openPeqBtn = document.getElementById('openPeqBtn');
    const closePeqBtn = document.getElementById('closePeqBtn');
    const peqCurveSelect = document.getElementById('peqCurveSelect');
    const peqStatusText = document.getElementById('peqStatusText');
    const applyNewPeqBtn = document.getElementById('applyNewPeqBtn');
    const peqPreampBadge = document.getElementById('peqPreampBadge');
    const peqBandList = document.getElementById('peqBandList');
    const addPeqBandBtn = document.getElementById('addPeqBandBtn');
    const importApoBtn = document.getElementById('importApoBtn');
    const clearPeqBandsBtn = document.getElementById('clearPeqBandsBtn');
    const exportApoBtn = document.getElementById('exportApoBtn');
    const copyApoBtn = document.getElementById('copyApoBtn');
    const exportWaveletBtn = document.getElementById('exportWaveletBtn');
    const copyWaveletBtn = document.getElementById('copyWaveletBtn');

    let selectedId = '';
    let draftFilters = defaultBands();

    function getSelectedItem() {
        return selectedId ? state.getItem(selectedId) : null;
    }

    function updatePreampDisplay() {
        const preamp = computePreampDb(draftFilters);
        peqPreampBadge.textContent = `Preamp: ${preamp.toFixed(1)} dB`;
    }

    function commitIfEditingPEQ() {
        updatePreampDisplay();
        const item = getSelectedItem();
        if (item && item.isPEQ) {
            state.updatePEQFilters(item.id, draftFilters);
        }
    }

    function updateStatus() {
        const item = getSelectedItem();
        if (!item) {
            peqStatusText.textContent = 'Select any loaded curve to apply PEQ, or export filters directly.';
            applyNewPeqBtn.textContent = 'Create PEQ Curve';
            applyNewPeqBtn.disabled = true;
        } else if (item.isPEQ) {
            peqStatusText.textContent = `Editing remembered PEQ on "${item.name}" live.`;
            applyNewPeqBtn.textContent = 'Save as New PEQ Copy';
            applyNewPeqBtn.disabled = false;
        } else {
            peqStatusText.textContent = `Source: "${item.name}". Click below to add a PEQ'd curve entry.`;
            applyNewPeqBtn.textContent = 'Create PEQ Curve';
            applyNewPeqBtn.disabled = false;
        }
    }

    function populateCurveSelect() {
        const prev = selectedId;
        peqCurveSelect.innerHTML = '';

        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = state.items.length ? 'Select a curve…' : 'No curves loaded';
        peqCurveSelect.appendChild(emptyOpt);

        for (const item of state.items) {
            const opt = document.createElement('option');
            opt.value = item.id;
            const tag = item.isPEQ ? '[PEQ] ' : item.kind === 'target' ? '[Target] ' : item.kind === 'preference' ? '[Bounds] ' : '';
            opt.textContent = `${tag}${item.name}`;
            peqCurveSelect.appendChild(opt);
        }

        if (prev && state.getItem(prev)) {
            peqCurveSelect.value = prev;
        } else {
            selectedId = '';
            peqCurveSelect.value = '';
        }
        updateStatus();
    }

    function renderBands() {
        peqBandList.innerHTML = '';
        draftFilters.forEach((band, idx) => {
            const row = document.createElement('div');
            row.className = 'peqBandRow';

            const onCheck = document.createElement('input');
            onCheck.type = 'checkbox';
            onCheck.checked = band.enabled !== false;
            onCheck.title = 'Enable / bypass filter';
            onCheck.addEventListener('change', () => {
                band.enabled = onCheck.checked;
                commitIfEditingPEQ();
            });

            const typeSel = document.createElement('select');
            typeSel.title = 'Filter type';
            for (const t of PEQ_TYPES) {
                const opt = document.createElement('option');
                opt.value = t.value;
                opt.textContent = t.value;
                typeSel.appendChild(opt);
            }
            typeSel.value = band.type || 'PK';
            typeSel.addEventListener('change', () => {
                band.type = typeSel.value;
                commitIfEditingPEQ();
            });

            const freqIn = document.createElement('input');
            freqIn.type = 'number';
            freqIn.min = '10';
            freqIn.max = '22000';
            freqIn.step = '1';
            freqIn.value = band.freq;
            freqIn.title = 'Center / corner frequency (Hz)';
            freqIn.addEventListener('input', () => {
                const v = parseFloat(freqIn.value);
                if (Number.isFinite(v) && v > 0) {
                    band.freq = v;
                    commitIfEditingPEQ();
                }
            });

            const gainIn = document.createElement('input');
            gainIn.type = 'number';
            gainIn.min = '-30';
            gainIn.max = '30';
            gainIn.step = '0.1';
            gainIn.value = band.gain;
            gainIn.title = 'Gain (dB)';
            gainIn.addEventListener('input', () => {
                const v = parseFloat(gainIn.value);
                if (Number.isFinite(v)) {
                    band.gain = v;
                    commitIfEditingPEQ();
                }
            });

            const qIn = document.createElement('input');
            qIn.type = 'number';
            qIn.min = '0.1';
            qIn.max = '20';
            qIn.step = '0.05';
            qIn.value = band.q;
            qIn.title = 'Q factor';
            qIn.addEventListener('input', () => {
                const v = parseFloat(qIn.value);
                if (Number.isFinite(v) && v > 0) {
                    band.q = v;
                    commitIfEditingPEQ();
                }
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'standardButton iconBtn removeBtn';
            delBtn.textContent = '✕';
            delBtn.title = 'Remove filter band';
            delBtn.addEventListener('click', () => {
                draftFilters.splice(idx, 1);
                renderBands();
                commitIfEditingPEQ();
            });

            row.append(onCheck, typeSel, freqIn, gainIn, qIn, delBtn);
            peqBandList.appendChild(row);
        });
        updatePreampDisplay();
    }

    function selectCurve(id) {
        selectedId = id || '';
        peqCurveSelect.value = selectedId;
        const item = getSelectedItem();
        if (item && item.isPEQ && Array.isArray(item.peqFilters)) {
            draftFilters = item.peqFilters.map(f => ({ ...f }));
            renderBands();
        }
        updateStatus();
    }

    function openForItem(id) {
        peqSidebar.classList.remove('hidden');
        populateCurveSelect();
        if (id && state.getItem(id)) {
            selectCurve(id);
        } else if (!selectedId && state.items.length > 0) {
            selectCurve(state.items[0].id);
        }
    }

    openPeqBtn.addEventListener('click', () => {
        if (peqSidebar.classList.contains('hidden')) {
            openForItem(selectedId);
        } else {
            peqSidebar.classList.add('hidden');
        }
    });

    closePeqBtn.addEventListener('click', () => {
        peqSidebar.classList.add('hidden');
    });

    peqCurveSelect.addEventListener('change', () => {
        selectCurve(peqCurveSelect.value);
    });

    applyNewPeqBtn.addEventListener('click', () => {
        const source = getSelectedItem();
        if (!source) return;
        const created = state.createPEQCurve(source.id, draftFilters);
        if (created) {
            populateCurveSelect();
            selectCurve(created.id);
        }
    });

    addPeqBandBtn.addEventListener('click', () => {
        draftFilters.push({ enabled: true, type: 'PK', freq: 1000, gain: 0, q: 1.41 });
        renderBands();
        commitIfEditingPEQ();
    });

    clearPeqBandsBtn.addEventListener('click', () => {
        draftFilters = [];
        renderBands();
        commitIfEditingPEQ();
    });

    importApoBtn.addEventListener('click', async () => {
        const container = document.createElement('div');
        container.className = 'fieldGroup';

        const heading = document.createElement('h3');
        heading.textContent = 'Import Equalizer APO Filters';
        heading.style.margin = '0';

        const ta = document.createElement('textarea');
        ta.className = 'peqImportArea';
        ta.placeholder = 'Preamp: -3.5 dB\nFilter 1: ON PK Fc 105 Hz Gain 3.5 dB Q 0.71\nFilter 2: ON HSQ Fc 8000 Hz Gain -1.5 dB Q 0.71';

        container.append(heading, ta);
        container.serialise = () => ta.value;

        const text = await createPopup(container, { buttons: 'Import' });
        if (typeof text === 'string' && text.trim()) {
            const parsed = parseEqualizerAPO(text);
            if (parsed.length > 0) {
                draftFilters = parsed;
                renderBands();
                commitIfEditingPEQ();
            } else {
                createPopup('No valid Equalizer APO filter lines were found.', { buttons: 'Ok' });
            }
        }
    });

    function getExportBaseName() {
        const item = getSelectedItem();
        return (item?.name || 'usygraph').replace(/[^a-z0-9_\- ]/gi, '_').trim();
    }

    exportApoBtn.addEventListener('click', () => {
        const text = exportEqualizerAPO(draftFilters);
        downloadTextFile(`${getExportBaseName()} - EqualizerAPO.txt`, text);
    });

    copyApoBtn.addEventListener('click', () => {
        copyWithFeedback(copyApoBtn, exportEqualizerAPO(draftFilters));
    });

    exportWaveletBtn.addEventListener('click', () => {
        const text = exportWaveletGraphicEQ(draftFilters, { normalizeZeroPeak: true });
        downloadTextFile(`${getExportBaseName()} - Wavelet GraphicEQ.txt`, text);
    });

    copyWaveletBtn.addEventListener('click', () => {
        copyWithFeedback(copyWaveletBtn, exportWaveletGraphicEQ(draftFilters, { normalizeZeroPeak: true }));
    });

    // Keep dropdown synced when curves are added/removed
    state.subscribe((reason) => {
        if (reason === 'items') {
            populateCurveSelect();
        }
    });

    renderBands();
    populateCurveSelect();

    return { openForItem };
}
