// ==========================================
// 1. УТИЛИТЫ И ХРАНИЛИЩЕ INDEXEDDB
// ==========================================
let lastLocalWriteTime = 0;
let lastKnownCloudTimestamp = Number(localStorage.getItem('grass_last_cloud_ts') || 0);
let isFilePickerOpen = false;

const IDB_NAME = 'AlenaGrassDB';
const IDB_STORE = 'app_store';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openIDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject('No IndexedDB');
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, val) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('IDB write fallback:', e);
  }
}

async function idbGet(key) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return null;
  }
}

function safeSetLocalStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.warn('LocalStorage quota exceeded, using IndexedDB & Cloud Sync');
  }
}

// ==========================================
// 2. ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
// ==========================================
const tabBtnCalc = document.getElementById('tabBtnCalc');
const tabBtnProjects = document.getElementById('tabBtnProjects');
const tabBtnDiary = document.getElementById('tabBtnDiary');
const tabBtnPants = document.getElementById('tabBtnPants');

const tabContentCalc = document.getElementById('tabContentCalc');
const tabContentProjects = document.getElementById('tabContentProjects');
const tabContentDiary = document.getElementById('tabContentDiary');
const tabContentPants = document.getElementById('tabContentPants');

function activateTab(btn, content) {
  [tabBtnCalc, tabBtnProjects, tabBtnDiary, tabBtnPants].forEach(b => {
    if (b) b.classList.remove('active');
  });
  [tabContentCalc, tabContentProjects, tabContentDiary, tabContentPants].forEach(c => {
    if (c) c.classList.remove('active');
  });
  if (btn) btn.classList.add('active');
  if (content) content.classList.add('active');
}

if (tabBtnCalc) tabBtnCalc.addEventListener('click', () => activateTab(tabBtnCalc, tabContentCalc));
if (tabBtnProjects) tabBtnProjects.addEventListener('click', () => activateTab(tabBtnProjects, tabContentProjects));
if (tabBtnDiary) tabBtnDiary.addEventListener('click', () => activateTab(tabBtnDiary, tabContentDiary));
if (tabBtnPants) tabBtnPants.addEventListener('click', () => activateTab(tabBtnPants, tabContentPants));

// ==========================================
// 3. КАЛЬКУЛЯТОР И WEB SHARE API
// ==========================================
const heightInput = document.getElementById('heightInput');
const bustInput = document.getElementById('bustInput');
const hipsInput = document.getElementById('hipsInput');
const searchInput = document.getElementById('searchInput');

const kHeightVal = document.getElementById('kHeightVal');
const kSizeVal = document.getElementById('kSizeVal');
const fullnessGroupVal = document.getElementById('fullnessGroupVal');
const cardsContainer = document.getElementById('measureCardsContainer');
const tableBody = document.getElementById('tableBody');
const toast = document.getElementById('toast');

const viewCardsBtn = document.getElementById('viewCardsBtn');
const viewTableBtn = document.getElementById('viewTableBtn');
const measureCardsContainer = document.getElementById('measureCardsContainer');
const measureTableContainer = document.getElementById('measureTableContainer');

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

function calculate(skipSave = false) {
  const h = parseFloat(heightInput.value) || 163;
  const og = parseFloat(bustInput.value) || 84;
  const ob = parseFloat(hipsInput.value) || 94;

  const kH = (h - 164) / 6;
  const kB = (og - 88) / 4;
  const fullnessExact = ((ob - og) - (-2)) / 4;

  let fullnessGroupIndex = Math.round(fullnessExact);
  if (fullnessGroupIndex < 0) fullnessGroupIndex = 0;
  if (fullnessGroupIndex > 5) fullnessGroupIndex = 5;

  kHeightVal.textContent = (kH >= 0 ? '+' : '') + kH.toFixed(2);
  kSizeVal.textContent = (kB >= 0 ? '+' : '') + kB.toFixed(2);
  fullnessGroupVal.textContent = `${fullnessGroupIndex}-я группа (${fullnessExact.toFixed(1)})`;

  renderCalculatorViews(kH, kB, og, fullnessGroupIndex);
  if (!skipSave) saveCalcState();
}

function renderCalculatorViews(kH, kB, og, groupIndex) {
  const filter = searchInput.value.toLowerCase().trim();
  cardsContainer.innerHTML = '';
  tableBody.innerHTML = '';

  window.measurementsData.forEach(item => {
    if (filter && !item.code.toLowerCase().includes(filter) && !item.name.toLowerCase().includes(filter)) {
      return;
    }

    const baseVal = item.bases[groupIndex];
    let shiftSize = 0;
    let deltaSizeLabel = '';

    if (item.dynamicB) {
      shiftSize = item.calcShiftB(og, kB, groupIndex);
      const step = item.stepB(og, groupIndex);
      deltaSizeLabel = (step > 0 ? '+' : '') + step.toFixed(1);
    } else {
      shiftSize = item.dB * kB;
      deltaSizeLabel = (item.dB > 0 ? '+' : '') + item.dB.toFixed(1);
    }

    const shiftHeight = item.dH * kH;
    const res = baseVal + shiftHeight + shiftSize;
    const resStr = res.toFixed(2);

    let fullGirthStr = '';
    if (item.code.startsWith('С')) {
      const fullCode = 'О' + item.code.slice(1);
      const fullVal = (res * 2).toFixed(2);
      fullGirthStr = `<div style="font-size:0.7rem; color:var(--accent); margin-top:2px;">Полный (${fullCode}): <strong>${fullVal} см</strong></div>`;
    }

    const row = document.createElement('div');
    row.className = 'measure-row';
    row.innerHTML = `
      <div class="measure-main">
        <div class="measure-code-badge">${item.code}</div>
        <div class="measure-info">
          <div class="measure-name">${item.name}</div>
          <div class="measure-details">
            <span>База: ${baseVal.toFixed(1)}</span>
            <span>ΔР: ${item.dH > 0 ? '+' : ''}${item.dH.toFixed(1)}</span>
            <span>ΔОГ: ${deltaSizeLabel}</span>
          </div>
          ${fullGirthStr}
        </div>
      </div>
      <div class="measure-res-box">
        <span class="measure-res-val">${resStr}</span><span class="measure-res-unit">см</span>
      </div>
    `;
    cardsContainer.appendChild(row);

    let displayName = item.name;
    if (item.code.startsWith('С')) {
      displayName += ` (Полный О${item.code.slice(1)}: ${(res * 2).toFixed(2)} см)`;
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong style="color:var(--accent);">${item.code}</strong></td>
      <td>${displayName}</td>
      <td style="text-align: right;">${baseVal.toFixed(1)}</td>
      <td style="text-align: right;">${item.dH > 0 ? '+' : ''}${item.dH.toFixed(1)}</td>
      <td style="text-align: right;">${deltaSizeLabel}</td>
      <td style="text-align: right; font-weight: 700; color: #fff;">${resStr}</td>
    `;
    tableBody.appendChild(tr);
  });
}

viewCardsBtn.addEventListener('click', () => {
  viewCardsBtn.classList.add('active');
  viewTableBtn.classList.remove('active');
  measureCardsContainer.style.display = 'flex';
  measureTableContainer.style.display = 'none';
});

viewTableBtn.addEventListener('click', () => {
  viewTableBtn.classList.add('active');
  viewCardsBtn.classList.remove('active');
  measureCardsContainer.style.display = 'none';
  measureTableContainer.style.display = 'block';
});

function saveCalcState() {
  safeSetLocalStorage('grass_calc_h_v3_1', heightInput.value);
  safeSetLocalStorage('grass_calc_og_v3_1', bustInput.value);
  safeSetLocalStorage('grass_calc_ob_v3_1', hipsInput.value);
  markDirtyAndPush('calc', false);
}

function loadCalcState() {
  if (localStorage.getItem('grass_calc_h_v3_1')) heightInput.value = localStorage.getItem('grass_calc_h_v3_1');
  if (localStorage.getItem('grass_calc_og_v3_1')) bustInput.value = localStorage.getItem('grass_calc_og_v3_1');
  if (localStorage.getItem('grass_calc_ob_v3_1')) hipsInput.value = localStorage.getItem('grass_calc_ob_v3_1');
}

[heightInput, bustInput, hipsInput].forEach(inp => {
  inp.addEventListener('input', () => {
    lastLocalWriteTime = Date.now();
    calculate(false);
  });
});

searchInput.addEventListener('input', () => calculate(true));

document.getElementById('resetBtn').addEventListener('click', () => {
  lastLocalWriteTime = Date.now();
  heightInput.value = 163;
  bustInput.value = 84;
  hipsInput.value = 94;
  searchInput.value = '';
  calculate(false);
  showToast('Сброшено на 163-84-94');
});

function getCalculationTextString() {
  const snap = getCalculationSnapshot();
  let text = `📐 ALËNA GRASS РАСЧЕТ\nПараметры: Рост ${snap.h} см, ОГ ${snap.og} см, ОБ ${snap.ob} см (${snap.fullnessGroup}-я гр.)\n\n`;
  snap.results.forEach(r => {
    const fullExtra = r.code.startsWith('С') ? ` [Полный О${r.code.slice(1)}: ${(parseFloat(r.val) * 2).toFixed(2)} см]` : '';
    text += `${r.code} (${r.name}): ${r.val} см${fullExtra}\n`;
  });
  return text;
}

document.getElementById('copyBtn').addEventListener('click', () => {
  navigator.clipboard.writeText(getCalculationTextString()).then(() => {
    showToast('Все 23 мерки скопированы!');
  }).catch(() => {
    showToast('Ошибка копирования');
  });
});

const shareCalcBtn = document.getElementById('shareCalcBtn');
if (shareCalcBtn) {
  shareCalcBtn.addEventListener('click', async () => {
    const textData = getCalculationTextString();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'ALËNA GRASS — Расчет мерок',
          text: textData
        });
        return;
      } catch (err) {
        if (err.name !== 'AbortError') console.warn('Share error:', err);
      }
    }
    navigator.clipboard.writeText(textData).then(() => {
      showToast('Скопировано в буфер');
    });
  });
}

// ==========================================
// 3.1 ПЕЧАТЬ И PDF (@media print)
// ==========================================
const printArea = document.getElementById('printArea');

function triggerNativePrint(htmlContent) {
  printArea.innerHTML = htmlContent;
  setTimeout(() => window.print(), 150);
}

function printCalculationSheet(customTitle, snapData) {
  const snap = snapData || getCalculationSnapshot();
  const title = escapeHtml(customTitle || `Карта размерных признаков (${snap.h}-${snap.og}-${snap.ob})`);
  const dateStr = new Date().toLocaleDateString('ru-RU');

  const rowsHtml = snap.results.map(item => {
    const valNum = parseFloat(item.val);
    const fullStr = item.code.startsWith('С') ? `<strong>${(valNum * 2).toFixed(2)} см</strong> (О${item.code.slice(1)})` : '—';
    return `
      <tr>
        <td><strong>${item.code}</strong></td>
        <td>${item.name}</td>
        <td style="text-align:right; font-weight:700;">${item.val} см</td>
        <td style="text-align:right; color:#0369a1;">${fullStr}</td>
      </tr>
    `;
  }).join('');

  const html = `
    <div class="print-top-bar">
      <div>
        <h1>📐 ALËNA GRASS — ${title}</h1>
        <div class="print-sub">Индивидуальный расчет размерных признаков по методике Grasser</div>
      </div>
      <div style="font-size:10pt; color:#475569;">Дата: ${dateStr}</div>
    </div>
    <div class="print-params-grid">
      <div><strong>Рост (Р):</strong> ${snap.h} см</div>
      <div><strong>Обхват груди (ОГ):</strong> ${snap.og} см</div>
      <div><strong>Обхват бедер (ОБ):</strong> ${snap.ob} см</div>
      <div><strong>Полнотная группа:</strong> ${snap.fullnessGroup}-я группа</div>
    </div>
    <table class="print-table">
      <thead>
        <tr>
          <th style="width:65px;">Код</th>
          <th>Наименование размерного признака</th>
          <th style="width:110px; text-align:right;">Рассчитано</th>
          <th style="width:140px; text-align:right;">Полный обхват (×2)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
  triggerNativePrint(html);
}

document.getElementById('printCalcBtn').addEventListener('click', () => {
  printCalculationSheet(null, getCalculationSnapshot());
});

function printProjectPDF(pIdx) {
  const proj = projectsState[pIdx];
  if (!proj) return;
  const statusMap = { active: '🔵 В работе', fitting: '🟡 На примерке', done: '🟢 Готово', archive: '⚪ Архив' };
  const attStatusMap = { work: '🟡 Макет / В работе', defect: '🔴 Дефект посадки', approved: '🟢 В раскрой (Удачно)' };

  const attemptsHtml = (proj.attempts || []).map((att, aIdx) => {
    const stLabel = attStatusMap[att.status || 'work'] || '🟡 В работе';
    const imgsHtml = (att.photos || []).map(src => `<img src="${src}">`).join('');
    return `
      <div class="print-attempt-block">
        <div class="print-attempt-header">
          <span>Попытка моделирования №${aIdx + 1}</span>
          <span>${stLabel}</span>
        </div>
        <div class="print-attempt-notes">${att.text ? escapeHtml(att.text) : '<em>Заметки отсутствуют</em>'}</div>
        ${imgsHtml ? `<div class="print-photos-row">${imgsHtml}</div>` : ''}
      </div>
    `;
  }).join('');

  const html = `
    <div class="print-top-bar">
      <div>
        <h1>${proj.emoji || '👗'} Проект: ${escapeHtml(proj.name)}</h1>
        <div class="print-sub">Паспорт моделирования и история примерок • ALËNA GRASS</div>
      </div>
      <div style="font-size:11pt; font-weight:700;">${statusMap[proj.status || 'active']}</div>
    </div>
    ${attemptsHtml || '<p>Нет добавленных попыток моделирования.</p>'}
  `;
  triggerNativePrint(html);
}

// ==========================================
// 3.2 СОХРАНЕННЫЕ РАСЧЕТЫ
// ==========================================
const SAVED_CALCS_STORAGE_KEY = 'alena_grass_saved_calcs_v1';
let savedCalcsState = [];

const savedCalcsList = document.getElementById('savedCalcsList');
const savedCountBadge = document.getElementById('savedCountBadge');
const saveCalcModal = document.getElementById('saveCalcModal');
const openSaveModalBtn = document.getElementById('openSaveModalBtn');
const closeSaveModalBtn = document.getElementById('closeSaveModalBtn');
const cancelSaveCalcBtn = document.getElementById('cancelSaveCalcBtn');
const confirmSaveCalcBtn = document.getElementById('confirmSaveCalcBtn');
const calcNameInput = document.getElementById('calcNameInput');
const savePreviewParams = document.getElementById('savePreviewParams');

function loadSavedCalcsState() {
  try {
    const data = localStorage.getItem(SAVED_CALCS_STORAGE_KEY);
    if (data) savedCalcsState = JSON.parse(data);
  } catch (e) { console.error(e); }
}

function saveSavedCalcsState() {
  lastLocalWriteTime = Date.now();
  safeSetLocalStorage(SAVED_CALCS_STORAGE_KEY, JSON.stringify(savedCalcsState));
  markDirtyAndPush('savedCalcsState', true);
}

function getCalculationSnapshot() {
  const h = parseFloat(heightInput.value) || 163;
  const og = parseFloat(bustInput.value) || 84;
  const ob = parseFloat(hipsInput.value) || 94;

  const kH = (h - 164) / 6;
  const kB = (og - 88) / 4;
  const fullnessExact = ((ob - og) - (-2)) / 4;
  let groupIndex = Math.round(fullnessExact);
  if (groupIndex < 0) groupIndex = 0;
  if (groupIndex > 5) groupIndex = 5;

  const results = window.measurementsData.map(item => {
    const baseVal = item.bases[groupIndex];
    const shiftSize = item.dynamicB ? item.calcShiftB(og, kB, groupIndex) : item.dB * kB;
    const res = (baseVal + item.dH * kH + shiftSize).toFixed(2);
    return { code: item.code, name: item.name, val: res };
  });

  return { h, og, ob, kH: (kH >= 0 ? '+' : '') + kH.toFixed(2), kB: (kB >= 0 ? '+' : '') + kB.toFixed(2), fullnessGroup: groupIndex, fullnessExact: fullnessExact.toFixed(1), results };
}

function renderSavedCalcs() {
  savedCalcsList.innerHTML = '';
  savedCountBadge.textContent = savedCalcsState.length;

  if (savedCalcsState.length === 0) {
    savedCalcsList.innerHTML = `
      <div style="text-align:center; padding:16px 10px; color:var(--text-muted); font-size:0.8rem; background:var(--row-alt); border-radius:8px; border:1px dashed var(--card-border);">
        У вас пока нет сохраненных расчетов.
      </div>
    `;
    return;
  }

  savedCalcsState.forEach((item, index) => {
    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const card = document.createElement('div');
    card.style.cssText = 'background:var(--row-alt); border:1px solid rgba(255,255,255,0.05); border-radius:10px; padding:12px; display:flex; flex-direction:column; gap:8px;';

    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div>
          <div style="font-weight:700; font-size:0.92rem; color:#fff; word-break:break-word;">${escapeHtml(item.name)}</div>
          <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">🕒 ${dateStr}</div>
        </div>
        <div style="font-size:0.75rem; background:rgba(56,189,248,0.12); color:var(--accent); padding:2px 8px; border-radius:6px; font-weight:700; white-space:nowrap;">
          ${item.fullnessGroup}-я гр.
        </div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; font-size:0.75rem; color:#cbd5e1;">
        <span style="background:rgba(0,0,0,0.3); padding:3px 8px; border-radius:5px;">Рост: <strong>${item.h}</strong> см</span>
        <span style="background:rgba(0,0,0,0.3); padding:3px 8px; border-radius:5px;">ОГ: <strong>${item.og}</strong> см</span>
        <span style="background:rgba(0,0,0,0.3); padding:3px 8px; border-radius:5px;">ОБ: <strong>${item.ob}</strong> см</span>
      </div>
      <div style="display:flex; gap:6px; margin-top:4px; justify-content:flex-end; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" data-saved-action="load" data-index="${index}" style="padding:5px 10px; font-size:0.74rem; flex:0 0 auto;">⚡ Загрузить</button>
        <button type="button" class="btn" data-saved-action="print" data-index="${index}" style="padding:5px 10px; font-size:0.74rem; flex:0 0 auto;" title="Печать / PDF">🖨 PDF</button>
        <button type="button" class="btn" data-saved-action="copy" data-index="${index}" style="padding:5px 10px; font-size:0.74rem; flex:0 0 auto;">📋 Копия</button>
        <button type="button" class="btn" data-saved-action="delete" data-index="${index}" style="padding:5px 8px; font-size:0.74rem; color:#f87171; flex:0 0 auto;" title="Удалить">🗑</button>
      </div>
    `;
    savedCalcsList.appendChild(card);
  });
}

savedCalcsList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-saved-action]');
  if (!btn) return;
  const action = btn.dataset.savedAction;
  const idx = parseInt(btn.dataset.index, 10);
  const item = savedCalcsState[idx];
  if (!item) return;

  if (action === 'load') {
    lastLocalWriteTime = Date.now();
    heightInput.value = item.h;
    bustInput.value = item.og;
    hipsInput.value = item.ob;
    calculate(false);
    showToast(`Расчет «${item.name}» загружен!`);
    heightInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (action === 'print') {
    printCalculationSheet(item.name, item);
  } else if (action === 'copy') {
    let text = `ALËNA GRASS РАСЧЕТ: ${item.name}\nПараметры: Рост ${item.h} см, ОГ ${item.og} см, ОБ ${item.ob} см (${item.fullnessGroup}-я гр.)\n\n`;
    if (item.results) item.results.forEach(r => { text += `${r.code} (${r.name}): ${r.val} см\n`; });
    navigator.clipboard.writeText(text).then(() => showToast(`Мерки «${item.name}» скопированы!`));
  } else if (action === 'delete') {
    if (confirm(`Удалить сохраненный расчет «${item.name}»?`)) {
      savedCalcsState.splice(idx, 1);
      saveSavedCalcsState();
      renderSavedCalcs();
      showToast('Расчет удален');
    }
  }
});

openSaveModalBtn.addEventListener('click', () => {
  savePreviewParams.textContent = `${heightInput.value || 163}-${bustInput.value || 84}-${hipsInput.value || 94}`;
  calcNameInput.value = '';
  saveCalcModal.style.display = 'flex';
  setTimeout(() => calcNameInput.focus(), 50);
});

closeSaveModalBtn.addEventListener('click', () => { saveCalcModal.style.display = 'none'; });
cancelSaveCalcBtn.addEventListener('click', () => { saveCalcModal.style.display = 'none'; });
saveCalcModal.addEventListener('click', (e) => { if (e.target === saveCalcModal) saveCalcModal.style.display = 'none'; });

confirmSaveCalcBtn.addEventListener('click', () => {
  const name = calcNameInput.value.trim() || `Расчет от ${new Date().toLocaleDateString('ru-RU')}`;
  const snap = getCalculationSnapshot();
  savedCalcsState.unshift({ id: 'calc_' + Date.now(), name, createdAt: new Date().toISOString(), ...snap });
  saveSavedCalcsState();
  renderSavedCalcs();
  saveCalcModal.style.display = 'none';
  showToast(`Расчет «${name}» сохранен!`);
});

// ==========================================
// 3.3 МОДЕЛИРОВАНИЕ + ЗАГРУЗКА И СЖАТИЕ ФОТО
// ==========================================
const PROJECTS_STORAGE_KEY = 'alena_grass_projects_folders_v1';
let projectsState = [];
let textSaveDebounce = null;
const projectsListContainer = document.getElementById('projectsList');

async function loadProjectsState() {
  try {
    const idbData = await idbGet(PROJECTS_STORAGE_KEY);
    if (idbData && Array.isArray(idbData)) {
      projectsState = idbData;
      return;
    }
    const saved = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (saved) {
      projectsState = JSON.parse(saved);
      idbSet(PROJECTS_STORAGE_KEY, projectsState);
    }
  } catch (e) { console.error(e); }
}

function saveProjectsState(immediatePush = false) {
  lastLocalWriteTime = Date.now();
  idbSet(PROJECTS_STORAGE_KEY, projectsState);
  safeSetLocalStorage(PROJECTS_STORAGE_KEY, JSON.stringify(projectsState));
  markDirtyAndPush('projectsState', immediatePush);
}

function saveProjectsStateDebounced() {
  lastLocalWriteTime = Date.now();
  clearTimeout(textSaveDebounce);
  textSaveDebounce = setTimeout(() => saveProjectsState(false), 600);
}

function compressImageFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target.result;
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const maxDim = 900;
          let w = img.naturalWidth || img.width || 800;
          let h = img.naturalHeight || img.height || 800;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
            else { w = Math.round(w * maxDim / h); h = maxDim; }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          let compressed = canvas.toDataURL('image/webp', 0.75);
          if (!compressed || !compressed.startsWith('data:image/webp')) {
            compressed = canvas.toDataURL('image/jpeg', 0.72);
          }
          resolve(compressed && compressed.length > 100 ? compressed : dataUrl);
        } catch (err) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function handlePhotoFilesUpload(filesList, pIdx, aIdx, inputElement) {
  isFilePickerOpen = false;
  lastLocalWriteTime = Date.now();
  const files = Array.from(filesList || []);
  if (files.length === 0) return;

  showToast('Обработка фото...');
  if (!projectsState[pIdx].attempts[aIdx].photos) {
    projectsState[pIdx].attempts[aIdx].photos = [];
  }

  let addedCount = 0;
  for (const file of files) {
    const resultDataUrl = await compressImageFile(file);
    if (resultDataUrl) {
      projectsState[pIdx].attempts[aIdx].photos.push(resultDataUrl);
      addedCount++;
    }
  }

  if (inputElement) inputElement.value = '';
  if (addedCount > 0) {
    updateSingleProjectDOM(pIdx);
    saveProjectsState(true);
    showToast(`Добавлено фото: ${addedCount} шт.`);
  } else {
    showToast('Не удалось прочитать файл');
  }
}

window.uploadAttemptPhoto = function(e, pIdx, aIdx) {
  handlePhotoFilesUpload(e.target.files, pIdx, aIdx, e.target);
};

window.markFilePickerOpen = function() {
  isFilePickerOpen = true;
  lastLocalWriteTime = Date.now();
};

function buildProjectCardElement(proj, pIdx) {
  const projStatus = proj.status || 'active';
  const card = document.createElement('div');
  card.className = `project-folder-card status-${projStatus}`;
  card.id = `projectCard_${pIdx}`;

  let attemptsHtml = '';
  (proj.attempts || []).forEach((att, aIdx) => {
    const attStatus = att.status || 'work';
    const stBadgeClass = attStatus === 'approved' ? 'st-approved' : (attStatus === 'defect' ? 'st-defect' : 'st-work');

    const photosHtml = (att.photos || []).map((img, imgIdx) => `
      <div class="photo-thumb-wrapper">
        <img src="${img}" class="photo-thumb" loading="lazy" decoding="async" data-proj-action="open-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Нажмите для открытия и рисования">
        <button type="button" class="photo-delete-btn" data-proj-action="delete-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Удалить фото">✕</button>
      </div>
    `).join('');

    const fileInputId = `fileInput_p${pIdx}_a${aIdx}`;

    attemptsHtml += `
      <div class="attempt-card att-status-${attStatus}" id="attemptCard_${pIdx}_${aIdx}">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
          <span style="font-size:0.78rem; color:var(--accent); font-weight:700;">Попытка №${aIdx + 1}</span>
          <div style="display:flex; align-items:center; gap:8px;">
            <select class="status-select-badge ${stBadgeClass}" data-proj-change="att-status" data-pidx="${pIdx}" data-aidx="${aIdx}">
              <option value="work" ${attStatus === 'work' ? 'selected' : ''}>🟡 Макет / В работе</option>
              <option value="defect" ${attStatus === 'defect' ? 'selected' : ''}>🔴 Дефект посадки</option>
              <option value="approved" ${attStatus === 'approved' ? 'selected' : ''}>🟢 В раскрой (Удачно)</option>
            </select>
            <span style="cursor:pointer; color:#f87171; font-size:0.75rem; font-weight:700;" data-proj-action="delete-attempt" data-pidx="${pIdx}" data-aidx="${aIdx}" title="Удалить попытку">✕</span>
          </div>
        </div>
        <textarea class="modeling-textarea" placeholder="Описание моделирования, корректировки лекал, заметки..." data-proj-input="att-text" data-pidx="${pIdx}" data-aidx="${aIdx}">${escapeHtml(att.text || '')}</textarea>
        <div class="photo-upload-container">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
            <span style="font-size:0.72rem; color:var(--text-muted);">📷 Фотографии (${(att.photos || []).length}):</span>
            <input type="file" id="${fileInputId}" accept="image/*" multiple data-proj-file="upload" data-pidx="${pIdx}" data-aidx="${aIdx}" style="display:none;">
            <button type="button" class="btn" data-proj-action="trigger-file" data-target="${fileInputId}" style="flex:0 0 auto; width:auto; padding:6px 12px; font-size:0.74rem; color:#38bdf8; border-color:rgba(56,189,248,0.4);">
              + Загрузить фото
            </button>
          </div>
          <div class="photo-preview-grid">${photosHtml}</div>
        </div>
      </div>
    `;
  });

  const projBadgeClass = projStatus === 'done' ? 'st-approved' : (projStatus === 'fitting' ? 'st-work' : (projStatus === 'archive' ? 'st-archive' : 'st-active'));

  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
      <div style="display:flex; align-items:center; gap:8px; flex:1; min-width:180px;">
        <select class="modeling-select" data-proj-change="proj-emoji" data-pidx="${pIdx}">
          <option value="👗" ${proj.emoji === '👗' ? 'selected' : ''}>👗</option>
          <option value="🧥" ${proj.emoji === '🧥' ? 'selected' : ''}>🧥</option>
          <option value="👚" ${proj.emoji === '👚' ? 'selected' : ''}>👚</option>
          <option value="👖" ${proj.emoji === '👖' ? 'selected' : ''}>👖</option>
          <option value="✂️" ${proj.emoji === '✂️' ? 'selected' : ''}>✂️</option>
          <option value="🧵" ${proj.emoji === '🧵' ? 'selected' : ''}>🧵</option>
        </select>
        <input type="text" class="modeling-input" value="${escapeHtml(proj.name)}" placeholder="Название проекта..." data-proj-input="proj-name" data-pidx="${pIdx}">
      </div>
      <div style="display:flex; gap:4px; align-items:center; flex-shrink:0;">
        <select class="status-select-badge ${projBadgeClass}" data-proj-change="proj-status" data-pidx="${pIdx}" title="Статус проекта">
          <option value="active" ${projStatus === 'active' ? 'selected' : ''}>🔵 В работе</option>
          <option value="fitting" ${projStatus === 'fitting' ? 'selected' : ''}>🟡 Примерка</option>
          <option value="done" ${projStatus === 'done' ? 'selected' : ''}>🟢 Готово</option>
          <option value="archive" ${projStatus === 'archive' ? 'selected' : ''}>⚪ Архив</option>
        </select>
        <button type="button" class="btn" data-proj-action="print-proj" data-pidx="${pIdx}" style="padding:4px 7px; font-size:0.72rem; flex:0 0 auto;" title="Экспорт проекта в PDF / Печать">🖨</button>
        <button type="button" class="btn" data-proj-action="move-up" data-pidx="${pIdx}" style="padding:4px 7px; font-size:0.72rem; flex:0 0 auto;" title="Переместить выше">▲</button>
        <button type="button" class="btn" data-proj-action="move-down" data-pidx="${pIdx}" style="padding:4px 7px; font-size:0.72rem; flex:0 0 auto;" title="Переместить ниже">▼</button>
        <button type="button" class="btn" data-proj-action="delete-proj" data-pidx="${pIdx}" style="color:#f87171; padding:4px 7px; font-size:0.72rem; flex:0 0 auto;" title="Удалить папку">🗑</button>
      </div>
    </div>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
      <span style="font-size:0.72rem; color:var(--text-muted);">Попыток: ${(proj.attempts || []).length}</span>
      <button type="button" class="btn" data-proj-action="toggle-body" data-pidx="${pIdx}" id="toggleBtn_${pIdx}" style="font-size:0.72rem; padding:4px 10px; flex:0 0 auto; width:auto;">
        ${proj.isOpen ? '▲ Свернуть' : '▼ Свернуть'}
      </button>
    </div>
    <div class="project-attempts-box" id="projBody_${pIdx}" style="display:${proj.isOpen ? 'flex' : 'none'};">
      ${attemptsHtml}
      <button type="button" class="btn btn-primary" data-proj-action="add-attempt" data-pidx="${pIdx}" style="margin-top:2px; font-size:0.76rem; padding:8px;">+ Добавить попытку моделирования</button>
    </div>
  `;
  return card;
}

function updateSingleProjectDOM(pIdx) {
  const existing = document.getElementById(`projectCard_${pIdx}`);
  if (!existing || !projectsState[pIdx]) {
    renderProjects();
    return;
  }
  const updatedCard = buildProjectCardElement(projectsState[pIdx], pIdx);
  existing.replaceWith(updatedCard);
}

function renderProjects() {
  projectsListContainer.innerHTML = '';
  if (projectsState.length === 0) {
    projectsListContainer.innerHTML = `
      <div style="text-align:center; padding:18px 12px; color:var(--text-muted); font-size:0.82rem; background:var(--row-alt); border-radius:10px; border:1px dashed var(--card-border);">
        У вас пока нет папок проектов. Нажмите «+ Новый проект», чтобы создать папку и вести попытки моделирования.
      </div>
    `;
    return;
  }

  projectsState.forEach((proj, pIdx) => {
    projectsListContainer.appendChild(buildProjectCardElement(proj, pIdx));
  });
}

projectsListContainer.addEventListener('click', (e) => {
  const actionEl = e.target.closest('[data-proj-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.projAction;
  const pIdx = parseInt(actionEl.dataset.pidx, 10);
  const aIdx = parseInt(actionEl.dataset.aidx, 10);
  const imgIdx = parseInt(actionEl.dataset.imgidx, 10);

  if (action === 'trigger-file') {
    isFilePickerOpen = true;
    lastLocalWriteTime = Date.now();
    const input = document.getElementById(actionEl.dataset.target);
    if (input) input.click();
  } else if (action === 'toggle-body') {
    projectsState[pIdx].isOpen = !projectsState[pIdx].isOpen;
    const el = document.getElementById(`projBody_${pIdx}`);
    const btn = document.getElementById(`toggleBtn_${pIdx}`);
    if (el) el.style.display = projectsState[pIdx].isOpen ? 'flex' : 'none';
    if (btn) btn.textContent = projectsState[pIdx].isOpen ? '▲ Свернуть' : '▼ Свернуть';
    saveProjectsState(false);
  } else if (action === 'add-attempt') {
    if (!projectsState[pIdx].attempts) projectsState[pIdx].attempts = [];
    projectsState[pIdx].attempts.push({ text: "", status: "work", photos: [] });
    saveProjectsState(true);
    updateSingleProjectDOM(pIdx);
  } else if (action === 'delete-attempt') {
    if (confirm(`Удалить попытку №${aIdx + 1}?`)) {
      projectsState[pIdx].attempts.splice(aIdx, 1);
      saveProjectsState(true);
      updateSingleProjectDOM(pIdx);
    }
  } else if (action === 'delete-photo') {
    if (confirm('Удалить это изображение?')) {
      projectsState[pIdx].attempts[aIdx].photos.splice(imgIdx, 1);
      saveProjectsState(true);
      updateSingleProjectDOM(pIdx);
    }
  } else if (action === 'open-photo') {
    openPhotoModal(pIdx, aIdx, imgIdx);
  } else if (action === 'print-proj') {
    printProjectPDF(pIdx);
  } else if (action === 'move-up' || action === 'move-down') {
    const dir = action === 'move-up' ? -1 : 1;
    const target = pIdx + dir;
    if (target < 0 || target >= projectsState.length) return;
    const temp = projectsState[pIdx];
    projectsState[pIdx] = projectsState[target];
    projectsState[target] = temp;
    saveProjectsState(true);
    renderProjects();
  } else if (action === 'delete-proj') {
    if (confirm(`Удалить проект «${projectsState[pIdx].name}» со всеми попытками?`)) {
      projectsState.splice(pIdx, 1);
      saveProjectsState(true);
      renderProjects();
    }
  }
});

projectsListContainer.addEventListener('input', (e) => {
  const inputType = e.target.dataset.projInput;
  if (!inputType) return;
  const pIdx = parseInt(e.target.dataset.pidx, 10);
  if (inputType === 'proj-name') {
    projectsState[pIdx].name = e.target.value;
    saveProjectsStateDebounced();
  } else if (inputType === 'att-text') {
    const aIdx = parseInt(e.target.dataset.aidx, 10);
    projectsState[pIdx].attempts[aIdx].text = e.target.value;
    saveProjectsStateDebounced();
  }
});

projectsListContainer.addEventListener('change', async (e) => {
  const changeType = e.target.dataset.projChange;
  if (changeType) {
    const pIdx = parseInt(e.target.dataset.pidx, 10);
    if (changeType === 'proj-emoji') {
      projectsState[pIdx].emoji = e.target.value;
      saveProjectsState(false);
    } else if (changeType === 'proj-status') {
      projectsState[pIdx].status = e.target.value;
      saveProjectsState(true);
      updateSingleProjectDOM(pIdx);
    } else if (changeType === 'att-status') {
      const aIdx = parseInt(e.target.dataset.aidx, 10);
      projectsState[pIdx].attempts[aIdx].status = e.target.value;
      saveProjectsState(true);
      updateSingleProjectDOM(pIdx);
    }
    return;
  }

  if (e.target.dataset.projFile === 'upload') {
    const pIdx = parseInt(e.target.dataset.pidx, 10);
    const aIdx = parseInt(e.target.dataset.aidx, 10);
    await handlePhotoFilesUpload(e.target.files, pIdx, aIdx, e.target);
  }
});

document.getElementById('addProjectBtn').addEventListener('click', () => {
  projectsState.push({ name: "Новый проект", emoji: "👗", status: "active", isOpen: true, attempts: [{ text: "", status: "work", photos: [] }] });
  saveProjectsState(true);
  renderProjects();
  showToast('Папка проекта создана!');
});

// ==========================================
// 3.4 ПРОСМОТРЩИК ФОТО С CANVAS РИСОВАНИЕМ
// ==========================================
const photoModal = document.getElementById('photoModal');
const photoModalViewport = document.getElementById('photoModalViewport');
const modalImage = document.getElementById('modalImage');
const drawCanvas = document.getElementById('drawCanvas');
const drawToolbar = document.getElementById('drawToolbar');
const photoCounterBadge = document.getElementById('photoCounterBadge');
const prevPhotoBtn = document.getElementById('prevPhotoBtn');
const nextPhotoBtn = document.getElementById('nextPhotoBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomResetBtn = document.getElementById('zoomResetBtn');
const toggleDrawBtn = document.getElementById('toggleDrawBtn');
const drawColorRed = document.getElementById('drawColorRed');
const drawColorBlue = document.getElementById('drawColorBlue');
const drawColorYellow = document.getElementById('drawColorYellow');
const clearCanvasBtn = document.getElementById('clearCanvasBtn');
const saveCanvasBtn = document.getElementById('saveCanvasBtn');
const downloadPhotoBtn = document.getElementById('downloadPhotoBtn');
const closePhotoModalBtn = document.getElementById('closePhotoModalBtn');
const zoomLevelText = document.getElementById('zoomLevelText');

let currentZoom = 1;
let panX = 0, panY = 0;
let isPanning = false;
let startPanX = 0, startPanY = 0;
let swipeStartX = null;
let initialPinchDistance = null;
let initialPinchZoom = 1;
let activePhotoMeta = { pIdx: 0, aIdx: 0, imgIdx: 0 };

let isDrawingMode = false;
let isUserDrawing = false;
let drawCtx = null;
let currentDrawColor = '#ef4444';

function updatePhotoTransform() {
  const transformStr = `translate(calc(-50% + ${panX}px), calc(-50% + ${panY}px)) scale(${currentZoom})`;
  modalImage.style.transform = transformStr;
  if (drawCanvas) {
    drawCanvas.style.transform = transformStr;
  }
  zoomLevelText.textContent = `${Math.round(currentZoom * 100)}%`;
}

function resizeCanvasToImage() {
  if (!drawCanvas || !modalImage.naturalWidth) return;
  const renderedWidth = modalImage.clientWidth || modalImage.width;
  const renderedHeight = modalImage.clientHeight || modalImage.height;
  if (!renderedWidth || !renderedHeight) return;

  drawCanvas.width = modalImage.naturalWidth;
  drawCanvas.height = modalImage.naturalHeight;
  drawCanvas.style.width = renderedWidth + 'px';
  drawCanvas.style.height = renderedHeight + 'px';

  drawCtx = drawCanvas.getContext('2d');
  drawCtx.strokeStyle = currentDrawColor;
  drawCtx.lineWidth = Math.max(3, Math.round(modalImage.naturalWidth / 220));
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
}

function updateGalleryView() {
  const photos = (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx].photos) || [];
  if (!photos.length) return;
  const total = photos.length;
  activePhotoMeta.imgIdx = (activePhotoMeta.imgIdx + total) % total;

  if (isDrawingMode) toggleDrawingMode(false);

  currentZoom = 1;
  panX = 0;
  panY = 0;
  updatePhotoTransform();

  modalImage.onload = () => {
    requestAnimationFrame(() => {
      resizeCanvasToImage();
      updatePhotoTransform();
    });
  };
  modalImage.src = photos[activePhotoMeta.imgIdx];
  photoCounterBadge.textContent = `${activePhotoMeta.imgIdx + 1} / ${total}`;
  prevPhotoBtn.style.display = total > 1 ? 'flex' : 'none';
  nextPhotoBtn.style.display = total > 1 ? 'flex' : 'none';
}

function openPhotoModal(pIdx, aIdx, imgIdx) {
  activePhotoMeta = { pIdx, aIdx, imgIdx };
  photoModal.style.display = 'flex';
  updateGalleryView();
}

function closePhotoViewer() {
  if (isDrawingMode) toggleDrawingMode(false);
  photoModal.style.display = 'none';
  modalImage.src = '';
}

function toggleDrawingMode(forceState) {
  if (!drawCanvas || !drawToolbar || !toggleDrawBtn) return;
  isDrawingMode = forceState !== undefined ? forceState : !isDrawingMode;
  if (isDrawingMode) {
    drawCanvas.classList.add('active-drawing');
    drawToolbar.style.display = 'flex';
    toggleDrawBtn.style.background = 'var(--accent)';
    toggleDrawBtn.style.color = '#0f172a';
    currentZoom = 1; panX = 0; panY = 0;
    updatePhotoTransform();
    resizeCanvasToImage();
  } else {
    drawCanvas.classList.remove('active-drawing');
    drawToolbar.style.display = 'none';
    toggleDrawBtn.style.background = 'var(--input-bg)';
    toggleDrawBtn.style.color = '#fff';
    if (drawCtx) drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  }
}

if (toggleDrawBtn) {
  toggleDrawBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleDrawingMode();
  });
}

if (drawColorRed) drawColorRed.addEventListener('click', () => { currentDrawColor = '#ef4444'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });
if (drawColorBlue) drawColorBlue.addEventListener('click', () => { currentDrawColor = '#38bdf8'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });
if (drawColorYellow) drawColorYellow.addEventListener('click', () => { currentDrawColor = '#f59e0b'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });

if (clearCanvasBtn) {
  clearCanvasBtn.addEventListener('click', () => {
    if (drawCtx) drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  });
}

if (saveCanvasBtn) {
  saveCanvasBtn.addEventListener('click', () => {
    if (!drawCtx) return;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = modalImage.naturalWidth;
    tempCanvas.height = modalImage.naturalHeight;
    const tCtx = tempCanvas.getContext('2d');
    tCtx.drawImage(modalImage, 0, 0);
    tCtx.drawImage(drawCanvas, 0, 0);
    let updatedDataUrl = tempCanvas.toDataURL('image/webp', 0.8);
    if (!updatedDataUrl || !updatedDataUrl.startsWith('data:image/webp')) {
      updatedDataUrl = tempCanvas.toDataURL('image/jpeg', 0.75);
    }

    if (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx]) {
      projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx].photos[activePhotoMeta.imgIdx] = updatedDataUrl;
      saveProjectsState(true);
      updateSingleProjectDOM(activePhotoMeta.pIdx);
      modalImage.src = updatedDataUrl;
      toggleDrawingMode(false);
      showToast('Пометки успешно сохранены на фото!');
    }
  });
}

function getCanvasCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  const scaleX = drawCanvas.width / rect.width;
  const scaleY = drawCanvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY
  };
}

if (drawCanvas) {
  drawCanvas.addEventListener('mousedown', (e) => {
    if (!isDrawingMode) return;
    isUserDrawing = true;
    const pos = getCanvasCoords(e);
    drawCtx.beginPath();
    drawCtx.moveTo(pos.x, pos.y);
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDrawingMode || !isUserDrawing) return;
    const pos = getCanvasCoords(e);
    drawCtx.lineTo(pos.x, pos.y);
    drawCtx.stroke();
  });

  window.addEventListener('mouseup', () => { isUserDrawing = false; });

  drawCanvas.addEventListener('touchstart', (e) => {
    if (!isDrawingMode || e.touches.length !== 1) return;
    e.preventDefault();
    isUserDrawing = true;
    const pos = getCanvasCoords(e);
    drawCtx.beginPath();
    drawCtx.moveTo(pos.x, pos.y);
  }, { passive: false });

  drawCanvas.addEventListener('touchmove', (e) => {
    if (!isDrawingMode || !isUserDrawing || e.touches.length !== 1) return;
    e.preventDefault();
    const pos = getCanvasCoords(e);
    drawCtx.lineTo(pos.x, pos.y);
    drawCtx.stroke();
  }, { passive: false });

  drawCanvas.addEventListener('touchend', () => { isUserDrawing = false; });
}

prevPhotoBtn.addEventListener('click', (e) => { e.stopPropagation(); activePhotoMeta.imgIdx--; updateGalleryView(); });
nextPhotoBtn.addEventListener('click', (e) => { e.stopPropagation(); activePhotoMeta.imgIdx++; updateGalleryView(); });

window.addEventListener('keydown', (e) => {
  if (photoModal.style.display !== 'flex') return;
  if (e.key === 'ArrowLeft') { activePhotoMeta.imgIdx--; updateGalleryView(); }
  else if (e.key === 'ArrowRight') { activePhotoMeta.imgIdx++; updateGalleryView(); }
  else if (e.key === 'Escape') closePhotoViewer();
});

zoomInBtn.addEventListener('click', (e) => { e.stopPropagation(); currentZoom = Math.min(6, currentZoom + 0.4); updatePhotoTransform(); });
zoomOutBtn.addEventListener('click', (e) => { e.stopPropagation(); currentZoom = Math.max(0.5, currentZoom - 0.4); if (currentZoom <= 1) { panX = 0; panY = 0; } updatePhotoTransform(); });
zoomResetBtn.addEventListener('click', (e) => { e.stopPropagation(); currentZoom = 1; panX = 0; panY = 0; updatePhotoTransform(); });

downloadPhotoBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!modalImage.src) return;
  const projName = (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].name) || 'project';
  const safeName = projName.replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_');
  const ext = modalImage.src.startsWith('data:image/webp') ? 'webp' : 'jpg';
  const a = document.createElement('a');
  a.href = modalImage.src;
  a.download = `${safeName}_попытка_${activePhotoMeta.aIdx + 1}_фото_${activePhotoMeta.imgIdx + 1}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  showToast('Фото сохранено на устройство!');
});

closePhotoModalBtn.addEventListener('click', (e) => { e.stopPropagation(); closePhotoViewer(); });
photoModalViewport.addEventListener('click', (e) => { if (e.target === photoModalViewport) closePhotoViewer(); });

modalImage.addEventListener('dblclick', (e) => {
  e.stopPropagation();
  if (isDrawingMode) return;
  if (currentZoom > 1) { currentZoom = 1; panX = 0; panY = 0; }
  else { currentZoom = 2.5; }
  updatePhotoTransform();
});

photoModalViewport.addEventListener('wheel', (e) => {
  if (isDrawingMode) return;
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.25 : -0.25;
  currentZoom = Math.min(6, Math.max(0.5, currentZoom + delta));
  if (currentZoom <= 1) { panX = 0; panY = 0; }
  updatePhotoTransform();
}, { passive: false });

modalImage.addEventListener('mousedown', (e) => {
  if (isDrawingMode || currentZoom <= 1) return;
  e.preventDefault();
  isPanning = true;
  startPanX = e.clientX - panX;
  startPanY = e.clientY - panY;
});

window.addEventListener('mousemove', (e) => {
  if (!isPanning || isDrawingMode) return;
  panX = e.clientX - startPanX;
  panY = e.clientY - startPanY;
  updatePhotoTransform();
});

window.addEventListener('mouseup', () => { isPanning = false; });

function getTouchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

photoModalViewport.addEventListener('touchstart', (e) => {
  if (isDrawingMode) return;
  if (e.touches.length === 2) {
    e.preventDefault();
    isPanning = false; swipeStartX = null;
    initialPinchDistance = getTouchDistance(e.touches);
    initialPinchZoom = currentZoom;
  } else if (e.touches.length === 1) {
    if (currentZoom > 1) {
      isPanning = true;
      startPanX = e.touches[0].clientX - panX;
      startPanY = e.touches[0].clientY - panY;
    } else {
      swipeStartX = e.touches[0].clientX;
    }
  }
}, { passive: false });

photoModalViewport.addEventListener('touchmove', (e) => {
  if (isDrawingMode) return;
  if (e.touches.length === 2 && initialPinchDistance) {
    e.preventDefault();
    const newDist = getTouchDistance(e.touches);
    const scaleFactor = newDist / initialPinchDistance;
    currentZoom = Math.min(6, Math.max(0.5, initialPinchZoom * scaleFactor));
    if (currentZoom <= 1) { panX = 0; panY = 0; }
    updatePhotoTransform();
  } else if (e.touches.length === 1 && isPanning && currentZoom > 1) {
    e.preventDefault();
    panX = e.touches[0].clientX - startPanX;
    panY = e.touches[0].clientY - startPanY;
    updatePhotoTransform();
  }
}, { passive: false });

photoModalViewport.addEventListener('touchend', (e) => {
  if (isDrawingMode) return;
  if (e.touches.length === 0 && swipeStartX !== null && currentZoom <= 1) {
    const endX = e.changedTouches[0].clientX;
    const diffX = endX - swipeStartX;
    if (Math.abs(diffX) > 60) {
      if (diffX < 0) activePhotoMeta.imgIdx++;
      else activePhotoMeta.imgIdx--;
      updateGalleryView();
    }
    swipeStartX = null;
  }
  if (e.touches.length < 2) initialPinchDistance = null;
  if (e.touches.length === 0) isPanning = false;
});

// ==========================================
// 4. ДНЕВНИК КУРСА
// ==========================================
const courseBlocksContainer = document.getElementById('courseBlocksContainer');
const searchDiaryInput = document.getElementById('searchDiaryInput');
const overallProgressBar = document.getElementById('overallProgressBar');
const overallPercentText = document.getElementById('overallPercentText');
const overallCountText = document.getElementById('overallCountText');
const navProgressBadge = document.getElementById('navProgressBadge');

const LESSONS_STORAGE_KEY = 'alena_grass_lessons_status_v1';
const COLLAPSED_STORAGE_KEY = 'alena_grass_collapsed_blocks_v1';
let lessonsState = {};
let collapsedState = {};

function loadDiaryState() {
  try {
    const savedLessons = localStorage.getItem(LESSONS_STORAGE_KEY);
    if (savedLessons) lessonsState = JSON.parse(savedLessons);
    const savedCollapsed = localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (savedCollapsed) collapsedState = JSON.parse(savedCollapsed);
  } catch (e) { console.error(e); }
}

function saveDiaryState() {
  lastLocalWriteTime = Date.now();
  safeSetLocalStorage(LESSONS_STORAGE_KEY, JSON.stringify(lessonsState));
  safeSetLocalStorage(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsedState));
  markDirtyAndPush('lessonsState', false);
  markDirtyAndPush('collapsedState', false);
}

function calculateDeadlineBadge(deadlineStr, isBlockDone) {
  if (isBlockDone) return { text: '✔ Завершен', class: 'done' };
  if (!deadlineStr) return { text: 'В процессе', class: 'normal' };
  const today = new Date(); today.setHours(0,0,0,0);
  const targetDate = new Date(deadlineStr); targetDate.setHours(0,0,0,0);
  const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { text: `⚠️ Просрочен (${Math.abs(diffDays)} дн.)`, class: 'urgent' };
  if (diffDays === 0) return { text: '🔥 Дедлайн сегодня!', class: 'urgent' };
  if (diffDays <= 3) return { text: `⏳ Осталось ${diffDays} дн.!`, class: 'warning' };
  return { text: `⏳ ${diffDays} дн. до дедлайна`, class: 'normal' };
}

function renderDiary() {
  const filter = searchDiaryInput.value.toLowerCase().trim();
  courseBlocksContainer.innerHTML = '';
  let totalCount = 0, completedCount = 0;

  window.courseBlocksData.forEach(block => {
    const totalInBlock = block.lessons.length;
    let doneInBlock = 0;
    block.lessons.forEach((_, idx) => { if (lessonsState[`b${block.id}_l${idx}`]) doneInBlock++; });

    totalCount += totalInBlock;
    completedCount += doneInBlock;

    const isBlockCompleted = (doneInBlock === totalInBlock && totalInBlock > 0);
    const blockMatches = !filter || block.title.toLowerCase().includes(filter) || (block.note && block.note.toLowerCase().includes(filter)) || block.lessons.some(l => l.toLowerCase().includes(filter));
    if (!blockMatches) return;

    const isCollapsed = collapsedState[block.id] !== undefined ? collapsedState[block.id] : isBlockCompleted;
    const blockCard = document.createElement('div');
    blockCard.className = `block-card ${isBlockCompleted ? 'completed' : ''} ${isCollapsed ? 'collapsed' : ''}`;
    const badgeInfo = calculateDeadlineBadge(block.deadline, isBlockCompleted);

    blockCard.innerHTML = `
      <div class="block-header" data-diary-action="toggle-block" data-blockid="${block.id}">
        <div class="block-title-area">
          <input type="checkbox" class="block-checkbox" data-diary-action="check-block" data-blockid="${block.id}" ${isBlockCompleted ? 'checked' : ''}>
          <div>
            <div class="block-title-text">БЛОК ${block.id}. ${block.title}</div>
            <div class="block-meta"><span>📅 ${block.dates} (${block.duration})</span><span>• ${doneInBlock}/${totalInBlock}</span></div>
          </div>
        </div>
        <div class="block-status-area">
          <span class="deadline-badge ${badgeInfo.class}">${badgeInfo.text}</span>
          <span class="chevron-icon">▼</span>
        </div>
      </div>
      <div class="block-body">
        ${block.note ? `<div class="block-note-banner">📌 <strong>Важно:</strong> ${block.note}</div>` : ''}
        <div class="lessons-list">
          ${block.lessons.map((lessonText, idx) => {
            const k = `b${block.id}_l${idx}`;
            const done = !!lessonsState[k];
            const isTest = lessonText.toLowerCase().includes('тест');
            return `
              <div class="lesson-item ${done ? 'done' : ''}" data-diary-action="toggle-lesson" data-key="${k}">
                <input type="checkbox" class="lesson-checkbox" ${done ? 'checked' : ''}>
                <span class="lesson-title">${lessonText}</span>
                ${isTest ? '<span class="test-badge">ТЕСТ</span>' : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    courseBlocksContainer.appendChild(blockCard);
  });

  const overallPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  overallProgressBar.style.width = `${overallPercent}%`;
  overallPercentText.textContent = `${overallPercent}%`;
  overallCountText.textContent = `${completedCount} / ${totalCount} уроков`;
  navProgressBadge.textContent = `${overallPercent}%`;
}

courseBlocksContainer.addEventListener('click', (e) => {
  const checkBlock = e.target.closest('[data-diary-action="check-block"]');
  if (checkBlock) {
    e.stopPropagation();
    const blockId = parseInt(checkBlock.dataset.blockid, 10);
    const block = window.courseBlocksData.find(b => b.id === blockId);
    if (block) {
      const targetState = checkBlock.checked;
      block.lessons.forEach((_, idx) => { lessonsState[`b${block.id}_l${idx}`] = targetState; });
      saveDiaryState();
      renderDiary();
    }
    return;
  }

  const lessonItem = e.target.closest('[data-diary-action="toggle-lesson"]');
  if (lessonItem) {
    const key = lessonItem.dataset.key;
    lessonsState[key] = !lessonsState[key];
    saveDiaryState();
    renderDiary();
    return;
  }

  const blockHeader = e.target.closest('[data-diary-action="toggle-block"]');
  if (blockHeader) {
    const blockId = parseInt(blockHeader.dataset.blockid, 10);
    const card = blockHeader.closest('.block-card');
    card.classList.toggle('collapsed');
    collapsedState[blockId] = card.classList.contains('collapsed');
    saveDiaryState();
  }
});

searchDiaryInput.addEventListener('input', renderDiary);
document.getElementById('collapseAllBtn').addEventListener('click', () => { window.courseBlocksData.forEach(b => collapsedState[b.id] = true); saveDiaryState(); renderDiary(); });
document.getElementById('expandAllBtn').addEventListener('click', () => { window.courseBlocksData.forEach(b => collapsedState[b.id] = false); saveDiaryState(); renderDiary(); });
document.getElementById('resetDiaryBtn').addEventListener('click', () => { if(confirm('Сбросить прогресс уроков?')) { lessonsState={}; collapsedState={}; saveDiaryState(); renderDiary(); } });

// ==========================================
// 4.1 КАЛЬКУЛЯТОР БК БРЮК (Л. В. КОЧЕСОВА)
// ==========================================
const PANTS_STORAGE_KEY = 'alena_grass_pants_kochesova_v1';

const PANTS_MEASUREMENTS_DEF = [
  { key: 'ot', code: 'От / Ст', name: 'Обхват талии', defaultVal: 63.5, hasHalf: true },
  { key: 'ob', code: 'Об / Сб', name: 'Обхват бедер', defaultVal: 91.5, hasHalf: true },
  { key: 'obed', code: 'Обед', name: 'Обхват бедра', defaultVal: 49, hasHalf: true },
  { key: 'ok', code: 'Ок', name: 'Обхват колена', defaultVal: 32, hasHalf: true },
  { key: 'osh', code: 'Ощ', name: 'Обхват щиколотки', defaultVal: 21.5, hasHalf: true },
  { key: 'ds', code: 'Дс', name: 'Длина сиденья', defaultVal: 25.7, hasHalf: false },
  { key: 'dtk', code: 'Дтк', name: 'Длина от талии до колена сбоку', defaultVal: 61.8, hasHalf: false },
  { key: 'dsz', code: 'Дсз', name: 'Расстояние от талии до пола сзади', defaultVal: 105, hasHalf: false },
  { key: 'dsb', code: 'Дсб', name: 'Расстояние от талии до пола сбоку', defaultVal: 105.5, hasHalf: false },
  { key: 'dsp', code: 'Дсп', name: 'Расстояние от талии до пола спереди', defaultVal: 104, hasHalf: false },
  { key: 'di', code: 'Ди', name: 'Длина изделия', defaultVal: 103, hasHalf: false }
];

const PANTS_ALLOWANCES_DEF = [
  { key: 'pt', code: 'Пт', name: 'Прибавка по талии', defaultVal: 0.75 },
  { key: 'pb', code: 'Пб', name: 'Прибавка по бедрам', defaultVal: 1 },
  { key: 'pobed', code: 'По.бед', name: 'Прибавка к обхвату бедра', defaultVal: 5 },
  { key: 'pok', code: 'Пок', name: 'Прибавка к обхвату колена', defaultVal: 7 },
  { key: 'posh', code: 'Пощ', name: 'Прибавка к обхвату щиколотки', defaultVal: 11 }
];

const PANTS_FIGURE_TABLES = {
  'Тип 1 (равномерный выступ, 3 вытачки)': { count: 3, rb: 0.5, rp: 0.15, rpb: 0, rz: 0.35, rzb: 0 },
  'Тип 1 (равномерный выступ, 4 вытачки)': { count: 4, rb: 0.4, rp: 0.15, rpb: 0, rz: 0.25, rzb: 0.2 },
  'Тип 2 (с Вб — выступом бедер)': { count: 5, rb: 0.3, rp: 0.1, rpb: 0.15, rz: 0.25, rzb: 0.2 },
  'Тип 3 (с Вя — выступом ягодиц)': { count: 4, rb: 0.35, rp: 0.15, rpb: 0, rz: 0.27, rzb: 0.23 },
  'Фигура с Вж (выступом живота)': { count: 4, rb: 0.25, rp: 0.1, rpb: 0, rz: 0.35, rzb: 0.3 }
};

function createDefaultPantsState() {
  return {
    m: {
      ot: 63.5, ob: 91.5, obed: 49, ok: 32, osh: 21.5,
      ds: 25.7, dtk: 61.8, dsz: 105, dsb: 105.5, dsp: 104, di: 103
    },
    a: {
      pt: 0.75, pb: 1, pobed: 5, pok: 7, posh: 11
    },
    figureType: 'Тип 2 (с Вб — выступом бедер)',
    tyMethod: 'Расчет',
    tkMethod: 'Расчет',
    abdomen: 'Плоский',
    buttocks: 'Уплощенные',
    ppos: 0.5,
    narrowing: 2,
    crotchCurve: 0.5,
    stretch: 1,
    tyAdd: 1.5,
    t32t6: 21.9
  };
}

function toFiniteNumber(val, fallback) {
  const parsed = Number.parseFloat(String(val ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizePantsState(candidate) {
  const defaults = createDefaultPantsState();
  const source = candidate && typeof candidate === 'object' ? candidate : {};
  const sourceM = source.m && typeof source.m === 'object' ? source.m : {};
  const sourceA = source.a && typeof source.a === 'object' ? source.a : {};

  const normalized = {
    ...defaults,
    ...source,
    m: { ...defaults.m, ...sourceM },
    a: { ...defaults.a, ...sourceA }
  };

  Object.keys(defaults.m).forEach((key) => {
    normalized.m[key] = toFiniteNumber(normalized.m[key], defaults.m[key]);
  });
  Object.keys(defaults.a).forEach((key) => {
    normalized.a[key] = toFiniteNumber(normalized.a[key], defaults.a[key]);
  });

  normalized.ppos = toFiniteNumber(normalized.ppos, defaults.ppos);
  normalized.narrowing = toFiniteNumber(normalized.narrowing, defaults.narrowing);
  normalized.crotchCurve = toFiniteNumber(normalized.crotchCurve, defaults.crotchCurve);
  normalized.stretch = toFiniteNumber(normalized.stretch, defaults.stretch);
  normalized.tyAdd = toFiniteNumber(normalized.tyAdd, defaults.tyAdd);
  normalized.t32t6 = toFiniteNumber(normalized.t32t6, defaults.t32t6);

  if (!Object.prototype.hasOwnProperty.call(PANTS_FIGURE_TABLES, normalized.figureType)) normalized.figureType = defaults.figureType;
  if (!['Расчет', 'По мерке Дс'].includes(normalized.tyMethod)) normalized.tyMethod = defaults.tyMethod;
  if (!['Расчет', 'По мерке Дтк'].includes(normalized.tkMethod)) normalized.tkMethod = defaults.tkMethod;
  if (!['Плоский', 'Нормальный', 'Выступающий'].includes(normalized.abdomen)) normalized.abdomen = defaults.abdomen;
  if (!['Уплощенные', 'Нормальные', 'Выступающие'].includes(normalized.buttocks)) normalized.buttocks = defaults.buttocks;

  return normalized;
}

function mergePantsStatePatch(patch) {
  const safePatch = patch && typeof patch === 'object' ? patch : {};
  const patchM = safePatch.m && typeof safePatch.m === 'object' ? safePatch.m : {};
  const patchA = safePatch.a && typeof safePatch.a === 'object' ? safePatch.a : {};

  pantsState = normalizePantsState({
    ...pantsState,
    ...safePatch,
    m: { ...pantsState.m, ...patchM },
    a: { ...pantsState.a, ...patchA }
  });
}

let pantsState = createDefaultPantsState();

function buildPantsInputsUI() {
  const mGrid = document.getElementById('pantsMeasurementsGrid');
  const aGrid = document.getElementById('pantsAllowancesGrid');
  if (!mGrid || !aGrid) return;

  mGrid.innerHTML = PANTS_MEASUREMENTS_DEF.map(item => {
    const val = pantsState.m[item.key] ?? item.defaultVal;
    const halfHtml = item.hasHalf
      ? `<span class="pants-half-hint" id="pantsHalf_${item.key}">Полуобхват: ${(val / 2).toFixed(2)} см</span>`
      : '';
    return `
      <div class="pants-input-card">
        <div class="pants-input-top">
          <span>${escapeHtml(item.name)}</span>
          <strong>${escapeHtml(item.code)}</strong>
        </div>
        <input type="number" step="0.1" data-pants-m="${item.key}" value="${val}">
        ${halfHtml}
      </div>
    `;
  }).join('');

  aGrid.innerHTML = PANTS_ALLOWANCES_DEF.map(item => {
    const val = pantsState.a[item.key] ?? item.defaultVal;
    return `
      <div class="pants-input-card">
        <div class="pants-input-top">
          <span>${escapeHtml(item.name)}</span>
          <strong>${escapeHtml(item.code)}</strong>
        </div>
        <input type="number" step="0.05" data-pants-a="${item.key}" value="${val}">
      </div>
    `;
  }).join('');
}

function syncPantsControlsFromState() {
  PANTS_MEASUREMENTS_DEF.forEach(item => {
    const el = document.querySelector(`[data-pants-m="${item.key}"]`);
    if (el) el.value = pantsState.m[item.key];
  });
  PANTS_ALLOWANCES_DEF.forEach(item => {
    const el = document.querySelector(`[data-pants-a="${item.key}"]`);
    if (el) el.value = pantsState.a[item.key];
  });
  const figEl = document.getElementById('pantsFigureType');
  const tyEl = document.getElementById('pantsTyMethod');
  const tkEl = document.getElementById('pantsTkMethod');
  const abdEl = document.getElementById('pantsAbdomen');
  const butEl = document.getElementById('pantsButtocks');
  const pposEl = document.getElementById('pantsPpos');
  const narEl = document.getElementById('pantsNarrowing');
  const croEl = document.getElementById('pantsCrotchCurve');
  const strEl = document.getElementById('pantsStretch');
  const tyaEl = document.getElementById('pantsTyAdd');
  const t32El = document.getElementById('pantsT32T6');

  if (figEl) figEl.value = pantsState.figureType;
  if (tyEl) tyEl.value = pantsState.tyMethod;
  if (tkEl) tkEl.value = pantsState.tkMethod;
  if (abdEl) abdEl.value = pantsState.abdomen;
  if (butEl) butEl.value = pantsState.buttocks;
  if (pposEl) pposEl.value = pantsState.ppos;
  if (narEl) narEl.value = pantsState.narrowing;
  if (croEl) croEl.value = pantsState.crotchCurve;
  if (strEl) strEl.value = pantsState.stretch;
  if (tyaEl) tyaEl.value = pantsState.tyAdd;
  if (t32El) t32El.value = pantsState.t32t6;
}

function computePantsModel() {
  const m = pantsState.m;
  const a = pantsState.a;
  const st = m.ot / 2;
  const sb = m.ob / 2;
  const ok = m.ok;
  const osh = m.osh;

  const pt = a.pt;
  const pb = a.pb;
  const pok = a.pok;
  const posh = a.posh;

  const ppos = parseFloat(pantsState.ppos) || 0;
  const narrowing = parseFloat(pantsState.narrowing) || 0;
  const crotchCurve = parseFloat(pantsState.crotchCurve) || 0;
  const stretch = parseFloat(pantsState.stretch) || 0;
  const tyAddInput = parseFloat(pantsState.tyAdd) || 0;
  const t32t6 = parseFloat(pantsState.t32t6) || 0;

  const tyAddApplied = sb >= 50 ? 0 : tyAddInput;
  const tn = m.di + 1;
  const ty = pantsState.tyMethod === 'Расчет' ? (0.5 * sb + tyAddApplied) : m.ds;
  const yab = ty / 3;
  const bn = tn - (ty - yab);
  const bkOrTk = pantsState.tkMethod === 'Расчет' ? (0.5 * bn - 0.5) : m.dtk;

  const bb1Ded = pantsState.abdomen === 'Выступающий' ? 0 : (pantsState.buttocks === 'Выступающие' ? 2 : 1);
  const bb1 = 0.5 * (sb + pb) - bb1Ded;
  const b1b2 = 0.1 * (sb + pb) + 1.5;
  const bb0 = 0.5 * (bb1 + b1b2);

  const shk = (ok + pok) / 2;
  const k0k1 = (shk - narrowing) / 2;
  const shn = (osh + posh) / 2;
  const n0n1 = (shn - narrowing) / 2;

  const t1t10 = m.dsb - m.dsp;
  const t1t11 = pantsState.abdomen === 'Выступающий' ? 0 : (pantsState.abdomen === 'Плоский' ? 1 : 0.5);
  const rPant = yab - crotchCurve;
  const sumV = (sb + pb) - (st + pt + ppos) - t1t11;

  const figDef = PANTS_FIGURE_TABLES[pantsState.figureType] || PANTS_FIGURE_TABLES['Тип 2 (с Вб — выступом бедер)'];
  const rbw = figDef.rb * sumV;
  const rpw = figDef.rp * sumV;
  const rpbw = figDef.rpb * sumV;
  const rzw = figDef.rz * sumV;
  const rzbw = figDef.rzb * sumV;

  const t11t2 = 0.5 * (st + pt) + rpw + rpbw;
  const t2t21 = m.dsb - m.dsz;

  const k0k3 = (shk + narrowing) / 2;
  const n0n3 = (shn + 2) / 2;
  const t0t31Add = pantsState.buttocks === 'Уплощенные' ? 1 : (pantsState.buttocks === 'Выступающие' ? -1 : 0);
  const t0t31 = 0.1 * sb + t0t31Add;

  const balDed = pantsState.buttocks === 'Уплощенные' ? 2.5 : (pantsState.buttocks === 'Выступающие' ? 1 : 1.75);
  const balance = 0.1 * sb - balDed;
  const b31b5 = (sb + pb) - bb1;

  const b1b4Add = pantsState.buttocks === 'Уплощенные' ? 0 : (pantsState.buttocks === 'Выступающие' ? 2 : 1);
  const b1b4 = 0.2 * (sb + pb) + b1b4Add;
  const ya4ya41 = stretch;
  const r2ForT6 = 0.5 * (st + pt) + rzw + rzbw;

  const t32t5One = 0.5 * t32t6;
  const t32t5Two = t32t6 / 3;

  const k1Diff = sumV - (rbw + rpw + rpbw + rzw + rzbw);
  const k2SbTotal = bb1 + b31b5;
  const k3SkTotal = 2 * k0k1 + 2 * k0k3;
  const k4SnTotal = 2 * n0n1 + 2 * n0n3;

  return {
    st, sb, tn, ty, tyAddApplied, yab, bn, bkOrTk,
    bb1, bb1Ded, b1b2, bb0, shk, k0k1, shn, n0n1,
    t1t10, t1t11, rPant, sumV, figDef, rbw, rpw, rpbw, rzw, rzbw,
    t11t2, t2t21, k0k3, n0n3, t0t31, t0t31Add, balance, balDed,
    b31b5, b1b4, b1b4Add, ya4ya41, r2ForT6, t32t6, t32t5One, t32t5Two,
    k1Diff, k2SbTotal, k3SkTotal, k4SnTotal,
    ppos, narrowing, crotchCurve
  };
}

function renderPantsCalculator() {
  const calc = computePantsModel();

  PANTS_MEASUREMENTS_DEF.forEach(item => {
    if (item.hasHalf) {
      const hint = document.getElementById(`pantsHalf_${item.key}`);
      if (hint) hint.textContent = `Полуобхват: ${((pantsState.m[item.key] || 0) / 2).toFixed(2)} см`;
    }
  });

  const figBadge = document.getElementById('pantsFigureBadge');
  if (figBadge) figBadge.textContent = pantsState.figureType.split('(')[0].trim();

  const dartsBadge = document.getElementById('pantsDartsCountBadge');
  if (dartsBadge) dartsBadge.textContent = `${calc.figDef.count} шт.`;

  const dartsSummary = document.getElementById('pantsDartsSummary');
  if (dartsSummary) {
    dartsSummary.innerHTML = `
      <div class="param-box"><div class="param-label">∑В (раствор)</div><div class="param-val accent">${calc.sumV.toFixed(2)}</div></div>
      <div class="param-box"><div class="param-label">Боковая (Рб.в)</div><div class="param-val">${calc.rbw.toFixed(2)}</div></div>
      <div class="param-box"><div class="param-label">Передняя (Рп.в)</div><div class="param-val">${calc.rpw.toFixed(2)}</div></div>
      <div class="param-box"><div class="param-label">Перед.-бок. (Рпб.в)</div><div class="param-val">${calc.rpbw.toFixed(2)}</div></div>
      <div class="param-box"><div class="param-label">Задняя (Рз.в)</div><div class="param-val">${calc.rzw.toFixed(2)}</div></div>
      <div class="param-box"><div class="param-label">Зад.-бок. (Рзб.в)</div><div class="param-val">${calc.rzbw.toFixed(2)}</div></div>
    `;
  }

  const groups = [
    {
      title: 'I. Начальное построение базисной сетки',
      items: [
        { code: 'ТН', name: 'Длина брюк (Ди + 1 см)', val: calc.tn.toFixed(2), meta: 'Вниз от Т → Н' },
        { code: 'ТЯ', name: `Высота сидения (${pantsState.tyMethod})`, val: calc.ty.toFixed(2), meta: `Добавка: ${calc.tyAddApplied.toFixed(2)} см` },
        { code: 'ЯБ', name: 'Положение линии бедер (ТЯ / 3)', val: calc.yab.toFixed(2), meta: 'Вверх от Я → Б' },
        { code: 'БН', name: 'Вспом. отрезок БН (ТН − (ТЯ − ЯБ))', val: calc.bn.toFixed(2), meta: 'Для расчёта колена' },
        { code: pantsState.tkMethod === 'Расчет' ? 'БК' : 'ТК', name: 'Положение линии колена', val: calc.bkOrTk.toFixed(2), meta: pantsState.tkMethod === 'Расчет' ? 'От Б вниз' : 'От Т вниз' }
      ]
    },
    {
      title: 'II. Построение передней части брюк (ПП)',
      items: [
        { code: 'ББ1', name: 'Ширина ПП по линии бедер', val: calc.bb1.toFixed(2), meta: `Вычет: ${calc.bb1Ded} см` },
        { code: 'Б1Б2', name: 'Ширина шага ПП по линии бедер', val: calc.b1b2.toFixed(2), meta: '0,1×(Сб+Пб) + 1,5' },
        { code: 'ББ0', name: 'Положение линии сгиба (стрелки)', val: calc.bb0.toFixed(2), meta: '0,5×(ББ1 + Б1Б2)' },
        { code: 'Шк', name: 'Ширина брюк в области колена', val: calc.shk.toFixed(2), meta: '(Ок + Пок)/2' },
        { code: 'К0К1=К0К2', name: 'Ширина ПП на уровне колена', val: calc.k0k1.toFixed(2), meta: `Вычет: ${calc.narrowing} см` },
        { code: 'Шн', name: 'Ширина брюк внизу', val: calc.shn.toFixed(2), meta: '(Ощ + Пощ)/2' },
        { code: 'Н0Н1=Н0Н2', name: 'Ширина ПП внизу', val: calc.n0n1.toFixed(2), meta: `Вычет: ${calc.narrowing} см` },
        { code: 'Т1Т10', name: 'Уровень талии спереди (Дсб − Дсп)', val: calc.t1t10.toFixed(2), meta: '+ вниз / − вверх от Т1' },
        { code: 'Т1Т11', name: 'Отведение средней линии спереди', val: calc.t1t11.toFixed(2), meta: pantsState.abdomen },
        { code: 'R1=R2', name: 'Радиус дуг линии банта (ЯБ − вычет)', val: calc.rPant.toFixed(2), meta: `Вычет: ${calc.crotchCurve} см` },
        { code: 'Т11Т2', name: 'Ширина ПП на уровне талии', val: calc.t11t2.toFixed(2), meta: '0,5×(Ст+Пт)+Рп.в+Рпб.в' },
        { code: 'Т2Т21', name: 'Вершина боковой линии ПП (Дсб − Дсз)', val: calc.t2t21.toFixed(2), meta: '+ вверх / − вниз от Т2' }
      ]
    },
    {
      title: 'III. Построение задней части брюк (ЗП)',
      items: [
        { code: 'К0К3=К0К4', name: 'Ширина ЗП на уровне колена', val: calc.k0k3.toFixed(2), meta: `+${calc.narrowing} см к Шк` },
        { code: 'Н0Н3=Н0Н4', name: 'Ширина ЗП внизу', val: calc.n0n3.toFixed(2), meta: '(Шн + 2)/2' },
        { code: 'Т0Т31', name: 'Положение средней линии сзади', val: calc.t0t31.toFixed(2), meta: `0,1×Сб ${calc.t0t31Add >= 0 ? '+' : '−'} ${Math.abs(calc.t0t31Add)}` },
        { code: 'Т31Т32', name: 'Баланс брюк (Т31Т32 = Б3Б31)', val: calc.balance.toFixed(2), meta: `0,1×Сб − ${calc.balDed}` },
        { code: 'Б31Б5', name: 'Ширина ЗП на уровне бедер', val: calc.b31b5.toFixed(2), meta: '(Сб + Пб) − ББ1' },
        { code: 'Б1Б4', name: 'Ширина шага ЗП на уровне бедер', val: calc.b1b4.toFixed(2), meta: `0,2×(Сб+Пб) + ${calc.b1b4Add}` },
        { code: 'Я4Я41', name: 'Оттяжка вершины шаговой линии ЗП', val: calc.ya4ya41.toFixed(2), meta: 'Вниз по Я4К4' },
        { code: 'R2 (Т6)', name: 'Ширина ЗП на уровне талии (дуга R2)', val: calc.r2ForT6.toFixed(2), meta: '0,5×(Ст+Пт)+Рз.в+Рзб.в' },
        { code: 'Т32Т5 (1)', name: 'Осевая задней вытачки (1 задняя)', val: calc.t32t5One.toFixed(2), meta: `0,5 × ${calc.t32t6.toFixed(2)}` },
        { code: 'Т32Т5 (2)', name: 'Осевые задней и заднебок. (2 вытачки)', val: calc.t32t5Two.toFixed(2), meta: `${calc.t32t6.toFixed(2)} / 3` }
      ]
    },
    {
      title: 'IV. Контрольные проверки баланса и ширины',
      items: [
        { code: 'К1', name: 'Невязка распределения вытачек (цель: 0.00)', val: calc.k1Diff.toFixed(2), meta: Math.abs(calc.k1Diff) < 0.01 ? '✔ Норма' : '⚠ Проверьте' },
        { code: 'К2', name: 'Суммарная ширина по бёдрам (ББ1 + Б31Б5)', val: calc.k2SbTotal.toFixed(2), meta: `Сб+Пб = ${(calc.sb + pantsState.a.pb).toFixed(2)}` },
        { code: 'К3', name: 'Суммарная ширина по колену (ПП + ЗП)', val: calc.k3SkTotal.toFixed(2), meta: `Ок+Пок = ${(pantsState.m.ok + pantsState.a.pok).toFixed(2)}` },
        { code: 'К4', name: 'Суммарная ширина внизу (ПП + ЗП)', val: calc.k4SnTotal.toFixed(2), meta: `Ощ+Пощ = ${(pantsState.m.osh + pantsState.a.posh).toFixed(2)}` }
      ]
    }
  ];

  const segContainer = document.getElementById('pantsSegmentsList');
  if (segContainer) {
    segContainer.innerHTML = groups.map(grp => `
      <div class="pants-group-title">${escapeHtml(grp.title)}</div>
      ${grp.items.map(it => `
        <div class="measure-row">
          <div class="measure-main">
            <div class="measure-code-badge">${escapeHtml(it.code)}</div>
            <div class="measure-info">
              <div class="measure-name">${escapeHtml(it.name)}</div>
              <div class="measure-details"><span>${escapeHtml(it.meta)}</span></div>
            </div>
          </div>
          <div class="measure-res-box">
            <span class="measure-res-val">${escapeHtml(it.val)}</span><span class="measure-res-unit">см</span>
          </div>
        </div>
      `).join('')}
    `).join('');
  }

  renderPantsAlgorithm(calc);
}

function renderPantsAlgorithm(calc) {
  const algoList = document.getElementById('pantsAlgorithmList');
  if (!algoList) return;

  const steps = [
    { type: 'section', t: 'Начальное построение' },
    { n: '01', t: 'Прямой угол в точке Т', f: 'Построение базовых осей', v: '—', d: 'Проводим вертикаль вниз и горизонталь вправо под прямым углом. Ставим точку Т.' },
    { n: '02', t: 'Длина брюк', f: `ТН = Ди + 1 = ${pantsState.m.di.toFixed(2)} + 1`, v: `${calc.tn.toFixed(2)} см`, d: 'Вниз по вертикали от точки Т. Ставим точку Н.' },
    { n: '03', t: 'Высота сидения', f: pantsState.tyMethod === 'Расчет' ? `ТЯ = 0,5×${calc.sb.toFixed(2)} + ${calc.tyAddApplied.toFixed(2)}` : `ТЯ = Дс = ${pantsState.m.ds.toFixed(2)}`, v: `${calc.ty.toFixed(2)} см`, d: 'Вниз по вертикали от точки Т. Ставим точку Я.' },
    { type: 'note', n: 'Примечание', t: 'Добавка к ТЯ', d: 'Для Сб ≥ 50 см добавка к ТЯ = 0. Для Сб < 50 см обычно используют 1–1,5 см.' },
    { n: '04', t: 'Положение линии бедер', f: `ЯБ = ТЯ / 3 = ${calc.ty.toFixed(2)} / 3`, v: `${calc.yab.toFixed(2)} см`, d: 'Вверх по вертикали от точки Я. Ставим точку Б.' },
    { n: '05', t: 'Положение линии колена', f: pantsState.tkMethod === 'Расчет' ? `БК = 0,5×${calc.bn.toFixed(2)} − 0,5` : `ТК = Дтк = ${pantsState.m.dtk.toFixed(2)}`, v: `${calc.bkOrTk.toFixed(2)} см`, d: pantsState.tkMethod === 'Расчет' ? 'От точки Б по вертикали вниз. Ставим точку К.' : 'От точки Т по вертикали вниз. Ставим точку К.' },
    { n: '06', t: 'Горизонтали через Б, Я, К, Н', f: '—', v: '—', d: 'От точек Б, Я, К, Н проводим прямые вправо, перпендикулярно линии ТН.' },

    { type: 'section', t: 'Построение передней части брюк' },
    { n: '07', t: 'Ширина передней части на уровне бедер', f: `ББ1 = 0,5×(${calc.sb.toFixed(2)} + ${pantsState.a.pb.toFixed(2)}) − ${calc.bb1Ded}`, v: `${calc.bb1.toFixed(2)} см`, d: 'Вправо по горизонтали от точки Б. Ставим точку Б1.' },
    { type: 'note', n: 'Примечание', t: 'Вычет в ББ1', d: 'Обычно: 0 см — выступающий живот; 1 см — типовая фигура; 2 см — выступающие ягодицы.' },
    { n: '08', t: 'Ширина шага передней части', f: `Б1Б2 = 0,1×(${calc.sb.toFixed(2)} + ${pantsState.a.pb.toFixed(2)}) + 1,5`, v: `${calc.b1b2.toFixed(2)} см`, d: 'Вправо от точки Б1 по горизонтали. Ставим точку Б2.' },
    { n: '09', t: 'Перпендикуляр через Б1', f: '—', v: '—', d: 'Через Б1 вверх и вниз проводим перпендикуляр: на талии — Т1, на линии сидения — Я1.' },
    { n: '10', t: 'Положение линии сгиба', f: `ББ0 = 0,5×(${calc.bb1.toFixed(2)} + ${calc.b1b2.toFixed(2)})`, v: `${calc.bb0.toFixed(2)} см`, d: 'Вправо от точки Б по горизонтали. Ставим точку Б0.' },
    { n: '11', t: 'Перпендикуляр через Б0', f: '—', v: '—', d: 'Через Б0 проводим перпендикуляр: на талии — Т0, на сидении — Я0, на колене — К0, на низе — Н0.' },
    { n: '12', t: 'Ширина брюк в области колена', f: `Шк = (${pantsState.m.ok.toFixed(2)} + ${pantsState.a.pok.toFixed(2)}) / 2`, v: `${calc.shk.toFixed(2)} см`, d: 'Расчетная величина для дальнейшего построения.' },
    { n: '13', t: 'Ширина передней части на колене', f: `К0К1 = К0К2 = (${calc.shk.toFixed(2)} − ${calc.narrowing.toFixed(2)}) / 2`, v: `${calc.k0k1.toFixed(2)} см`, d: 'От К0 откладываем в обе стороны. Ставим точки К1 и К2.' },
    { n: '14', t: 'Линия Б2–К2 и точка Я2', f: '—', v: '—', d: 'Соединяем Б2 с К2; на пересечении с линией сидения ставим Я2.' },
    { n: '15', t: 'Ширина брюк внизу', f: `Шн = (${pantsState.m.osh.toFixed(2)} + ${pantsState.a.posh.toFixed(2)}) / 2`, v: `${calc.shn.toFixed(2)} см`, d: 'Расчетная величина низа изделия.' },
    { n: '16', t: 'Контроль подъема стопы', f: '—', v: '—', d: 'Сверяем обхват подъема стопы с (Ощ + Пощ), при необходимости корректируем Пощ.' },
    { n: '17', t: 'Ширина передней части внизу', f: `Н0Н1 = Н0Н2 = (${calc.shn.toFixed(2)} − ${calc.narrowing.toFixed(2)}) / 2`, v: `${calc.n0n1.toFixed(2)} см`, d: 'От Н0 откладываем в обе стороны. Ставим Н1 и Н2.' },
    { type: 'note', n: 'Примечание', t: 'Единый вычет', d: 'Вычет при расчете ширины на колене и внизу должен быть одинаковым.' },
    { n: '18', t: 'Коррекция прибавки по низу', f: '—', v: '—', d: 'После проверки Шн при необходимости корректируем Пощ и фиксируем новое значение.' },
    { n: '19', t: 'Оформление низа передней части', f: '—', v: '—', d: 'Соединяем К2 с Н2 и К1 с Н1.' },
    { n: '20', t: 'Уровень талии спереди', f: `Т1Т10 = Дсб − Дсп = ${pantsState.m.dsb.toFixed(2)} − ${pantsState.m.dsp.toFixed(2)}`, v: `${calc.t1t10.toFixed(2)} см`, d: 'От Т1: при плюсе откладываем вниз, при минусе — вверх. Получаем Т10.' },
    { type: 'note', n: 'Примечание', t: 'Знак Т1Т10', d: 'Положительное значение откладывают вниз, отрицательное — вверх.' },
    { n: '21', t: 'Отведение средней линии', f: `Т1Т11 (${pantsState.abdomen})`, v: `${calc.t1t11.toFixed(2)} см`, d: 'Влево от точки Т1. Ставим точку Т11.' },
    { type: 'note', n: 'Примечание', t: 'Выбор Т1Т11', d: '0 см — выступающий живот, 0,5 см — типовое построение, 1 см — плоский живот.' },
    { n: '22', t: 'Линия Т11–Б1', f: '—', v: '—', d: 'Соединяем точки Т11 и Б1 прямой.' },
    { n: '23', t: 'Вспомогательная точка 1', f: `R1 = R2 = ЯБ − ${calc.crotchCurve.toFixed(2)}`, v: `${calc.rPant.toFixed(2)} см`, d: 'Из Б1 и Я2 проводим дуги одинакового радиуса; их пересечение — точка 1.' },
    { type: 'note', n: 'Примечание', t: 'Вычет для банта', d: '0 см — более свободная область банта; 0,5–1 см — более плотное прилегание.' },
    { n: '24', t: 'Оформление линии банта ПП', f: '—', v: '—', d: 'Из точки 1 тем же радиусом соединяем Я2 и Б1, формируя линию банта.' },
    { n: '25', t: 'Средняя линия ПП', f: '—', v: '—', d: 'Оформляем среднюю линию передней части через Т11, Б1, Я2.' },
    { n: '26', t: 'Суммарный раствор талиевых вытачек', f: `∑В = (${calc.sb.toFixed(2)}+${pantsState.a.pb.toFixed(2)}) − (${calc.st.toFixed(2)}+${pantsState.a.pt.toFixed(2)}+${calc.ppos.toFixed(2)}) − ${calc.t1t11.toFixed(2)}`, v: `${calc.sumV.toFixed(2)} см`, d: `Рп.в = ${calc.rpw.toFixed(2)} см, Рпб.в = ${calc.rpbw.toFixed(2)} см.` },
    { type: 'note', n: 'Примечание', t: 'Ппос', d: 'Ппос зависит от толщины материала и обычно находится в диапазоне 0–1,5 см.' },
    { n: '27', t: 'Выбор типа фигуры', f: '—', v: '—', d: 'Определяем тип фигуры и количество вытачек по таблице распределения раствора.' },
    { n: '28', t: 'Раствор передней вытачки', f: 'По таблице распределения', v: `${calc.rpw.toFixed(2)} см`, d: `Для выбранного типа фигуры: ${pantsState.figureType}.` },
    { n: '29', t: 'Раствор переднебоковой вытачки', f: 'По таблице распределения', v: `${calc.rpbw.toFixed(2)} см`, d: 'Если переднебоковая вытачка есть, учитываем ее раствор в расчете талии.' },
    { n: '30', t: 'Ширина ПП на уровне талии', f: `Т11Т2 = 0,5×(${calc.st.toFixed(2)} + ${pantsState.a.pt.toFixed(2)}) + ${calc.rpw.toFixed(2)} + ${calc.rpbw.toFixed(2)}`, v: `${calc.t11t2.toFixed(2)} см`, d: 'Влево от точки Т11. Ставим точку Т2.' },
    { type: 'note', n: 'Примечание', t: 'Если нет переднебоковой вытачки', d: 'При отсутствии переднебоковой вытачки ее раствор принимается равным 0 см.' },
    { n: '31', t: 'Перпендикуляр через Т2', f: '—', v: '—', d: 'От точки Т2 вверх и вниз проводим небольшой перпендикуляр.' },
    { n: '32', t: 'Вершина боковой линии ПП', f: `Т2Т21 = Дсб − Дсз = ${pantsState.m.dsb.toFixed(2)} − ${pantsState.m.dsz.toFixed(2)}`, v: `${calc.t2t21.toFixed(2)} см`, d: 'От Т2 вверх или вниз по вертикали. Ставим точку Т21.' },
    { type: 'note', n: 'Примечание', t: 'Знак Т2Т21', d: 'Положительное значение откладывается вверх от Т2, отрицательное — вниз.' },
    { n: '33', t: 'Линия Т21–Т10', f: '—', v: '—', d: 'Соединяем Т21 с Т10; форма линии зависит от положения точек.' },
    { n: '34', t: 'Осевая передней вытачки', f: '—', v: '—', d: 'В умеренном объеме осевая совпадает с линией сгиба; в малом объеме смещают к боковой линии.' },
    { n: '35', t: 'Длина передней вытачки', f: 'Т0Т3 = 6–9 см', v: '6–9 см', d: 'От Т0 вниз по вертикали. Ставим точку Т3.' },
    { type: 'note', n: 'Примечание', t: 'Длина передней вытачки', d: 'Чем больше раствор передней вытачки, тем длиннее берется ее вершина.' },
    { n: '36', t: 'Оформление передней вытачки', f: '—', v: '—', d: 'Делим раствор пополам, откладываем от осевой в обе стороны и соединяем с точкой Т3.' },
    { n: '37', t: 'Осевая переднебоковой вытачки', f: '—', v: '—', d: 'Обычно середина Т2Т0; осевая может быть перпендикулярна Т2Т0 или Т21Т0.' },
    { n: '38', t: 'Длина переднебоковой вытачки', f: '10–15 см', v: '10–15 см', d: 'От линии талии вниз по вертикали.' },
    { type: 'note', n: 'Примечание', t: 'Длина переднебоковой', d: 'Обычно переднебоковая вытачка немного длиннее передней.' },
    { n: '39', t: 'Оформление боковой линии ПП', f: '—', v: '—', d: 'Через Т21, Б, К1 оформляем выгнуто-вогнутую линию с плавным переходом к прямой после К1.' },
    { n: '40', t: 'Оформление шаговой линии ПП', f: '—', v: '—', d: 'На участке Я2К2 оформляем небольшой прогиб, далее плавный переход в прямую к Н2.' },

    { type: 'section', t: 'Построение задней части брюк' },
    { n: '41', t: 'Ширина ЗП на уровне колена', f: `К0К3 = К0К4 = (${calc.shk.toFixed(2)} + ${calc.narrowing.toFixed(2)}) / 2`, v: `${calc.k0k3.toFixed(2)} см`, d: 'От К0 откладываем в обе стороны. Ставим К3 и К4.' },
    { n: '42', t: 'Ширина ЗП внизу', f: `Н0Н3 = Н0Н4 = (${calc.shn.toFixed(2)} + 2) / 2`, v: `${calc.n0n3.toFixed(2)} см`, d: 'От Н0 откладываем в обе стороны. Ставим Н3 и Н4.' },
    { n: '43', t: 'Линии К3Н3 и К4Н4', f: '—', v: '—', d: 'Соединяем К3 с Н3 и К4 с Н4.' },
    { n: '44', t: 'Положение средней линии ЗП', f: `Т0Т31 = 0,1×${calc.sb.toFixed(2)} ${calc.t0t31Add >= 0 ? '+' : '−'} ${Math.abs(calc.t0t31Add)}`, v: `${calc.t0t31.toFixed(2)} см`, d: 'Вправо от Т0 по горизонтали. Ставим Т31.' },
    { type: 'note', n: 'Примечание', t: 'Выбор формулы Т0Т31', d: 'Для разных форм ягодиц используется 0,1×Сб, 0,1×Сб+1 или 0,1×Сб−1.' },
    { n: '45', t: 'Перпендикуляр из Т31', f: '—', v: '—', d: 'От точки Т31 вверх поднимаем перпендикуляр.' },
    { n: '46', t: 'Баланс брюк (действие 1)', f: `Т31Т32 = 0,1×${calc.sb.toFixed(2)} − ${calc.balDed}`, v: `${calc.balance.toFixed(2)} см`, d: 'Вверх по вертикали от Т31. Ставим Т32.' },
    { type: 'note', n: 'Примечание', t: 'Баланс по форме ягодиц', d: 'Для уплощенных/нормальных/выступающих ягодиц вычитают разные значения (примерно 2,5 / 1,75 / 1 см).' },
    { n: '47', t: 'Баланс брюк (действие 2)', f: '—', v: '—', d: 'Соединяем Т32 с Я1; на пересечении с линией бедер ставим Б3.' },
    { n: '48', t: 'Баланс брюк (действие 3)', f: `Б3Б31 = Т31Т32 = ${calc.balance.toFixed(2)}`, v: `${calc.balance.toFixed(2)} см`, d: 'На отрезке Б3Т32 от Б3 вверх откладываем баланс. Ставим Б31.' },
    { n: '49', t: 'Продление линии бедер', f: '—', v: '—', d: 'Продлеваем линию бедер влево.' },
    { n: '50', t: 'Ширина ЗП на уровне бедер', f: `Б31Б5 = (${calc.sb.toFixed(2)} + ${pantsState.a.pb.toFixed(2)}) − ${calc.bb1.toFixed(2)}`, v: `${calc.b31b5.toFixed(2)} см`, d: 'Из Б31 влево делаем засечку на линии бедер передней части. Ставим Б5.' },
    { n: '51', t: 'Линия Б5–Б31', f: '—', v: '—', d: 'Соединяем точки Б5 и Б31.' },
    { n: '52', t: 'Ширина шага ЗП на уровне бедер', f: `Б1Б4 = 0,2×(${calc.sb.toFixed(2)} + ${pantsState.a.pb.toFixed(2)}) + ${calc.b1b4Add}`, v: `${calc.b1b4.toFixed(2)} см`, d: 'Вправо от Б1. Ставим Б4.' },
    { type: 'note', n: 'Примечание', t: 'Добавка к Б1Б4', d: 'Обычно 0 см для уплощенных, 1 см для типовых, 2 см для выступающих ягодиц.' },
    { n: '53', t: 'Линия Б4–К4 и точка Я4', f: '—', v: '—', d: 'Соединяем Б4 с К4; на пересечении с линией сидения ставим Я4.' },
    { n: '54', t: 'Вершина шаговой линии', f: `Я4Я41 = ${calc.ya4ya41.toFixed(2)} см`, v: `${calc.ya4ya41.toFixed(2)} см`, d: 'На отрезке Я4К4 вниз от Я4. Ставим Я41.' },
    { type: 'note', n: 'Примечание', t: 'Величина оттяжки', d: 'Обычно 0,5–1,5 см; зависит от свойств материала и ВТО.' },
    { n: '55', t: 'Вспомогательная точка 2', f: 'Я1-2 = Я1Б3 / 2', v: 'по чертежу', d: 'Измеряем Я1Б3, делим пополам и откладываем вверх от Я1 по линии Я1Б3.' },
    { n: '56', t: 'Вспомогательная точка 3', f: 'R1 = R2 = Я1Я41 − 1 см', v: 'по чертежу', d: 'Из Я41 и из точки 2 проводим дуги; точка пересечения — точка 3.' },
    { n: '57', t: 'Оформление средней линии ЗП', f: '—', v: '—', d: 'Из точки 3 тем же радиусом соединяем точки 2 и Я41, оформляя среднюю линию.' },
    { n: '58', t: 'Раствор задней вытачки', f: 'По таблице распределения', v: `${calc.rzw.toFixed(2)} см`, d: 'Расчетная величина для построения талии задней части.' },
    { n: '59', t: 'Раствор заднебоковой вытачки', f: 'По таблице распределения', v: `${calc.rzbw.toFixed(2)} см`, d: 'Расчетная величина для построения талии задней части.' },
    { n: '60', t: 'Ширина ЗП на уровне талии', f: `R2 = 0,5×(${calc.st.toFixed(2)} + ${pantsState.a.pt.toFixed(2)}) + ${calc.rzw.toFixed(2)} + ${calc.rzbw.toFixed(2)}`, v: `${calc.r2ForT6.toFixed(2)} см`, d: 'R1 берется по чертежу (БТ21), R2 — по формуле; пересечение дуг дает точку Т6.' },
    { n: '61', t: 'Линия Т6–Т32', f: '—', v: '—', d: 'Соединяем точки Т6 и Т32 прямой.' },
    { n: '62', t: 'Осевая задней вытачки (1 вытачка)', f: `Т32Т5 = 0,5 × ${calc.t32t6.toFixed(2)}`, v: `${calc.t32t5One.toFixed(2)} см`, d: 'Влево от Т32. Ставим Т5.' },
    { type: 'note', n: 'Примечание', t: 'Одинарная задняя вытачка', d: 'Этот вариант применяют, если заднебоковая вытачка не строится.' },
    { n: '63', t: 'Осевые задней и заднебоковой (2 вытачки)', f: `Т32Т5 = Т5Т7 = Т7Т6 = ${calc.t32t6.toFixed(2)} / 3`, v: `${calc.t32t5Two.toFixed(2)} см`, d: 'От Т32 влево откладываем Т32Т5, затем от Т5 влево — Т5Т7.' },
    { n: '64', t: 'Перпендикуляры из Т5 и Т7', f: '—', v: '—', d: 'Из точек Т5 и Т7 опускаем перпендикуляры к отрезку Т6Т32.' },
    { n: '65', t: 'Длина задней вытачки', f: 'Т5Т8 = 13–15 см', v: '13–15 см', d: 'Из Т5 вниз по перпендикуляру. Ставим Т8.' },
    { n: '66', t: 'Оформление задней вытачки', f: '—', v: '—', d: 'Делим раствор пополам, откладываем по обе стороны от осевой и соединяем с Т8.' },
    { n: '67', t: 'Длина заднебоковой вытачки', f: 'Т7Т9 = 11–13 см', v: '11–13 см', d: 'Из Т7 вниз по перпендикуляру. Ставим Т9.' },
    { n: '68', t: 'Оформление заднебоковой вытачки', f: '—', v: '—', d: 'Делим раствор пополам, откладываем по обе стороны от осевой и соединяем с Т9.' },
    { n: '69', t: 'Оформление боковой линии ЗП', f: '—', v: '—', d: 'Через Т6, Б5, К3 оформляем выгнуто-вогнутую линию с плавным переходом после К3.' },
    { n: '70', t: 'Оформление шаговой линии ЗП', f: '—', v: '—', d: 'На участке Я41К4 оформляем небольшой прогиб, далее плавный переход к Н4.' },
    { n: '71', t: 'Контроль по обхвату бедра и шагу', f: '—', v: '—', d: 'Проверяем объем в области бедра и ширину шага, при необходимости корректируем.' },
    { n: '72', t: 'Финальный контроль сопряжения линий', f: '—', v: '—', d: 'Проверяем сопряжение всех линий по длине и конфигурации.' }
  ];

  algoList.innerHTML = steps.map((s) => {
    if (s.type === 'section') {
      return `<div class="pants-group-title">${escapeHtml(s.t)}</div>`;
    }
    const stepClass = s.type === 'note' ? 'pants-algo-step pants-algo-note' : 'pants-algo-step';
    const valueHtml = s.v ? `<span class="pants-algo-val">${escapeHtml(s.v)}</span>` : '';
    const formulaHtml = s.f ? `<div class="pants-algo-formula">${escapeHtml(s.f)}</div>` : '';
    const pointPrefix = s.type === 'note'
      ? `<span class="pants-algo-note-label">Примечание</span>`
      : (s.n ? `П. ${escapeHtml(s.n)}` : '');
    const titleHtml = s.t ? `<span class="pants-algo-title">${escapeHtml(s.t)}</span>` : '';
    return `
      <div class="${stepClass}">
        <div class="pants-algo-head">
          <div class="pants-algo-left">
            <span class="pants-algo-num">${pointPrefix}</span>
            ${titleHtml}
          </div>
          ${valueHtml}
        </div>
        ${formulaHtml}
        <div class="pants-algo-desc">${escapeHtml(s.d || '')}</div>
      </div>
    `;
  }).join('');
}

function getPantsTextString() {
  const calc = computePantsModel();
  return [
    '👖 БК БРЮК (ПО МЕТОДИКЕ Л. В. КОЧЕСОВОЙ)',
    `Фигура: ${pantsState.figureType}`,
    `Мерки: От=${pantsState.m.ot}, Об=${pantsState.m.ob}, Дс=${pantsState.m.ds}, Дтк=${pantsState.m.dtk}, Дсз=${pantsState.m.dsz}, Дсб=${pantsState.m.dsb}, Дсп=${pantsState.m.dsp}, Ди=${pantsState.m.di}`,
    `Вытачки: ∑В=${calc.sumV.toFixed(2)} | Рб.в=${calc.rbw.toFixed(2)} | Рп.в=${calc.rpw.toFixed(2)} | Рпб.в=${calc.rpbw.toFixed(2)} | Рз.в=${calc.rzw.toFixed(2)} | Рзб.в=${calc.rzbw.toFixed(2)}`,
    `Отрезки: ТН=${calc.tn.toFixed(2)}, ТЯ=${calc.ty.toFixed(2)}, ЯБ=${calc.yab.toFixed(2)}, БК/ТК=${calc.bkOrTk.toFixed(2)}, ББ1=${calc.bb1.toFixed(2)}, Б1Б2=${calc.b1b2.toFixed(2)}, Т11Т2=${calc.t11t2.toFixed(2)}, Баланс=${calc.balance.toFixed(2)}, Б31Б5=${calc.b31b5.toFixed(2)}, Б1Б4=${calc.b1b4.toFixed(2)}, R2(Т6)=${calc.r2ForT6.toFixed(2)}`
  ].join('\n');
}

function savePantsState() {
  lastLocalWriteTime = Date.now();
  safeSetLocalStorage(PANTS_STORAGE_KEY, JSON.stringify(pantsState));
  markDirtyAndPush('pantsState', false);
}

function loadPantsState() {
  try {
    const raw = localStorage.getItem(PANTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      mergePantsStatePatch(parsed);
    }
  } catch (e) { console.error(e); }
}

function initPantsCalculator() {
  buildPantsInputsUI();
  loadPantsState();
  syncPantsControlsFromState();
  renderPantsCalculator();

  if (tabContentPants) {
    tabContentPants.addEventListener('input', (e) => {
      const mKey = e.target.dataset.pantsM;
      const aKey = e.target.dataset.pantsA;
      if (mKey) {
        pantsState.m[mKey] = parseFloat(e.target.value) || 0;
        renderPantsCalculator();
        savePantsState();
        return;
      }
      if (aKey) {
        pantsState.a[aKey] = parseFloat(e.target.value) || 0;
        renderPantsCalculator();
        savePantsState();
        return;
      }
      if (e.target.id === 'pantsPpos') pantsState.ppos = parseFloat(e.target.value) || 0;
      else if (e.target.id === 'pantsNarrowing') pantsState.narrowing = parseFloat(e.target.value) || 0;
      else if (e.target.id === 'pantsCrotchCurve') pantsState.crotchCurve = parseFloat(e.target.value) || 0;
      else if (e.target.id === 'pantsStretch') pantsState.stretch = parseFloat(e.target.value) || 0;
      else if (e.target.id === 'pantsTyAdd') pantsState.tyAdd = parseFloat(e.target.value) || 0;
      else if (e.target.id === 'pantsT32T6') pantsState.t32t6 = parseFloat(e.target.value) || 0;
      else return;

      renderPantsCalculator();
      savePantsState();
    });

    tabContentPants.addEventListener('change', (e) => {
      if (e.target.id === 'pantsFigureType') pantsState.figureType = e.target.value;
      else if (e.target.id === 'pantsTyMethod') pantsState.tyMethod = e.target.value;
      else if (e.target.id === 'pantsTkMethod') pantsState.tkMethod = e.target.value;
      else if (e.target.id === 'pantsAbdomen') pantsState.abdomen = e.target.value;
      else if (e.target.id === 'pantsButtocks') pantsState.buttocks = e.target.value;
      else return;

      renderPantsCalculator();
      savePantsState();
    });
  }

  const subCalcBtn = document.getElementById('pantsSubCalcBtn');
  const subAlgoBtn = document.getElementById('pantsSubAlgoBtn');
  const calcSec = document.getElementById('pantsCalcSection');
  const algoSec = document.getElementById('pantsAlgoSection');

  if (subCalcBtn && subAlgoBtn && calcSec && algoSec) {
    subCalcBtn.addEventListener('click', () => {
      subCalcBtn.classList.add('active');
      subAlgoBtn.classList.remove('active');
      calcSec.style.display = 'block';
      algoSec.style.display = 'none';
    });
    subAlgoBtn.addEventListener('click', () => {
      subAlgoBtn.classList.add('active');
      subCalcBtn.classList.remove('active');
      calcSec.style.display = 'none';
      algoSec.style.display = 'block';
    });
  }

  const resetBtn = document.getElementById('pantsResetBtn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      pantsState = createDefaultPantsState();
      syncPantsControlsFromState();
      renderPantsCalculator();
      savePantsState();
      showToast('Сброшено к значениям из таблицы');
    });
  }

  const copyBtn = document.getElementById('pantsCopyBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(getPantsTextString())
        .then(() => showToast('Расчёт БК брюк скопирован!'))
        .catch(() => showToast('Ошибка копирования'));
    });
  }

  const printBtn = document.getElementById('pantsPrintBtn');
  if (printBtn) {
    printBtn.addEventListener('click', () => {
      const calc = computePantsModel();
      const dateStr = new Date().toLocaleDateString('ru-RU');
      const rows = [
        ['ТН', 'Длина брюк', `${calc.tn.toFixed(2)} см`],
        ['ТЯ', 'Высота сидения', `${calc.ty.toFixed(2)} см`],
        ['ЯБ', 'Положение линии бёдер', `${calc.yab.toFixed(2)} см`],
        ['БК / ТК', 'Положение линии колена', `${calc.bkOrTk.toFixed(2)} см`],
        ['ББ1', 'Ширина ПП по бёдрам', `${calc.bb1.toFixed(2)} см`],
        ['Б1Б2', 'Ширина шага ПП', `${calc.b1b2.toFixed(2)} см`],
        ['∑В', 'Суммарный раствор вытачек', `${calc.sumV.toFixed(2)} см`],
        ['Т11Т2', 'Ширина ПП по талии', `${calc.t11t2.toFixed(2)} см`],
        ['Т31Т32', 'Баланс брюк', `${calc.balance.toFixed(2)} см`],
        ['Б31Б5', 'Ширина ЗП по бёдрам', `${calc.b31b5.toFixed(2)} см`],
        ['Б1Б4', 'Ширина шага ЗП по бёдрам', `${calc.b1b4.toFixed(2)} см`],
        ['R2 (Т6)', 'Ширина ЗП по талии', `${calc.r2ForT6.toFixed(2)} см`]
      ].map(([c, n, v]) => `<tr><td><strong>${c}</strong></td><td>${n}</td><td style="text-align:right;font-weight:700;">${v}</td></tr>`).join('');

      triggerNativePrint(`
        <div class="print-top-bar">
          <div>
            <h1>👖 БК брюк — ${escapeHtml(pantsState.figureType)}</h1>
            <div class="print-sub">Расчёт по методике Л. В. Кочесовой • ALËNA GRASS</div>
          </div>
          <div style="font-size:10pt;color:#475569;">Дата: ${dateStr}</div>
        </div>
        <table class="print-table">
          <thead><tr><th>Обозн.</th><th>Параметр / Участок</th><th style="text-align:right;">Величина</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `);
    });
  }
}

// ==========================================
// 5. УМНАЯ СИНХРОНИЗАЦИЯ FIREBASE + JSZip БЭКАПЫ
// ==========================================
const FIREBASE_BASE_URL = 'https://alena-grass-default-rtdb.europe-west1.firebasedatabase.app/user_data';
const FIREBASE_SYNC_ENDPOINT = `${FIREBASE_BASE_URL}.json`;
const FIREBASE_TS_ENDPOINT = `${FIREBASE_BASE_URL}/updatedAt.json`;

const syncBadge = document.getElementById('syncBadge');
const syncDot = document.getElementById('syncDot');
const syncStatusLabel = document.getElementById('syncStatusLabel');
const syncSettingsModal = document.getElementById('syncSettingsModal');
const closeSyncSettingsBtn = document.getElementById('closeSyncSettingsBtn');
const modalSyncStatus = document.getElementById('modalSyncStatus');
const modalLastSyncTime = document.getElementById('modalLastSyncTime');
const modalForcePullBtn = document.getElementById('modalForcePullBtn');
const modalForcePushBtn = document.getElementById('modalForcePushBtn');
const exportBackupFileBtn = document.getElementById('exportBackupFileBtn');
const exportZipBtn = document.getElementById('exportZipBtn');
const importBackupFileBtn = document.getElementById('importBackupFileBtn');
const modalBackupFileInput = document.getElementById('modalBackupFileInput');

let isSyncInProgress = false;
let pushDebounceTimer = null;
const dirtyBranches = new Set();

function setVisualStatus(state, timeText) {
  const nowTime = timeText || new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (state === 'synced') {
    syncDot.style.background = '#10b981';
    syncDot.style.boxShadow = '0 0 8px #10b981';
    syncStatusLabel.textContent = nowTime;
    syncStatusLabel.style.color = '#10b981';
    if (modalSyncStatus) { modalSyncStatus.textContent = '🟢 Синхронизировано'; modalSyncStatus.style.color = '#10b981'; }
  } else if (state === 'syncing') {
    syncDot.style.background = '#f59e0b';
    syncDot.style.boxShadow = '0 0 8px #f59e0b';
    syncStatusLabel.textContent = '...';
    syncStatusLabel.style.color = '#f59e0b';
  } else if (state === 'error') {
    syncDot.style.background = '#f87171';
    syncDot.style.boxShadow = '0 0 6px #f87171';
    syncStatusLabel.textContent = 'Офлайн';
    syncStatusLabel.style.color = '#f87171';
  }
  if (modalLastSyncTime) modalLastSyncTime.textContent = 'Время: ' + new Date().toLocaleTimeString('ru-RU');
}

function markDirtyAndPush(branch, isImmediate = false) {
  dirtyBranches.add(branch);
  pushToCloud(isImmediate);
}

async function pushToCloud(isImmediate = false, forceFull = false) {
  clearTimeout(pushDebounceTimer);
  lastLocalWriteTime = Date.now();
  const execPush = async () => {
    if (isSyncInProgress) return;
    isSyncInProgress = true;
    setVisualStatus('syncing');
    try {
      const nowTs = Date.now();
      const payload = { app: 'ALENA_GRASS', updatedAt: nowTs };
      if (forceFull || dirtyBranches.size === 0) {
        payload.calc = { h: heightInput.value, og: bustInput.value, ob: hipsInput.value };
        payload.lessonsState = lessonsState;
        payload.collapsedState = collapsedState;
        payload.savedCalcsState = savedCalcsState;
        payload.projectsState = projectsState;
        payload.pantsState = pantsState;
      } else {
        if (dirtyBranches.has('calc')) payload.calc = { h: heightInput.value, og: bustInput.value, ob: hipsInput.value };
        if (dirtyBranches.has('lessonsState')) payload.lessonsState = lessonsState;
        if (dirtyBranches.has('collapsedState')) payload.collapsedState = collapsedState;
        if (dirtyBranches.has('savedCalcsState')) payload.savedCalcsState = savedCalcsState;
        if (dirtyBranches.has('projectsState')) payload.projectsState = projectsState;
        if (dirtyBranches.has('pantsState')) payload.pantsState = pantsState;
      }
      dirtyBranches.clear();

      const res = await fetch(FIREBASE_SYNC_ENDPOINT, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        lastKnownCloudTimestamp = nowTs;
        safeSetLocalStorage('grass_last_cloud_ts', String(nowTs));
        const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        setVisualStatus('synced', timeStr);
      } else {
        setVisualStatus('error');
      }
    } catch (e) {
      setVisualStatus('error');
    } finally {
      isSyncInProgress = false;
    }
  };
  if (isImmediate) await execPush();
  else pushDebounceTimer = setTimeout(execPush, 350);
}

async function pullFromCloud(forceFullPull = false) {
  if (isSyncInProgress || isFilePickerOpen) return;
  if (!forceFullPull && (Date.now() - lastLocalWriteTime < 6000)) return;

  isSyncInProgress = true;
  try {
    if (!forceFullPull && lastKnownCloudTimestamp > 0) {
      const tsRes = await fetch(`${FIREBASE_TS_ENDPOINT}?t=${Date.now()}`, { cache: 'no-store' });
      if (tsRes.ok) {
        const remoteTs = await tsRes.json();
        if (remoteTs && Number(remoteTs) <= lastKnownCloudTimestamp) {
          const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
          setVisualStatus('synced', timeStr);
          isSyncInProgress = false;
          return;
        }
      }
    }

    setVisualStatus('syncing');
    const res = await fetch(`${FIREBASE_SYNC_ENDPOINT}?t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        if (!forceFullPull && (Date.now() - lastLocalWriteTime < 6000)) {
          isSyncInProgress = false;
          return;
        }
        if (data.updatedAt) {
          lastKnownCloudTimestamp = Number(data.updatedAt);
          safeSetLocalStorage('grass_last_cloud_ts', String(lastKnownCloudTimestamp));
        }
        if (data.lessonsState) { lessonsState = data.lessonsState; safeSetLocalStorage(LESSONS_STORAGE_KEY, JSON.stringify(lessonsState)); }
        if (data.collapsedState) { collapsedState = data.collapsedState; safeSetLocalStorage(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsedState)); }
        renderDiary();
        if (data.savedCalcsState) { savedCalcsState = data.savedCalcsState; safeSetLocalStorage(SAVED_CALCS_STORAGE_KEY, JSON.stringify(savedCalcsState)); renderSavedCalcs(); }
        if (data.projectsState || data.projects) {
          projectsState = data.projectsState || data.projects;
          idbSet(PROJECTS_STORAGE_KEY, projectsState);
          safeSetLocalStorage(PROJECTS_STORAGE_KEY, JSON.stringify(projectsState));
          renderProjects();
        }
        if (data.pantsState) {
          mergePantsStatePatch(data.pantsState);
          safeSetLocalStorage(PANTS_STORAGE_KEY, JSON.stringify(pantsState));
          syncPantsControlsFromState();
          renderPantsCalculator();
        }
        if (data.calc) {
          if (data.calc.h) heightInput.value = data.calc.h;
          if (data.calc.og) bustInput.value = data.calc.og;
          if (data.calc.ob) hipsInput.value = data.calc.ob;
          calculate(true);
        }
        const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        setVisualStatus('synced', timeStr);
        if (forceFullPull) showToast('Данные успешно загружены!');
      }
    } else { setVisualStatus('error'); }
  } catch (e) { setVisualStatus('error'); } finally { isSyncInProgress = false; }
}

syncBadge.addEventListener('click', () => { syncSettingsModal.style.display = 'flex'; });
closeSyncSettingsBtn.addEventListener('click', () => { syncSettingsModal.style.display = 'none'; });
syncSettingsModal.addEventListener('click', (e) => { if (e.target === syncSettingsModal) syncSettingsModal.style.display = 'none'; });
modalForcePullBtn.addEventListener('click', () => pullFromCloud(true));
modalForcePushBtn.addEventListener('click', async () => { await pushToCloud(true, true); showToast('Отправлено в облако!'); });

if (exportZipBtn) {
  exportZipBtn.addEventListener('click', async () => {
    if (!window.JSZip) {
      alert('Библиотека JSZip не загружена');
      return;
    }
    showToast('Формирование ZIP архива...');
    const zip = new JSZip();
    const payload = { app: 'ALENA_GRASS', updatedAt: Date.now(), calc: { h: heightInput.value, og: bustInput.value, ob: hipsInput.value }, lessonsState, collapsedState, savedCalcsState, projectsState, pantsState };

    zip.file("data.json", JSON.stringify(payload, null, 2));

    const imgFolder = zip.folder("photos");
    projectsState.forEach((proj, pIdx) => {
      const projFolderName = `${pIdx + 1}_${(proj.name || 'project').replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_')}`;
      const pFolder = imgFolder.folder(projFolderName);
      (proj.attempts || []).forEach((att, aIdx) => {
        (att.photos || []).forEach((imgDataUrl, imgIdx) => {
          if (imgDataUrl && imgDataUrl.includes('base64,')) {
            const base64Data = imgDataUrl.split('base64,')[1];
            const ext = imgDataUrl.includes('image/webp') ? 'webp' : 'jpg';
            pFolder.file(`attempt_${aIdx + 1}_photo_${imgIdx + 1}.${ext}`, base64Data, { base64: true });
          }
        });
      });
    });

    try {
      const content = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alena_grass_archive_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ZIP архив успешно создан!');
    } catch (err) {
      alert('Ошибка создания ZIP: ' + err.message);
    }
  });
}

exportBackupFileBtn.addEventListener('click', () => {
  const payload = { app: 'ALENA_GRASS', updatedAt: Date.now(), calc: { h: heightInput.value, og: bustInput.value, ob: hipsInput.value }, lessonsState, collapsedState, savedCalcsState, projectsState, pantsState };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `alena_grass_backup_${new Date().toISOString().slice(0, 10)}.json`; a.click();
  URL.revokeObjectURL(url);
  showToast('Резервная копия сохранена!');
});

importBackupFileBtn.addEventListener('click', () => modalBackupFileInput.click());
modalBackupFileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (file.name.endsWith('.zip')) {
    if (!window.JSZip) { alert('JSZip не загружен'); return; }
    showToast('Чтение ZIP архива...');
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const zip = new JSZip();
        const zipContent = await zip.loadAsync(event.target.result);
        if (zipContent.files["data.json"]) {
          const jsonStr = await zipContent.files["data.json"].async("text");
          const imported = JSON.parse(jsonStr);
          applyImportedData(imported);
          showToast('ZIP архив успешно восстановлен!');
          syncSettingsModal.style.display = 'none';
        } else {
          alert('В архиве не найден файл data.json');
        }
      } catch (err) {
        alert('Ошибка распаковки ZIP: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    return;
  }

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const imported = JSON.parse(event.target.result);
      if (imported) {
        applyImportedData(imported);
        showToast('Резервная копия восстановлена!');
        syncSettingsModal.style.display = 'none';
      }
    } catch (err) { alert('Ошибка чтения файла'); }
  };
  reader.readAsText(file);
});

function applyImportedData(imported) {
  if (imported.lessonsState) lessonsState = imported.lessonsState;
  if (imported.collapsedState) collapsedState = imported.collapsedState;
  if (imported.savedCalcsState) savedCalcsState = imported.savedCalcsState;
  if (imported.projectsState || imported.projects) projectsState = imported.projectsState || imported.projects;
  if (imported.pantsState) {
    mergePantsStatePatch(imported.pantsState);
    savePantsState();
    syncPantsControlsFromState();
    renderPantsCalculator();
  }
  if (imported.calc) {
    if (imported.calc.h) heightInput.value = imported.calc.h;
    if (dataCalcCheck(imported.calc.og)) bustInput.value = imported.calc.og;
    if (dataCalcCheck(imported.calc.ob)) hipsInput.value = imported.calc.ob;
  }
  saveDiaryState(); saveSavedCalcsState(); saveProjectsState(true); saveCalcState();
  renderDiary(); renderSavedCalcs(); renderProjects(); calculate(true);
  pushToCloud(true, true);
}

function dataCalcCheck(val) {
  return val !== undefined && val !== null;
}

window.addEventListener('online', () => {
  if (dirtyBranches.size > 0) {
    pushToCloud(true, false);
  } else {
    pullFromCloud(false);
  }
});

// ==========================================
// 6. ИНИЦИАЛИЗАЦИЯ
// ==========================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

(async function initApp() {
  loadCalcState();
  calculate(true);
  loadSavedCalcsState();
  renderSavedCalcs();
  await loadProjectsState();
  renderProjects();
  loadDiaryState();
  renderDiary();
  initPantsCalculator();
  setTimeout(() => pullFromCloud(false), 250);
})();

setInterval(() => {
  if (document.visibilityState === 'visible' && !isSyncInProgress && !isFilePickerOpen) {
    pullFromCloud(false);
  }
}, 25000);
