// ==========================================
// 1. УТИЛИТЫ И ХРАНИЛИЩЕ INDEXEDDB
// ==========================================
let lastLocalWriteTime = 0;
const STORAGE_KEYS = window.AppStorageKeys || {
  calcHeight: 'grass_calc_h_v3_1',
  calcBust: 'grass_calc_og_v3_1',
  calcHips: 'grass_calc_ob_v3_1',
  savedCalcs: 'alena_grass_saved_calcs_v1',
  projects: 'alena_grass_projects_folders_v1',
  lessons: 'alena_grass_lessons_status_v1',
  collapsed: 'alena_grass_collapsed_blocks_v1',
  pants: 'alena_grass_pants_kochesova_v1',
  themeMode: 'alena_grass_theme_mode_v1',
  lastCloudTs: 'grass_last_cloud_ts',
  pwaBannerDismissedUntil: 'alena_grass_pwa_banner_dismissed_until_v1',
  pwaInstallEvents: 'alena_grass_pwa_install_events_v1',
  backupMeta: 'alena_grass_backup_meta_v1',
  backupReminderSilentUntil: 'alena_grass_backup_reminder_silent_until_v1'
};

const Dom = window.AppDom || {
  byId: (id) => document.getElementById(id),
  on: (el, eventName, handler, options) => {
    if (!el || typeof el.addEventListener !== 'function') return false;
    el.addEventListener(eventName, handler, options);
    return true;
  },
  text: (el, value) => {
    if (!el) return false;
    el.textContent = value;
    return true;
  }
};

const CalcUtils = (window.AppModules && window.AppModules.calc) || {};
const ProjectsUtils = (window.AppModules && window.AppModules.projects) || {};
const PantsUtils = (window.AppModules && window.AppModules.pants) || {};
const SyncUtilsExternal = (window.AppModules && window.AppModules.sync) || {};

function bindEvent(el, eventName, handler, options) {
  return Dom.on(el, eventName, handler, options);
}

function hasRequiredDomRefs(refMap) {
  return Object.entries(refMap).every(([name, value]) => {
    if (value) return true;
    console.warn(`Missing DOM ref: ${name}`);
    return false;
  });
}

let lastKnownCloudTimestamp = Number(localStorage.getItem(STORAGE_KEYS.lastCloudTs) || 0);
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

const StateAdapter = {
  loadRaw(key, fallback = null) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (e) {
      return fallback;
    }
  },

  saveRaw(key, value) {
    safeSetLocalStorage(key, value);
  },

  loadJSON(key, fallback = null) {
    try {
      const raw = StateAdapter.loadRaw(key, null);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  },

  saveJSON(key, value) {
    StateAdapter.saveRaw(key, JSON.stringify(value));
  },

  saveVersionedState(key, value, version) {
    StateAdapter.saveJSON(key, { stateVersion: version, data: value });
  },

  loadVersionedState(key, fallback, currentVersion, migrateFn) {
    const parsed = StateAdapter.loadJSON(key, null);
    if (!parsed) return fallback;

    // Backward compatibility: old payload without envelope.
    if (!parsed || typeof parsed !== 'object' || !Object.prototype.hasOwnProperty.call(parsed, 'data')) {
      return typeof migrateFn === 'function' ? migrateFn(parsed, 0, currentVersion) : parsed;
    }

    const sourceVersion = Number.isFinite(Number(parsed.stateVersion)) ? Number(parsed.stateVersion) : 0;
    return typeof migrateFn === 'function'
      ? migrateFn(parsed.data, sourceVersion, currentVersion)
      : parsed.data;
  },

  migrateState(data, sourceVersion, targetVersion, migrateFn) {
    if (typeof migrateFn !== 'function') return data;
    return migrateFn(data, sourceVersion, targetVersion);
  }
};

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
const isCalcDomReady = hasRequiredDomRefs({
  heightInput,
  bustInput,
  hipsInput,
  searchInput,
  kHeightVal,
  kSizeVal,
  fullnessGroupVal,
  cardsContainer,
  tableBody
});

function showToast(msg) {
  if (!toast) {
    console.info('[toast]', msg);
    return;
  }
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

function debounce(fn, waitMs = 120) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

function calculate(skipSave = false) {
  if (!isCalcDomReady) return;
  const parsed = (typeof CalcUtils.parseCoreInputs === 'function')
    ? CalcUtils.parseCoreInputs(heightInput.value, bustInput.value, hipsInput.value)
    : { h: parseFloat(heightInput.value) || 163, og: parseFloat(bustInput.value) || 84, ob: parseFloat(hipsInput.value) || 94 };
  const h = parsed.h;
  const og = parsed.og;
  const ob = parsed.ob;

  const kH = (h - 164) / 6;
  const kB = (og - 88) / 4;
  const fullnessExact = ((ob - og) - (-2)) / 4;

  let fullnessGroupIndex = (typeof CalcUtils.clampGroupIndex === 'function')
    ? CalcUtils.clampGroupIndex(fullnessExact)
    : Math.round(fullnessExact);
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
      fullGirthStr = `<div class="calc-full-girth-hint">Полный (${fullCode}): <strong>${fullVal} см</strong></div>`;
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
      <td><strong class="calc-table-code">${item.code}</strong></td>
      <td>${displayName}</td>
      <td class="calc-table-cell-right">${baseVal.toFixed(1)}</td>
      <td class="calc-table-cell-right">${item.dH > 0 ? '+' : ''}${item.dH.toFixed(1)}</td>
      <td class="calc-table-cell-right">${deltaSizeLabel}</td>
      <td class="calc-table-cell-right calc-table-result">${resStr}</td>
    `;
    tableBody.appendChild(tr);
  });
}

// Calc runtime event bindings are extracted to calc.runtime.js.

function saveCalcState() {
  StateAdapter.saveRaw(STORAGE_KEYS.calcHeight, heightInput.value);
  StateAdapter.saveRaw(STORAGE_KEYS.calcBust, bustInput.value);
  StateAdapter.saveRaw(STORAGE_KEYS.calcHips, hipsInput.value);
  markDirtyAndPush('calc', false);
}

function loadCalcState() {
  const h = StateAdapter.loadRaw(STORAGE_KEYS.calcHeight, null);
  const og = StateAdapter.loadRaw(STORAGE_KEYS.calcBust, null);
  const ob = StateAdapter.loadRaw(STORAGE_KEYS.calcHips, null);
  if (h !== null) heightInput.value = h;
  if (og !== null) bustInput.value = og;
  if (ob !== null) hipsInput.value = ob;
}

// Calc runtime event bindings are extracted to calc.runtime.js.

function getCalculationTextString() {
  const snap = getCalculationSnapshot();
  let text = `📐 ALËNA GRASS РАСЧЕТ\nПараметры: Рост ${snap.h} см, ОГ ${snap.og} см, ОБ ${snap.ob} см (${snap.fullnessGroup}-я гр.)\n\n`;
  snap.results.forEach(r => {
    const fullExtra = r.code.startsWith('С') ? ` [Полный О${r.code.slice(1)}: ${(parseFloat(r.val) * 2).toFixed(2)} см]` : '';
    text += `${r.code} (${r.name}): ${r.val} см${fullExtra}\n`;
  });
  return text;
}

// Calc runtime event bindings are extracted to calc.runtime.js.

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
        <td class="print-cell-right print-cell-strong">${item.val} см</td>
        <td class="print-cell-right print-cell-accent">${fullStr}</td>
      </tr>
    `;
  }).join('');

  const html = `
    <div class="print-top-bar">
      <div>
        <h1>📐 ALËNA GRASS — ${title}</h1>
        <div class="print-sub">Индивидуальный расчет размерных признаков по методике Grasser</div>
      </div>
      <div class="print-date-label">Дата: ${dateStr}</div>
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
          <th class="print-col-code">Код</th>
          <th>Наименование размерного признака</th>
          <th class="print-col-result">Рассчитано</th>
          <th class="print-col-full">Полный обхват (×2)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
  triggerNativePrint(html);
}

// Calc runtime event bindings are extracted to calc.runtime.js.

function printProjectPDF(pIdx) {
  const proj = projectsState[pIdx];
  if (!proj) return;
  const statusMap = { active: '🔵 В работе', fitting: '🟡 На примерке', done: '🟢 Готово', archive: '⚪ Архив' };
  const attStatusMap = { work: '🟡 Макет / В работе', defect: '🔴 Дефект посадки', approved: '🟢 В раскрой (Удачно)' };

  const attemptsHtml = (proj.attempts || []).map((att, aIdx) => {
    const stLabel = attStatusMap[att.status || 'work'] || '🟡 В работе';
    const imgsHtml = (att.photos || []).map((src, photoIdx) => `<img src="${getPhotoFullSrc(src)}" alt="Фото попытки ${aIdx + 1}, изображение ${photoIdx + 1}">`).join('');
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
      <div class="print-project-status">${statusMap[proj.status || 'active']}</div>
    </div>
    ${attemptsHtml || '<p>Нет добавленных попыток моделирования.</p>'}
  `;
  triggerNativePrint(html);
}

// ==========================================
// 3.2 СОХРАНЕННЫЕ РАСЧЕТЫ
// ==========================================
const SAVED_CALCS_STORAGE_KEY = STORAGE_KEYS.savedCalcs;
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
  const data = StateAdapter.loadJSON(SAVED_CALCS_STORAGE_KEY, null);
  if (Array.isArray(data)) savedCalcsState = data;
}

function saveSavedCalcsState() {
  lastLocalWriteTime = Date.now();
  StateAdapter.saveJSON(SAVED_CALCS_STORAGE_KEY, savedCalcsState);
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
      <div class="saved-empty-state">
        У вас пока нет сохраненных расчетов.
      </div>
    `;
    return;
  }

  savedCalcsState.forEach((item, index) => {
    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const card = document.createElement('div');
    card.className = 'saved-calc-card';

    card.innerHTML = `
      <div class="saved-calc-head">
        <div>
          <div class="saved-calc-name">${escapeHtml(item.name)}</div>
          <div class="saved-calc-date">🕒 ${dateStr}</div>
        </div>
        <div class="saved-calc-group-badge">
          ${item.fullnessGroup}-я гр.
        </div>
      </div>
      <div class="saved-calc-params-row">
        <span class="saved-calc-param-chip">Рост: <strong>${item.h}</strong> см</span>
        <span class="saved-calc-param-chip">ОГ: <strong>${item.og}</strong> см</span>
        <span class="saved-calc-param-chip">ОБ: <strong>${item.ob}</strong> см</span>
      </div>
      <div class="saved-calc-actions-row">
        <button type="button" class="btn btn-primary saved-calc-action-btn" data-saved-action="load" data-index="${index}">⚡ Загрузить</button>
        <button type="button" class="btn saved-calc-action-btn" data-saved-action="print" data-index="${index}" title="Печать / PDF">🖨 PDF</button>
        <button type="button" class="btn saved-calc-action-btn" data-saved-action="copy" data-index="${index}">📋 Копия</button>
        <button type="button" class="btn saved-calc-action-btn saved-calc-action-delete" data-saved-action="delete" data-index="${index}" title="Удалить">🗑</button>
      </div>
    `;
    savedCalcsList.appendChild(card);
  });
}

// Saved calc modal/list runtime bindings are extracted to calc.runtime.js.

// ==========================================
// 3.3 МОДЕЛИРОВАНИЕ + ЗАГРУЗКА И СЖАТИЕ ФОТО
// ==========================================
const PROJECTS_STORAGE_KEY = STORAGE_KEYS.projects;
const PHOTO_PREVIEW_CHUNK = 12;
const MAX_PARALLEL_IMAGE_PROCESSING = 1;
const LEGACY_THUMB_UPGRADE_YIELD_MS = 0;
let projectsState = [];
let textSaveDebounce = null;
const projectsListContainer = document.getElementById('projectsList');
const projectsStatusFilter = document.getElementById('projectsStatusFilter');
const projectTemplateSelect = document.getElementById('projectTemplateSelect');
const deletedProjectBar = document.getElementById('deletedProjectBar');
const deletedProjectLabel = document.getElementById('deletedProjectLabel');
const restoreDeletedProjectBtn = document.getElementById('restoreDeletedProjectBtn');
const attemptCompareModal = document.getElementById('attemptCompareModal');
const closeAttemptCompareBtn = document.getElementById('closeAttemptCompareBtn');
const attemptCompareSelectA = document.getElementById('attemptCompareSelectA');
const attemptCompareSelectB = document.getElementById('attemptCompareSelectB');
const attemptCompareBody = document.getElementById('attemptCompareBody');

let lastSoftDeletedProject = null;
const activePhotoUploads = new Set();
const activeLegacyThumbUpgrades = new Set();
let legacyThumbUpgradeQueue = Promise.resolve();
let activeCompareProjectIdx = null;

const PROJECT_TEMPLATE_PRESETS = {
  default: {
    name: 'Новый проект',
    emoji: '👗',
    attempts: [{ text: '', status: 'work', photos: [] }]
  },
  skirt_basic: {
    name: 'Юбка базовая',
    emoji: '👗',
    attempts: [
      { text: 'Чекпоинт 1: базовая конструкция, баланс по талии и бедрам.', status: 'work', photos: [] },
      { text: 'Чекпоинт 2: примерка, корректировки по боковому/заднему шву.', status: 'work', photos: [] }
    ]
  },
  pants_classic: {
    name: 'Брюки классика',
    emoji: '👖',
    attempts: [
      { text: 'Чекпоинт 1: базовая посадка, контроль шага и баланса.', status: 'work', photos: [] },
      { text: 'Чекпоинт 2: колено/низ, уточнение стрелки и бокового шва.', status: 'work', photos: [] }
    ]
  },
  dress_fitted: {
    name: 'Платье по фигуре',
    emoji: '👚',
    attempts: [
      { text: 'Чекпоинт 1: верх изделия, вытачки и линия груди.', status: 'work', photos: [] },
      { text: 'Чекпоинт 2: талия/бедра, посадка и баланс по спинке.', status: 'work', photos: [] }
    ]
  }
};

const PRE_CUT_CHECK_ITEMS = [
  'Проверен баланс изделия',
  'Проверена посадка по талии/бедрам',
  'Зафиксированы критичные корректировки'
];
const PROJECT_TIMELINE_LIMIT = 80;
const PROJECT_SOLUTIONS_LIMIT = 60;

function createDefaultPreCutChecklist() {
  return PRE_CUT_CHECK_ITEMS.map(() => false);
}

function ensureAttemptChecklist(attempt) {
  if (!attempt || typeof attempt !== 'object') return;
  if (!Array.isArray(attempt.preCutChecklist)) {
    attempt.preCutChecklist = createDefaultPreCutChecklist();
    return;
  }
  if (attempt.preCutChecklist.length !== PRE_CUT_CHECK_ITEMS.length) {
    const normalized = createDefaultPreCutChecklist();
    attempt.preCutChecklist.forEach((v, idx) => {
      if (idx < normalized.length) normalized[idx] = !!v;
    });
    attempt.preCutChecklist = normalized;
  }
}

function getAttemptChecklistProgress(attempt) {
  ensureAttemptChecklist(attempt);
  const checks = attempt.preCutChecklist || [];
  const done = checks.filter(Boolean).length;
  return { done, total: PRE_CUT_CHECK_ITEMS.length };
}

function isAttemptReadyForCut(attempt) {
  ensureAttemptChecklist(attempt);
  return (attempt.preCutChecklist || []).every(Boolean);
}

function isProjectReadyForDone(project) {
  const attempts = (project && Array.isArray(project.attempts)) ? project.attempts : [];
  if (attempts.length === 0) return false;
  return attempts.every(isAttemptReadyForCut);
}

function formatTimelineTs(ts) {
  if (typeof ProjectsUtils.formatTimelineTs === 'function') {
    return ProjectsUtils.formatTimelineTs(ts);
  }
  if (!Number.isFinite(Number(ts))) return '—';
  return new Date(Number(ts)).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function ensureProjectEnhancements(project) {
  if (!project || typeof project !== 'object') return;
  if (!Array.isArray(project.attempts)) project.attempts = [];
  project.attempts.forEach((attempt) => ensureAttemptChecklist(attempt));

  if (!Array.isArray(project.timeline)) project.timeline = [];
  project.timeline = project.timeline
    .filter((entry) => entry && typeof entry === 'object' && typeof entry.text === 'string')
    .map((entry) => ({
      at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : Date.now(),
      text: entry.text,
      type: typeof entry.type === 'string' ? entry.type : 'info'
    }))
    .slice(0, PROJECT_TIMELINE_LIMIT);

  if (!Array.isArray(project.solutions)) project.solutions = [];
  project.solutions = project.solutions
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      defect: String(item.defect || '').trim(),
      correction: String(item.correction || '').trim(),
      result: String(item.result || '').trim(),
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now()
    }))
    .filter((item) => item.defect || item.correction || item.result)
    .slice(0, PROJECT_SOLUTIONS_LIMIT);
}

function pushProjectTimelineEvent(project, text, type = 'info') {
  if (!project || !text) return;
  ensureProjectEnhancements(project);
  const prev = project.timeline[0];
  if (prev && prev.text === text && Date.now() - prev.at < 8000) return;
  project.timeline.unshift({ at: Date.now(), text, type });
  if (project.timeline.length > PROJECT_TIMELINE_LIMIT) {
    project.timeline.length = PROJECT_TIMELINE_LIMIT;
  }
}

function createProjectFromTemplate(templateKey) {
  const tpl = PROJECT_TEMPLATE_PRESETS[templateKey] || PROJECT_TEMPLATE_PRESETS.default;
  const attempts = (tpl.attempts || [{ text: '', status: 'work', photos: [] }]).map((att) => ({
    text: att.text || '',
    status: att.status || 'work',
    photos: Array.isArray(att.photos) ? [...att.photos] : [],
    preCutChecklist: createDefaultPreCutChecklist()
  }));

  return {
    name: tpl.name || 'Новый проект',
    emoji: tpl.emoji || '👗',
    status: 'active',
    isOpen: true,
    attempts,
    timeline: [{ at: Date.now(), text: `Проект создан по шаблону «${tpl.name || 'Пустой'}».`, type: 'create' }],
    solutions: []
  };
}

function getAttemptStatusLabel(status) {
  if (status === 'approved') return '🟢 В раскрой (Удачно)';
  if (status === 'defect') return '🔴 Дефект посадки';
  return '🟡 Макет / В работе';
}

function renderAttemptCompareCard(attempt, attemptLabel, attemptIdx, attemptSlot) {
  if (!attempt) {
    return `
      <div class="attempt-compare-card attempt-compare-card-empty">
        <div class="attempt-compare-title">${attemptLabel}</div>
        <div class="attempt-compare-empty">Попытка не выбрана</div>
      </div>
    `;
  }

  ensureAttemptChecklist(attempt);
  const checks = getAttemptChecklistProgress(attempt);
  const notes = (attempt.text || '').trim() || 'Заметки отсутствуют';
  const firstPhoto = (attempt.photos && attempt.photos.length > 0) ? getPhotoThumbSrc(attempt.photos[0]) : '';

  return `
    <div class="attempt-compare-card">
      <div class="attempt-compare-title">${attemptLabel}</div>
      <div class="attempt-compare-meta">Статус: ${getAttemptStatusLabel(attempt.status || 'work')}</div>
      <div class="attempt-compare-meta">Чек перед раскроем: ${checks.done}/${checks.total}</div>
      <div class="attempt-compare-notes">${escapeHtml(notes)}</div>
      ${firstPhoto ? `<img src="${firstPhoto}" alt="${attemptLabel} превью" class="attempt-compare-photo">` : '<div class="attempt-compare-empty">Фото отсутствуют</div>'}
      ${firstPhoto ? `<button type="button" class="btn attempt-compare-open-btn" data-compare-action="open-photo" data-attempt-idx="${attemptIdx}" data-attempt-slot="${attemptSlot}">Открыть фото ${attemptSlot}</button>` : ''}
    </div>
  `;
}

function renderAttemptCompareView() {
  if (activeCompareProjectIdx === null) return;
  const project = projectsState[activeCompareProjectIdx];
  if (!project || !Array.isArray(project.attempts) || project.attempts.length < 2) return;

  const idxA = parseInt(attemptCompareSelectA.value, 10);
  const idxB = parseInt(attemptCompareSelectB.value, 10);
  const attemptA = project.attempts[idxA];
  const attemptB = project.attempts[idxB];

  const checksA = getAttemptChecklistProgress(attemptA || {});
  const checksB = getAttemptChecklistProgress(attemptB || {});
  const statusA = attemptA ? (attemptA.status || 'work') : 'work';
  const statusB = attemptB ? (attemptB.status || 'work') : 'work';
  const notesA = attemptA && attemptA.text ? attemptA.text.trim() : '';
  const notesB = attemptB && attemptB.text ? attemptB.text.trim() : '';
  const photosA = attemptA && Array.isArray(attemptA.photos) ? attemptA.photos.length : 0;
  const photosB = attemptB && Array.isArray(attemptB.photos) ? attemptB.photos.length : 0;

  const diffRows = [
    statusA !== statusB ? `Статус: ${getAttemptStatusLabel(statusA)} vs ${getAttemptStatusLabel(statusB)}` : null,
    checksA.done !== checksB.done ? `Чеклист: ${checksA.done}/${checksA.total} vs ${checksB.done}/${checksB.total}` : null,
    notesA !== notesB ? `Заметки: отличаются (${notesA.length} vs ${notesB.length} симв.)` : null,
    photosA !== photosB ? `Фото: ${photosA} vs ${photosB}` : null
  ].filter(Boolean);

  const diffSummaryHtml = diffRows.length > 0
    ? `<div class="attempt-compare-summary"><strong class="attempt-compare-summary-title">Ключевые различия:</strong><br>${diffRows.map((row) => `• ${escapeHtml(row)}`).join('<br>')}</div>`
    : `<div class="attempt-compare-summary attempt-compare-summary-empty">Ключевые различия не обнаружены (статус, чеклист, заметки, фото совпадают).</div>`;

  attemptCompareBody.innerHTML = `
    ${diffSummaryHtml}
    ${renderAttemptCompareCard(attemptA, `Попытка A #${idxA + 1}`, idxA, 'A')}
    ${renderAttemptCompareCard(attemptB, `Попытка B #${idxB + 1}`, idxB, 'B')}
  `;
}

function openAttemptCompareModal(pIdx) {
  const project = projectsState[pIdx];
  if (!project || !Array.isArray(project.attempts) || project.attempts.length < 2) {
    showToast('Для сравнения нужно минимум 2 попытки');
    return;
  }

  activeCompareProjectIdx = pIdx;
  const optionsHtml = project.attempts.map((_, idx) => `<option value="${idx}">Попытка #${idx + 1}</option>`).join('');
  attemptCompareSelectA.innerHTML = optionsHtml;
  attemptCompareSelectB.innerHTML = optionsHtml;
  attemptCompareSelectA.value = '0';
  attemptCompareSelectB.value = String(Math.min(1, project.attempts.length - 1));
  renderAttemptCompareView();
  attemptCompareModal.style.display = 'flex';
}

function closeAttemptCompareModal() {
  attemptCompareModal.style.display = 'none';
  activeCompareProjectIdx = null;
}

async function loadProjectsState() {
  try {
    const idbData = await idbGet(PROJECTS_STORAGE_KEY);
    if (idbData && Array.isArray(idbData)) {
      projectsState = idbData;
      projectsState.forEach(ensureProjectEnhancements);
      return;
    }
    const saved = StateAdapter.loadJSON(PROJECTS_STORAGE_KEY, null);
    if (saved && Array.isArray(saved)) {
      projectsState = saved;
      projectsState.forEach(ensureProjectEnhancements);
      idbSet(PROJECTS_STORAGE_KEY, projectsState);
    }
  } catch (e) { console.error(e); }
}

function saveProjectsState(immediatePush = false) {
  lastLocalWriteTime = Date.now();
  idbSet(PROJECTS_STORAGE_KEY, projectsState);
  StateAdapter.saveJSON(PROJECTS_STORAGE_KEY, projectsState);
  markDirtyAndPush('projectsState', immediatePush);
}

function saveProjectsStateDebounced() {
  lastLocalWriteTime = Date.now();
  clearTimeout(textSaveDebounce);
  textSaveDebounce = setTimeout(() => saveProjectsState(false), 600);
}

function isPhotoObject(entry) {
  return !!entry && typeof entry === 'object' && !Array.isArray(entry);
}

function getPhotoFullSrc(entry) {
  if (typeof entry === 'string') return entry;
  if (isPhotoObject(entry) && typeof entry.full === 'string') return entry.full;
  if (isPhotoObject(entry) && typeof entry.src === 'string') return entry.src;
  return '';
}

function getPhotoThumbSrc(entry) {
  if (isPhotoObject(entry) && typeof entry.thumb === 'string' && entry.thumb.length > 10) return entry.thumb;
  return getPhotoFullSrc(entry);
}

async function createThumbnailDataUrlFromDataUrl(dataUrl, maxDim = 220) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve('');
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        let w = img.naturalWidth || img.width || maxDim;
        let h = img.naturalHeight || img.height || maxDim;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        let thumb = canvas.toDataURL('image/webp', 0.66);
        if (!thumb || !thumb.startsWith('data:image/webp')) {
          thumb = canvas.toDataURL('image/jpeg', 0.64);
        }
        resolve(thumb || dataUrl);
      } catch (e) {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function createPhotoEntryFromFullDataUrl(fullDataUrl) {
  const full = fullDataUrl || '';
  const thumb = await createThumbnailDataUrlFromDataUrl(full);
  return { full, thumb };
}

function shouldUpgradeLegacyThumb(entry) {
  if (typeof entry === 'string') return true;
  if (!isPhotoObject(entry)) return false;
  const hasThumb = typeof entry.thumb === 'string' && entry.thumb.length > 10;
  const hasFull = typeof entry.full === 'string' && entry.full.length > 10;
  const hasSrc = typeof entry.src === 'string' && entry.src.length > 10;
  return !hasThumb && (hasFull || hasSrc);
}

function enqueueLegacyThumbUpgrade(task) {
  legacyThumbUpgradeQueue = legacyThumbUpgradeQueue
    .then(() => task())
    .catch((err) => console.error('Legacy thumb auto-upgrade failed', err));
  return legacyThumbUpgradeQueue;
}

function scheduleLegacyPhotoThumbUpgrade(pIdx, aIdx) {
  const upgradeKey = `${pIdx}_${aIdx}`;
  if (activeLegacyThumbUpgrades.has(upgradeKey)) return;

  const project = projectsState[pIdx];
  const attempt = project && Array.isArray(project.attempts) ? project.attempts[aIdx] : null;
  const photos = attempt && Array.isArray(attempt.photos) ? attempt.photos : null;
  if (!photos || !photos.some(shouldUpgradeLegacyThumb)) return;

  activeLegacyThumbUpgrades.add(upgradeKey);

  enqueueLegacyThumbUpgrade(async () => {
    let hasChanges = false;
    try {
      const currentProject = projectsState[pIdx];
      const currentAttempt = currentProject && Array.isArray(currentProject.attempts) ? currentProject.attempts[aIdx] : null;
      if (!currentAttempt || !Array.isArray(currentAttempt.photos)) return;

      for (let idx = 0; idx < currentAttempt.photos.length; idx++) {
        const entry = currentAttempt.photos[idx];
        if (!shouldUpgradeLegacyThumb(entry)) continue;

        const fullSrc = getPhotoFullSrc(entry);
        if (!fullSrc) continue;

        const upgradedEntry = await createPhotoEntryFromFullDataUrl(fullSrc);
        if (!upgradedEntry || !upgradedEntry.full) continue;

        currentAttempt.photos[idx] = upgradedEntry;
        hasChanges = true;
        await new Promise((resolve) => setTimeout(resolve, LEGACY_THUMB_UPGRADE_YIELD_MS));
      }

      if (hasChanges) {
        saveProjectsStateDebounced();
        scheduleSingleProjectDOMUpdate(pIdx);
      }
    } finally {
      activeLegacyThumbUpgrades.delete(upgradeKey);
    }
  });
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
          const fullSrc = compressed && compressed.length > 100 ? compressed : dataUrl;
          createPhotoEntryFromFullDataUrl(fullSrc).then(resolve).catch(() => resolve({ full: fullSrc, thumb: fullSrc }));
        } catch (err) {
          createPhotoEntryFromFullDataUrl(dataUrl).then(resolve).catch(() => resolve({ full: dataUrl, thumb: dataUrl }));
        }
      };
      img.onerror = () => createPhotoEntryFromFullDataUrl(dataUrl).then(resolve).catch(() => resolve({ full: dataUrl, thumb: dataUrl }));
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

  const uploadKey = `${pIdx}_${aIdx}`;
  if (activePhotoUploads.has(uploadKey)) {
    showToast('Загрузка уже выполняется...');
    return;
  }

  activePhotoUploads.add(uploadKey);

  setPhotoUploadProgress(pIdx, aIdx, 0, files.length, true);
  showToast('Обработка фото...');
  if (!projectsState[pIdx].attempts[aIdx].photos) {
    projectsState[pIdx].attempts[aIdx].photos = [];
  }

  let addedCount = 0;

  try {
    // Sequential processing is intentional: it limits memory spikes on mobile devices.
    for (let idx = 0; idx < files.length; idx += MAX_PARALLEL_IMAGE_PROCESSING) {
      const file = files[idx];
      const resultPhotoEntry = await compressImageFile(file);
      if (resultPhotoEntry && getPhotoFullSrc(resultPhotoEntry)) {
        projectsState[pIdx].attempts[aIdx].photos.push(resultPhotoEntry);
        addedCount++;
      }
      setPhotoUploadProgress(pIdx, aIdx, idx + 1, files.length, true);
    }

    if (inputElement) inputElement.value = '';
    if (addedCount > 0) {
      pushProjectTimelineEvent(projectsState[pIdx], `Добавлено фото: ${addedCount} шт. (попытка №${aIdx + 1}).`, 'photo');
      scheduleSingleProjectDOMUpdate(pIdx);
      saveProjectsState(true);
      showToast(`Добавлено фото: ${addedCount} шт.`);
    } else {
      showToast('Не удалось прочитать файл');
    }
  } finally {
    activePhotoUploads.delete(uploadKey);
    setPhotoUploadProgress(pIdx, aIdx, 0, files.length, false);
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
  ensureProjectEnhancements(proj);
  const projStatus = proj.status || 'active';
  const card = document.createElement('div');
  card.className = `project-folder-card status-${projStatus}`;
  card.id = `projectCard_${pIdx}`;

  let attemptsHtml = '';
  (proj.attempts || []).forEach((att, aIdx) => {
    ensureAttemptChecklist(att);
    const attStatus = att.status || 'work';
    const stBadgeClass = attStatus === 'approved' ? 'st-approved' : (attStatus === 'defect' ? 'st-defect' : 'st-work');

    const photos = att.photos || [];
    if (photos.length > 0) {
      scheduleLegacyPhotoThumbUpgrade(pIdx, aIdx);
    }
    const initialPhotosCount = Math.min(photos.length, PHOTO_PREVIEW_CHUNK);
    const photosHtml = photos.slice(0, initialPhotosCount).map((img, imgIdx) => `
      <div class="photo-thumb-wrapper">
        <img src="${getPhotoThumbSrc(img)}" class="photo-thumb" loading="lazy" decoding="async" alt="Фото попытки ${aIdx + 1}, миниатюра ${imgIdx + 1}" data-proj-action="open-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Нажмите для открытия и рисования">
        <button type="button" class="photo-delete-btn" data-proj-action="delete-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Удалить фото">✕</button>
      </div>
    `).join('');

    const hasMorePhotos = photos.length > initialPhotosCount;
    const morePhotosButtonHtml = hasMorePhotos
      ? `<button type="button" class="btn proj-btn proj-btn-small" data-proj-action="show-more-photos" data-pidx="${pIdx}" data-aidx="${aIdx}" data-next-offset="${initialPhotosCount}">Показать еще (${photos.length - initialPhotosCount})</button>`
      : '';

    const fileInputId = `fileInput_p${pIdx}_a${aIdx}`;
    const checklistProgress = getAttemptChecklistProgress(att);
    const checklistHtml = PRE_CUT_CHECK_ITEMS.map((item, checkIdx) => `
      <label class="checkbox-row project-check-row">
        <input type="checkbox" data-proj-check="precut" data-pidx="${pIdx}" data-aidx="${aIdx}" data-checkidx="${checkIdx}" ${att.preCutChecklist[checkIdx] ? 'checked' : ''}>
        <span class="checkbox-row-text">${escapeHtml(item)}</span>
      </label>
    `).join('');

    attemptsHtml += `
      <div class="attempt-card att-status-${attStatus}" id="attemptCard_${pIdx}_${aIdx}">
        <div class="attempt-head-row">
          <span class="attempt-title">Попытка №${aIdx + 1}</span>
          <div class="attempt-head-actions">
            <select class="status-select-badge ${stBadgeClass}" data-proj-change="att-status" data-pidx="${pIdx}" data-aidx="${aIdx}">
              <option value="work" ${attStatus === 'work' ? 'selected' : ''}>🟡 Макет / В работе</option>
              <option value="defect" ${attStatus === 'defect' ? 'selected' : ''}>🔴 Дефект посадки</option>
              <option value="approved" ${attStatus === 'approved' ? 'selected' : ''}>🟢 В раскрой (Удачно)</option>
            </select>
            <span class="attempt-delete-action" data-proj-action="delete-attempt" data-pidx="${pIdx}" data-aidx="${aIdx}" title="Удалить попытку">✕</span>
          </div>
        </div>
        <textarea class="modeling-textarea" placeholder="Описание моделирования, корректировки лекал, заметки..." data-proj-input="att-text" data-pidx="${pIdx}" data-aidx="${aIdx}">${escapeHtml(att.text || '')}</textarea>
        <div class="project-checklist-box">
          <div class="project-checklist-title">Перед раскроем: ${checklistProgress.done}/${checklistProgress.total}</div>
          <div class="project-checklist-list">${checklistHtml}</div>
        </div>
        <div class="photo-upload-container">
          <div class="photo-upload-head-row">
            <span class="photo-upload-label">📷 Фотографии (${(att.photos || []).length}):</span>
            <input type="file" id="${fileInputId}" class="is-hidden" accept="image/*" multiple data-proj-file="upload" data-pidx="${pIdx}" data-aidx="${aIdx}">
            <button type="button" class="btn proj-btn proj-btn-accent" data-proj-action="trigger-file" data-target="${fileInputId}">
              + Загрузить фото
            </button>
          </div>
          <div class="photo-upload-progress is-hidden" id="uploadProgress_${pIdx}_${aIdx}">
            <div class="photo-upload-progress-fill" id="uploadProgressFill_${pIdx}_${aIdx}"></div>
          </div>
          <div class="photo-upload-progress-text is-hidden" id="uploadProgressText_${pIdx}_${aIdx}">0%</div>
          <div class="photo-preview-grid">${photosHtml}</div>
          ${morePhotosButtonHtml}
        </div>
      </div>
    `;
  });

  const projBadgeClass = projStatus === 'done' ? 'st-approved' : (projStatus === 'fitting' ? 'st-work' : (projStatus === 'archive' ? 'st-archive' : 'st-active'));
  const timelineHtml = (proj.timeline || []).slice(0, 6).map((entry) => `
    <div class="project-timeline-item">${escapeHtml(formatTimelineTs(entry.at))} • ${escapeHtml(entry.text)}</div>
  `).join('');

  const solutionsHtml = (proj.solutions || []).slice(0, 6).map((item, idx) => `
    <div class="project-solution-item">
      <div class="project-solution-defect"><strong>Дефект:</strong> ${escapeHtml(item.defect || '—')}</div>
      <div class="project-solution-correction"><strong>Корректировка:</strong> ${escapeHtml(item.correction || '—')}</div>
      <div class="project-solution-result"><strong>Результат:</strong> ${escapeHtml(item.result || '—')}</div>
      <div class="project-solution-foot">
        <span class="project-solution-date">${escapeHtml(formatTimelineTs(item.at))}</span>
        <button type="button" class="btn proj-btn proj-btn-delete" data-proj-action="delete-solution" data-pidx="${pIdx}" data-sidx="${idx}">Удалить</button>
      </div>
    </div>
  `).join('');

  card.innerHTML = `
    <div class="project-head-row">
      <div class="project-head-main">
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
      <div class="project-head-actions">
        <select class="status-select-badge ${projBadgeClass}" data-proj-change="proj-status" data-pidx="${pIdx}" title="Статус проекта">
          <option value="active" ${projStatus === 'active' ? 'selected' : ''}>🔵 В работе</option>
          <option value="fitting" ${projStatus === 'fitting' ? 'selected' : ''}>🟡 Примерка</option>
          <option value="done" ${projStatus === 'done' ? 'selected' : ''}>🟢 Готово</option>
          <option value="archive" ${projStatus === 'archive' ? 'selected' : ''}>⚪ Архив</option>
        </select>
        <button type="button" class="btn proj-btn proj-btn-icon" data-proj-action="print-proj" data-pidx="${pIdx}" title="Экспорт проекта в PDF / Печать">🖨</button>
        <button type="button" class="btn proj-btn proj-btn-icon" data-proj-action="compare-attempts" data-pidx="${pIdx}" title="Сравнить попытки">🆚</button>
        <button type="button" class="btn proj-btn proj-btn-icon" data-proj-action="move-up" data-pidx="${pIdx}" title="Переместить выше">▲</button>
        <button type="button" class="btn proj-btn proj-btn-icon" data-proj-action="move-down" data-pidx="${pIdx}" title="Переместить ниже">▼</button>
        <button type="button" class="btn proj-btn proj-btn-icon proj-btn-delete" data-proj-action="delete-proj" data-pidx="${pIdx}" title="Удалить папку">🗑</button>
      </div>
    </div>
    <div class="project-meta-row">
      <span class="project-attempt-count">Попыток: ${(proj.attempts || []).length}</span>
      <button type="button" class="btn proj-btn proj-btn-small" data-proj-action="toggle-body" data-pidx="${pIdx}" id="toggleBtn_${pIdx}">
        ${proj.isOpen ? '▲ Свернуть' : '▼ Развернуть'}
      </button>
    </div>
    <div class="project-attempts-box ${proj.isOpen ? 'is-open' : 'is-closed'}" id="projBody_${pIdx}" data-open="${proj.isOpen ? '1' : '0'}">
      ${attemptsHtml}
      <div class="project-subcard">
        <div class="project-subcard-title">🕒 Таймлайн проекта</div>
        <div class="project-timeline-list">${timelineHtml || '<div class="project-timeline-item">Пока нет записей.</div>'}</div>
      </div>
      <div class="project-subcard">
        <div class="project-subcard-title">📓 Справочник решений (дефект → корректировка → результат)</div>
        <div class="project-solution-grid">
          <input type="text" id="solutionDefect_${pIdx}" class="modal-text-input" placeholder="Дефект/проблема">
          <input type="text" id="solutionCorrection_${pIdx}" class="modal-text-input" placeholder="Какая корректировка">
          <input type="text" id="solutionResult_${pIdx}" class="modal-text-input" placeholder="Какой результат">
        </div>
        <div class="project-solution-action-row">
          <button type="button" class="btn proj-btn proj-btn-small" data-proj-action="add-solution" data-pidx="${pIdx}">+ Добавить запись</button>
        </div>
        <div class="project-solution-list">${solutionsHtml || '<div class="project-timeline-item">Пока нет записей.</div>'}</div>
      </div>
      <button type="button" class="btn btn-primary proj-add-attempt-btn" data-proj-action="add-attempt" data-pidx="${pIdx}">+ Добавить попытку моделирования</button>
    </div>
  `;
  return card;
}

function setPhotoUploadProgress(pIdx, aIdx, doneCount, totalCount, isVisible) {
  const barEl = document.getElementById(`uploadProgress_${pIdx}_${aIdx}`);
  const fillEl = document.getElementById(`uploadProgressFill_${pIdx}_${aIdx}`);
  const textEl = document.getElementById(`uploadProgressText_${pIdx}_${aIdx}`);
  if (!barEl || !fillEl || !textEl) return;

  const safeTotal = Math.max(1, totalCount || 1);
  const safeDone = Math.max(0, Math.min(doneCount || 0, safeTotal));
  const percent = Math.round((safeDone / safeTotal) * 100);

  barEl.style.display = isVisible ? 'block' : 'none';
  textEl.style.display = isVisible ? 'block' : 'none';
  fillEl.style.width = `${percent}%`;
  textEl.textContent = `Обработка фото: ${safeDone}/${safeTotal} (${percent}%)`;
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

let pendingProjectsRenderRaf = 0;
let pendingProjectCardRaf = 0;
const pendingProjectCardUpdates = new Set();

function scheduleProjectsRender() {
  if (pendingProjectsRenderRaf) return;
  pendingProjectsRenderRaf = requestAnimationFrame(() => {
    pendingProjectsRenderRaf = 0;
    pendingProjectCardUpdates.clear();
    renderProjects();
  });
}

function scheduleSingleProjectDOMUpdate(pIdx) {
  if (!Number.isInteger(pIdx) || pIdx < 0) {
    scheduleProjectsRender();
    return;
  }
  if (pendingProjectsRenderRaf) return;
  pendingProjectCardUpdates.add(pIdx);
  if (pendingProjectCardRaf) return;
  pendingProjectCardRaf = requestAnimationFrame(() => {
    pendingProjectCardRaf = 0;
    const indexes = Array.from(pendingProjectCardUpdates);
    pendingProjectCardUpdates.clear();
    indexes.forEach((idx) => updateSingleProjectDOM(idx));
  });
}

function renderDeletedProjectBar() {
  if (!deletedProjectBar || !deletedProjectLabel) return;
  if (!lastSoftDeletedProject || !lastSoftDeletedProject.project) {
    deletedProjectBar.style.display = 'none';
    return;
  }
  const projectName = (lastSoftDeletedProject.project.name || 'Без названия').trim();
  deletedProjectLabel.textContent = `Удален проект: ${projectName}`;
  deletedProjectBar.style.display = 'flex';
}

function softDeleteProjectByIndex(pIdx) {
  const project = projectsState[pIdx];
  if (!project) return;

  lastSoftDeletedProject = {
    project: JSON.parse(JSON.stringify(project)),
    index: pIdx,
    deletedAt: Date.now()
  };

  projectsState.splice(pIdx, 1);
  saveProjectsState(true);
  renderProjects();
  renderDeletedProjectBar();
  showToast('Проект удален. Можно восстановить.');
}

function restoreSoftDeletedProject() {
  if (!lastSoftDeletedProject || !lastSoftDeletedProject.project) return;
  const targetIndex = Math.max(0, Math.min(lastSoftDeletedProject.index, projectsState.length));
  projectsState.splice(targetIndex, 0, lastSoftDeletedProject.project);
  ensureProjectEnhancements(projectsState[targetIndex]);
  pushProjectTimelineEvent(projectsState[targetIndex], 'Проект восстановлен после удаления.', 'restore');
  lastSoftDeletedProject = null;
  saveProjectsState(true);
  renderProjects();
  renderDeletedProjectBar();
  showToast('Проект восстановлен');
}

function renderProjects() {
  projectsListContainer.innerHTML = '';
  renderDeletedProjectBar();
  const activeFilter = projectsStatusFilter ? projectsStatusFilter.value : 'all';

  if (projectsState.length === 0) {
    projectsListContainer.innerHTML = `
      <div class="projects-empty-state">
        У вас пока нет папок проектов. Нажмите «+ Новый проект», чтобы создать папку и вести попытки моделирования.
      </div>
    `;
    return;
  }

  let visibleCount = 0;

  projectsState.forEach((proj, pIdx) => {
    const projStatus = proj && proj.status ? proj.status : 'active';
    if (activeFilter !== 'all' && projStatus !== activeFilter) return;
    projectsListContainer.appendChild(buildProjectCardElement(proj, pIdx));
    visibleCount++;
  });

  if (visibleCount === 0) {
    projectsListContainer.innerHTML = `
      <div class="projects-empty-state">
        Нет проектов со статусом выбранного фильтра.
      </div>
    `;
  }
}

const ProjectsModule = {
  loadState: loadProjectsState,
  saveState: saveProjectsState,
  saveStateDebounced: saveProjectsStateDebounced,
  render: renderProjects,
  renderBatched: scheduleProjectsRender,
  updateSingleDOM: updateSingleProjectDOM,
  updateSingleDOMBatched: scheduleSingleProjectDOMUpdate,
  handlePhotoUpload: handlePhotoFilesUpload,
  softDeleteByIndex: softDeleteProjectByIndex,
  restoreLastDeleted: restoreSoftDeletedProject
};

function buildPhotoThumbHtml(img, pIdx, aIdx, imgIdx) {
  return `
    <div class="photo-thumb-wrapper">
      <img src="${getPhotoThumbSrc(img)}" class="photo-thumb" loading="lazy" decoding="async" alt="Фото попытки ${aIdx + 1}, миниатюра ${imgIdx + 1}" data-proj-action="open-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Нажмите для открытия и рисования">
      <button type="button" class="photo-delete-btn" data-proj-action="delete-photo" data-pidx="${pIdx}" data-aidx="${aIdx}" data-imgidx="${imgIdx}" title="Удалить фото">✕</button>
    </div>
  `;
}

// Projects runtime event bindings are extracted to projects.runtime.js.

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
const undoCanvasBtn = document.getElementById('undoCanvasBtn');
const clearCanvasBtn = document.getElementById('clearCanvasBtn');
const discardCanvasBtn = document.getElementById('discardCanvasBtn');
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
let drawHistoryStack = [];
let hasUnsavedDrawChanges = false;

const MAX_DRAW_HISTORY = 40;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

function getPanBounds() {
  if (!photoModalViewport || !modalImage || !modalImage.clientWidth || !modalImage.clientHeight || currentZoom <= 1) {
    return { maxX: 0, maxY: 0 };
  }

  const viewportW = photoModalViewport.clientWidth || 0;
  const viewportH = photoModalViewport.clientHeight || 0;
  const scaledW = modalImage.clientWidth * currentZoom;
  const scaledH = modalImage.clientHeight * currentZoom;

  return {
    maxX: Math.max(0, (scaledW - viewportW) / 2),
    maxY: Math.max(0, (scaledH - viewportH) / 2)
  };
}

function clampPanValue(value, maxOffset) {
  if (maxOffset <= 0) return 0;
  return Math.max(-maxOffset, Math.min(maxOffset, value));
}

function softClampPanValue(value, maxOffset) {
  if (maxOffset <= 0) return 0;
  if (value > maxOffset) return maxOffset + (value - maxOffset) * 0.35;
  if (value < -maxOffset) return -maxOffset + (value + maxOffset) * 0.35;
  return value;
}

function applySoftPanClamp() {
  const bounds = getPanBounds();
  panX = softClampPanValue(panX, bounds.maxX);
  panY = softClampPanValue(panY, bounds.maxY);
}

function normalizePanToBounds() {
  const bounds = getPanBounds();
  panX = clampPanValue(panX, bounds.maxX);
  panY = clampPanValue(panY, bounds.maxY);
}

function setZoom(nextZoom) {
  currentZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
  if (currentZoom <= 1) {
    panX = 0;
    panY = 0;
    return;
  }
  normalizePanToBounds();
}

function updateDrawUndoButtonState() {
  if (!undoCanvasBtn) return;
  const canUndo = drawHistoryStack.length > 0;
  undoCanvasBtn.disabled = !canUndo;
  undoCanvasBtn.style.opacity = canUndo ? '1' : '0.45';
  undoCanvasBtn.style.cursor = canUndo ? 'pointer' : 'not-allowed';
}

function pushDrawSnapshot() {
  if (!drawCtx || !drawCanvas.width || !drawCanvas.height) return;
  try {
    drawHistoryStack.push(drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
    if (drawHistoryStack.length > MAX_DRAW_HISTORY) drawHistoryStack.shift();
    updateDrawUndoButtonState();
  } catch (e) {
    // Ignore snapshot errors on low-memory devices.
  }
}

function clearDrawHistory() {
  drawHistoryStack = [];
  updateDrawUndoButtonState();
}

function undoLastDrawAction() {
  if (!drawCtx || drawHistoryStack.length === 0) return;
  const prevImage = drawHistoryStack.pop();
  drawCtx.putImageData(prevImage, 0, 0);
  hasUnsavedDrawChanges = drawHistoryStack.length > 0;
  updateDrawUndoButtonState();
}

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
  clearDrawHistory();
  hasUnsavedDrawChanges = false;
}

function updateGalleryView() {
  const photos = (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx].photos) || [];
  if (!photos.length) return;
  const total = photos.length;
  activePhotoMeta.imgIdx = (activePhotoMeta.imgIdx + total) % total;

  if (isDrawingMode) toggleDrawingMode(false);

  setZoom(1);
  panX = 0;
  panY = 0;
  updatePhotoTransform();

  modalImage.onload = () => {
    requestAnimationFrame(() => {
      resizeCanvasToImage();
      updatePhotoTransform();
    });
  };
  modalImage.src = getPhotoFullSrc(photos[activePhotoMeta.imgIdx]);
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
  if (isDrawingMode && hasUnsavedDrawChanges) {
    if (!confirm('Есть несохраненные пометки. Закрыть без сохранения?')) return;
  }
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
    updateDrawUndoButtonState();
  } else {
    drawCanvas.classList.remove('active-drawing');
    drawToolbar.style.display = 'none';
    toggleDrawBtn.style.background = 'var(--input-bg)';
    toggleDrawBtn.style.color = '#fff';
    if (drawCtx) drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    clearDrawHistory();
    hasUnsavedDrawChanges = false;
  }
}

const PhotoModule = {
  open: openPhotoModal,
  close: closePhotoViewer,
  toggleDrawing: toggleDrawingMode,
  prev() {
    activePhotoMeta.imgIdx--;
    updateGalleryView();
  },
  next() {
    activePhotoMeta.imgIdx++;
    updateGalleryView();
  }
};

// Photo runtime event bindings are extracted to photo.runtime.js.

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

// Photo runtime event bindings are extracted to photo.runtime.js.

function getTouchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

// Photo runtime event bindings are extracted to photo.runtime.js.

// ==========================================
// 4. ДНЕВНИК КУРСА
// ==========================================
const courseBlocksContainer = document.getElementById('courseBlocksContainer');
const searchDiaryInput = document.getElementById('searchDiaryInput');
const overallProgressBar = document.getElementById('overallProgressBar');
const overallPercentText = document.getElementById('overallPercentText');
const overallCountText = document.getElementById('overallCountText');
const currentBlockProgressText = document.getElementById('currentBlockProgressText');
const navProgressBadge = document.getElementById('navProgressBadge');
const diaryFilterAllBtn = document.getElementById('diaryFilterAllBtn');
const diaryFilterPendingBtn = document.getElementById('diaryFilterPendingBtn');
const diaryFilterSoonBtn = document.getElementById('diaryFilterSoonBtn');
const diaryFilterDoneBtn = document.getElementById('diaryFilterDoneBtn');

const LESSONS_STORAGE_KEY = STORAGE_KEYS.lessons;
const COLLAPSED_STORAGE_KEY = STORAGE_KEYS.collapsed;
let lessonsState = {};
let collapsedState = {};
let diaryQuickFilterMode = 'all';

const DiaryModule = {
  setQuickFilter(mode) {
    diaryQuickFilterMode = mode;
    [
      [diaryFilterAllBtn, 'all'],
      [diaryFilterPendingBtn, 'pending'],
      [diaryFilterSoonBtn, 'soon'],
      [diaryFilterDoneBtn, 'done']
    ].forEach(([btn, value]) => {
      if (!btn) return;
      btn.classList.toggle('is-active', mode === value);
    });
    DiaryModule.render();
  },

  blockMatchesQuickFilter(mode, isBlockCompleted, deadlineStr) {
    if (mode === 'all') return true;
    if (mode === 'pending') return !isBlockCompleted;
    if (mode === 'done') return isBlockCompleted;
    if (mode === 'soon') {
      if (isBlockCompleted || !deadlineStr) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const targetDate = new Date(deadlineStr);
      targetDate.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays <= 3;
    }
    return true;
  },

  calculateDeadlineBadge(deadlineStr, isBlockDone) {
    if (isBlockDone) return { text: '✔ Завершен', class: 'done' };
    if (!deadlineStr) return { text: 'В процессе', class: 'normal' };
    const today = new Date(); today.setHours(0,0,0,0);
    const targetDate = new Date(deadlineStr); targetDate.setHours(0,0,0,0);
    const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) return { text: `⚠️ Просрочен (${Math.abs(diffDays)} дн.)`, class: 'urgent' };
    if (diffDays === 0) return { text: '🔥 Дедлайн сегодня!', class: 'urgent' };
    if (diffDays <= 3) return { text: `⏳ Осталось ${diffDays} дн.!`, class: 'warning' };
    return { text: `⏳ ${diffDays} дн. до дедлайна`, class: 'normal' };
  },

  render() {
    const filter = searchDiaryInput.value.toLowerCase().trim();
    courseBlocksContainer.innerHTML = '';
    let totalCount = 0, completedCount = 0;
    let currentBlockInfo = null;
    let lastSeenBlockInfo = null;

    window.courseBlocksData.forEach(block => {
      const totalInBlock = block.lessons.length;
      let doneInBlock = 0;
      block.lessons.forEach((_, idx) => { if (lessonsState[`b${block.id}_l${idx}`]) doneInBlock++; });

      totalCount += totalInBlock;
      completedCount += doneInBlock;

      const isBlockCompleted = (doneInBlock === totalInBlock && totalInBlock > 0);
      lastSeenBlockInfo = { id: block.id, title: block.title, doneInBlock, totalInBlock, isBlockCompleted };
      if (!isBlockCompleted && !currentBlockInfo) {
        currentBlockInfo = { id: block.id, title: block.title, doneInBlock, totalInBlock };
      }

      const blockMatchesSearch = !filter || block.title.toLowerCase().includes(filter) || (block.note && block.note.toLowerCase().includes(filter)) || block.lessons.some(l => l.toLowerCase().includes(filter));
      if (!blockMatchesSearch) return;

      const blockMatchesPreset = DiaryModule.blockMatchesQuickFilter(diaryQuickFilterMode, isBlockCompleted, block.deadline);
      if (!blockMatchesPreset) return;

      const isCollapsed = collapsedState[block.id] !== undefined ? collapsedState[block.id] : isBlockCompleted;
      const blockCard = document.createElement('div');
      blockCard.className = `block-card ${isBlockCompleted ? 'completed' : ''} ${isCollapsed ? 'collapsed' : ''}`;
      const badgeInfo = DiaryModule.calculateDeadlineBadge(block.deadline, isBlockCompleted);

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

    if (currentBlockProgressText) {
      if (currentBlockInfo) {
        currentBlockProgressText.textContent = `Текущий блок ${currentBlockInfo.id}: ${currentBlockInfo.doneInBlock}/${currentBlockInfo.totalInBlock}`;
        currentBlockProgressText.style.color = '#cbd5e1';
      } else if (lastSeenBlockInfo && totalCount > 0) {
        currentBlockProgressText.textContent = `Курс завершен • блоков: ${window.courseBlocksData.length}`;
        currentBlockProgressText.style.color = '#6ee7b7';
      } else {
        currentBlockProgressText.textContent = 'Текущий блок: —';
        currentBlockProgressText.style.color = '#cbd5e1';
      }
    }

  }
};

function setDiaryQuickFilter(mode) {
  DiaryModule.setQuickFilter(mode);
}

function loadDiaryState() {
  const savedLessons = StateAdapter.loadJSON(LESSONS_STORAGE_KEY, null);
  if (savedLessons && typeof savedLessons === 'object') lessonsState = savedLessons;
  const savedCollapsed = StateAdapter.loadJSON(COLLAPSED_STORAGE_KEY, null);
  if (savedCollapsed && typeof savedCollapsed === 'object') collapsedState = savedCollapsed;
}

function saveDiaryState() {
  lastLocalWriteTime = Date.now();
  StateAdapter.saveJSON(LESSONS_STORAGE_KEY, lessonsState);
  StateAdapter.saveJSON(COLLAPSED_STORAGE_KEY, collapsedState);
  markDirtyAndPush('lessonsState', false);
  markDirtyAndPush('collapsedState', false);
}

function renderDiary() {
  DiaryModule.render();
}

// Diary runtime event bindings are extracted to diary.runtime.js.

// ==========================================
// 4.1 КАЛЬКУЛЯТОР БК БРЮК (Л. В. КОЧЕСОВА)
// ==========================================
const PANTS_STORAGE_KEY = STORAGE_KEYS.pants;
const pantsSmartHints = document.getElementById('pantsSmartHints');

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

function collectPantsSmartHints(calc) {
  const hints = [];
  const m = pantsState.m;
  const a = pantsState.a;
  const isOutsideRange = (typeof PantsUtils.isOutsideRange === 'function')
    ? PantsUtils.isOutsideRange
    : ((value, min, max) => Number(value) < min || Number(value) > max);

  if (m.ob <= m.ot) {
    hints.push({ severity: 'danger', text: 'ОБ меньше или равен ОТ. Проверьте снятие мерок талии и бедер.' });
  }
  if (isOutsideRange(m.di, 80, 130)) {
    hints.push({ severity: 'warn', text: `Ди=${m.di.toFixed(1)} см выходит за типичный диапазон 80-130 см.` });
  }
  if (isOutsideRange(a.pb, 0, 6)) {
    hints.push({ severity: 'warn', text: `Пб=${a.pb.toFixed(2)} см выглядит нетипично. Рекомендуется 0-6 см.` });
  }
  if (isOutsideRange(a.pok, 0, 16) || isOutsideRange(a.posh, 0, 20)) {
    hints.push({ severity: 'warn', text: 'Пок/Пощ выходят за мягкий диапазон. Сверьте прибавки с тканью и фасоном.' });
  }
  if (calc.sumV < 0) {
    hints.push({ severity: 'danger', text: 'Суммарный раствор вытачек отрицательный. Проверьте Ст/Сб/прибавки.' });
  }

  const k1Abs = Math.abs(calc.k1Diff);
  if (k1Abs > 0.8) {
    hints.push({ severity: 'danger', text: `Контроль К1=${calc.k1Diff.toFixed(2)}. Есть риск заметной невязки баланса.` });
  } else if (k1Abs > 0.2) {
    hints.push({ severity: 'warn', text: `Контроль К1=${calc.k1Diff.toFixed(2)}. Рекомендуется перепроверить ввод и распределение.` });
  }

  return hints;
}

function renderPantsSmartHints(calc) {
  if (!pantsSmartHints) return;
  const hints = collectPantsSmartHints(calc);
  if (hints.length === 0) {
    pantsSmartHints.innerHTML = '<div class="pants-hint-row">Проверки в норме: критичных отклонений не обнаружено.</div>';
    return;
  }
  pantsSmartHints.innerHTML = hints
    .map((hint) => `<div class="pants-hint-row ${hint.severity}">⚠ ${escapeHtml(hint.text)}</div>`)
    .join('');
}

function renderPantsCalculator() {
  const calc = computePantsModel();
  renderPantsSmartHints(calc);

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
  StateAdapter.saveVersionedState(PANTS_STORAGE_KEY, pantsState, APP_STATE_VERSION);
  markDirtyAndPush('pantsState', false);
}

function loadPantsState() {
  const parsed = StateAdapter.loadVersionedState(PANTS_STORAGE_KEY, null, APP_STATE_VERSION, (data, sourceVersion, targetVersion) => (
    StateAdapter.migrateState(data, sourceVersion, targetVersion, (safeData) => safeData)
  ));
  if (parsed) mergePantsStatePatch(parsed);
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
      ].map(([c, n, v]) => `<tr><td><strong>${c}</strong></td><td>${n}</td><td class="print-cell-right print-cell-strong">${v}</td></tr>`).join('');

      triggerNativePrint(`
        <div class="print-top-bar">
          <div>
            <h1>👖 БК брюк — ${escapeHtml(pantsState.figureType)}</h1>
            <div class="print-sub">Расчёт по методике Л. В. Кочесовой • ALËNA GRASS</div>
          </div>
          <div class="print-date-label">Дата: ${dateStr}</div>
        </div>
        <table class="print-table">
          <thead><tr><th>Обозн.</th><th>Параметр / Участок</th><th class="print-col-result">Величина</th></tr></thead>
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
const APP_STATE_VERSION = 1;

const syncBadge = document.getElementById('syncBadge');
const syncDot = document.getElementById('syncDot');
const syncStatusLabel = document.getElementById('syncStatusLabel');
const localDirtyFlag = document.getElementById('localDirtyFlag');
const syncSettingsModal = document.getElementById('syncSettingsModal');
const closeSyncSettingsBtn = document.getElementById('closeSyncSettingsBtn');
const modalSyncStatus = document.getElementById('modalSyncStatus');
const modalLastSyncTime = document.getElementById('modalLastSyncTime');
const modalLocalDirtyLabel = document.getElementById('modalLocalDirtyLabel');
const modalStateVersionLabel = document.getElementById('modalStateVersionLabel');
const syncConflictBox = document.getElementById('syncConflictBox');
const syncConflictText = document.getElementById('syncConflictText');
const modalConflictUseCloudBtn = document.getElementById('modalConflictUseCloudBtn');
const modalConflictKeepLocalBtn = document.getElementById('modalConflictKeepLocalBtn');
const modalForcePullBtn = document.getElementById('modalForcePullBtn');
const modalForcePushBtn = document.getElementById('modalForcePushBtn');
const exportBackupFileBtn = document.getElementById('exportBackupFileBtn');
const exportZipBtn = document.getElementById('exportZipBtn');
const importBackupFileBtn = document.getElementById('importBackupFileBtn');
const modalBackupFileInput = document.getElementById('modalBackupFileInput');
const importScopeCalc = document.getElementById('importScopeCalc');
const importScopeProjects = document.getElementById('importScopeProjects');
const importScopePants = document.getElementById('importScopePants');
const importScopeDiary = document.getElementById('importScopeDiary');
const importScopeSavedCalcs = document.getElementById('importScopeSavedCalcs');
const importScopeSelectAllBtn = document.getElementById('importScopeSelectAllBtn');
const importScopeClearAllBtn = document.getElementById('importScopeClearAllBtn');

const pwaBanner = document.getElementById('pwaBanner');
const installBtn = document.getElementById('installBtn');
const dismissInstallBtn = document.getElementById('dismissInstallBtn');
const swUpdateBanner = document.getElementById('swUpdateBanner');
const updateNowBtn = document.getElementById('updateNowBtn');
const laterUpdateBtn = document.getElementById('laterUpdateBtn');
let deferredInstallPrompt = null;
let pendingSWRegistration = null;
let didReloadAfterSwUpdate = false;

const PWA_BANNER_DISMISSED_UNTIL_KEY = STORAGE_KEYS.pwaBannerDismissedUntil;
const PWA_INSTALL_EVENTS_KEY = STORAGE_KEYS.pwaInstallEvents;
const BACKUP_META_KEY = STORAGE_KEYS.backupMeta;
const BACKUP_REMINDER_SILENT_UNTIL_KEY = STORAGE_KEYS.backupReminderSilentUntil;

let isSyncInProgress = false;
let pushDebounceTimer = null;
const dirtyBranches = new Set();
let lastBackupReminderShownAt = 0;
let pendingConflictRemoteTs = 0;
let lastKnownCloudStateVersion = null;

const SYNC_RETRY_ATTEMPTS = 3;
const SYNC_RETRY_BASE_MS = 450;
const SYNC_RETRY_MAX_MS = 2200;

function setVisualStatus(state, timeText) {
  const nowTime = timeText || new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (state === 'synced') {
    syncDot.style.background = '#10b981';
    syncDot.style.boxShadow = '0 0 8px #10b981';
    syncStatusLabel.textContent = nowTime;
    syncStatusLabel.style.color = '#10b981';
    if (modalSyncStatus) { modalSyncStatus.textContent = '🟢 Синхронизировано'; modalSyncStatus.style.color = '#10b981'; }
    setConflictUI(false);
  } else if (state === 'syncing') {
    syncDot.style.background = '#f59e0b';
    syncDot.style.boxShadow = '0 0 8px #f59e0b';
    syncStatusLabel.textContent = '...';
    syncStatusLabel.style.color = '#f59e0b';
  } else if (state === 'conflict') {
    syncDot.style.background = '#f59e0b';
    syncDot.style.boxShadow = '0 0 8px #f59e0b';
    syncStatusLabel.textContent = 'Конфликт';
    syncStatusLabel.style.color = '#f59e0b';
    if (modalSyncStatus) { modalSyncStatus.textContent = '🟠 Конфликт версии'; modalSyncStatus.style.color = '#f59e0b'; }
    setConflictUI(true);
  } else if (state === 'error') {
    syncDot.style.background = '#f87171';
    syncDot.style.boxShadow = '0 0 6px #f87171';
    syncStatusLabel.textContent = 'Офлайн';
    syncStatusLabel.style.color = '#f87171';
  }
  if (modalLastSyncTime) modalLastSyncTime.textContent = 'Время: ' + new Date().toLocaleTimeString('ru-RU');
}

function setConflictUI(isVisible) {
  if (!syncConflictBox) return;
  syncConflictBox.style.display = isVisible ? 'block' : 'none';
}

function setConflictState(remoteTs) {
  pendingConflictRemoteTs = Number(remoteTs) || Date.now();
  if (syncConflictText) {
    const timeLabel = new Date(pendingConflictRemoteTs).toLocaleString('ru-RU');
    syncConflictText.textContent = `Обнаружен конфликт версии: облачные данные новее (${timeLabel}). Выберите действие ниже.`;
  }
}

function clearConflictState() {
  pendingConflictRemoteTs = 0;
  setConflictUI(false);
}

function migrateStatePayload(sourcePayload, warnings = []) {
  const source = isPlainObject(sourcePayload) ? sourcePayload : {};
  const rawVersion = source.stateVersion;
  let stateVersion = 0;

  if (rawVersion !== undefined) {
    if (Number.isFinite(Number(rawVersion))) {
      stateVersion = Math.max(0, Math.floor(Number(rawVersion)));
    } else {
      warnings.push('stateVersion');
    }
  }

  if (stateVersion > APP_STATE_VERSION) {
    warnings.push(`stateVersion>${APP_STATE_VERSION}`);
  }

  const migrated = {
    ...source,
    stateVersion: APP_STATE_VERSION
  };

  return {
    payload: migrated,
    sourceVersion: stateVersion,
    targetVersion: APP_STATE_VERSION
  };
}

function updateDirtyStateUI() {
  const hasDirty = dirtyBranches.size > 0;

  if (localDirtyFlag) {
    localDirtyFlag.style.display = hasDirty ? 'inline-block' : 'none';
  }

  if (modalLocalDirtyLabel) {
    modalLocalDirtyLabel.textContent = hasDirty
      ? `Локальные изменения: есть (${dirtyBranches.size})`
      : 'Локальные изменения: нет';
    modalLocalDirtyLabel.style.color = hasDirty ? '#f59e0b' : '#64748b';
  }

  if (syncBadge) {
    syncBadge.title = hasDirty
      ? 'Есть несинхронизированные локальные изменения'
      : 'Настройки синхронизации';
  }
}

function updateStateVersionUI() {
  if (!modalStateVersionLabel) return;
  const cloudLabel = lastKnownCloudStateVersion === null ? '—' : `v${lastKnownCloudStateVersion}`;
  modalStateVersionLabel.textContent = `Версия данных: локально v${APP_STATE_VERSION} • облако ${cloudLabel}`;
}

const SyncUtils = {
  delayMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },

  shouldRetryByStatus(statusCode) {
    return statusCode === 429 || statusCode >= 500;
  },

  async fetchWithRetry(url, options = {}, retryOptions = {}) {
    const attempts = Math.max(1, retryOptions.attempts || SYNC_RETRY_ATTEMPTS);
    const baseDelay = Math.max(100, retryOptions.baseDelayMs || SYNC_RETRY_BASE_MS);
    const maxDelay = Math.max(baseDelay, retryOptions.maxDelayMs || SYNC_RETRY_MAX_MS);

    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const response = await fetch(url, options);
        if (response.ok) return response;

        lastError = new Error(`HTTP ${response.status}`);
        if (!SyncUtils.shouldRetryByStatus(response.status) || attempt === attempts) {
          break;
        }
      } catch (error) {
        lastError = error;
        if (attempt === attempts) break;
      }

      const jitterMs = Math.floor(Math.random() * 120);
      const backoffMs = Math.min(maxDelay, baseDelay * (2 ** (attempt - 1))) + jitterMs;
      await SyncUtils.delayMs(backoffMs);
    }

    throw lastError || new Error('Network request failed');
  }
};

function setPwaBannerVisible(isVisible) {
  if (!pwaBanner) return;
  pwaBanner.classList.toggle('show', !!isVisible);
  pwaBanner.setAttribute('aria-hidden', isVisible ? 'false' : 'true');
}

function setSwUpdateBannerVisible(isVisible) {
  if (!swUpdateBanner) return;
  swUpdateBanner.classList.toggle('show', !!isVisible);
  swUpdateBanner.setAttribute('aria-hidden', isVisible ? 'false' : 'true');
}

function promptSwUpdate(registration) {
  if (!registration || !registration.waiting) return;
  pendingSWRegistration = registration;
  setSwUpdateBannerVisible(true);
}

function bindServiceWorkerUpdateFlow(registration) {
  if (!registration) return;

  if (registration.waiting) {
    promptSwUpdate(registration);
  }

  registration.addEventListener('updatefound', () => {
    const newWorker = registration.installing;
    if (!newWorker) return;

    newWorker.addEventListener('statechange', () => {
      if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
        promptSwUpdate(registration);
      }
    });
  });
}

function isStandaloneMode() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isPwaBannerDismissed() {
  const untilTs = Number(localStorage.getItem(PWA_BANNER_DISMISSED_UNTIL_KEY) || 0);
  return Number.isFinite(untilTs) && untilTs > Date.now();
}

function dismissPwaBannerFor(days) {
  const daysMs = Math.max(1, Number(days) || 1) * 24 * 60 * 60 * 1000;
  safeSetLocalStorage(PWA_BANNER_DISMISSED_UNTIL_KEY, String(Date.now() + daysMs));
  setPwaBannerVisible(false);
}

function logPwaInstallEvent(type, extra = {}) {
  try {
    const raw = localStorage.getItem(PWA_INSTALL_EVENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? list : [];
    next.push({ type, at: new Date().toISOString(), ...extra });
    safeSetLocalStorage(PWA_INSTALL_EVENTS_KEY, JSON.stringify(next.slice(-30)));
  } catch (e) {
    console.warn('PWA install event log failed', e);
  }
}

function getBackupMeta() {
  const parsed = StateAdapter.loadJSON(BACKUP_META_KEY, null);
  return parsed && typeof parsed === 'object' ? parsed : { lastBackupAt: 0, type: '' };
}

function markBackupCreated(type) {
  StateAdapter.saveJSON(BACKUP_META_KEY, { lastBackupAt: Date.now(), type: type || 'unknown' });
  safeSetLocalStorage(BACKUP_REMINDER_SILENT_UNTIL_KEY, String(Date.now() + 2 * 24 * 60 * 60 * 1000));
}

function maybeRemindBackup() {
  const now = Date.now();
  const silentUntil = Number(localStorage.getItem(BACKUP_REMINDER_SILENT_UNTIL_KEY) || 0);
  if (Number.isFinite(silentUntil) && silentUntil > now) return;
  if (dirtyBranches.size < 3) return;
  if (now - lastBackupReminderShownAt < 30 * 60 * 1000) return;

  const meta = getBackupMeta();
  const lastBackupAt = Number(meta.lastBackupAt) || 0;
  const backupIsFresh = (typeof SyncUtilsExternal.isBackupFresh === 'function')
    ? SyncUtilsExternal.isBackupFresh(lastBackupAt, 7 * 24 * 60 * 60 * 1000)
    : (lastBackupAt > 0 && (now - lastBackupAt) < 7 * 24 * 60 * 60 * 1000);
  if (backupIsFresh) return;

  lastBackupReminderShownAt = now;
  safeSetLocalStorage(BACKUP_REMINDER_SILENT_UNTIL_KEY, String(now + 12 * 60 * 60 * 1000));
  showToast('Есть много изменений — рекомендуется сделать backup (JSON/ZIP).');
}

function initPwaInstallFlow() {
  setPwaBannerVisible(false);

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) {
        showToast('Установка недоступна на этом устройстве');
        return;
      }

      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      logPwaInstallEvent('install_prompt_result', { outcome: choice && choice.outcome ? choice.outcome : 'unknown' });
      if (choice && choice.outcome === 'accepted') {
        showToast('Установка запущена');
      }
      deferredInstallPrompt = null;
      setPwaBannerVisible(false);
    });
  }

  if (dismissInstallBtn) {
    dismissInstallBtn.addEventListener('click', () => {
      dismissPwaBannerFor(7);
      logPwaInstallEvent('banner_dismissed');
    });
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    logPwaInstallEvent('beforeinstallprompt');

    if (!isStandaloneMode() && !isPwaBannerDismissed()) {
      setPwaBannerVisible(true);
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    setPwaBannerVisible(false);
    safeSetLocalStorage(PWA_BANNER_DISMISSED_UNTIL_KEY, '0');
    logPwaInstallEvent('appinstalled');
    showToast('Приложение установлено');
  });
}

function markDirtyAndPush(branch, isImmediate = false) {
  dirtyBranches.add(branch);
  updateDirtyStateUI();
  maybeRemindBackup();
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
      const payload = { app: 'ALENA_GRASS', updatedAt: nowTs, stateVersion: APP_STATE_VERSION };
      const pendingBranches = forceFull || dirtyBranches.size === 0 ? null : new Set(dirtyBranches);

      if (forceFull || !pendingBranches) {
        payload.calc = { h: heightInput.value, og: bustInput.value, ob: hipsInput.value };
        payload.lessonsState = lessonsState;
        payload.collapsedState = collapsedState;
        payload.savedCalcsState = savedCalcsState;
        payload.projectsState = projectsState;
        payload.pantsState = pantsState;
      } else {
        if (pendingBranches.has('calc')) payload.calc = { h: heightInput.value, og: bustInput.value, ob: hipsInput.value };
        if (pendingBranches.has('lessonsState')) payload.lessonsState = lessonsState;
        if (pendingBranches.has('collapsedState')) payload.collapsedState = collapsedState;
        if (pendingBranches.has('savedCalcsState')) payload.savedCalcsState = savedCalcsState;
        if (pendingBranches.has('projectsState')) payload.projectsState = projectsState;
        if (pendingBranches.has('pantsState')) payload.pantsState = pantsState;
      }

      await SyncUtils.fetchWithRetry(FIREBASE_SYNC_ENDPOINT, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      lastKnownCloudTimestamp = nowTs;
      safeSetLocalStorage(STORAGE_KEYS.lastCloudTs, String(nowTs));
      lastKnownCloudStateVersion = APP_STATE_VERSION;

      if (forceFull || !pendingBranches) {
        dirtyBranches.clear();
      } else {
        pendingBranches.forEach((branch) => dirtyBranches.delete(branch));
      }
      updateDirtyStateUI();

      clearConflictState();
      updateStateVersionUI();

      const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      setVisualStatus('synced', timeStr);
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
      try {
        const tsRes = await SyncUtils.fetchWithRetry(`${FIREBASE_TS_ENDPOINT}?t=${Date.now()}`, { cache: 'no-store' }, { attempts: 2, baseDelayMs: 300, maxDelayMs: 900 });
        const remoteTs = await tsRes.json();
        if (remoteTs && Number(remoteTs) > lastKnownCloudTimestamp && dirtyBranches.size > 0) {
          setConflictState(remoteTs);
          setVisualStatus('conflict');
          isSyncInProgress = false;
          return;
        }
        if (remoteTs && Number(remoteTs) <= lastKnownCloudTimestamp) {
          const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
          setVisualStatus('synced', timeStr);
          isSyncInProgress = false;
          return;
        }
      } catch (tsError) {
        // If timestamp check fails, continue with full pull attempt.
      }
    }

    setVisualStatus('syncing');
    const res = await SyncUtils.fetchWithRetry(`${FIREBASE_SYNC_ENDPOINT}?t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
    const data = await res.json();
    if (data && typeof data === 'object') {
      const migration = migrateStatePayload(data);
      const safeData = migration.payload;
      if (!forceFullPull && (Date.now() - lastLocalWriteTime < 6000)) {
        isSyncInProgress = false;
        return;
      }
      if (safeData.updatedAt) {
        lastKnownCloudTimestamp = Number(safeData.updatedAt);
        safeSetLocalStorage(STORAGE_KEYS.lastCloudTs, String(lastKnownCloudTimestamp));
      }
      lastKnownCloudStateVersion = safeData.stateVersion || APP_STATE_VERSION;
      clearConflictState();
      if (forceFullPull && dirtyBranches.size > 0) {
        dirtyBranches.clear();
      }
      updateDirtyStateUI();
      updateStateVersionUI();
      if (safeData.lessonsState) { lessonsState = safeData.lessonsState; safeSetLocalStorage(LESSONS_STORAGE_KEY, JSON.stringify(lessonsState)); }
      if (safeData.collapsedState) { collapsedState = safeData.collapsedState; safeSetLocalStorage(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsedState)); }
      renderDiary();
      if (safeData.savedCalcsState) { savedCalcsState = safeData.savedCalcsState; safeSetLocalStorage(SAVED_CALCS_STORAGE_KEY, JSON.stringify(savedCalcsState)); renderSavedCalcs(); }
      if (safeData.projectsState || safeData.projects) {
        projectsState = safeData.projectsState || safeData.projects;
        if (Array.isArray(projectsState)) projectsState.forEach(ensureProjectEnhancements);
        idbSet(PROJECTS_STORAGE_KEY, projectsState);
        safeSetLocalStorage(PROJECTS_STORAGE_KEY, JSON.stringify(projectsState));
        renderProjects();
      }
      if (safeData.pantsState) {
        mergePantsStatePatch(safeData.pantsState);
        safeSetLocalStorage(PANTS_STORAGE_KEY, JSON.stringify(pantsState));
        syncPantsControlsFromState();
        renderPantsCalculator();
      }
      if (safeData.calc) {
        if (safeData.calc.h) heightInput.value = safeData.calc.h;
        if (safeData.calc.og) bustInput.value = safeData.calc.og;
        if (safeData.calc.ob) hipsInput.value = safeData.calc.ob;
        calculate(true);
      }
      const timeStr = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      setVisualStatus('synced', timeStr);
      if (forceFullPull) showToast('Данные успешно загружены!');
    }
  } catch (e) { setVisualStatus('error'); } finally { isSyncInProgress = false; }
}

function openSyncSettingsModal() {
  syncSettingsModal.style.display = 'flex';
  updateStateVersionUI();
}

const SyncModule = {
  openSettingsModal: openSyncSettingsModal,
  push: pushToCloud,
  pull: pullFromCloud,
  applyImported: applyImportedData
};
// Sync runtime event bindings are extracted to sync.runtime.js.

function isPlainObject(val) {
  return !!val && typeof val === 'object' && !Array.isArray(val);
}

function isFiniteLikeNumber(val) {
  const parsed = Number.parseFloat(String(val ?? '').replace(',', '.'));
  return Number.isFinite(parsed);
}

const ImportUtils = {
  isPlainObject,
  isFiniteLikeNumber,
  hasValue: dataCalcCheck
};

function validateImportedPayload(imported) {
  if (!ImportUtils.isPlainObject(imported)) {
    return { ok: false, error: 'Некорректный backup: ожидается JSON-объект.' };
  }

  const payload = {};
  const warnings = [];

  if (imported.updatedAt !== undefined) {
    if (ImportUtils.isFiniteLikeNumber(imported.updatedAt)) payload.updatedAt = Number(imported.updatedAt);
    else warnings.push('updatedAt');
  }

  if (imported.stateVersion !== undefined) {
    if (ImportUtils.isFiniteLikeNumber(imported.stateVersion)) payload.stateVersion = Math.max(0, Math.floor(Number(imported.stateVersion)));
    else warnings.push('stateVersion');
  }

  if (imported.calc !== undefined) {
    if (ImportUtils.isPlainObject(imported.calc)) {
      const calc = {};
      if (ImportUtils.hasValue(imported.calc.h) && ImportUtils.isFiniteLikeNumber(imported.calc.h)) calc.h = imported.calc.h;
      else if (ImportUtils.hasValue(imported.calc.h)) warnings.push('calc.h');
      if (ImportUtils.hasValue(imported.calc.og) && ImportUtils.isFiniteLikeNumber(imported.calc.og)) calc.og = imported.calc.og;
      else if (ImportUtils.hasValue(imported.calc.og)) warnings.push('calc.og');
      if (ImportUtils.hasValue(imported.calc.ob) && ImportUtils.isFiniteLikeNumber(imported.calc.ob)) calc.ob = imported.calc.ob;
      else if (ImportUtils.hasValue(imported.calc.ob)) warnings.push('calc.ob');
      if (Object.keys(calc).length > 0) payload.calc = calc;
      else warnings.push('calc');
    } else {
      warnings.push('calc');
    }
  }

  if (imported.lessonsState !== undefined) {
    if (ImportUtils.isPlainObject(imported.lessonsState)) payload.lessonsState = imported.lessonsState;
    else warnings.push('lessonsState');
  }

  if (imported.collapsedState !== undefined) {
    if (ImportUtils.isPlainObject(imported.collapsedState)) payload.collapsedState = imported.collapsedState;
    else warnings.push('collapsedState');
  }

  if (imported.savedCalcsState !== undefined) {
    if (Array.isArray(imported.savedCalcsState)) payload.savedCalcsState = imported.savedCalcsState;
    else warnings.push('savedCalcsState');
  }

  const projectsCandidate = imported.projectsState !== undefined ? imported.projectsState : imported.projects;
  if (projectsCandidate !== undefined) {
    if (Array.isArray(projectsCandidate)) payload.projectsState = projectsCandidate;
    else warnings.push('projectsState/projects');
  }

  if (imported.pantsState !== undefined) {
    if (ImportUtils.isPlainObject(imported.pantsState)) payload.pantsState = imported.pantsState;
    else warnings.push('pantsState');
  }

  const branchKeys = ['calc', 'projectsState', 'pantsState', 'lessonsState', 'collapsedState', 'savedCalcsState'];
  const hasAtLeastOneBranch = branchKeys.some((key) => Object.prototype.hasOwnProperty.call(payload, key));
  if (!hasAtLeastOneBranch) {
    return { ok: false, error: 'В backup не найдено валидных веток состояния для импорта.' };
  }

  return { ok: true, payload, warnings };
}

function getSelectedImportBranches() {
  const selected = new Set();
  if (importScopeCalc && importScopeCalc.checked) selected.add('calc');
  if (importScopeProjects && importScopeProjects.checked) selected.add('projectsState');
  if (importScopePants && importScopePants.checked) selected.add('pantsState');
  if (importScopeDiary && importScopeDiary.checked) {
    selected.add('lessonsState');
    selected.add('collapsedState');
  }
  if (importScopeSavedCalcs && importScopeSavedCalcs.checked) selected.add('savedCalcsState');
  return selected;
}

function setAllImportScopes(checked) {
  [importScopeCalc, importScopeProjects, importScopePants, importScopeDiary, importScopeSavedCalcs].forEach((el) => {
    if (el) el.checked = checked;
  });
}

function buildImportPreview(validation, migration, selectedBranches) {
  const payload = migration.payload || {};
  const branchLabels = {
    calc: 'Калькулятор',
    projectsState: 'Проекты моделирования',
    pantsState: 'Блок брюк',
    lessonsState: 'Дневник уроков',
    collapsedState: 'Свернутые блоки дневника',
    savedCalcsState: 'Сохраненные расчеты'
  };

  const availableBranches = Object.keys(branchLabels).filter((key) => Object.prototype.hasOwnProperty.call(payload, key));
  const plannedBranches = availableBranches.filter((key) => !selectedBranches || selectedBranches.has(key));
  const skippedByScope = availableBranches.filter((key) => selectedBranches && !selectedBranches.has(key));

  const branchText = plannedBranches.length > 0
    ? plannedBranches.map((key) => `- ${branchLabels[key]}`).join('\n')
    : '- Нет распознанных веток';

  const skippedText = skippedByScope.length > 0
    ? `\n\nПропущено по выбранному scope:\n${skippedByScope.map((key) => `- ${branchLabels[key]}`).join('\n')}`
    : '';

  const warningText = validation.warnings.length > 0
    ? `\n\nПредупреждения: ${validation.warnings.join(', ')}`
    : '';

  return [
    'Предпросмотр импорта backup:',
    `Источник версии: v${migration.sourceVersion}`,
    `Будет применена версия: v${migration.targetVersion}`,
    '',
    'Будут заменены ветки:',
    branchText,
    skippedText,
    warningText,
    '',
    'Продолжить импорт?'
  ].join('\n');
}

function confirmImportWithPreview(imported, selectedBranches) {
  const validation = validateImportedPayload(imported);
  if (!validation.ok) {
    return { ok: false, error: validation.error, cancelled: false };
  }

  const migration = migrateStatePayload(validation.payload, validation.warnings);
  const previewText = buildImportPreview(validation, migration, selectedBranches);
  const hasPlannedBranches = Object.keys(migration.payload || {}).some((key) => selectedBranches.has(key));
  if (!hasPlannedBranches) {
    return { ok: false, error: 'По выбранному scope нет веток для импорта в этом backup.', cancelled: false };
  }

  const approved = confirm(previewText);
  if (!approved) {
    return { ok: false, cancelled: true, error: 'Импорт отменен пользователем.' };
  }

  return { ok: true };
}

// Backup import file handler is extracted to sync.runtime.js.

function applyImportedData(imported, selectedBranches = null) {
  const validation = validateImportedPayload(imported);
  if (!validation.ok) return validation;

  const migration = migrateStatePayload(validation.payload, validation.warnings);
  const safePayload = migration.payload;

  const shouldApplyBranch = (key) => !selectedBranches || selectedBranches.has(key);
  const appliedBranches = [];

  if (safePayload.lessonsState && shouldApplyBranch('lessonsState')) { lessonsState = safePayload.lessonsState; appliedBranches.push('lessonsState'); }
  if (safePayload.collapsedState && shouldApplyBranch('collapsedState')) { collapsedState = safePayload.collapsedState; appliedBranches.push('collapsedState'); }
  if (safePayload.savedCalcsState && shouldApplyBranch('savedCalcsState')) { savedCalcsState = safePayload.savedCalcsState; appliedBranches.push('savedCalcsState'); }
  if (safePayload.projectsState && shouldApplyBranch('projectsState')) { projectsState = safePayload.projectsState; appliedBranches.push('projectsState'); }
  if (appliedBranches.includes('projectsState') && Array.isArray(projectsState)) {
    projectsState.forEach(ensureProjectEnhancements);
  }
  if (safePayload.pantsState && shouldApplyBranch('pantsState')) {
    mergePantsStatePatch(safePayload.pantsState);
    savePantsState();
    syncPantsControlsFromState();
    renderPantsCalculator();
    appliedBranches.push('pantsState');
  }
  if (safePayload.calc && shouldApplyBranch('calc')) {
    if (dataCalcCheck(safePayload.calc.h)) heightInput.value = safePayload.calc.h;
    if (dataCalcCheck(safePayload.calc.og)) bustInput.value = safePayload.calc.og;
    if (dataCalcCheck(safePayload.calc.ob)) hipsInput.value = safePayload.calc.ob;
    appliedBranches.push('calc');
  }

  if (appliedBranches.length === 0) {
    return { ok: false, error: 'В backup нет данных для выбранного scope импорта.', cancelled: false };
  }

  if (appliedBranches.includes('lessonsState') || appliedBranches.includes('collapsedState')) saveDiaryState();
  if (appliedBranches.includes('savedCalcsState')) saveSavedCalcsState();
  if (appliedBranches.includes('projectsState')) saveProjectsState(true);
  if (appliedBranches.includes('calc')) saveCalcState();
  renderDiary(); renderSavedCalcs(); renderProjects(); calculate(true);
  SyncModule.push(true, true);

  return {
    ok: true,
    warnings: validation.warnings,
    appliedBranches,
    stateVersion: safePayload.stateVersion
  };
}

// Import scope controls are extracted to sync.runtime.js.

function dataCalcCheck(val) {
  return val !== undefined && val !== null;
}

// Online sync handler is extracted to sync.runtime.js.

// ==========================================
// 6. ИНИЦИАЛИЗАЦИЯ
// ==========================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((registration) => {
        bindServiceWorkerUpdateFlow(registration);
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (didReloadAfterSwUpdate) return;
      didReloadAfterSwUpdate = true;
      window.location.reload();
    });
  });
}

if (updateNowBtn) {
  updateNowBtn.addEventListener('click', () => {
    if (pendingSWRegistration && pendingSWRegistration.waiting) {
      pendingSWRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      setSwUpdateBannerVisible(false);
      showToast('Обновляем приложение...');
    }
  });
}

if (laterUpdateBtn) {
  laterUpdateBtn.addEventListener('click', () => {
    setSwUpdateBannerVisible(false);
  });
}

(async function initApp() {
  initPwaInstallFlow();
  updateDirtyStateUI();
  updateStateVersionUI();
  loadCalcState();
  calculate(true);
  loadSavedCalcsState();
  renderSavedCalcs();
  await ProjectsModule.loadState();
  ProjectsModule.render();
  loadDiaryState();
  renderDiary();
  initPantsCalculator();
  setTimeout(() => SyncModule.pull(false), 250);
})();

setInterval(() => {
  if (document.visibilityState === 'visible' && !isSyncInProgress && !isFilePickerOpen) {
    SyncModule.pull(false);
  }
}, 25000);
