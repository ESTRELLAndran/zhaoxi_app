/* ==========================================================================
   朝夕 · 日程与打卡 — 成品版
   纯前端、无依赖、离线可用；数据保存在本机 IndexedDB（降级 localStorage）。
   不登录、不上传；系统提醒仅在页面打开期间生效。
   ========================================================================== */
(() => {
  'use strict';

  // ---------- 常量 ----------

  const MS_DAY = 86400000;
  const CURRENT_WEEK = 17;
  const TOTAL_WEEKS = 18;
  const MAX_PATCH_PER_MONTH = 3;
  const PATCH_WINDOW_DAYS = 7;
  const RING_R = 33;
  const RING_C = 2 * Math.PI * RING_R;
  const DATA_SCHEMA = 2;
  const DB_NAME = 'zhaoxi-db';
  const DB_VERSION = 1;
  const DB_STORE = 'kv';
  const STORAGE_KEY = 'zhaoxi-state';

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const WEEKDAYS_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const WEEKDAY_MON = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  const PERIODS = {
    1: ['08:00', '08:45'],
    2: ['08:50', '09:35'],
    3: ['10:00', '10:45'],
    4: ['10:50', '11:35'],
    5: ['14:00', '14:45'],
    6: ['14:50', '15:35'],
    7: ['16:00', '16:45'],
    8: ['16:50', '17:35'],
  };

  const TYPE_META = {
    exam: { short: '考试', label: '考试', detailTitle: '考试详情', deleteLabel: '考试' },
    deadline: { short: '截止', label: '截止', detailTitle: '截止详情', deleteLabel: '截止任务' },
    project: { short: '持续', label: '持续任务', detailTitle: '持续任务', deleteLabel: '持续任务' },
    course: { short: '课程', label: '课程', detailTitle: '课程详情', deleteLabel: '课程' },
    schedule: { short: '日程', label: '日程', detailTitle: '日程详情', deleteLabel: '日程' },
  };
  const TYPE_ORDER = ['exam', 'deadline', 'project', 'course', 'schedule'];
  const NEW_TYPE_ORDER = ['deadline', 'exam', 'project', 'schedule', 'course'];
  const PARITY_LABELS = { all: '每周', odd: '单周', even: '双周' };
  const MOODS = [
    { id: 'focus', label: '专注' },
    { id: 'calm', label: '平静' },
    { id: 'ok', label: '一般' },
    { id: 'tired', label: '疲惫' },
    { id: 'happy', label: '开心' },
  ];

  const HABIT_ICONS = [
    { id: 'book', label: '书本' },
    { id: 'repeat', label: '复习' },
    { id: 'book-open', label: '阅读' },
    { id: 'activity', label: '运动' },
    { id: 'pen', label: '写作' },
    { id: 'code', label: '编程' },
    { id: 'heart', label: '心愿' },
    { id: 'leaf', label: '自然' },
  ];

  // ---------- 日期 / 时间工具（用 UTC 日序号做日期运算，避免时区与夏令时问题） ----------

  function pad2(n) { return String(n).padStart(2, '0'); }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function dayNum(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / MS_DAY);
  }

  function isoFromDayNum(n) {
    const d = new Date(n * MS_DAY);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  function addDays(iso, n) { return isoFromDayNum(dayNum(iso) + n); }

  function dateFromISO(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function weekdayISO(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 周日 .. 6 周六
  }

  function weekdayMon(iso) { return ((weekdayISO(iso) + 6) % 7) + 1; } // 1 周一 .. 7 周日

  function mondayISO(iso) { return addDays(iso, -(weekdayMon(iso) - 1)); }

  function isoYear(iso) { return Number(iso.slice(0, 4)); }
  function isoMonth(iso) { return Number(iso.slice(5, 7)); }
  function isoDay(iso) { return Number(iso.slice(8, 10)); }
  function monthKeyOf(iso) { return iso.slice(0, 7); }

  function fmtMD(iso) { return `${isoMonth(iso)}月${isoDay(iso)}日`; }
  function fmtYMD(iso) { return `${isoYear(iso)}年${isoMonth(iso)}月${isoDay(iso)}日`; }

  function timeToMinutes(t) {
    if (typeof t !== 'string') return 0;
    const [h, m] = t.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }

  function dateTimeFrom(iso, time) {
    const [y, m, d] = iso.split('-').map(Number);
    const [hh, mm] = String(time || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, Number.isFinite(hh) ? hh : 0, Number.isFinite(mm) ? mm : 0, 0, 0);
  }

  function weekdayLabel(weekday) { return WEEKDAYS[weekday % 7]; }
  function weekdayShort(weekday) { return WEEKDAYS[weekday % 7].slice(1); }

  // ---------- 学期周次（演示：今天位于第 17 周；第 1 周周一 = 今天所在周周一 − 16 周） ----------

  const TODAY = todayISO();
  const TODAY_YEAR = isoYear(TODAY);
  const TODAY_MONTH = isoMonth(TODAY);
  const TODAY_DAY = isoDay(TODAY);
  const TODAY_WEEK_MONDAY = mondayISO(TODAY);
  const SEMESTER_WEEK1_MONDAY = addDays(TODAY_WEEK_MONDAY, -(CURRENT_WEEK - 1) * 7);

  function weekNumber(iso) {
    return Math.floor((dayNum(iso) - dayNum(SEMESTER_WEEK1_MONDAY)) / 7) + 1;
  }

  function weekStartISO(week) { return addDays(SEMESTER_WEEK1_MONDAY, (week - 1) * 7); }

  function courseAppliesInWeek(course, week) {
    if (week < 1 || week > TOTAL_WEEKS) return false;
    if (week < course.startWeek || week > course.endWeek) return false;
    if (course.parity === 'odd' && week % 2 === 0) return false;
    if (course.parity === 'even' && week % 2 === 1) return false;
    return true;
  }

  function courseOccursOn(course, iso) {
    if (weekdayMon(iso) !== course.weekday) return false;
    return courseAppliesInWeek(course, weekNumber(iso));
  }

  function periodRange(course) {
    const s = Math.min(8, Math.max(1, Number(course.startPeriod) || 1));
    const e = Math.min(8, Math.max(s, Number(course.endPeriod) || s));
    return [s, e];
  }

  function periodLabel(course) {
    const [s, e] = periodRange(course);
    return s === e ? `第 ${s} 节` : `第 ${s}–${e} 节`;
  }

  function courseTimes(course) {
    const [s, e] = periodRange(course);
    return [PERIODS[s][0], PERIODS[e][1]];
  }

  function courseWeekLabel(course) {
    const base = course.startWeek === course.endWeek ? `第 ${course.startWeek} 周` : `第 ${course.startWeek}–${course.endWeek} 周`;
    return course.parity === 'all' ? base : `${base} · ${PARITY_LABELS[course.parity]}`;
  }

  function nearestCourseWeek(course, preferred) {
    let target = Number.isFinite(preferred) ? preferred : CURRENT_WEEK;
    if (courseAppliesInWeek(course, target)) return target;
    let best = null;
    let bestDist = Infinity;
    for (let w = Math.max(1, course.startWeek); w <= Math.min(TOTAL_WEEKS, course.endWeek); w++) {
      if (!courseAppliesInWeek(course, w)) continue;
      const dist = Math.abs(w - target);
      if (dist < bestDist || (dist === bestDist && w > best)) { best = w; bestDist = dist; }
    }
    return best === null ? Math.min(TOTAL_WEEKS, Math.max(1, course.startWeek)) : best;
  }

  // ---------- 小工具 ----------

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function ic(name, cls = '') {
    return `<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
  }

  function cloneReminders(list) { return (list || []).map((r) => ({ ...r })); }

  function typeMeta(type) { return TYPE_META[type] || TYPE_META.schedule; }

  // ---------- 状态 ----------

  const state = {
    today: TODAY,
    tab: 'today',
    calendarMode: 'month',
    calMonth: { year: TODAY_YEAR, month: TODAY_MONTH - 1 },
    selectedDate: TODAY,
    timetableWeek: CURRENT_WEEK,
    subpage: null,
    sheet: null,
    eventDraft: null,
    habitDraft: null,
    sheetError: '',
    toast: null,
    theme: 'system',
    resolvedTheme: 'light',
    reminderInputs: {},
    focusAfter: null,
    justChecked: null,
    dayNote: '',
    dayNoteDate: TODAY,
    patchSelection: [],
    recordDraft: null,
    events: [],
    habits: [],
    settings: null,
    perfectDays: new Set(),
    patchBudget: {},
    reminderLog: {},
    installedAt: 0,
    onboarded: false,
    hydrated: false,
    storageMode: 'indexeddb',
  };

  let eventSeq = 0;
  let habitSeq = 0;
  let reminderSeq = 0;
  let toastSeq = 0;
  let toastTimer = null;
  let justTimer = null;
  let persistTimer = null;
  let lastMissedSignature = null;

  // ---------- 本机持久化（IndexedDB → localStorage → 内存） ----------

  const STORAGE_LABELS = {
    indexeddb: 'IndexedDB 本机存储',
    local: 'localStorage 本机存储',
    memory: '临时存储（未能写入本机）',
  };

  function storageLabel() { return STORAGE_LABELS[state.storageMode] || STORAGE_LABELS.memory; }

  function idbAvailable() {
    try { return typeof indexedDB !== 'undefined' && indexedDB !== null; } catch (e) { return false; }
  }

  function idbOpen() {
    return new Promise((resolve, reject) => {
      if (!idbAvailable()) { reject(new Error('IndexedDB unavailable')); return; }
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
        } catch (e) { /* 忽略升级错误 */ }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
  }

  function idbGet(key) {
    return idbOpen().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
      tx.oncomplete = () => { try { db.close(); } catch (e) { /* 忽略 */ } };
      tx.onerror = () => { try { db.close(); } catch (e) { /* 忽略 */ } };
    })).catch((err) => { throw err; });
  }

  function idbSet(key, value) {
    return idbOpen().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(value, key);
      tx.oncomplete = () => { try { db.close(); } catch (e) { /* 忽略 */ } resolve(); };
      tx.onerror = () => { try { db.close(); } catch (e) { /* 忽略 */ } reject(tx.error || new Error('IndexedDB write failed')); };
      tx.onabort = () => { try { db.close(); } catch (e) { /* 忽略 */ } reject(tx.error || new Error('IndexedDB write aborted')); };
    }));
  }

  function idbDelete(key) {
    return idbOpen().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(key);
      tx.oncomplete = () => { try { db.close(); } catch (e) { /* 忽略 */ } resolve(); };
      tx.onerror = () => { try { db.close(); } catch (e) { /* 忽略 */ } reject(tx.error || new Error('IndexedDB delete failed')); };
    }));
  }

  function localRead() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function localWrite(payload) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (e) { return false; }
  }

  function localDelete() {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 忽略 */ }
  }

  async function loadStoredState() {
    if (idbAvailable()) {
      try {
        const data = await idbGet('state');
        if (data) return { data, mode: 'indexeddb' };
      } catch (e) { /* 继续尝试 localStorage */ }
    }
    const local = localRead();
    if (local) return { data: local, mode: 'local' };
    return null;
  }

  function serializeState() {
    return {
      schema: DATA_SCHEMA,
      events: state.events,
      habits: state.habits.map((h) => ({
        ...h,
        checkins: [...h.checkins],
        records: { ...(h.records || {}) },
      })),
      settings: state.settings,
      perfectDays: [...state.perfectDays],
      patchBudget: { ...state.patchBudget },
      dayNote: state.dayNote,
      dayNoteDate: state.dayNoteDate,
      reminderLog: { ...state.reminderLog },
      installedAt: state.installedAt,
      theme: state.theme,
    };
  }

  function normalizeReminder(r) {
    if (!r || typeof r !== 'object') return null;
    const out = {
      id: String(r.id || `r-${Date.now()}-${Math.floor(Math.random() * 1000)}`),
      kind: String(r.kind || 'custom'),
      label: String(r.label || '提醒').slice(0, 40),
    };
    const n = Number(r.n);
    if (Number.isFinite(n) && n > 0 && ['min', 'hour', 'day'].includes(r.unit)) {
      out.n = n;
      out.unit = r.unit;
    } else if (out.kind === 'custom') {
      const m = out.label.match(/提前\s*(\d+)\s*(分钟|小时|天)/);
      if (m) {
        out.n = Number(m[1]);
        out.unit = m[2] === '分钟' ? 'min' : m[2] === '小时' ? 'hour' : 'day';
      }
    }
    return out;
  }

  function normalizeEvent(e) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !TYPE_META[e.type]) return null;
    const out = { ...e };
    out.title = String(e.title || '未命名安排').slice(0, 120);
    out.note = String(e.note || '');
    out.reminders = Array.isArray(e.reminders) ? e.reminders.map(normalizeReminder).filter(Boolean) : [];
    if (out.doneAt !== undefined && typeof out.doneAt !== 'string') delete out.doneAt;
    if (e.type === 'exam') {
      if (typeof out.date !== 'string' || !out.date) return null;
      out.startTime = typeof out.startTime === 'string' && out.startTime ? out.startTime : '09:00';
      out.location = String(out.location || '');
    } else if (e.type === 'deadline') {
      if (typeof out.date !== 'string' || !out.date) return null;
      out.time = typeof out.time === 'string' && out.time ? out.time : '23:59';
    } else if (e.type === 'project') {
      if (typeof out.start !== 'string' || typeof out.end !== 'string' || !out.start || !out.end) return null;
      if (out.doneAt && out.type !== 'project') delete out.doneAt;
    } else if (e.type === 'schedule') {
      if (typeof out.date !== 'string' || !out.date) return null;
      out.startTime = out.startTime || '09:00';
      out.endTime = out.endTime || '10:00';
      out.location = String(out.location || '');
    } else if (e.type === 'course') {
      const wd = Number(out.weekday), sp = Number(out.startPeriod), ep = Number(out.endPeriod);
      const sw = Number(out.startWeek), ew = Number(out.endWeek);
      if (!(wd >= 1 && wd <= 7 && sp >= 1 && ep <= 8 && sp <= ep && sw >= 1 && ew <= TOTAL_WEEKS && sw <= ew)) return null;
      out.weekday = wd; out.startPeriod = sp; out.endPeriod = ep; out.startWeek = sw; out.endWeek = ew;
      out.parity = ['all', 'odd', 'even'].includes(out.parity) ? out.parity : 'all';
      out.location = String(out.location || '');
    }
    return out;
  }

  function normalizeHabit(h) {
    if (!h || typeof h !== 'object' || typeof h.id !== 'string') return null;
    const frequency = h.frequency === 'weekly' ? 'weekly' : 'daily';
    const target = parseInt(h.weeklyTarget, 10);
    const rawCheckins = Array.isArray(h.checkins) ? h.checkins : (h.checkins instanceof Set ? [...h.checkins] : []);
    const records = {};
    if (h.records && typeof h.records === 'object') {
      for (const [iso, rec] of Object.entries(h.records)) {
        if (!rec || typeof rec !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
        records[iso] = {
          minutes: Number.isFinite(Number(rec.minutes)) && Number(rec.minutes) > 0 ? Number(rec.minutes) : null,
          mood: MOODS.some((m) => m.id === rec.mood) ? rec.mood : null,
          note: String(rec.note || '').slice(0, 60),
        };
      }
    }
    return {
      id: h.id,
      name: String(h.name || '未命名习惯').slice(0, 30),
      icon: HABIT_ICONS.some((i) => i.id === h.icon) ? h.icon : 'book',
      frequency,
      weeklyTarget: frequency === 'weekly' ? Math.min(7, Math.max(1, Number.isFinite(target) ? target : 3)) : null,
      createdAt: typeof h.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.createdAt) ? h.createdAt : TODAY,
      pausedRanges: Array.isArray(h.pausedRanges)
        ? h.pausedRanges.filter((r) => r && typeof r.start === 'string').map((r) => ({ start: r.start, end: r.end || null }))
        : [],
      checkins: new Set(rawCheckins.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))),
      records,
    };
  }

  function normalizeSettings(s) {
    const d = defaultSettings();
    if (!s || typeof s !== 'object') return d;
    return {
      examReminders: Array.isArray(s.examReminders) ? s.examReminders.map(normalizeReminder).filter(Boolean) : d.examReminders,
      deadlineReminders: Array.isArray(s.deadlineReminders) ? s.deadlineReminders.map(normalizeReminder).filter(Boolean) : d.deadlineReminders,
      dailyReminder: {
        enabled: !!(s.dailyReminder && s.dailyReminder.enabled),
        time: s.dailyReminder && /^\d{2}:\d{2}$/.test(s.dailyReminder.time || '') ? s.dailyReminder.time : d.dailyReminder.time,
      },
      quiet: {
        enabled: s.quiet ? !!s.quiet.enabled : d.quiet.enabled,
        start: s.quiet && /^\d{2}:\d{2}$/.test(s.quiet.start || '') ? s.quiet.start : d.quiet.start,
        end: s.quiet && /^\d{2}:\d{2}$/.test(s.quiet.end || '') ? s.quiet.end : d.quiet.end,
      },
    };
  }

  function normalizeData(raw) {
    const src = raw && raw.app === 'zhaoxi' ? raw.data : raw;
    if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('不是有效的朝夕备份');
    if (!Array.isArray(src.events) && !Array.isArray(src.habits)) throw new Error('不是有效的朝夕备份');
    if (src.schema !== undefined && Number(src.schema) > DATA_SCHEMA) throw new Error('备份来自更新版本');
    const events = (Array.isArray(src.events) ? src.events : []).map(normalizeEvent).filter(Boolean);
    const habits = (Array.isArray(src.habits) ? src.habits : []).map(normalizeHabit).filter(Boolean);
    const perfectDays = new Set((Array.isArray(src.perfectDays) ? src.perfectDays : []).filter((d) => typeof d === 'string'));
    const patchBudget = {};
    if (src.patchBudget && typeof src.patchBudget === 'object') {
      for (const [k, v] of Object.entries(src.patchBudget)) {
        if (/^\d{4}-\d{2}$/.test(k) && Number.isFinite(Number(v))) patchBudget[k] = Math.max(0, Math.min(MAX_PATCH_PER_MONTH, Number(v)));
      }
    }
    const reminderLog = {};
    if (src.reminderLog && typeof src.reminderLog === 'object') {
      for (const [k, v] of Object.entries(src.reminderLog)) {
        if (k && Number.isFinite(Number(v))) reminderLog[k] = Number(v);
      }
    }
    return {
      events,
      habits,
      settings: normalizeSettings(src.settings),
      perfectDays,
      patchBudget,
      dayNote: typeof src.dayNote === 'string' ? src.dayNote.slice(0, 80) : '',
      dayNoteDate: typeof src.dayNoteDate === 'string' ? src.dayNoteDate : TODAY,
      reminderLog,
      installedAt: Number.isFinite(Number(src.installedAt)) ? Number(src.installedAt) : 0,
      theme: ['system', 'light', 'dark'].includes(src.theme) ? src.theme : 'system',
      onboarded: true,
    };
  }

  function bumpSeqs() {
    let maxEv = 0;
    let maxHabit = 0;
    let maxRem = 0;
    const scanReminders = (list) => {
      for (const r of (list || [])) {
        const m = /^r-(\d+)$/.exec(r.id || '');
        if (m) maxRem = Math.max(maxRem, Number(m[1]));
      }
    };
    for (const ev of state.events) {
      const m = /^ev-(\d+)$/.exec(ev.id || '');
      if (m) maxEv = Math.max(maxEv, Number(m[1]));
      scanReminders(ev.reminders);
    }
    for (const h of state.habits) {
      const m = /^h-(\d+)$/.exec(h.id || '');
      if (m) maxHabit = Math.max(maxHabit, Number(m[1]));
    }
    scanReminders(state.settings && state.settings.examReminders);
    scanReminders(state.settings && state.settings.deadlineReminders);
    eventSeq = Math.max(eventSeq, maxEv);
    habitSeq = Math.max(habitSeq, maxHabit);
    reminderSeq = Math.max(reminderSeq, maxRem);
  }

  function applyLoadedData(data, opts = {}) {
    state.events = data.events;
    state.habits = data.habits;
    state.settings = data.settings;
    state.perfectDays = data.perfectDays;
    state.patchBudget = data.patchBudget;
    state.reminderLog = data.reminderLog;
    state.dayNoteDate = data.dayNoteDate;
    state.dayNote = data.dayNoteDate === TODAY ? data.dayNote : '';
    state.installedAt = opts.installedAt !== undefined ? opts.installedAt : (data.installedAt || Date.now());
    state.theme = data.theme;
    state.onboarded = data.onboarded !== false;
    state.patchSelection = [];
    state.recordDraft = null;
    state.subpage = null;
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.justChecked = null;
    state.toast = null;
    lastMissedSignature = null;
    notifiedReset();
    bumpSeqs();
    syncPerfectToday();
  }

  function notifiedReset() {
    // 仅用于清空“错过的提醒”基线；提醒记录保存在 state.reminderLog
    lastMissedSignature = null;
  }

  async function persistNow() {
    if (!state.hydrated || !state.onboarded) return;
    const payload = serializeState();
    if (state.storageMode !== 'local' && idbAvailable()) {
      try {
        await idbSet('state', payload);
        state.storageMode = 'indexeddb';
        return;
      } catch (e) {
        state.storageMode = 'local';
      }
    }
    if (state.storageMode === 'local') {
      if (localWrite(payload)) return;
    }
    state.storageMode = 'memory';
  }

  function schedulePersist() {
    if (!state.hydrated || !state.onboarded) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistNow();
    }, 180);
  }

  function flushPersist() {
    if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
    return persistNow();
  }

  async function clearStoredState() {
    try { await idbDelete('state'); } catch (e) { /* 忽略 */ }
    localDelete();
  }

  // 跨天后回到页面（切回前台/重新聚焦）时刷新，避免日期与今日打卡停留在昨天
  function ensureFreshDay() {
    if (!state.hydrated || !state.onboarded) return;
    if (todayISO() !== TODAY) {
      flushPersist();
      location.reload();
    }
  }

  // ---------- 默认提醒与设置 ----------

  function defaultExamReminders() {
    return [
      { id: 'exam-eve', kind: 'exam-eve', label: '前一天 20:00' },
      { id: 'exam-morning', kind: 'exam-morning', label: '当天 07:30' },
    ];
  }

  function defaultDeadlineReminders() {
    return [
      { id: 'dl-day', kind: 'deadline-day', label: '提前 1 天 20:00' },
      { id: 'dl-hour', kind: 'deadline-hour', label: '提前 1 小时' },
    ];
  }

  function defaultRemindersFor(type) {
    // 新建时继承“提醒设置”里的当前默认值；种子数据仍使用内置默认值
    if (type === 'exam') return state.settings && state.settings.examReminders ? cloneReminders(state.settings.examReminders) : defaultExamReminders();
    if (type === 'deadline') return state.settings && state.settings.deadlineReminders ? cloneReminders(state.settings.deadlineReminders) : defaultDeadlineReminders();
    return [];
  }

  function defaultSettings() {
    return {
      examReminders: defaultExamReminders(),
      deadlineReminders: defaultDeadlineReminders(),
      dailyReminder: { enabled: false, time: '21:00' },
      quiet: { enabled: true, start: '23:00', end: '07:00' },
    };
  }

  // ---------- 演示数据 ----------

  function seedEvents() {
    const examReminders = defaultExamReminders();
    const deadlineReminders = defaultDeadlineReminders();
    return [
      // 考试
      { id: 'exam-prob', type: 'exam', title: '概率论 期末考试', date: addDays(TODAY, 10), startTime: '09:00', location: '教二 105', note: '闭卷 · 可带计算器', reminders: cloneReminders(examReminders) },
      { id: 'exam-english', type: 'exam', title: '大学英语 期末考试', date: addDays(TODAY, 13), startTime: '14:00', location: '外语楼 305', note: '含听力 · 提前 20 分钟入场', reminders: cloneReminders(examReminders) },
      { id: 'exam-ds', type: 'exam', title: '数据结构 期末考试', date: addDays(TODAY, 16), startTime: '09:00', location: '教三 302', note: '闭卷 · 请携带学生证', reminders: cloneReminders(examReminders) },
      // 截止
      { id: 'dl-essay', type: 'deadline', title: '英语作文二稿', date: addDays(TODAY, 1), time: '18:00', note: '大学英语 · 不少于 300 词', reminders: cloneReminders(deadlineReminders) },
      { id: 'dl-report', type: 'deadline', title: '实验报告 3', date: addDays(TODAY, 4), time: '23:59', note: '数据结构 · 提交到课程平台', reminders: cloneReminders(deadlineReminders) },
      // 持续任务
      { id: 'proj-course', type: 'project', title: '课程设计：图书管理系统', start: addDays(TODAY, -2), end: addDays(TODAY, 5), note: '数据库课程设计 · 第三周检查' },
      // 普通日程
      { id: 'sch-discuss', type: 'schedule', title: '小组讨论：数据库课程设计', date: TODAY, startTime: '16:00', endTime: '17:00', location: '图书馆研讨室 3', note: '带上 ER 图草稿' },
      { id: 'sch-meeting', type: 'schedule', title: '社团例会', date: addDays(TODAY, 1), startTime: '19:00', endTime: '20:00', location: '学生活动中心 204', note: '' },
      // 课程（第 1–18 周；按起止周与单双周筛选）
      { id: 'c-gaoshu', type: 'course', title: '高等数学', weekday: 1, startPeriod: 1, endPeriod: 2, location: '教二 201', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-english-mon', type: 'course', title: '大学英语', weekday: 1, startPeriod: 7, endPeriod: 8, location: '外语楼 305', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-ds-tue', type: 'course', title: '数据结构', weekday: 2, startPeriod: 3, endPeriod: 4, location: '教三 302', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-pe', type: 'course', title: '体育', weekday: 2, startPeriod: 7, endPeriod: 8, location: '东操场', startWeek: 1, endWeek: 16, parity: 'all', note: '' },
      { id: 'c-prob-wed', type: 'course', title: '概率论', weekday: 3, startPeriod: 1, endPeriod: 2, location: '教二 105', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-lab-wed', type: 'course', title: '程序设计实验', weekday: 3, startPeriod: 5, endPeriod: 6, location: '实验楼 401', startWeek: 2, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-english-thu', type: 'course', title: '大学英语', weekday: 4, startPeriod: 3, endPeriod: 4, location: '外语楼 305', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-ds-thu', type: 'course', title: '数据结构', weekday: 4, startPeriod: 5, endPeriod: 6, location: '教三 302', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-prob-fri', type: 'course', title: '概率论', weekday: 5, startPeriod: 3, endPeriod: 4, location: '教二 105', startWeek: 1, endWeek: 18, parity: 'all', note: '' },
      { id: 'c-meeting-fri', type: 'course', title: '班会', weekday: 5, startPeriod: 7, endPeriod: 8, location: '教一 203', startWeek: 2, endWeek: 18, parity: 'even', note: '双周召开' },
    ];
  }

  function makeHabit(id, name, icon, frequency, createdAt, weeklyTarget) {
    return {
      id, name, icon, frequency, weeklyTarget: frequency === 'weekly' ? weeklyTarget : null,
      createdAt,
      pausedRanges: [],
      checkins: new Set(),
      records: {},
    };
  }

  function seedHabits() {
    const words = makeHabit('h-words', '背单词 30 分钟', 'book', 'daily', addDays(TODAY, -59), null);
    const review = makeHabit('h-review', '复习 1 小时', 'repeat', 'daily', addDays(TODAY, -59), null);
    const read = makeHabit('h-read', '阅读 20 页', 'book-open', 'daily', addDays(TODAY, -59), null);
    const run = makeHabit('h-run', '运动', 'activity', 'weekly', addDays(TODAY, -100), 3);

    // 背单词：今日已打；近 12 天连续（含今天）；昨天之前第 12 天断；再往前连续 22 天，之后约 80%
    for (let k = 0; k <= 11; k++) words.checkins.add(addDays(TODAY, -k));
    for (let k = 13; k <= 30; k++) words.checkins.add(addDays(TODAY, -k));
    for (let k = 31; k <= 59; k++) if (k % 5 !== 0) words.checkins.add(addDays(TODAY, -k));

    // 复习：今日未打；近 4 天连续（昨日往前）；最长 9 天；更早约 75%
    for (let k = 1; k <= 4; k++) review.checkins.add(addDays(TODAY, -k));
    for (let k = 6; k <= 14; k++) review.checkins.add(addDays(TODAY, -k));
    for (let k = 16; k <= 59; k++) if (k % 4 !== 0) review.checkins.add(addDays(TODAY, -k));

    // 阅读：今日未打；近 6 天连续；最长 11 天；更早约 80%
    for (let k = 1; k <= 6; k++) read.checkins.add(addDays(TODAY, -k));
    for (let k = 8; k <= 18; k++) read.checkins.add(addDays(TODAY, -k));
    for (let k = 20; k <= 59; k++) if (k % 5 !== 2) read.checkins.add(addDays(TODAY, -k));

    // 运动：每周 3 次；本周尚未打卡；近两周达标（连续 2 周）；最长 5 周（第 -8 到 -4 周）
    const addWeek = (offset, days) => {
      const mon = addDays(TODAY_WEEK_MONDAY, offset * 7);
      days.forEach((i) => run.checkins.add(addDays(mon, i)));
    };
    addWeek(-1, [0, 2, 5]);
    addWeek(-2, [0, 3, 6]);
    addWeek(-3, [0]);
    for (let w = -4; w >= -8; w--) addWeek(w, [0, 2, 5]);
    addWeek(-9, [0]);
    addWeek(-10, [0, 2, 5]);
    addWeek(-11, [0, 3]);
    addWeek(-12, [0]);

    // 打卡记录：用时（分钟）/ 心情 / 备注；仅作演示，日期均落在已打卡日
    words.records = {
      [TODAY]: { minutes: 25, mood: 'focus', note: '背完 60 个，错了 5 个' },
      [addDays(TODAY, -1)]: { minutes: 20, mood: 'calm', note: '复习前一天的 20 个' },
      [addDays(TODAY, -2)]: { minutes: 30, mood: 'focus', note: '第一次一次背完 60 个' },
      [addDays(TODAY, -4)]: { minutes: 18, mood: 'tired', note: '只来得及背 40 个' },
    };
    review.records = {
      [addDays(TODAY, -1)]: { minutes: 50, mood: 'calm', note: '整理了两章错题' },
      [addDays(TODAY, -2)]: { minutes: 45, mood: 'focus', note: '做完一套练习' },
      [addDays(TODAY, -4)]: { minutes: 40, mood: 'tired', note: '有点走神，下次换个地方' },
    };
    read.records = {
      [addDays(TODAY, -1)]: { minutes: 35, mood: 'calm', note: '读完一章，做了摘录' },
      [addDays(TODAY, -3)]: { minutes: 30, mood: 'focus', note: '在图书馆读完 20 页' },
      [addDays(TODAY, -6)]: { minutes: 25, mood: 'tired', note: '睡前翻了 20 页' },
    };
    run.records = {
      [addDays(TODAY_WEEK_MONDAY, -7)]: { minutes: 40, mood: 'happy', note: '操场 5 圈，出了一身汗' },
      [addDays(TODAY_WEEK_MONDAY, -5)]: { minutes: 35, mood: 'calm', note: '慢跑 3 公里' },
      [addDays(TODAY_WEEK_MONDAY, -11)]: { minutes: 45, mood: 'happy', note: '打了会儿球' },
    };

    return [words, review, read, run];
  }

  function findEvent(id) { return state.events.find((e) => e.id === id) || null; }
  function findHabit(id) { return state.habits.find((h) => h.id === id) || null; }
  function currentHabit() { return state.subpage && state.subpage.type === 'habit' ? findHabit(state.subpage.id) : null; }

  // ---------- 打卡 / 连续 / 月度 ----------

  function isPausedOn(habit, iso) {
    return (habit.pausedRanges || []).some((r) => r.start <= iso && (r.end == null || iso <= r.end));
  }

  function currentDailyStreak(habit) {
    let d = TODAY;
    let streak = 0;
    let guard = 0;
    while (d >= habit.createdAt && guard++ < 4000) {
      if (isPausedOn(habit, d)) { d = addDays(d, -1); continue; }
      const done = habit.checkins.has(d);
      if (d === TODAY) {
        if (done) streak += 1;
        d = addDays(d, -1);
        continue;
      }
      if (done) streak += 1;
      else break;
      d = addDays(d, -1);
    }
    return streak;
  }

  function longestDailyStreak(habit) {
    let best = 0;
    let cur = 0;
    let d = habit.createdAt;
    let guard = 0;
    while (d <= TODAY && guard++ < 4000) {
      if (isPausedOn(habit, d)) { d = addDays(d, 1); continue; }
      if (habit.checkins.has(d)) {
        cur += 1;
        if (cur > best) best = cur;
      } else {
        cur = 0;
      }
      d = addDays(d, 1);
    }
    return best;
  }

  // 每周习惯：按自然周（周一–周日）；某周内有任意暂停日 → 该周不要求、不增加、不打断连续周
  function weeklyWeekInfo(habit, week) {
    const mon = weekStartISO(week);
    let done = 0;
    let hasActive = false;
    let protectedWeek = false;
    for (let i = 0; i < 7; i++) {
      const iso = addDays(mon, i);
      const active = iso >= habit.createdAt;
      if (active) {
        hasActive = true;
        if (isPausedOn(habit, iso)) protectedWeek = true;
        if (habit.checkins.has(iso)) done += 1;
      }
    }
    const target = habit.weeklyTarget || 3;
    return { done, target, hasActive, protected: protectedWeek, achieved: hasActive && !protectedWeek && done >= target };
  }

  function currentWeeklyStreak(habit) {
    let streak = 0;
    let w = CURRENT_WEEK;
    while (w >= 1) {
      const info = weeklyWeekInfo(habit, w);
      if (!info.hasActive || info.protected) { w -= 1; continue; }
      if (w === CURRENT_WEEK) {
        if (info.achieved) streak += 1;
      } else if (info.achieved) {
        streak += 1;
      } else {
        break;
      }
      w -= 1;
    }
    return streak;
  }

  function longestWeeklyStreak(habit) {
    let best = 0;
    let cur = 0;
    for (let w = 1; w <= CURRENT_WEEK; w++) {
      const info = weeklyWeekInfo(habit, w);
      if (!info.hasActive || info.protected) continue;
      if (info.achieved) {
        cur += 1;
        if (cur > best) best = cur;
      } else if (w !== CURRENT_WEEK) {
        cur = 0;
      }
    }
    return best;
  }

  // 每日习惯某月（截至今天 / 或整月）的完成情况
  function dailyMonthInfo(habit, year, month) {
    const monthStart = `${year}-${pad2(month)}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const monthEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`;
    const start = habit.createdAt > monthStart ? habit.createdAt : monthStart;
    const isCurrentMonth = `${year}-${pad2(month)}` === monthKeyOf(TODAY);
    const end = isCurrentMonth ? TODAY : monthEnd;
    if (start > end) return { done: 0, required: 0, rate: null };
    let done = 0;
    let required = 0;
    for (let d = dayNum(start); d <= dayNum(end); d++) {
      const iso = isoFromDayNum(d);
      if (isPausedOn(habit, iso)) continue;
      required += 1;
      if (habit.checkins.has(iso)) done += 1;
    }
    return { done, required, rate: required ? Math.round((done / required) * 100) : null };
  }

  function monthlyRate(habit) {
    if (habit.frequency === 'weekly') return null;
    return dailyMonthInfo(habit, TODAY_YEAR, TODAY_MONTH).rate;
  }

  function overallMonthRate() {
    let done = 0;
    let required = 0;
    for (const h of state.habits) {
      if (h.frequency !== 'daily') continue;
      const info = dailyMonthInfo(h, TODAY_YEAR, TODAY_MONTH);
      done += info.done;
      required += info.required;
    }
    return required ? Math.round((done / required) * 100) : null;
  }

  function hasPerfectMonth() {
    const dailies = state.habits.filter((h) => h.frequency === 'daily');
    if (!dailies.length) return false;
    const earliest = dailies.reduce((min, h) => (h.createdAt < min ? h.createdAt : min), TODAY);
    let y = isoYear(earliest) === TODAY_YEAR ? TODAY_YEAR : isoYear(earliest);
    let m = isoMonth(earliest);
    // 从最早的创建月逐月遍历到本月
    if (isoYear(earliest) !== TODAY_YEAR) {
      y = isoYear(earliest);
      m = isoMonth(earliest);
      let guard = 0;
      // 跨年时从最早月到本月：直接用年月序比较
      while ((y < TODAY_YEAR || (y === TODAY_YEAR && m <= TODAY_MONTH)) && guard++ < 120) {
        let d = 0;
        let r = 0;
        for (const h of dailies) {
          const info = dailyMonthInfo(h, y, m);
          d += info.done;
          r += info.required;
        }
        if (r > 0 && d === r) return true;
        if (m === 12) { y += 1; m = 1; } else m += 1;
      }
      return false;
    }
    let guard = 0;
    while (m <= TODAY_MONTH && guard++ < 24) {
      let d = 0;
      let r = 0;
      for (const h of dailies) {
        const info = dailyMonthInfo(h, y, m);
        d += info.done;
        r += info.required;
      }
      if (r > 0 && d === r) return true;
      m += 1;
    }
    return false;
  }

  function totalCheckins() {
    return state.habits.reduce((sum, h) => sum + h.checkins.size, 0);
  }

  function longestStreakOverall() {
    let best = 0;
    for (const h of state.habits) {
      if (h.frequency === 'daily') best = Math.max(best, longestDailyStreak(h));
    }
    return best;
  }

  // 今天仍需打卡的习惯：每日习惯 + 本周尚未达标（也未被暂停保护）的每周习惯。
  // 每周习惯一旦本周达标，余下日子不再出现在今日进度里；撤销仍可手动完成。
  function dueHabitsToday() {
    return state.habits.filter((h) => {
      if (isPausedOn(h, TODAY)) return false;
      if (h.frequency === 'weekly') {
        const wi = weeklyWeekInfo(h, CURRENT_WEEK);
        if (wi.protected || wi.achieved) return false;
      }
      return true;
    });
  }

  function perfectTodayState() {
    const daily = state.habits.filter((h) => h.frequency === 'daily' && !isPausedOn(h, TODAY));
    const weekly = state.habits.filter((h) => h.frequency === 'weekly' && !isPausedOn(h, TODAY));
    const due = dueHabitsToday();
    const dailyDone = daily.every((h) => h.checkins.has(TODAY));
    const weeklyAll = weekly.every((h) => {
      const wi = weeklyWeekInfo(h, CURRENT_WEEK);
      return wi.achieved || wi.protected;
    });
    const dueDone = due.every((h) => h.checkins.has(TODAY));
    // 只要当天仍有“应完成项”，就都要打勾；如果只剩已达标/已暂停的周习惯，
    // 今日进度为空，但仍算把今天该做的都做完了（例如只有每周习惯的用户）。
    const perfect = (daily.length + weekly.length) > 0 && dailyDone && weeklyAll && (due.length === 0 || dueDone);
    return { perfect, dailyDone, weeklyAll, dueDone, due };
  }

  function syncPerfectToday() {
    const { perfect } = perfectTodayState();
    if (perfect) state.perfectDays.add(TODAY);
    else state.perfectDays.delete(TODAY);
  }

  // 补卡
  function patchBudgetRemaining() {
    const key = monthKeyOf(TODAY);
    return state.patchBudget[key] === undefined ? MAX_PATCH_PER_MONTH : state.patchBudget[key];
  }

  function patchEligibleDates(habit) {
    const eligible = [];
    for (let k = PATCH_WINDOW_DAYS; k >= 1; k--) {
      const iso = addDays(TODAY, -k);
      if (iso < habit.createdAt) continue;
      if (isPausedOn(habit, iso)) continue;
      if (habit.checkins.has(iso)) continue;
      eligible.push(iso);
    }
    return eligible;
  }

  function patchDayStatus(habit, iso) {
    if (iso < habit.createdAt) return 'na';
    if (isPausedOn(habit, iso)) return 'paused';
    if (habit.checkins.has(iso)) return 'done';
    return 'missed';
  }

  // ---------- 日程计算 ----------

  function nextExam() {
    return state.events
      .filter((e) => e.type === 'exam' && e.date >= TODAY)
      .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')))[0] || null;
  }

  function isDoneEvent(ev) {
    return !!(ev && ev.doneAt && (ev.type === 'deadline' || ev.type === 'project'));
  }

  function upcomingDeadlines() {
    const now = Date.now();
    return state.events
      .filter((e) => e.type === 'deadline' && !isDoneEvent(e) && dateTimeFrom(e.date, e.time || '23:59').getTime() > now)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  }

  function overdueDeadlines() {
    const now = Date.now();
    return state.events
      .filter((e) => e.type === 'deadline' && !isDoneEvent(e) && dateTimeFrom(e.date, e.time || '23:59').getTime() <= now)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  }

  function overdueProjects() {
    return state.events
      .filter((e) => e.type === 'project' && !isDoneEvent(e) && e.end < TODAY)
      .sort((a, b) => a.end.localeCompare(b.end));
  }

  function completedEvents() {
    return state.events
      .filter((e) => isDoneEvent(e))
      .sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  }

  function deadlineInfo(due) {
    const diff = due.getTime() - Date.now();
    if (diff <= 0) {
      const totalMin = Math.max(1, Math.floor(-diff / 60000));
      const days = Math.floor(totalMin / 1440);
      const hours = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      if (days > 0) {
        return {
          overdue: true,
          text: `已逾期 ${days} 天${hours ? ` ${hours} 小时` : ''}`,
          pill: `逾期 ${days} 天`,
          html: `已逾期 <b>${days}</b> 天${hours ? ` <b>${hours}</b> 小时` : ''}`,
        };
      }
      if (hours > 0) {
        return {
          overdue: true,
          text: `已逾期 ${hours} 小时${mins ? ` ${mins} 分钟` : ''}`,
          pill: `逾期 ${hours} 小时`,
          html: `已逾期 <b>${hours}</b> 小时${mins ? ` <b>${mins}</b> 分钟` : ''}`,
        };
      }
      return {
        overdue: true,
        text: `已逾期 ${mins} 分钟`,
        pill: `逾期 ${mins} 分钟`,
        html: `已逾期 <b>${mins}</b> 分钟`,
      };
    }
    const totalMin = Math.max(1, Math.floor(diff / 60000));
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) {
      return {
        overdue: false,
        text: `还有 ${days} 天${hours ? ` ${hours} 小时` : ''}`,
        pill: `剩 ${days} 天`,
        html: `还有 <b>${days}</b> 天${hours ? ` <b>${hours}</b> 小时` : ''}`,
      };
    }
    if (hours > 0) {
      return {
        overdue: false,
        text: `还有 ${hours} 小时${mins ? ` ${mins} 分钟` : ''}`,
        pill: `剩 ${hours} 小时`,
        html: `还有 <b>${hours}</b> 小时${mins ? ` <b>${mins}</b> 分钟` : ''}`,
      };
    }
    return { overdue: false, text: `还有 ${mins} 分钟`, pill: `剩 ${mins} 分钟`, html: `还有 <b>${mins}</b> 分钟` };
  }

  function projectProgress(project, iso = TODAY) {
    const total = dayNum(project.end) - dayNum(project.start) + 1;
    const rawX = dayNum(iso) - dayNum(project.start) + 1;
    let status = 'active';
    if (isDoneEvent(project)) status = 'done';
    else if (iso < project.start) status = 'future';
    else if (iso > project.end) status = 'ended';
    const dayX = status === 'future' ? 0 : (status === 'ended' || status === 'done') ? total : Math.min(total, Math.max(1, rawX));
    const pct = status === 'future' ? 0 : (status === 'ended' || status === 'done') ? 100 : Math.round((Math.min(total, Math.max(0, rawX)) / total) * 100);
    const remaining = dayNum(project.end) - dayNum(iso);
    return { total, dayX, pct, remaining, status };
  }

  function agendaItemFromEvent(ev, iso) {
    if (ev.type === 'exam') {
      return {
        event: ev, type: 'exam', sortTime: timeToMinutes(ev.startTime || '09:00'),
        timeMain: ev.startTime || '09:00', timeSub: '开始', allDay: false,
        sub: [ev.location, '考试'].filter(Boolean).join(' · '),
      };
    }
    if (ev.type === 'deadline') {
      return {
        event: ev, type: 'deadline', sortTime: timeToMinutes(ev.time || '23:59'),
        timeMain: ev.time || '23:59', timeSub: '截止', allDay: false,
        sub: '截止',
      };
    }
    if (ev.type === 'schedule') {
      return {
        event: ev, type: 'schedule', sortTime: timeToMinutes(ev.startTime || '00:00'),
        timeMain: ev.startTime || '', timeSub: ev.endTime || '', allDay: false,
        sub: [ev.location, '日程'].filter(Boolean).join(' · '),
      };
    }
    if (ev.type === 'course') {
      const [st, en] = courseTimes(ev);
      return {
        event: ev, type: 'course', sortTime: timeToMinutes(st),
        timeMain: st, timeSub: en, allDay: false,
        sub: [ev.location, '课程'].filter(Boolean).join(' · '),
      };
    }
    if (ev.type === 'project') {
      const p = projectProgress(ev, iso);
      return {
        event: ev, type: 'project', sortTime: 2000,
        timeMain: '持续', timeSub: `第 ${p.dayX} 天`, allDay: true,
        sub: `进行中 · 第 ${p.dayX} 天 / 共 ${p.total} 天`,
      };
    }
    return null;
  }

  function agendaItemsForDate(iso) {
    const items = [];
    for (const ev of state.events) {
      if (ev.type === 'course') {
        if (courseOccursOn(ev, iso)) items.push(agendaItemFromEvent(ev, iso));
      } else if (ev.type === 'project') {
        if (ev.start <= iso && iso <= ev.end) items.push(agendaItemFromEvent(ev, iso));
      } else if (ev.date === iso) {
        items.push(agendaItemFromEvent(ev, iso));
      }
    }
    return items.filter(Boolean).sort((a, b) => a.sortTime - b.sortTime || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
  }

  function categoriesForDate(iso) {
    const present = { exam: false, deadline: false, project: false, course: false, schedule: false };
    for (const ev of state.events) {
      if (ev.type === 'course') {
        if (courseOccursOn(ev, iso)) present.course = true;
      } else if (ev.type === 'project') {
        if (ev.start <= iso && iso <= ev.end) present.project = true;
      } else if (ev.date === iso && present[ev.type] !== undefined) {
        present[ev.type] = true;
      }
    }
    return TYPE_ORDER.filter((t) => present[t]);
  }

  function fmtShortDate(iso) {
    return isoYear(iso) === TODAY_YEAR ? fmtMD(iso) : `${isoYear(iso)}年${fmtMD(iso)}`;
  }

  function fmtDateRange(start, end) {
    if (isoYear(start) === isoYear(end)) {
      const prefix = isoYear(start) === TODAY_YEAR ? '' : `${isoYear(start)}年`;
      return `${prefix}${fmtMD(start)} – ${fmtMD(end)}`;
    }
    return `${fmtShortDate(start)} – ${fmtShortDate(end)}`;
  }

  function fmtDueLabel(iso, time) {
    const diff = dayNum(iso) - dayNum(TODAY);
    let base;
    if (diff === 0) base = '今天';
    else if (diff === 1) base = '明天';
    else if (diff === -1) base = '昨天';
    else base = fmtShortDate(iso);
    return `${base} ${time}`;
  }

  // ---------- 提醒编辑 ----------

  function reminderContext(ctx) {
    if (ctx === 'draft') return state.eventDraft ? state.eventDraft.reminders : null;
    if (ctx === 'event') {
      return state.subpage && state.subpage.type === 'event' ? (findEvent(state.subpage.id) || {}).reminders || null : null;
    }
    if (ctx === 'exam-default') return state.settings.examReminders;
    if (ctx === 'deadline-default') return state.settings.deadlineReminders;
    return null;
  }

  function reminderEditorHTML(ctx, reminders, hint) {
    const list = reminders || [];
    const inp = state.reminderInputs[ctx] || { n: '', unit: 'min' };
    const chips = list.length
      ? list.map((r) => `<span class="reminder-chip">${ic('bell')}<span>${esc(r.label)}</span><button type="button" data-action="reminder-remove" data-context="${esc(ctx)}" data-id="${esc(r.id)}" aria-label="删除提醒：${esc(r.label)}">${ic('x')}</button></span>`).join('')
      : '<span class="reminder-empty">不提醒</span>';
    return `<div class="reminder-editor">
      <div class="reminder-chips" aria-live="polite">${chips}</div>
      <div class="reminder-add">
        <span class="prefix">提前</span>
        <input type="number" inputmode="numeric" min="1" step="1" placeholder="1" value="${esc(inp.n)}" data-reminder-input="${esc(ctx)}" aria-label="提前数量">
        <div class="select-wrap"><select data-reminder-unit="${esc(ctx)}" aria-label="提前单位"><option value="min" ${inp.unit === 'min' ? 'selected' : ''}>分钟</option><option value="hour" ${inp.unit === 'hour' ? 'selected' : ''}>小时</option><option value="day" ${inp.unit === 'day' ? 'selected' : ''}>天</option></select></div>
        <button type="button" class="btn btn-soft" data-action="reminder-add" data-context="${esc(ctx)}">添加</button>
      </div>
      ${hint ? `<p class="reminder-hint">${esc(hint)}</p>` : ''}
    </div>`;
  }

  function addReminder(ctx) {
    const list = reminderContext(ctx);
    if (!list) return;
    const inp = state.reminderInputs[ctx] || { n: '', unit: 'min' };
    const raw = String(inp.n == null ? '' : inp.n).trim();
    if (!/^\d+$/.test(raw)) { showToast('请输入大于 0 的整数提前量'); state.focusAfter = `[data-reminder-input="${ctx}"]`; const el = document.querySelector(`[data-reminder-input="${ctx}"]`); if (el) el.focus(); return; }
    const n = parseInt(raw, 10);
    if (n <= 0 || n > 9999) { showToast('提前量需在 1–9999 之间'); state.focusAfter = `[data-reminder-input="${ctx}"]`; const el = document.querySelector(`[data-reminder-input="${ctx}"]`); if (el) el.focus(); return; }
    const unit = ['min', 'hour', 'day'].includes(inp.unit) ? inp.unit : 'min';
    const unitLabel = { min: '分钟', hour: '小时', day: '天' }[unit];
    const label = `提前 ${n} ${unitLabel}`;
    if (list.some((r) => r.label === label)) { showToast('这个提醒已经添加过了'); return; }
    list.push({ id: `r-${++reminderSeq}`, kind: 'custom', label, n, unit });
    state.reminderInputs[ctx] = { n: '', unit };
    state.focusAfter = `[data-reminder-input="${ctx}"]`;
    render();
  }

  function removeReminder(ctx, id) {
    const list = reminderContext(ctx);
    if (!list) return;
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) return;
    list.splice(idx, 1);
    state.focusAfter = `[data-reminder-input="${ctx}"]`;
    render();
  }

  // ---------- 系统通知（仅在页面打开期间生效） ----------

  const REMINDER_TICK_MS = 5000;
  const REMINDER_GRACE_MS = 15 * 60 * 1000;
  const MISSED_WINDOW_MS = 48 * 60 * 60 * 1000;
  let reminderTimer = null;

  function reminderUnitMs(unit) {
    return { min: 60000, hour: 3600000, day: 86400000 }[unit] || 60000;
  }

  function reminderTargetTime(ev, r) {
    if (!ev || !r) return null;
    if (ev.type !== 'exam' && ev.type !== 'deadline') return null;
    const isExam = ev.type === 'exam';
    const kind = r.kind || 'custom';
    if (kind === 'exam-eve') return dateTimeFrom(addDays(ev.date, -1), '20:00').getTime();
    if (kind === 'exam-morning') return dateTimeFrom(ev.date, '07:30').getTime();
    if (kind === 'deadline-day') return dateTimeFrom(addDays(ev.date, -1), '20:00').getTime();
    if (kind === 'deadline-hour') return dateTimeFrom(ev.date, ev.time || '23:59').getTime() - 3600000;
    let n = Number(r.n);
    let unit = r.unit;
    if (!Number.isFinite(n) || n <= 0 || !['min', 'hour', 'day'].includes(unit)) {
      const m = String(r.label || '').match(/提前\s*(\d+)\s*(分钟|小时|天)/);
      if (!m) return null;
      n = Number(m[1]);
      unit = m[2] === '分钟' ? 'min' : m[2] === '小时' ? 'hour' : 'day';
    }
    const base = dateTimeFrom(ev.date, isExam ? (ev.startTime || '09:00') : (ev.time || '23:59')).getTime();
    return base - n * reminderUnitMs(unit);
  }

  function minutesOfDay(ts) {
    const d = new Date(ts);
    return d.getHours() * 60 + d.getMinutes();
  }

  function inQuietRange(ts, quiet) {
    if (!quiet || !quiet.enabled) return false;
    const start = timeToMinutes(quiet.start);
    const end = timeToMinutes(quiet.end);
    if (start === end) return false;
    const m = minutesOfDay(ts);
    return start < end ? (m >= start && m < end) : (m >= start || m < end);
  }

  function reminderLogged(key) {
    return !!state.reminderLog[key];
  }

  function pruneReminderLog() {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    for (const key of Object.keys(state.reminderLog)) {
      if (Number(state.reminderLog[key]) < cutoff) delete state.reminderLog[key];
    }
  }

  function logReminder(key, ts = Date.now()) {
    state.reminderLog[key] = ts;
    pruneReminderLog();
  }

  function reminderTitleForEvent(ev) {
    return ev.type === 'exam' ? `考试提醒 · ${ev.title}` : `截止提醒 · ${ev.title}`;
  }

  function reminderBodyForEvent(ev, r) {
    const when = `${fmtShortDate(ev.date)} ${WEEKDAYS[weekdayISO(ev.date)]} ${ev.type === 'exam' ? (ev.startTime || '09:00') : (ev.time || '23:59')}`;
    const place = ev.type === 'exam' && ev.location ? ` · ${ev.location}` : '';
    return `${when}${place} · ${r.label}`;
  }

  function pendingHabitsToday() {
    const due = dueHabitsToday();
    return { active: due, pending: due.filter((h) => !h.checkins.has(TODAY)) };
  }

  // 到点应发出的提醒（只在页面打开期间由定时器触发；仅考试/截止/每日打卡）
  function collectDueReminders(now) {
    const due = [];
    if (!state.settings || !state.hydrated || !state.onboarded) return due;
    const quiet = state.settings.quiet;
    const quietNow = inQuietRange(now, quiet);
    for (const ev of state.events) {
      if (ev.type !== 'exam' && ev.type !== 'deadline') continue;
      if (isDoneEvent(ev)) continue;
      for (const r of (ev.reminders || [])) {
        const target = reminderTargetTime(ev, r);
        if (target == null) continue;
        if (target > now || now - target > REMINDER_GRACE_MS) continue;
        if (target < state.installedAt) continue;
        const key = `ev:${ev.id}:${r.id}:${target}`;
        if (reminderLogged(key)) continue;
        if (quietNow || inQuietRange(target, quiet)) continue;
        due.push({
          key,
          eventId: ev.id,
          title: reminderTitleForEvent(ev),
          body: reminderBodyForEvent(ev, r),
        });
      }
    }
    const dr = state.settings.dailyReminder;
    if (dr && dr.enabled && dr.time) {
      const target = dateTimeFrom(TODAY, dr.time).getTime();
      const key = `daily:${TODAY}:${dr.time}`;
      if (target <= now && now - target <= REMINDER_GRACE_MS && target >= state.installedAt && !reminderLogged(key) && !quietNow && !inQuietRange(target, quiet)) {
        const { pending } = pendingHabitsToday();
        if (pending.length) {
          due.push({
            key,
            eventId: null,
            title: '朝夕 · 每日打卡',
            body: `今天还有 ${pending.length} 项没完成：${pending.map((h) => h.name).join('、')}。`,
          });
        }
      }
    }
    return due;
  }

  // 打开应用时回看“错过”的提醒：已到点、未记录为已发送、未处于免打扰、近 48 小时内、且不是安装应用之前的时间点。
  // 每日打卡只回看当天的，避免一次涌出多天旧提醒。
  function missedReminders(now = Date.now()) {
    const out = [];
    if (!state.settings || !state.hydrated || !state.onboarded) return out;
    const quiet = state.settings.quiet;
    const since = Math.max(state.installedAt || 0, now - MISSED_WINDOW_MS);
    for (const ev of state.events) {
      if (ev.type !== 'exam' && ev.type !== 'deadline') continue;
      if (isDoneEvent(ev)) continue;
      for (const r of (ev.reminders || [])) {
        const target = reminderTargetTime(ev, r);
        if (target == null || target > now || target < since) continue;
        const key = `ev:${ev.id}:${r.id}:${target}`;
        if (reminderLogged(key) || inQuietRange(target, quiet)) continue;
        out.push({
          key,
          kind: 'event',
          eventId: ev.id,
          title: reminderTitleForEvent(ev),
          eventTitle: ev.title,
          body: reminderBodyForEvent(ev, r),
          target,
        });
      }
    }
    const dr = state.settings.dailyReminder;
    if (dr && dr.enabled && dr.time) {
      const target = dateTimeFrom(TODAY, dr.time).getTime();
      const key = `daily:${TODAY}:${dr.time}`;
      if (target <= now && target >= since && !reminderLogged(key) && !inQuietRange(target, quiet)) {
        const { pending } = pendingHabitsToday();
        if (pending.length) {
          out.push({
            key,
            kind: 'daily',
            eventId: null,
            title: '朝夕 · 每日打卡',
            eventTitle: '每日打卡',
            body: `今天还有 ${pending.length} 项没完成：${pending.map((h) => h.name).join('、')}。`,
            target,
          });
        }
      }
    }
    return out.sort((a, b) => a.target - b.target);
  }

  function missedSignature(now = Date.now()) {
    return missedReminders(now).map((item) => item.key).join('|');
  }

  function dismissMissedReminders() {
    const now = Date.now();
    const missed = missedReminders(now);
    if (!missed.length) return;
    for (const item of missed) logReminder(item.key, now);
    schedulePersist();
    render();
    showToast('已收起错过的提醒。');
  }

  function openMissedReminder(key, eventId) {
    const now = Date.now();
    if (key) logReminder(key, now);
    schedulePersist();
    if (eventId) openEventDetail(eventId);
    else goTab('checkin');
  }

  function refreshMissedIfChanged() {
    if (!state.hydrated || !state.onboarded || state.sheet) return;
    const sig = missedSignature(Date.now());
    if (sig !== lastMissedSignature) {
      lastMissedSignature = sig;
      if (state.tab === 'today' && !state.subpage) render();
    }
  }

  function notificationState() {
    try {
      if (typeof window.Notification !== 'function') return 'unsupported';
      const p = window.Notification.permission;
      if (p === 'granted') return 'granted';
      if (p === 'denied') return 'denied';
      return 'default';
    } catch (e) {
      return 'unsupported';
    }
  }

  function notifyNow(title, body, tag, eventId) {
    if (notificationState() === 'granted') {
      try {
        const n = new window.Notification(title, { body, tag, icon: 'icons/icon-192.png' });
        if (n) {
          n.onclick = () => {
            try { window.focus(); } catch (e) { /* 忽略 */ }
            if (eventId && findEvent(eventId)) openEventDetail(eventId);
            try { n.close(); } catch (e) { /* 忽略 */ }
          };
        }
        return true;
      } catch (e) {
        // 权限状态异常或构造失败时，退回页面内提醒
      }
    }
    showToast(`${title}：${body}`, { icon: 'bell', duration: 5600 });
    return false;
  }

  function deliverDueReminders() {
    if (!state.events || !state.settings || !state.hydrated || !state.onboarded) return;
    const now = Date.now();
    const due = collectDueReminders(now);
    if (!due.length) return;
    for (const item of due) {
      logReminder(item.key, now);
      notifyNow(item.title, item.body, item.key, item.eventId);
    }
    schedulePersist();
  }

  function startReminderScheduler() {
    if (reminderTimer) clearInterval(reminderTimer);
    reminderTimer = setInterval(() => {
      deliverDueReminders();
      refreshMissedIfChanged();
    }, REMINDER_TICK_MS);
    deliverDueReminders();
    refreshMissedIfChanged();
  }

  function enableNotifications() {
    const st = notificationState();
    if (st === 'unsupported') {
      showToast('这个浏览器不支持系统通知，将使用页面内提醒。');
      return;
    }
    if (st === 'granted') {
      showToast('系统通知已经开启。');
      return;
    }
    if (st === 'denied') {
      showToast('通知已被浏览器阻止，请在网站设置中允许后刷新页面。');
      render();
      return;
    }
    try {
      const result = window.Notification.requestPermission();
      if (result && typeof result.then === 'function') {
        result.then((p) => {
          if (p === 'granted') showToast('系统通知已开启。');
          else if (p === 'denied') showToast('通知被拒绝，将使用页面内提醒。');
          else showToast('未获得通知权限，将使用页面内提醒。');
          render();
        }).catch(() => {
          showToast('无法申请通知权限，将使用页面内提醒。');
          render();
        });
      } else {
        render();
      }
    } catch (e) {
      showToast('无法申请通知权限，将使用页面内提醒。');
      render();
    }
  }

  function refreshNotifications() {
    const st = notificationState();
    const msg = st === 'granted'
      ? '系统通知已开启。'
      : st === 'denied'
        ? '通知仍被浏览器阻止，请在网站设置中允许后刷新页面。'
        : st === 'unsupported'
          ? '当前浏览器不支持系统通知，将使用页面内提醒。'
          : '系统通知尚未开启。';
    render();
    showToast(msg);
  }

  function sendTestNotification() {
    if (notificationState() !== 'granted') {
      showToast('请先开启系统通知。');
      return;
    }
    const sent = notifyNow('朝夕 · 测试通知', '如果你看到这条通知，说明系统提醒已经就绪。', 'zhaoxi-test', null);
    if (sent) showToast('测试通知已发出。');
  }

  // ---------- 表单草稿 ----------

  function createEventDraft(type, date) {
    const t = TYPE_META[type] ? type : 'deadline';
    const d = date || TODAY;
    return {
      editingId: null,
      type: t,
      title: '',
      date: d,
      startTime: '09:00',
      endTime: '10:00',
      time: '23:59',
      start: d,
      end: addDays(d, 7),
      weekday: weekdayMon(d),
      startPeriod: 1,
      endPeriod: 2,
      startWeek: 1,
      endWeek: TOTAL_WEEKS,
      parity: 'all',
      location: '',
      note: '',
      reminders: cloneReminders(defaultRemindersFor(t)),
    };
  }

  function eventDraftFromEvent(ev) {
    const d = createEventDraft(ev.type, TODAY);
    d.editingId = ev.id;
    for (const key of ['title', 'date', 'startTime', 'endTime', 'time', 'start', 'end', 'weekday', 'startPeriod', 'endPeriod', 'startWeek', 'endWeek', 'parity', 'location', 'note']) {
      if (ev[key] !== undefined && ev[key] !== null) d[key] = ev[key];
    }
    d.reminders = cloneReminders(ev.reminders || []);
    return d;
  }

  function createHabitDraft() {
    return { editingId: null, name: '', icon: 'book', freq: 'daily', weeklyTarget: 3 };
  }

  function habitDraftFromHabit(h) {
    return {
      editingId: h.id,
      name: h.name,
      icon: h.icon,
      freq: h.frequency === 'weekly' ? 'weekly' : 'daily',
      weeklyTarget: h.weeklyTarget || 3,
    };
  }

  function setSheetError(msg) {
    state.sheetError = msg || '';
    const el = document.getElementById('sheet-error');
    if (el) el.textContent = state.sheetError;
  }

  function clearSheetError() {
    if (state.sheetError) setSheetError('');
  }

  // ---------- 主题 ----------

  const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const THEME_META = { light: '#F6F7F9', dark: '#16181D' };

  function resolveTheme(pref) {
    if (pref === 'dark' || pref === 'light') return pref;
    return darkMedia && darkMedia.matches ? 'dark' : 'light';
  }

  function applyTheme() {
    const resolved = resolveTheme(state.theme);
    state.resolvedTheme = resolved;
    document.documentElement.setAttribute('data-theme', resolved);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_META[resolved]);
  }

  if (darkMedia) {
    const onSystemThemeChange = () => { if (state.theme === 'system') applyTheme(); };
    if (darkMedia.addEventListener) darkMedia.addEventListener('change', onSystemThemeChange);
    else if (darkMedia.addListener) darkMedia.addListener(onSystemThemeChange);
  }

  // ==========================================================================
  // 渲染
  // ==========================================================================

  const appView = document.getElementById('app-view');
  const navRoot = document.getElementById('nav-root');
  const sheetRoot = document.getElementById('sheet-root');
  const toastRoot = document.getElementById('toast-root');
  const phone = document.getElementById('phone');
  let lastViewKey = null;

  function viewKey() {
    if (!state.onboarded) return 'onboarding';
    if (state.subpage) {
      if (state.subpage.type === 'habit') return `sub:habit:${state.subpage.id}`;
      if (state.subpage.type === 'event') return `sub:event:${state.subpage.id}`;
      return `sub:${state.subpage.type}`;
    }
    return `tab:${state.tab}${state.tab === 'calendar' ? ':' + state.calendarMode : ''}`;
  }

  function updatePhoneChrome() {
    phone.classList.toggle('has-nav', !state.subpage && state.onboarded);
    phone.classList.toggle('has-sheet', !!state.sheet);
    phone.classList.toggle('is-onboarding', !state.onboarded);
  }

  function render(opts = {}) {
    const key = viewKey();
    const changingView = key !== lastViewKey;
    const prevScroll = appView.scrollTop;
    const oldSheetBody = sheetRoot.querySelector('.sheet-body');
    const hadSheetBody = !!oldSheetBody;
    const oldSheetScroll = oldSheetBody ? oldSheetBody.scrollTop : 0;

    renderApp();
    renderNav();
    renderSheet();
    updatePhoneChrome();

    if (hadSheetBody) {
      const body = sheetRoot.querySelector('.sheet-body');
      if (body) body.scrollTop = oldSheetScroll;
    }
    if (changingView || opts.scrollTop) appView.scrollTop = 0;
    else appView.scrollTop = prevScroll;
    lastViewKey = key;

    if (state.focusAfter) {
      const sel = state.focusAfter;
      state.focusAfter = null;
      const el = document.querySelector(sel);
      if (el) {
        try { el.focus({ preventScroll: true }); } catch (err) { el.focus(); }
      }
    }
    schedulePersist();
  }

  function renderApp() {
    if (!state.onboarded) {
      appView.innerHTML = renderOnboarding();
      return;
    }
    if (state.subpage) {
      if (state.subpage.type === 'habit') appView.innerHTML = renderHabitDetail();
      else if (state.subpage.type === 'event') appView.innerHTML = renderEventDetail();
      else if (state.subpage.type === 'settings') appView.innerHTML = renderSettings();
      else if (state.subpage.type === 'data') appView.innerHTML = renderData();
      else appView.innerHTML = '';
      return;
    }
    if (state.tab === 'calendar') appView.innerHTML = renderCalendar();
    else if (state.tab === 'checkin') appView.innerHTML = renderCheckin();
    else if (state.tab === 'me') appView.innerHTML = renderMe();
    else appView.innerHTML = renderToday();
  }

  function renderNav() {
    if (state.subpage || !state.onboarded) { navRoot.innerHTML = ''; return; }
    const items = [
      { tab: 'today', label: '今天', icon: 'home-zx' },
      { tab: 'calendar', label: '日历', icon: 'cal-zx' },
      { tab: 'checkin', label: '打卡', icon: 'check-circle-zx' },
      { tab: 'me', label: '我的', icon: 'smile-zx' },
    ];
    navRoot.innerHTML = `<nav class="bottom-nav" aria-label="主导航">${items.map((it) => {
      const active = state.tab === it.tab;
      return `<button type="button" class="nav-item ${active ? 'active' : ''}" data-action="nav" data-tab="${it.tab}" aria-label="${it.label}" ${active ? 'aria-current="page"' : ''}>
        <span class="nav-icon">${ic(it.icon)}</span><span class="nav-label">${it.label}</span>
      </button>`;
    }).join('')}</nav>`;
  }

  // ---------- 通用片段 ----------

  function sectionHead(title, meta) {
    return `<div class="section-head"><h2>${esc(title)}</h2>${meta ? `<span class="section-meta">${esc(meta)}</span>` : ''}</div>`;
  }

  function renderAgendaRow(item) {
    if (!item) return '';
    const ev = item.event;
    const done = isDoneEvent(ev);
    const meta = typeMeta(item.type);
    const ico = zxTaskIcon(item.type, ev.title);
    const tone = (item.type === 'deadline' || item.type === 'exam') ? 'is-orange' : (item.type === 'course' || item.type === 'project') ? 'is-blue' : 'is-neutral';
    return `<button type="button" class="agenda-row ${done ? 'is-done' : ''}" data-action="open-event" data-id="${esc(ev.id)}">
      <span class="zx-row-ico ${tone}">${ic(ico)}</span>
      <span class="agenda-body">
        <span class="agenda-title-line"><span class="row-title">${esc(ev.title)}</span><span class="zx-type-chip type-${item.type}">${esc(meta.short)}</span></span>
        <span class="row-sub">${ic('clock-zx', 'zx-meta-ic')}<span class="agenda-time-txt">${esc(item.timeMain)}${item.timeSub ? '–' + esc(item.timeSub) : ''}</span>${item.sub ? `<span class="zx-dot-sep"></span><span class="row-sub-text">${esc(item.sub)}</span>` : ''}</span>
      </span>
      ${ic('chevron-right', 'chev')}
    </button>`;
  }

  function renderDeadlineRow(ev) {
    const info = deadlineInfo(dateTimeFrom(ev.date, ev.time || '23:59'));
    return `<button type="button" class="deadline-row ${info.overdue ? 'is-overdue' : ''}" data-action="open-event" data-id="${esc(ev.id)}">
      <span class="deadline-mark">${ic(info.overdue ? 'clock' : 'bell')}</span>
      <span class="deadline-body"><span class="row-title">${esc(ev.title)}</span><span class="deadline-due">${esc(fmtDueLabel(ev.date, ev.time || '23:59'))}</span></span>
      <span class="deadline-pill-wrap"><span class="pill ${info.overdue ? 'pill-danger' : 'pill-deadline'}">${esc(info.pill)}</span></span>
      ${ic('chevron-right', 'chev')}
    </button>`;
  }

  function renderProjectCard(ev) {
    const p = projectProgress(ev);
    const done = isDoneEvent(ev);
    const overdueDays = Math.max(1, dayNum(TODAY) - dayNum(ev.end));
    const overdue = !done && ev.end < TODAY;
    const pill = done ? '已完成' : overdue ? `逾期 ${overdueDays} 天` : (p.remaining === 0 ? '今天截止' : `剩余 ${p.remaining} 天`);
    const pillCls = done ? 'pill-done' : overdue ? 'pill-danger' : (p.remaining <= 1 ? 'pill-deadline' : 'pill-soft');
    const footLeft = done ? '已完成' : overdue ? `已逾期 ${overdueDays} 天` : `第 ${p.dayX} 天 / 共 ${p.total} 天`;
    return `<button type="button" class="project-card ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''}" data-action="open-event" data-id="${esc(ev.id)}">
      <span class="project-top"><span class="project-title">${esc(ev.title)}</span><span class="pill ${pillCls}">${esc(pill)}</span></span>
      <span class="project-range">${esc(fmtDateRange(ev.start, ev.end))} · 共 ${p.total} 天</span>
      <span class="progress"><span style="width:${p.pct}%"></span></span>
      <span class="project-foot"><span>${esc(footLeft)}</span><span>${p.pct}%</span></span>
    </button>`;
  }

  function fmtDoneAt(ts) {
    const dt = new Date(ts || Date.now());
    return `已完成于 ${pad2(dt.getMonth() + 1)}月${pad2(dt.getDate())}日 ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  }

  function renderCompletedRow(ev) {
    return `<button type="button" class="agenda-row completed-row" data-action="open-event" data-id="${esc(ev.id)}">
      <span class="completed-mark">${ic('check')}</span>
      <span class="agenda-body"><span class="row-title">${esc(ev.title)}</span><span class="row-sub"><span class="type-dot ${ev.type}"></span><span class="row-sub-text">${esc(typeMeta(ev.type).label)} · ${esc(fmtDoneAt(ev.doneAt))}</span></span></span>
      ${ic('chevron-right', 'chev')}
    </button>`;
  }

  function renderMissedRow(item) {
    return `<button type="button" class="missed-row" data-action="open-missed" data-key="${esc(item.key)}" data-id="${esc(item.eventId || '')}">
      <span class="missed-mark">${ic('bell')}</span>
      <span class="missed-body"><span class="row-title">${esc(item.title)}</span><span class="row-sub-text">${esc(item.body)}</span></span>
      ${ic('chevron-right', 'chev')}
    </button>`;
  }

  function renderQuickRow(habit) {
    const done = habit.checkins.has(TODAY);
    const sub = habit.frequency === 'weekly'
      ? `每周 ${habit.weeklyTarget} 次 · 本周 ${weeklyWeekInfo(habit, CURRENT_WEEK).done} / ${habit.weeklyTarget}`
      : `每天 · 连续 ${currentDailyStreak(habit)} 天`;
    return `<div class="quick-row">
      <button type="button" class="quick-open" data-action="open-habit" data-id="${esc(habit.id)}" aria-label="查看习惯：${esc(habit.name)}">
        <span class="habit-ico">${ic(habit.icon)}</span>
        <span class="quick-main"><span class="quick-title">${esc(habit.name)}</span><span class="quick-sub">${esc(sub)}</span></span>
      </button>
      <button type="button" class="check-btn ${done ? 'checked' : ''} ${state.justChecked === habit.id ? 'just' : ''}" data-action="toggle-check" data-habit="${esc(habit.id)}" aria-label="${done ? '取消打卡' : '打卡'}：${esc(habit.name)}" aria-pressed="${done}">${ic('check')}</button>
    </div>`;
  }

  // ---------- 今天 ----------

  function renderExamHero(exam) {
    if (!exam) {
      return `<div class="hero hero-empty">
        <span class="hero-main">
          <span class="hero-kicker">下一场考试</span>
          <span class="hero-title">近期没有考试安排</span>
          <span class="hero-meta"><span>把日期记下来，倒计时会自己开始。</span></span>
        </span>
        <span class="hero-side">
          <button type="button" class="hero-cta" data-action="new-event" data-type="exam" data-date="${TODAY}">${ic('plus')} 新建考试</button>
        </span>
      </div>`;
    }
    const diff = dayNum(exam.date) - dayNum(TODAY);
    const isToday = diff === 0;
    const countHtml = isToday
      ? '<span class="hero-num is-text">今天</span><span class="hero-count-label">考试</span>'
      : `<span class="hero-num">${diff}</span><span class="hero-unit">天</span><span class="hero-count-label">后考试</span>`;
    return `<button type="button" class="hero" data-action="open-event" data-id="${esc(exam.id)}" aria-label="查看考试：${esc(exam.title)}">
      <span class="hero-main">
        <span class="hero-kicker">下一场考试</span>
        <span class="hero-title">${esc(exam.title)}</span>
        <span class="hero-meta"><span>${esc(fmtShortDate(exam.date))}</span><span class="hero-meta-sep"></span><span>${WEEKDAYS[weekdayISO(exam.date)]}</span><span class="hero-meta-sep"></span><span>${esc(exam.startTime || '09:00')}</span>${exam.location ? `<span class="hero-meta-sep"></span><span>${esc(exam.location)}</span>` : ''}</span>
      </span>
      <span class="hero-side">
        <span class="hero-count">${countHtml}</span>
        <span class="hero-cta">查看详情 ${ic('chevron-right')}</span>
      </span>
    </button>`;
  }

  // 今天页纯视觉辅助：按任务类型/关键词匹配极简线条图标
  function zxTaskIcon(type, title) {
    const t = String(title || '');
    if (/早睡|睡觉|入睡|睡眠|午休/.test(t)) return 'moon-zx';
    if (/单词|背词|词汇|四级|六级|雅思|托福/.test(t)) return 'vocab-zx';
    if (/健身|运动|跑步|晨跑|锻炼|游泳|球/.test(t)) return 'dumbbell-zx';
    if (/实验报告|报告|论文|作文|作业|稿|提交/.test(t)) return 'report-zx';
    if (/读书|阅读|看书|书单|页/.test(t)) return 'book-zx';
    if (type === 'exam') return 'exam-zx';
    if (type === 'course') return 'course-zx';
    if (type === 'deadline') return 'hourglass-zx';
    if (type === 'project') return 'report-zx';
    return 'task-zx';
  }

  const ZX_ICON_MAP = {
    book: 'book-zx',
    'book-open': 'book-zx',
    repeat: 'repeat-zx',
    activity: 'dumbbell-zx',
    pen: 'pen-zx',
    code: 'code-zx',
    heart: 'heart-zx',
    leaf: 'leaf-zx',
    flame: 'flame-zx',
    award: 'award-zx',
    trophy: 'trophy-zx',
    moon: 'moon-zx',
    sun: 'sun-zx',
    bell: 'bell-zx',
    clock: 'clock-zx',
    pin: 'pin-zx',
    calendar: 'cal-zx',
    database: 'db-zx',
    trash: 'trash-zx',
    pause: 'pause-zx',
    play: 'play-zx',
    undo: 'undo-zx',
    refresh: 'refresh-zx',
  };
  function zxLegacyIcon(id) { return ZX_ICON_MAP[id] || id || 'task-zx'; }

  function zxHabitIcon(habit) {
    const name = String(habit && habit.name || '');
    if (/早睡|睡/.test(name)) return 'moon-zx';
    if (/单词|背词|词汇|英语/.test(name)) return 'vocab-zx';
    if (/运动|健身|跑|锻炼/.test(name)) return 'dumbbell-zx';
    if (/阅读|读书|页/.test(name)) return 'book-zx';
    if (/复习|学习/.test(name)) return 'course-zx';
    return zxLegacyIcon(habit && habit.icon);
  }

  function zxZhCount(n) {
    const map = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
    return n >= 0 && n <= 10 ? map[n] : String(n);
  }

  function zxHabitSub(habit) {
    const name = String(habit.name || '');
    const mMin = name.match(/(\d+\s*分钟|\d+\s*小时)/);
    if (mMin) return mMin[1].replace(/\s+/g, '');
    const mPage = name.match(/(\d+\s*页)/);
    if (mPage) return mPage[1].replace(/\s+/g, '');
    const mWord = name.match(/(\d+\s*个单词|\d+\s*词)/);
    if (mWord) return mWord[1].replace(/\s+/g, '');
    const mTime = name.match(/(\d{1,2}:\d{2}\s*前?)/);
    if (mTime) return mTime[1].replace(/\s+/g, '');
    if (habit.frequency === 'weekly') return `每周 ${habit.weeklyTarget} 次`;
    return '每天';
  }

  function zxDeadlineProgress(ev) {
    const dueMs = dateTimeFrom(ev.date, ev.time || '23:59').getTime();
    const diffHours = (dueMs - Date.now()) / 3600000;
    if (diffHours <= 0) return 100;
    if (diffHours >= 168) return 14;
    return Math.round(Math.min(96, Math.max(16, (1 - diffHours / 168) * 100)));
  }

  function renderTodayHabitTile(habit) {
    const done = habit.checkins.has(TODAY);
    const paused = isPausedOn(habit, TODAY);
    const weekly = habit.frequency === 'weekly';
    const wi = weekly ? weeklyWeekInfo(habit, CURRENT_WEEK) : null;
    const settled = !paused && wi && (wi.achieved || wi.protected) && !done;
    let dots = '';
    if (weekly) {
      for (let i = 0; i < habit.weeklyTarget; i++) {
        dots += `<span class="td-dot ${i < wi.done ? 'on' : ''}"></span>`;
      }
      dots = dots.slice(0);
    } else {
      for (let k = 4; k >= 0; k--) {
        const iso = addDays(TODAY, -k);
        const hit = habit.checkins.has(iso);
        dots += `<span class="td-dot ${hit ? 'on' : ''} ${iso === TODAY ? 'is-today' : ''}"></span>`;
      }
    }
    const score = weekly ? `${wi.done}/${habit.weeklyTarget}` : `${currentDailyStreak(habit)}天`;
    const shortName = habit.name.replace(/\s*\d+\s*(分钟|小时|页|个单词|词)$/, '').trim() || habit.name;
    const iconName = zxHabitIcon(habit);
    return `<div class="td-habit-card ${done ? 'is-done' : ''} ${settled ? 'is-settled' : ''}">
      <button type="button" class="td-habit-top" data-action="open-habit" data-id="${esc(habit.id)}" aria-label="查看习惯：${esc(habit.name)}">
        <span class="td-habit-ico">${ic(iconName)}</span>
        <span class="td-habit-name">${esc(shortName)}</span>
        <span class="td-habit-sub">${esc(zxHabitSub(habit))}</span>
      </button>
      <div class="td-habit-foot">
        <span class="td-habit-dots" aria-hidden="true">${dots}</span>
        <span class="td-habit-score">${esc(score)}</span>
        <button type="button" class="td-mini-check ${done ? 'checked' : ''} ${settled ? 'week-done' : ''} ${state.justChecked === habit.id ? 'just' : ''}" data-action="toggle-check" data-habit="${esc(habit.id)}" ${settled ? 'disabled' : ''} aria-label="${done ? '取消打卡' : '打卡'}：${esc(habit.name)}" aria-pressed="${done}">${ic('check')}</button>
      </div>
    </div>`;
  }

  function renderTodayTaskCard(item) {
    const ev = item.event;
    const iconName = zxTaskIcon(item.type, ev.title);
    const metaParts = [];
    if (item.timeMain) {
      metaParts.push(`<span class="td-meta-item">${ic('clock-zx')}${esc(item.timeSub && !item.allDay && item.timeSub !== '开始' && item.timeSub !== '截止' ? `${item.timeMain}–${item.timeSub}` : item.timeMain)}</span>`);
    }
    if (ev.location) {
      metaParts.push(`<span class="td-meta-item">${ic('pin-zx')}${esc(ev.location)}</span>`);
    } else if (item.type === 'course') {
      metaParts.push('<span class="td-meta-item">课程</span>');
    } else if (item.type === 'schedule') {
      metaParts.push('<span class="td-meta-item">日程</span>');
    }
    return `<div class="td-card is-${item.type}">
      <button type="button" class="td-card-main" data-action="open-event" data-id="${esc(ev.id)}">
        <span class="td-card-ico is-${item.type}">${ic(iconName)}</span>
        <span class="td-card-body">
          <span class="td-card-title">${esc(ev.title)}</span>
          <span class="td-card-meta">${metaParts.join('')}</span>
        </span>
      </button>
      ${ic('chevron-right', 'td-card-chev')}
    </div>`;
  }

  function renderTodayDeadlineCard(ev, isOverdue = false) {
    const info = deadlineInfo(dateTimeFrom(ev.date, ev.time || '23:59'));
    const iconName = zxTaskIcon('deadline', ev.title);
    const pct = zxDeadlineProgress(ev);
    const badgeText = isOverdue ? info.pill : '待提交！';
    return `<div class="td-card is-deadline ${isOverdue ? 'is-overdue' : ''}">
      <button type="button" class="td-card-main" data-action="open-event" data-id="${esc(ev.id)}">
        <span class="td-card-ico is-deadline">${ic(iconName)}</span>
        <span class="td-card-body">
          <span class="td-card-title-row">
            <span class="td-card-title">${esc(ev.title)}</span>
            <span class="td-badge ${isOverdue ? 'is-danger' : 'is-orange'}">${esc(badgeText)}</span>
          </span>
          <span class="td-card-meta"><span class="td-meta-item">${ic('clock-zx')}${esc(fmtDueLabel(ev.date, ev.time || '23:59'))}</span></span>
          <span class="td-thin-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
        </span>
      </button>
      <button type="button" class="td-done-btn" data-action="toggle-done" data-id="${esc(ev.id)}" aria-label="完成：${esc(ev.title)}">完成</button>
    </div>`;
  }

  function renderTodayProjectCard(ev) {
    const p = projectProgress(ev);
    const overdueDays = Math.max(1, dayNum(TODAY) - dayNum(ev.end));
    const overdue = ev.end < TODAY;
    const iconName = zxTaskIcon('project', ev.title);
    const footText = overdue ? `已逾期 ${overdueDays} 天` : (p.remaining === 0 ? '今天截止' : `剩 ${p.remaining} 天 · 第 ${p.dayX}/${p.total} 天`);
    return `<div class="td-card is-project ${overdue ? 'is-overdue' : ''}">
      <button type="button" class="td-card-main" data-action="open-event" data-id="${esc(ev.id)}">
        <span class="td-card-ico is-project">${ic(iconName)}</span>
        <span class="td-card-body">
          <span class="td-card-title-row">
            <span class="td-card-title">${esc(ev.title)}</span>
            ${overdue ? `<span class="td-badge is-danger">逾期 ${overdueDays} 天</span>` : `<span class="td-badge is-blue">${p.pct}%</span>`}
          </span>
          <span class="td-card-meta"><span class="td-meta-item">${ic('clock-zx')}${esc(footText)}</span></span>
          <span class="td-thin-bar is-blue" aria-hidden="true"><i style="width:${p.pct}%"></i></span>
        </span>
      </button>
      <button type="button" class="td-done-btn is-soft" data-action="toggle-done" data-id="${esc(ev.id)}" aria-label="完成：${esc(ev.title)}">完成</button>
    </div>`;
  }

  function renderToday() {
    const exam = nextExam();
    const scheduleItems = agendaItemsForDate(TODAY).filter((it) => it.type === 'course' || it.type === 'schedule');
    const missed = missedReminders(Date.now());
    lastMissedSignature = missed.map((item) => item.key).join('|');
    const overdueDl = overdueDeadlines();
    const upcomingDl = upcomingDeadlines();
    const overduePrj = overdueProjects();
    const activeProjects = state.events
      .filter((e) => e.type === 'project' && !isDoneEvent(e) && e.start <= TODAY && TODAY <= e.end)
      .sort((a, b) => (a.end + a.start).localeCompare(b.end + b.start));
    const completed = completedEvents();
    const due = dueHabitsToday();
    const perfect = perfectTodayState();
    const doneCount = due.filter((h) => h.checkins.has(TODAY)).length;
    const totalCount = due.length || (perfect.perfect ? 1 : 0);
    const displayDone = due.length ? doneCount : (perfect.perfect ? 1 : 0);
    const ringPct = totalCount ? Math.round((displayDone / totalCount) * 100) : 0;
    const RING_R_TD = 26;
    const RING_C_TD = 2 * Math.PI * RING_R_TD;
    const ringOffset = RING_C_TD * (1 - ringPct / 100);

    // 真实今日件数文案（课程+日程）
    const thingCount = scheduleItems.length;
    const greetingText = thingCount > 0
      ? `今天有${zxZhCount(thingCount)}件事，慢慢来`
      : '今天没有固定安排，慢慢来';

    // 真实摘要行：没有截止/考试时自动省略对应段
    const summaryParts = [`今日 ${thingCount} 件事`];
    if (upcomingDl.length > 0) summaryParts.push(`${upcomingDl.length} 个截止`);
    if (exam) {
      const diff = dayNum(exam.date) - dayNum(TODAY);
      summaryParts.push(diff === 0 ? '今天有考试' : `考试还有 ${diff} 天`);
    }

    // 铃铛右上橙色提示点（错过提醒 / 有临近截止 / 有未完成通知）
    const hasBellDot = missed.length > 0 || overdueDl.length > 0 || upcomingDl.some((e) => dayNum(e.date) - dayNum(TODAY) <= 1);

    // 今日习惯三卡横排（取真实习惯列表前 3 个，未暂停优先）
    const habitOrdered = [...state.habits].sort((a, b) => Number(isPausedOn(a, TODAY)) - Number(isPausedOn(b, TODAY)));
    const habitPreview = habitOrdered.slice(0, 3);

    // 任务流卡片（已逾期 -> 今日安排 -> 临近截止 -> 进行中）
    const overdueCards = [
      ...overdueDl.map((ev) => renderTodayDeadlineCard(ev, true)),
      ...overduePrj.map((ev) => renderTodayProjectCard(ev)),
    ].join('');
    const mainTaskCards = [
      ...scheduleItems.map(renderTodayTaskCard),
      ...upcomingDl.map((ev) => renderTodayDeadlineCard(ev, false)),
      ...activeProjects.map(renderTodayProjectCard),
    ].join('');

    return `<div class="page td-page">
      <header class="td-topbar">
        <div class="td-brand">
          <div class="td-wordmark">
            <span>朝</span><span class="td-xi">夕<i class="td-sun-dot" aria-hidden="true"></i></span>
          </div>
          <span class="td-brand-sub">ZHAOXI · 日程打卡</span>
        </div>
        <button type="button" class="td-bell-btn" data-action="open-settings" aria-label="提醒设置">
          ${ic('bell-zx')}
          ${hasBellDot ? '<span class="td-bell-dot" aria-hidden="true"></span>' : ''}
        </button>
      </header>

      <section class="td-hero">
        <div class="td-hero-left">
          <h1 class="td-date">${TODAY_MONTH}月${TODAY_DAY}日 <span>${WEEKDAYS_FULL[weekdayISO(TODAY)]}</span></h1>
          <span class="td-date-bar" aria-hidden="true"></span>
          <p class="td-greeting">${esc(greetingText)}</p>
        </div>
        <button type="button" class="td-ring-card" data-action="nav" data-tab="checkin" aria-label="今日进度 ${displayDone}/${totalCount}，去打卡">
          <span class="td-ring-wrap">
            <svg class="td-ring" viewBox="0 0 64 64" aria-hidden="true">
              <circle class="td-ring-track" cx="32" cy="32" r="${RING_R_TD}"/>
              <circle class="td-ring-fill" cx="32" cy="32" r="${RING_R_TD}" stroke-dasharray="${RING_C_TD.toFixed(2)}" stroke-dashoffset="${ringOffset.toFixed(2)}"/>
            </svg>
            <span class="td-ring-num"><b>${displayDone}</b>/${totalCount}</span>
          </span>
          <span class="td-ring-label">今日进度</span>
        </button>
      </section>

      <div class="td-info-row">
        <!-- 天气占位：本期不请求定位与天气 API，后期可接入 navigator.geolocation + 免费天气接口 -->
        <button type="button" class="td-weather-pill" data-action="weather-notice" aria-label="天气未开启，轻点了解">
          ${ic('sun-zx')}
          <span>天气未开启</span>
        </button>
        <p class="td-summary">${esc(summaryParts.join(' · '))}</p>
      </div>

      ${missed.length ? `<section class="td-section">
        <div class="td-sec-head">
          <h2>错过的提醒</h2>
          <button type="button" class="td-sec-link" data-action="dismiss-missed">全部收起</button>
        </div>
        <div class="td-task-list">
          ${missed.map((item) => `<button type="button" class="td-card is-missed" data-action="open-missed" data-key="${esc(item.key)}" data-id="${esc(item.eventId || '')}">
            <span class="td-card-ico is-deadline">${ic('bell-zx')}</span>
            <span class="td-card-body">
              <span class="td-card-title">${esc(item.title)}</span>
              <span class="td-card-meta">${esc(item.body)}</span>
            </span>
            ${ic('chevron-right', 'td-card-chev')}
          </button>`).join('')}
        </div>
      </section>` : ''}

      ${overdueCards ? `<section class="td-section">
        <div class="td-sec-head"><h2>待处理逾期</h2><span class="td-sec-count">${overdueDl.length + overduePrj.length} 项</span></div>
        <div class="td-task-list">${overdueCards}</div>
      </section>` : ''}

      <section class="td-section">
        <div class="td-sec-head">
          <h2>今日任务</h2>
          ${(scheduleItems.length + upcomingDl.length + activeProjects.length) ? `<span class="td-sec-count">${scheduleItems.length + upcomingDl.length + activeProjects.length} 项</span>` : ''}
        </div>
        ${mainTaskCards
          ? `<div class="td-task-list">${mainTaskCards}</div>`
          : '<div class="td-empty">今天还没有安排任务，点下方 + 记一笔吧。</div>'}
      </section>

      <section class="td-section">
        <div class="td-sec-head">
          <h2>今日习惯</h2>
          <button type="button" class="td-sec-link" data-action="nav" data-tab="checkin">查看全部</button>
        </div>
        ${habitPreview.length
          ? `<div class="td-habit-grid">${habitPreview.map(renderTodayHabitTile).join('')}</div>`
          : `<div class="td-empty">还没有习惯，去「打卡」添加第一个小坚持吧。</div>`}
      </section>

      ${completed.length ? `<section class="td-section td-section-done">
        <div class="td-sec-head"><h2>已完成</h2><span class="td-sec-count">${completed.length} 项</span></div>
        <div class="td-task-list">
          ${completed.map((ev) => `<button type="button" class="td-card is-done" data-action="open-event" data-id="${esc(ev.id)}">
            <span class="td-card-ico is-done">${ic('check-circle-zx')}</span>
            <span class="td-card-body">
              <span class="td-card-title">${esc(ev.title)}</span>
              <span class="td-card-meta">${esc(fmtDoneAt(ev.doneAt))}</span>
            </span>
          </button>`).join('')}
        </div>
      </section>` : ''}

      <div class="td-composer" role="group" aria-label="快速记一笔">
        <input id="td-quick-input" type="text" class="td-composer-input" maxlength="80" placeholder="记一笔，今天想完成什么…" autocomplete="off" aria-label="记一笔">
        <button type="button" class="td-fab" data-action="quick-note-add" aria-label="新建安排">${ic('plus')}</button>
      </div>
    </div>`;
  }

  // ---------- 日历 ----------

  function renderCalendar() {
    const year = state.calMonth.year;
    const month = state.calMonth.month;
    const monthPrefix = `${year}-${pad2(month + 1)}`;
    const monthEventCount = state.events.filter((e) => {
      if (e.type === 'course') return true;
      if (e.type === 'project') return (e.start || '').slice(0, 7) <= monthPrefix && (e.end || '').slice(0, 7) >= monthPrefix;
      return (e.date || '').slice(0, 7) === monthPrefix;
    }).length;
    const summary = state.calendarMode === 'timetable'
      ? `第 ${Math.min(TOTAL_WEEKS, Math.max(1, state.timetableWeek || CURRENT_WEEK))} 周 · 按起止周与单双周筛选`
      : `${year}年${month + 1}月 · 第 ${CURRENT_WEEK} 周 · 本月 ${monthEventCount} 项安排`;
    return `<div class="page zx-page">
      <header class="zx-page-head">
        <div class="zx-page-head-main">
          <h1 class="zx-title">日历</h1>
          <span class="zx-underline" aria-hidden="true"></span>
          <p class="zx-sub">${esc(summary)}</p>
        </div>
        <button type="button" class="add-btn zx-add-btn" data-action="new-event" aria-label="新建安排">${ic('plus')}<span>新建</span></button>
      </header>
      <div class="seg cal-seg" role="group" aria-label="日历视图">
        <button type="button" class="${state.calendarMode === 'month' ? 'active' : ''}" data-action="cal-mode" data-mode="month" aria-pressed="${state.calendarMode === 'month'}">月历</button>
        <button type="button" class="${state.calendarMode === 'timetable' ? 'active' : ''}" data-action="cal-mode" data-mode="timetable" aria-pressed="${state.calendarMode === 'timetable'}">课表</button>
      </div>
      ${state.calendarMode === 'timetable' ? renderTimetableView() : renderMonthView()}
    </div>`;
  }

  function renderMonthView() {
    const year = state.calMonth.year;
    const month = state.calMonth.month; // 0-based
    const firstISO = `${year}-${pad2(month + 1)}-01`;
    const offset = weekdayMon(firstISO) - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7;
    const gridStart = addDays(firstISO, -offset);

    let cells = '';
    for (let i = 0; i < cellCount; i++) {
      const iso = addDays(gridStart, i);
      const inMonth = iso.slice(0, 7) === `${year}-${pad2(month + 1)}`;
      const cats = inMonth ? categoriesForDate(iso) : [];
      const dots = cats.slice(0, 4).map((c) => `<span class="cal-dot ${c}"></span>`).join('');
      const isToday = iso === TODAY;
      const isSelected = iso === state.selectedDate;
      const cls = ['cal-cell', inMonth ? '' : 'other', isToday ? 'today' : '', isSelected ? 'selected' : ''].filter(Boolean).join(' ');
      const aria = `${fmtYMD(iso)}，${WEEKDAYS_FULL[weekdayISO(iso)]}${isToday ? '，今天' : ''}，${cats.length ? cats.map((c) => typeMeta(c).label).join('、') : '无安排'}`;
      cells += `<button type="button" class="${cls}" data-action="select-date" data-date="${iso}" aria-label="${esc(aria)}" aria-pressed="${isSelected}"><span class="cal-num">${isoDay(iso)}</span><span class="cal-dots">${dots}</span></button>`;
    }

    const selected = state.selectedDate;
    const dayItems = agendaItemsForDate(selected);
    const dayLabel = fmtShortDate(selected);
    const isToday = selected === TODAY;
    const dayCats = categoriesForDate(selected);

    let dayCheckin = '';
    if (selected <= TODAY) {
      const onDay = state.habits.filter((h) => h.createdAt <= selected && !isPausedOn(h, selected));
      if (onDay.length) {
        const doneHabits = onDay.filter((h) => h.checkins.has(selected));
        const names = doneHabits.length ? doneHabits.map((h) => h.name).join('、') : '这天先放空，没有打卡记录。';
        dayCheckin = `<div class="day-checkin">
          <span class="dc-ico">${ic('check-circle-zx')}</span>
          <span class="dc-main"><p class="dc-title">${isToday ? '今日打卡' : '当日打卡'}</p><p class="dc-names">${esc(names)}</p></span>
          <span class="dc-count">${doneHabits.length} / ${onDay.length}</span>
        </div>`;
      }
    }

    return `<div class="zx-cal-card">
        <div class="cal-toolbar">
          <h2>${year}年${month + 1}月</h2>
          <button type="button" class="today-chip" data-action="cal-today">回到今天</button>
          <button type="button" class="icon-btn ghost sm" data-action="cal-prev" aria-label="上个月">${ic('chevron-left')}</button>
          <button type="button" class="icon-btn ghost sm" data-action="cal-next" aria-label="下个月">${ic('chevron-right')}</button>
        </div>
        <div class="cal-weekdays"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
        <div class="cal-grid">${cells}</div>
      </div>
      <section class="day-section">
        <div class="day-head"><h2>${esc(dayLabel)}</h2><span class="day-week">${WEEKDAYS[weekdayISO(selected)]}${dayCats.length ? ' · ' + dayCats.map((c) => typeMeta(c).short).join(' / ') : ''}</span>${isToday ? '<span class="pill pill-orange-soft">今天</span>' : ''}</div>
        ${dayItems.length
          ? `<div class="zx-list-stack">${dayItems.map(renderAgendaRow).join('')}</div>`
          : `<div class="empty-card">这一天暂时没有安排，留点呼吸空间。<button type="button" class="btn btn-soft btn-sm" data-action="new-event" data-date="${selected}">${ic('plus')} 添加安排</button></div>`}
        ${dayCheckin}
      </section>`;
  }

  function tintForCourse(course) {
    let sum = 0;
    for (const ch of String(course.id)) sum += ch.charCodeAt(0);
    return sum % 4;
  }

  function renderTimetableView() {
    const week = Math.min(TOTAL_WEEKS, Math.max(1, state.timetableWeek || CURRENT_WEEK));
    const weekStart = weekStartISO(week);
    const weekEnd = addDays(weekStart, 6);
    const weekCourses = state.events
      .filter((e) => e.type === 'course' && courseAppliesInWeek(e, week))
      .sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod);
    const weekdayCourses = weekCourses.filter((c) => c.weekday >= 1 && c.weekday <= 5);
    const weekendCourses = weekCourses.filter((c) => c.weekday >= 6);

    let grid = '<div class="tt-card"><div class="tt-grid">';
    grid += '<div class="tt-corner"></div>';
    for (let d = 1; d <= 5; d++) {
      const iso = addDays(weekStart, d - 1);
      grid += `<div class="tt-head ${iso === TODAY ? 'today' : ''}"><b>${WEEKDAY_MON[d - 1]}</b><span>${isoDay(iso)}</span></div>`;
    }
    for (let p = 1; p <= 8; p++) {
      grid += `<div class="tt-time" style="grid-column:1;grid-row:${p + 1}"><b>${p}</b><span>${PERIODS[p][0]}</span></div>`;
      for (let d = 1; d <= 5; d++) {
        grid += `<div class="tt-slot" style="grid-column:${d + 1};grid-row:${p + 1}"></div>`;
      }
    }
    for (const c of weekdayCourses) {
      const [s, e] = periodRange(c);
      const tint = tintForCourse(c);
      const col = c.weekday + 1;
      const rowStart = s + 1;
      const rowSpan = e - s + 1;
      const aria = `${c.title}，${weekdayLabel(c.weekday)}，${periodLabel(c)}，${c.location || '未填写教室'}`;
      grid += `<button type="button" class="tt-block tint-${tint}" style="grid-column:${col};grid-row:${rowStart} / span ${rowSpan}" data-action="open-event" data-id="${esc(c.id)}" aria-label="${esc(aria)}">
        <span class="tt-block-title">${esc(c.title)}</span>
        ${c.location ? `<span class="tt-block-sub">${esc(c.location)}</span>` : ''}
        <span class="tt-block-period">${esc(periodLabel(c))}</span>
      </button>`;
    }
    grid += '</div></div>';

    let weekend = '';
    if (weekendCourses.length) {
      weekend = `<div class="tt-weekend"><p class="tt-weekend-title">周末课程</p><div class="zx-list-stack">${weekendCourses.map((c) => {
        const [st] = courseTimes(c);
        return `<button type="button" class="agenda-row" data-action="open-event" data-id="${esc(c.id)}">
          <span class="zx-row-ico is-blue">${ic('course-zx')}</span>
          <span class="agenda-body">
            <span class="agenda-title-line"><span class="row-title">${esc(c.title)}</span><span class="zx-type-chip type-course">课程</span></span>
            <span class="row-sub">${ic('clock-zx', 'zx-meta-ic')}<span>${esc(weekdayLabel(c.weekday))} ${esc(st)}</span><span class="zx-dot-sep"></span><span class="row-sub-text">${esc([c.location, periodLabel(c), PARITY_LABELS[c.parity]].filter(Boolean).join(' · '))}</span></span>
          </span>
          ${ic('chevron-right', 'chev')}
        </button>`;
      }).join('')}</div></div>`;
    }

    return `<div class="tt-toolbar">
        <div class="tt-week-info"><h2>第 ${week} 周</h2><p>${esc(fmtDateRange(weekStart, weekEnd))}</p></div>
        <div class="tt-nav">
          <button type="button" class="today-chip" data-action="week-now" ${week === CURRENT_WEEK ? 'disabled' : ''}>本周</button>
          <button type="button" class="icon-btn ghost sm" data-action="week-prev" aria-label="上一周" ${week <= 1 ? 'disabled' : ''}>${ic('chevron-left')}</button>
          <button type="button" class="icon-btn ghost sm" data-action="week-next" aria-label="下一周" ${week >= TOTAL_WEEKS ? 'disabled' : ''}>${ic('chevron-right')}</button>
        </div>
      </div>
      <p class="tt-note">第 1–18 周 · 点击任意课程卡片查看详情或修改。</p>
      ${grid}
      ${weekCourses.length === 0 ? '<div class="empty-card" style="margin-top:12px">这一周没有课程，好好安排自己的时间。</div>' : ''}
      ${weekend}`;
  }

  // ---------- 打卡 ----------

  function habitDotsHTML(habit) {
    if (habit.frequency === 'weekly') {
      const mon = TODAY_WEEK_MONDAY;
      const dots = [];
      for (let i = 0; i < 7; i++) {
        const iso = addDays(mon, i);
        let cls = 'hdot';
        let stateText = '';
        if (iso < habit.createdAt) { cls += ' na'; stateText = '未开始'; }
        else if (iso > TODAY) { cls += ' future'; stateText = '未到'; }
        else if (isPausedOn(habit, iso)) { cls += ' paused'; stateText = '暂停'; }
        else if (habit.checkins.has(iso)) { cls += ' done'; stateText = '已打卡'; }
        else if (iso === TODAY) { stateText = '今天'; }
        else { cls += ' open'; stateText = '未记录'; }
        if (iso === TODAY) cls += ' today';
        dots.push(`<span class="${cls}" title="${fmtMD(iso)} · ${stateText}"></span>`);
      }
      return `<span class="habit-dots" aria-label="本周打卡情况">${dots.join('')}<span class="dots-label">本周</span></span>`;
    }
    const dots = [];
    for (let k = 6; k >= 0; k--) {
      const iso = addDays(TODAY, -k);
      let cls = 'hdot';
      let stateText = '';
      if (iso < habit.createdAt) { cls += ' na'; stateText = '未开始'; }
      else if (isPausedOn(habit, iso)) { cls += ' paused'; stateText = '暂停'; }
      else if (habit.checkins.has(iso)) { cls += ' done'; stateText = '已打卡'; }
      else if (iso === TODAY) { stateText = '今天'; }
      else { cls += ' miss'; stateText = '未记录'; }
      if (iso === TODAY) cls += ' today';
      dots.push(`<span class="${cls}" title="${fmtMD(iso)} · ${stateText}"></span>`);
    }
    return `<span class="habit-dots" aria-label="近 7 天打卡情况">${dots.join('')}<span class="dots-label">近 7 天</span></span>`;
  }

  function renderHabitCard(habit) {
    const paused = isPausedOn(habit, TODAY);
    const done = habit.checkins.has(TODAY);
    const freqText = habit.frequency === 'weekly' ? `每周 ${habit.weeklyTarget} 次` : '每天';
    const wi = habit.frequency === 'weekly' ? weeklyWeekInfo(habit, CURRENT_WEEK) : null;
    const weekSettled = !paused && wi && (wi.achieved || wi.protected) && !done;
    let meta;
    if (paused) {
      meta = '<span class="pill pill-muted">已暂停</span><span class="meta-sep"></span><span>连续记录保留</span>';
    } else if (habit.frequency === 'weekly') {
      const weekState = wi.achieved ? ' · 已达标' : wi.protected ? ' · 本周已暂停' : '';
      meta = `<span class="streak-inline">${ic('flame-zx')}已坚持 ${currentWeeklyStreak(habit)} 周</span><span class="meta-sep"></span><span>本周 ${wi.done} / ${habit.weeklyTarget}${weekState}</span>`;
    } else {
      const streak = currentDailyStreak(habit);
      const rate = monthlyRate(habit);
      meta = `<span class="streak-inline">${ic('flame-zx')}${streak > 0 ? `连续 ${streak} 天` : '从今天开始'}</span><span class="meta-sep"></span><span>本月 ${rate === null ? '—' : rate + '%'}</span>`;
    }
    let action;
    if (paused) {
      action = `<button type="button" class="resume-btn" data-action="toggle-pause" data-id="${esc(habit.id)}">恢复</button>`;
    } else if (weekSettled) {
      const label = wi.achieved ? '本周已达标' : '本周已暂停';
      action = `<button type="button" class="check-btn week-done" disabled aria-label="${label}" title="${label}">${ic('check')}</button>`;
    } else {
      action = `<button type="button" class="check-btn ${done ? 'checked' : ''} ${state.justChecked === habit.id ? 'just' : ''}" data-action="toggle-check" data-habit="${esc(habit.id)}" aria-label="${done ? '取消打卡' : '打卡'}：${esc(habit.name)}" aria-pressed="${done}">${ic('check')}</button>`;
    }
    const icoTone = done ? 'is-orange' : paused ? 'is-neutral' : 'is-blue';
    return `<div class="habit-card ${paused ? 'paused' : ''} ${weekSettled ? 'week-settled' : ''} ${done ? 'is-done' : ''}">
      <button type="button" class="habit-open" data-action="open-habit" data-id="${esc(habit.id)}" aria-label="查看习惯：${esc(habit.name)}">
        <span class="habit-head"><span class="habit-ico ${icoTone}">${ic(zxHabitIcon(habit))}</span><span class="habit-titles"><span class="habit-name">${esc(habit.name)}</span><span class="habit-freq">${esc(freqText)}${paused ? ' · 已暂停' : ''}</span></span></span>
        <span class="habit-meta">${meta}</span>
        ${habitDotsHTML(habit)}
      </button>
      <div class="habit-action">${action}</div>
    </div>`;
  }

  function miniMonthHTML() {
    const year = TODAY_YEAR;
    const month = TODAY_MONTH;
    const firstISO = `${year}-${pad2(month)}-01`;
    const offset = weekdayMon(firstISO) - 1;
    const daysInMonth = new Date(year, month, 0).getDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    const earliest = state.habits.length ? state.habits.reduce((min, h) => (h.createdAt < min ? h.createdAt : min), TODAY) : null;
    let cells = '';
    for (let i = 0; i < total; i++) {
      if (i < offset || i >= offset + daysInMonth) { cells += '<span class="mp-cell blank"></span>'; continue; }
      const day = i - offset + 1;
      const iso = `${year}-${pad2(month)}-${pad2(day)}`;
      const future = iso > TODAY;
      const na = !earliest || iso < earliest;
      let count = 0;
      if (!future && !na) {
        for (const h of state.habits) {
          if (h.createdAt <= iso && h.checkins.has(iso)) count += 1;
        }
      }
      const level = Math.min(4, count);
      const cls = ['mp-cell', future ? 'future' : '', na ? 'na' : '', count > 0 ? `l${level}` : '', iso === TODAY ? 'today' : ''].filter(Boolean).join(' ');
      cells += `<span class="${cls}" title="${esc(`${fmtMD(iso)} · ${future ? '未到' : na ? '暂无记录' : `${count} 项打卡`}`)}"></span>`;
    }
    return cells;
  }

  function renderCheckin() {
    const due = dueHabitsToday();
    const pausedCount = state.habits.filter((h) => isPausedOn(h, TODAY)).length;
    const weeklySettled = state.habits.filter((h) => {
      if (h.frequency !== 'weekly' || isPausedOn(h, TODAY)) return false;
      const wi = weeklyWeekInfo(h, CURRENT_WEEK);
      return wi.achieved || wi.protected;
    }).length;
    const weeklyPending = state.habits.filter((h) => {
      if (h.frequency !== 'weekly' || isPausedOn(h, TODAY)) return false;
      const wi = weeklyWeekInfo(h, CURRENT_WEEK);
      return !wi.achieved && !wi.protected;
    }).length;
    const done = due.filter((h) => h.checkins.has(TODAY)).length;
    const total = due.length;
    const perfectState = perfectTodayState();
    const displayTotal = total || (perfectState.perfect ? 1 : 0);
    const displayDone = total ? done : (perfectState.perfect ? 1 : 0);
    const pct = displayTotal ? Math.round((displayDone / displayTotal) * 100) : 0;
    const allDone = displayTotal > 0 && displayDone === displayTotal;
    const ordered = [...state.habits].sort((a, b) => {
      const pa = Number(isPausedOn(a, TODAY));
      const pb = Number(isPausedOn(b, TODAY));
      if (pa !== pb) return pa - pb;
      const wa = a.frequency === 'weekly' && !pa && weeklyWeekInfo(a, CURRENT_WEEK).achieved ? 1 : 0;
      const wb = b.frequency === 'weekly' && !pb && weeklyWeekInfo(b, CURRENT_WEEK).achieved ? 1 : 0;
      return wa - wb;
    });
    const badges = computeBadges();
    const unlocked = badges.filter((b) => b.unlocked).length;
    const rate = overallMonthRate();
    const badgeDots = badges.map((b) => `<span class="badge-dot${b.unlocked ? ' on' : ''}" title="${esc(b.name)}${b.unlocked ? '' : ' · 未解锁'}"></span>`).join('');
    const subExtras = [];
    if (pausedCount) subExtras.push(`${pausedCount} 项已暂停`);
    if (weeklySettled) subExtras.push(`${weeklySettled} 项本周已达标`);
    let headerSub;
    let progressSub;
    if (total === 0) {
      if (state.habits.length === 0) { headerSub = '挑一件喜欢的小事，慢慢开始'; progressSub = '还没有习惯，随时可以加一个'; }
      else if (pausedCount === state.habits.length) { headerSub = '今天先好好休息一下'; progressSub = '习惯都已暂停，准备好了再恢复。'; }
      else if (perfectState.perfect) { headerSub = '本周目标达成，今天很轻松'; progressSub = `自由安排吧${subExtras.length ? ` · ${subExtras.join('、')}` : ''} <span class="pc-tag">全勤日</span>`; }
      else { headerSub = '今天没有待打卡的小事'; progressSub = '轻松度过这一天。'; }
    } else if (allDone && perfectState.perfect) {
      headerSub = '今天的小事都记下了，做得真好';
      progressSub = `已达成全勤${subExtras.length ? ` · ${subExtras.join('、')}` : ''} <span class="pc-tag">全勤日</span>`;
    } else if (allDone) {
      headerSub = '今天的都完成了，好好休息';
      progressSub = `${weeklyPending ? `本周还有 ${weeklyPending} 项慢慢来` : '保持得刚刚好'}${pausedCount ? ` · ${pausedCount} 项已暂停` : ''}`;
    } else {
      headerSub = displayDone > 0 ? '已经动起来了，剩下的慢慢来' : '每天一点，不急着一次做完';
      progressSub = `还有 ${total - done} 项按节奏来${subExtras.length ? ` · ${subExtras.join('、')}` : ''}`;
    }

    const r = 24;
    const circ = 2 * Math.PI * r;
    const dashOffset = displayTotal ? circ * (1 - displayDone / displayTotal) : circ;

    return `<div class="page zx-page">
      <header class="zx-page-head">
        <div class="zx-page-head-main">
          <h1 class="zx-title">打卡</h1>
          <span class="zx-underline" aria-hidden="true"></span>
          <p class="zx-sub">${esc(headerSub)}</p>
        </div>
        <button type="button" class="add-btn zx-add-btn" data-action="new-habit" aria-label="新建习惯">${ic('plus')}<span>新建</span></button>
      </header>

      <div class="checkin-top">
        <div class="pc-card today-progress ${state.justChecked ? 'just' : ''}">
          <div class="ck-ring-wrap">
            <svg class="ck-ring" viewBox="0 0 60 60" aria-hidden="true">
              <circle class="ck-ring-track" cx="30" cy="30" r="${r}" />
              <circle class="ck-ring-arc" cx="30" cy="30" r="${r}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}" />
            </svg>
            <span class="ck-ring-num"><b>${displayDone}</b>/${displayTotal}</span>
          </div>
          <div class="ck-ring-info">
            <span class="pc-label">今日节奏</span>
            <div class="pc-sub">${progressSub}</div>
          </div>
        </div>
        <button type="button" class="pc-card month-card" data-action="nav" data-tab="me" aria-label="查看本月记录与徽章">
          <span class="pc-head"><span class="pc-label">本月足迹</span><span class="pc-pct">${unlocked}/${badges.length} 徽章</span></span>
          <span class="mini-month" aria-hidden="true">${miniMonthHTML()}</span>
          <span class="pc-sub month-sub"><span>${rate === null ? '慢慢开始' : `本月 ${rate}%`}</span><span class="mini-badges" aria-hidden="true">${badgeDots}</span></span>
        </button>
      </div>

      <label class="note-line" for="day-note">
        <span class="note-line-label">${ic('pen-zx', 'zx-meta-ic')}今日备注</span>
        <input id="day-note" type="text" data-day-note maxlength="80" placeholder="记一句今天的小感受…" value="${esc(state.dayNote || '')}" autocomplete="off">
      </label>

      <section class="section">
        ${sectionHead('我的习惯', state.habits.length ? `${state.habits.length} 个` : '')}
        ${state.habits.length
          ? `<div class="habit-list">${ordered.map(renderHabitCard).join('')}</div>`
          : `<div class="empty-card">还没有习惯。选一件每天想坚持的小事，慢慢开始。<button type="button" class="btn btn-soft btn-sm" data-action="new-habit">${ic('plus')} 新建习惯</button></div>`}
      </section>
    </div>`;
  }

  // ---------- 习惯详情 ----------

  function renderHabitMonth(habit) {
    const year = TODAY_YEAR;
    const month = TODAY_MONTH;
    const firstISO = `${year}-${pad2(month)}-01`;
    const offset = weekdayMon(firstISO) - 1;
    const daysInMonth = new Date(year, month, 0).getDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    let cells = '';
    for (let i = 0; i < total; i++) {
      if (i < offset || i >= offset + daysInMonth) { cells += '<div class="mini-cell blank"></div>'; continue; }
      const day = i - offset + 1;
      const iso = `${year}-${pad2(month)}-${pad2(day)}`;
      let cls = '';
      if (iso > TODAY) cls = 'future';
      else if (iso < habit.createdAt) cls = 'na';
      else if (isPausedOn(habit, iso)) cls = 'paused';
      else if (habit.checkins.has(iso)) cls = 'done';
      else if (habit.frequency === 'weekly') cls = '';
      else if (iso === TODAY) cls = '';
      else cls = 'miss';
      if (iso === TODAY) cls += ' today';
      const label = `${fmtMD(iso)}，${cls.includes('done') ? '已打卡' : cls.includes('miss') ? '漏卡' : cls.includes('paused') ? '已暂停' : cls.includes('future') ? '未到' : cls.includes('na') ? '未开始' : '待打卡'}`;
      cells += `<div class="mini-cell ${cls.trim()}" title="${esc(label)}">${day}</div>`;
    }
    const weekly = habit.frequency === 'weekly';
    return `<div class="card mini-cal-card">
      <div class="mini-cal-head"><h2>本月打卡</h2><span class="mini-month">${year}年${month}月</span></div>
      <div class="mini-weekdays"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
      <div class="mini-grid">${cells}</div>
      <div class="mini-legend"><span><i class="d"></i>已打卡</span>${weekly ? '' : '<span><i class="m"></i>漏卡</span>'}<span><i class="p"></i>暂停</span></div>
      ${weekly ? '<p class="mini-note">每周习惯不要求每天打卡，未打卡日不算漏卡；按自然周统计。</p>' : ''}
    </div>`;
  }

  function renderPatchCard(habit) {
    const budget = patchBudgetRemaining();
    const eligible = patchEligibleDates(habit);
    const selected = state.patchSelection.filter((d) => eligible.includes(d));
    const weekly = habit.frequency === 'weekly';
    let daysHtml = '';
    for (let k = PATCH_WINDOW_DAYS; k >= 1; k--) {
      const iso = addDays(TODAY, -k);
      const st = patchDayStatus(habit, iso);
      const isSelected = selected.includes(iso);
      const clickable = st === 'missed' && budget > 0;
      const cls = ['patch-day', st === 'missed' ? (weekly ? 'open' : 'missed') : st, isSelected ? 'selected' : '', clickable ? '' : 'disabled'].filter(Boolean).join(' ');
      let mark = '';
      if (st === 'missed') mark = isSelected ? '已选' : (weekly ? '未打' : '漏');
      else if (st === 'done') mark = '已打';
      else if (st === 'paused') mark = '暂停';
      else mark = '—';
      const aria = `${fmtMD(iso)}，${WEEKDAYS[weekdayISO(iso)]}，${st === 'missed' ? (weekly ? '未打卡' : '漏卡') : st === 'done' ? '已打卡' : st === 'paused' ? '已暂停' : '未开始'}${isSelected ? '，已选中' : ''}`;
      const attrs = clickable ? `data-action="toggle-patch" data-date="${iso}" aria-pressed="${isSelected}"` : 'disabled';
      daysHtml += `<button type="button" class="${cls}" ${attrs} aria-label="${esc(aria)}"><span class="pd-week">${weekdayShort(weekdayISO(iso))}</span><span class="pd-date">${isoDay(iso)}</span><span class="pd-mark">${mark}</span></button>`;
    }
    let statusText;
    let canConfirm = false;
    if (budget <= 0) statusText = '本月补卡次数已用完，下个月再来。';
    else if (!eligible.length) statusText = weekly ? '最近 7 天没有需要补的未打卡日。' : '最近 7 天没有需要补的漏卡。';
    else if (selected.length) { statusText = `已选 ${selected.length} 天`; canConfirm = true; }
    else statusText = `可补 ${eligible.length} 天，点选要补的日期。`;
    return `<section class="section">
      ${sectionHead('补卡', '最近 7 天')}
      <div class="card patch-card">
        <div class="patch-head">
          <div><p class="patch-hint">${weekly ? '点选最近 7 天内的未打卡日，每月最多 3 次；补卡后会计入本周次数与连续记录。' : '点选最近 7 天内的漏卡日，每月最多 3 次；补卡后连续记录会接上。'}</p></div>
          <span class="pill pill-soft">本月剩余 ${budget} 次</span>
        </div>
        <div class="patch-days">${daysHtml}</div>
        <div class="patch-foot">
          <p class="patch-status">${esc(statusText)}</p>
          <button type="button" class="btn ${canConfirm ? 'btn-primary' : 'btn-soft'}" data-action="confirm-patch" ${canConfirm ? '' : 'disabled'}>确认补卡${selected.length ? `（${selected.length}）` : ''}</button>
        </div>
      </div>
    </section>`;
  }

  function moodLabel(id) {
    const m = MOODS.find((x) => x.id === id);
    return m ? m.label : '';
  }

  function recordTags(rec) {
    return [rec.minutes ? `${rec.minutes} 分钟` : '', moodLabel(rec.mood)].filter(Boolean).join(' · ');
  }

  function recordSummary(rec) {
    return [recordTags(rec), rec.note].filter(Boolean).join(' · ');
  }

  function renderHabitRecord(habit, done, paused) {
    const records = habit.records || {};
    const rec = records[TODAY] || null;
    const draft = state.recordDraft || {
      minutes: rec && rec.minutes ? String(rec.minutes) : '',
      mood: rec ? rec.mood || null : null,
      note: rec ? rec.note || '' : '',
    };
    const canRecord = done;
    const past = Object.keys(records).filter((iso) => iso !== TODAY && records[iso]).sort().reverse().slice(0, 3);
    let body;
    if (canRecord) {
      body = `<p class="record-hint">${rec ? '今天的记录已保存，可随时修改；清空三项后再保存即可删除。' : '花十秒记下今天的用时、心情和一句话，之后回看会更有感觉。'}</p>
        ${rec ? `<div class="record-saved">${ic('check')}<span>${esc(recordSummary(rec))}</span></div>` : ''}
        <div class="record-form">
          <label class="field record-min" for="record-minutes"><span class="field-label">用时</span><span class="record-input-wrap"><input id="record-minutes" type="number" inputmode="numeric" min="1" max="600" step="1" placeholder="如 30" value="${esc(String(draft.minutes ?? ''))}" data-record-field="minutes"><span class="record-unit">分钟</span></span></label>
          <div class="field"><span class="field-label">心情</span><div class="mood-row" role="group" aria-label="今日心情">${MOODS.map((m) => `<button type="button" class="mood-chip ${draft.mood === m.id ? 'active' : ''}" data-action="record-mood" data-mood="${m.id}" aria-pressed="${draft.mood === m.id}">${m.label}</button>`).join('')}</div></div>
          <label class="field" for="record-note"><span class="field-label">备注</span><input id="record-note" type="text" maxlength="60" placeholder="一句话记下今天…" value="${esc(draft.note ?? '')}" data-record-field="note" autocomplete="off"></label>
          <div class="record-actions"><button type="button" class="btn btn-soft btn-sm" data-action="save-record">${rec ? '更新记录' : '保存记录'}</button></div>
        </div>`;
    } else {
      body = `<p class="record-hint">${paused ? '暂停期间不记录；恢复并打卡后可以继续写。' : '今天打卡后，可以在这里记下用时、心情和一句话备注。'}</p>
        ${paused ? '' : `<div class="record-empty-cta">${ic('check')}<span>先完成今天的打卡，再回来记录</span></div>`}`;
    }
    const pastHtml = past.length
      ? `<div class="record-history"><div class="record-history-head"><span>最近记录</span><span>近 3 次</span></div>${past.map((iso) => {
          const r = records[iso];
          return `<div class="record-item"><div class="record-item-top"><span class="record-date">${esc(fmtMD(iso))}</span><span class="record-tags">${esc(recordTags(r) || '已记录')}</span></div>${r.note ? `<p class="record-note">${esc(r.note)}</p>` : ''}</div>`;
        }).join('')}</div>`
      : '';
    return `<section class="section">
      ${sectionHead('今日记录', canRecord ? '可选' : (paused ? '已暂停' : '打卡后可写'))}
      <div class="record-card">${body}${pastHtml}</div>
    </section>`;
  }

  function renderHabitDetail() {
    const habit = currentHabit();
    if (!habit) {
      return `<div class="page page-sub">
        <header class="sub-head"><button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button><h1 class="sub-title">习惯详情</h1></header>
        <div class="empty-card">这个习惯不存在或已被删除。<button type="button" class="btn btn-soft btn-sm" data-action="nav" data-tab="checkin">回到打卡</button></div>
      </div>`;
    }
    const paused = isPausedOn(habit, TODAY);
    const done = habit.checkins.has(TODAY);
    const freqText = habit.frequency === 'weekly' ? `每周 ${habit.weeklyTarget} 次` : '每天';
    const weekly = habit.frequency === 'weekly';
    let stats;
    if (weekly) {
      const wi = weeklyWeekInfo(habit, CURRENT_WEEK);
      stats = `<div class="stat-item"><div class="stat-value">${currentWeeklyStreak(habit)}<small>周</small></div><div class="stat-label">当前连续</div></div>
        <div class="stat-item"><div class="stat-value">${longestWeeklyStreak(habit)}<small>周</small></div><div class="stat-label">最长连续</div></div>
        <div class="stat-item"><div class="stat-value">${wi.done}<small>/ ${habit.weeklyTarget}</small></div><div class="stat-label">本周进度</div></div>`;
    } else {
      const rate = monthlyRate(habit);
      stats = `<div class="stat-item"><div class="stat-value">${currentDailyStreak(habit)}<small>天</small></div><div class="stat-label">当前连续</div></div>
        <div class="stat-item"><div class="stat-value">${longestDailyStreak(habit)}<small>天</small></div><div class="stat-label">最长连续</div></div>
        <div class="stat-item"><div class="stat-value">${rate === null ? '—' : rate}${rate === null ? '' : '<small>%</small>'}</div><div class="stat-label">本月完成率</div></div>`;
    }
    const wi = weekly ? weeklyWeekInfo(habit, CURRENT_WEEK) : null;
    const weeklyArchived = !!(weekly && wi && wi.achieved && !done);
    let action;
    if (paused) {
      action = `<button type="button" class="btn btn-primary" data-action="toggle-pause" data-id="${esc(habit.id)}">${ic('play-zx')} 恢复打卡</button>`;
    } else if (weeklyArchived) {
      action = `<button type="button" class="btn btn-soft" disabled>${ic('check')} 本周已达标</button>`;
    } else {
      action = `<button type="button" class="btn ${done ? 'btn-success-soft' : 'btn-primary'}" data-action="toggle-check" data-habit="${esc(habit.id)}" aria-pressed="${done}">${ic('check')} ${done ? '今日已打卡' : '今日打卡'}</button>`;
    }
    const note = paused
      ? '暂停期间不要求打卡，连续记录保留，暂停日不计入本月完成率。'
      : weeklyArchived
        ? `本周 ${wi.done} / ${habit.weeklyTarget} 已达标，余下日子可自由安排；仍可从上方撤销今天的打卡。`
        : done ? '今天的这一次已经记下了。' : '完成后点一下，连续记录会接上。';
    return `<div class="page page-sub zx-page">
      <header class="sub-head">
        <button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button>
        <h1 class="sub-title">习惯详情</h1>
        <span class="spacer"></span>
        <button type="button" class="btn btn-soft btn-sm sub-action" data-action="edit-habit" data-id="${esc(habit.id)}">编辑</button>
        ${paused ? '<span class="pill pill-muted">已暂停</span>' : ''}
      </header>
      <section class="habit-hero ${paused ? 'is-paused' : ''}">
        <div class="habit-hero-head">
          <span class="habit-ico lg ${done ? 'is-orange' : paused ? 'is-neutral' : 'is-blue'}">${ic(zxHabitIcon(habit))}</span>
          <div class="habit-hero-titles">
            <p class="habit-hero-type">${esc(freqText)}${paused ? ' · 已暂停' : ''}</p>
            <h2 class="habit-hero-title">${esc(habit.name)}</h2>
          </div>
        </div>
        <div class="habit-hero-actions">${action}</div>
        <p class="habit-hero-note">${esc(note)}</p>
      </section>
      <div class="stat-row detail-stats">${stats}</div>
      ${renderHabitRecord(habit, done, paused)}
      <section class="section">
        ${sectionHead('本月打卡', `${TODAY_MONTH}月`)}
        ${renderHabitMonth(habit)}
      </section>
      ${renderPatchCard(habit)}
      <section class="section">
        ${sectionHead('管理', '')}
        <div class="card manage-card">
          <button type="button" class="manage-row" data-action="toggle-pause" data-id="${esc(habit.id)}">
            <span class="manage-ico">${ic(paused ? 'play-zx' : 'pause-zx')}</span>
            <span class="row-main"><b>${paused ? '恢复打卡' : '暂停打卡'}</b><small>${paused ? '恢复后今天重新计入应完成项' : '暂停期间不要求打卡，连续记录保留'}</small></span>
            ${ic('chevron-right', 'chev')}
          </button>
          <button type="button" class="manage-row danger" data-action="delete-habit" data-id="${esc(habit.id)}">
            <span class="manage-ico">${ic('trash-zx')}</span>
            <span class="row-main"><b>删除习惯</b><small>删除后可撤销；打卡记录一并移除</small></span>
            ${ic('chevron-right', 'chev')}
          </button>
        </div>
        <p class="patch-note">补卡与暂停只影响这一个习惯的连续记录；补卡次数按自然月计算。</p>
      </section>
    </div>`;
  }

  // ---------- 事件详情 ----------

  function infoRow(icon, label, value) {
    return `<div class="info-row"><span class="info-ico">${ic(icon)}</span><span class="info-body"><p class="info-label">${esc(label)}</p><p class="info-value">${esc(value)}</p></span></div>`;
  }

  function renderEventDetail() {
    const ev = state.subpage && state.subpage.type === 'event' ? findEvent(state.subpage.id) : null;
    if (!ev) {
      return `<div class="page page-sub">
        <header class="sub-head"><button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button><h1 class="sub-title">安排详情</h1></header>
        <div class="empty-card">这个安排不存在或已被删除。</div>
      </div>`;
    }
    const meta = typeMeta(ev.type);
    const done = isDoneEvent(ev);
    const doneAtLabel = done ? fmtDoneAt(ev.doneAt) : '';
    const canComplete = ev.type === 'deadline' || ev.type === 'project';
    let isOverdue = false;
    let typeLabel = meta.label;
    let countHtml = '';
    let dateLine = '';
    let progressHtml = '';
    let rows = [];

    if (ev.type === 'exam') {
      const diff = dayNum(ev.date) - dayNum(TODAY);
      if (diff < 0) countHtml = '<span class="detail-count is-phrase"><b>已结束</b></span>';
      else if (diff === 0) countHtml = '<span class="detail-count is-phrase"><b>就是今天</b></span>';
      else countHtml = `<span class="detail-count">还有 <b>${diff}</b> 天</span>`;
      dateLine = `${fmtShortDate(ev.date)} · ${WEEKDAYS[weekdayISO(ev.date)]} ${ev.startTime || '09:00'}`;
      rows.push({ icon: 'clock-zx', label: '考试时间', value: dateLine });
      if (ev.location) rows.push({ icon: 'pin-zx', label: '考试地点', value: ev.location });
      if (ev.note) rows.push({ icon: 'pen-zx', label: '备注', value: ev.note });
    } else if (ev.type === 'deadline') {
      const info = deadlineInfo(dateTimeFrom(ev.date, ev.time || '23:59'));
      isOverdue = !done && info.overdue;
      if (done) countHtml = '<span class="detail-count is-phrase"><b>已完成</b></span>';
      else if (info.overdue) countHtml = `<span class="detail-count is-overdue">${info.html}</span>`;
      else countHtml = `<span class="detail-count">${info.html}</span>`;
      dateLine = `${fmtShortDate(ev.date)} · ${WEEKDAYS[weekdayISO(ev.date)]} ${ev.time || '23:59'}`;
      rows.push({ icon: 'clock-zx', label: '截止时间', value: dateLine });
      if (done) rows.push({ icon: 'check-circle-zx', label: '完成时间', value: doneAtLabel });
      if (ev.note) rows.push({ icon: 'pen-zx', label: '备注', value: ev.note });
    } else if (ev.type === 'project') {
      const p = projectProgress(ev);
      const overdueDays = Math.max(1, dayNum(TODAY) - dayNum(ev.end));
      isOverdue = !done && ev.end < TODAY;
      if (done) {
        countHtml = '<span class="detail-count is-phrase"><b>已完成</b></span>';
      } else if (isOverdue) {
        countHtml = `<span class="detail-count is-overdue">已逾期 <b>${overdueDays}</b> 天</span>`;
      } else if (p.status === 'future') {
        const wait = dayNum(ev.start) - dayNum(TODAY);
        countHtml = `<span class="detail-count">还有 <b>${wait}</b> 天开始</span>`;
      } else {
        countHtml = `<span class="detail-count">第 <b>${p.dayX}</b> 天 <span>/ 共 ${p.total} 天</span></span>`;
      }
      dateLine = `${fmtDateRange(ev.start, ev.end)} · 共 ${p.total} 天`;
      const footText = done ? '已完成' : isOverdue ? `已逾期 ${overdueDays} 天` : p.status === 'future' ? `距开始 ${dayNum(ev.start) - dayNum(TODAY)} 天` : (p.remaining === 0 ? '今天截止' : `剩余 ${p.remaining} 天`);
      progressHtml = `<div class="detail-progress"><span class="progress"><span style="width:${p.pct}%"></span></span><div class="project-foot"><span>${esc(footText)}</span><span>${p.pct}%</span></div></div>`;
      rows.push({ icon: 'cal-zx', label: '开始日期', value: fmtShortDate(ev.start) + ' · ' + WEEKDAYS[weekdayISO(ev.start)] });
      rows.push({ icon: 'cal-zx', label: '结束日期', value: fmtShortDate(ev.end) + ' · ' + WEEKDAYS[weekdayISO(ev.end)] });
      if (done) rows.push({ icon: 'check-circle-zx', label: '完成时间', value: doneAtLabel });
      if (ev.note) rows.push({ icon: 'pen-zx', label: '备注', value: ev.note });
    } else if (ev.type === 'course') {
      countHtml = `<span class="detail-count is-phrase"><b>${esc('每周' + weekdayShort(ev.weekday))} ${esc(periodLabel(ev))}</b></span>`;
      dateLine = courseWeekLabel(ev);
      rows.push({ icon: 'clock-zx', label: '上课时间', value: `${weekdayLabel(ev.weekday)} ${periodLabel(ev)}（${PERIODS[periodRange(ev)[0]][0]}–${PERIODS[periodRange(ev)[1]][1]}）` });
      rows.push({ icon: 'cal-zx', label: '周次', value: courseWeekLabel(ev) });
      rows.push({ icon: 'pin-zx', label: '教室', value: ev.location || '未填写' });
      if (ev.note) rows.push({ icon: 'pen-zx', label: '备注', value: ev.note });
    } else {
      countHtml = `<span class="detail-count is-phrase"><b>${esc(ev.startTime || '')}${ev.endTime ? ' – ' + esc(ev.endTime) : ''}</b></span>`;
      dateLine = `${fmtShortDate(ev.date)} · ${WEEKDAYS[weekdayISO(ev.date)]}`;
      rows.push({ icon: 'cal-zx', label: '日期', value: dateLine });
      rows.push({ icon: 'clock-zx', label: '时间', value: `${ev.startTime || '—'} – ${ev.endTime || '—'}` });
      if (ev.location) rows.push({ icon: 'pin-zx', label: '地点', value: ev.location });
      if (ev.note) rows.push({ icon: 'pen-zx', label: '备注', value: ev.note });
    }

    const reminderSection = (ev.type === 'exam' || ev.type === 'deadline') && !done
      ? `<section class="detail-section">
          <div class="section-head"><h2>提醒</h2><span class="section-meta">到点提醒</span></div>
          <div class="card reminder-card">${reminderEditorHTML('event', ev.reminders, '页面打开期间，到点会发出系统通知；未授权时改用页面内提醒。')}${notificationState() === 'default' && (ev.reminders || []).length ? `<button type="button" class="btn btn-soft btn-sm reminder-cta" data-action="enable-notifications">${ic('bell-zx')} 开启系统通知</button>` : ''}${notificationState() === 'denied' ? '<p class="form-hint">通知已被浏览器阻止，当前使用页面内提醒；可在网站设置中允许通知后刷新。</p>' : ''}</div>
        </section>`
      : '';

    const doneAction = canComplete
      ? `<button type="button" class="btn ${done ? 'btn-ghost' : 'btn-primary'} btn-block" data-action="toggle-done" data-id="${esc(ev.id)}">${ic(done ? 'undo-zx' : 'check')} ${done ? '标记未完成' : '标记已完成'}</button>`
      : '';

    return `<div class="page page-sub zx-page">
      <header class="sub-head">
        <button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button>
        <h1 class="sub-title">${esc(meta.detailTitle)}</h1>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm sub-action" data-action="edit-event" data-id="${esc(ev.id)}">${ic('pen-zx')} 编辑</button>
      </header>
      <section class="detail-hero type-${ev.type} ${done ? 'is-done' : ''} ${isOverdue ? 'is-overdue' : ''}">
        <span class="detail-type"><span class="type-dot ${ev.type}"></span>${esc(typeLabel)}${done ? ' · 已完成' : isOverdue ? ' · 已逾期' : ''}</span>
        <h2 class="detail-title">${esc(ev.title)}</h2>
        ${countHtml}
        <div class="detail-date">${ic('clock-zx')}<span>${esc(dateLine)}</span></div>
        ${progressHtml}
      </section>
      <div class="card info-card">${rows.map((r) => infoRow(r.icon, r.label, r.value)).join('')}</div>
      ${reminderSection}
      ${doneAction}
      <button type="button" class="btn btn-danger btn-block detail-delete" data-action="delete-event" data-id="${esc(ev.id)}">${ic('trash-zx')} 删除${esc(meta.deleteLabel)}</button>
    </div>`;
  }

  // ---------- 我的 ----------

  function computeBadges() {
    const total = totalCheckins();
    const maxDaily = longestStreakOverall();
    return [
      { id: 'first', name: '初日', icon: 'leaf-zx', desc: '完成第一次打卡', unlocked: total > 0 },
      { id: 'week', name: '七日', icon: 'flame-zx', desc: '连续打卡 7 天', unlocked: maxDaily >= 7 },
      { id: 'full', name: '全勤日', icon: 'check-circle-zx', desc: '每日习惯全完成，周目标本周达标', unlocked: state.perfectDays.size > 0 },
      { id: 'month', name: '月满', icon: 'moon-zx', desc: '单月完成率达到 100%', unlocked: hasPerfectMonth() },
      { id: 'twentyone', name: '廿一', icon: 'award-zx', desc: '连续打卡 21 天', unlocked: maxDaily >= 21 },
      { id: 'hundred', name: '百日', icon: 'trophy-zx', desc: '连续打卡 100 天', unlocked: maxDaily >= 100 },
    ];
  }

  function renderHeatmap() {
    const year = TODAY_YEAR;
    const month = TODAY_MONTH;
    const firstISO = `${year}-${pad2(month)}-01`;
    const offset = weekdayMon(firstISO) - 1;
    const daysInMonth = new Date(year, month, 0).getDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    const earliest = state.habits.length ? state.habits.reduce((min, h) => (h.createdAt < min ? h.createdAt : min), TODAY) : null;
    let cells = '';
    for (let i = 0; i < total; i++) {
      if (i < offset || i >= offset + daysInMonth) { cells += '<div class="heat-cell blank"></div>'; continue; }
      const day = i - offset + 1;
      const iso = `${year}-${pad2(month)}-${pad2(day)}`;
      const future = iso > TODAY;
      const na = !earliest || iso < earliest;
      let count = 0;
      if (!future && !na) {
        for (const h of state.habits) {
          if (h.createdAt <= iso && h.checkins.has(iso)) count += 1;
        }
      }
      const level = Math.min(4, count);
      const cls = ['heat-cell', future ? 'future' : '', na ? 'na' : '', count > 0 ? `l${level}` : '', iso === TODAY ? 'today' : ''].filter(Boolean).join(' ');
      const title = future ? `${fmtMD(iso)} · 未到` : na ? `${fmtMD(iso)} · 暂无记录` : `${fmtMD(iso)} · ${count} 项打卡`;
      cells += `<div class="${cls}" title="${esc(title)}">${day}</div>`;
    }
    let monthTotal = 0;
    for (const h of state.habits) {
      for (const d of h.checkins) if (d.startsWith(`${year}-${pad2(month)}`)) monthTotal += 1;
    }
    return { html: cells, monthTotal };
  }

  function renderOnboarding() {
    return `<div class="page onboarding-page zx-page">
      <div class="onboarding-top">
        <div class="ob-brand">
          <span class="ob-wordmark">朝夕<i class="ob-sun-dot" aria-hidden="true"></i></span>
          <span class="ob-en">ZHAOXI · 日程打卡</span>
        </div>
        <h1 class="onboarding-tagline">把要紧的事，<br>放在看得见的地方。</h1>
        <span class="zx-underline ob-line" aria-hidden="true"></span>
        <p class="onboarding-desc">考试、截止、课表和每天的小事，安静地记在一处；数据只保存在这台设备里。</p>
      </div>

      <ul class="onboarding-points">
        <li><span class="ob-ico is-orange">${ic('cal-zx')}</span><div><b>安排与倒计时</b><small>考试、截止、持续任务与每周课表，打开就能看清轻重。</small></div></li>
        <li><span class="ob-ico is-blue">${ic('check-circle-zx')}</span><div><b>每天一点小事</b><small>每天或每周 N 次，支持暂停和补卡，按你的节奏来。</small></div></li>
        <li><span class="ob-ico is-neutral">${ic('db-zx')}</span><div><b>只属于这台设备</b><small>不需要账号，不上传；随时导出备份，换机再导入。</small></div></li>
      </ul>

      <div class="onboarding-actions">
        <button type="button" class="btn btn-primary btn-block ob-primary" data-action="start-sample">载入示例数据</button>
        <button type="button" class="btn btn-ghost btn-block ob-secondary" data-action="start-blank">从空白开始</button>
        <button type="button" class="onboarding-import" data-action="import-data">导入已有备份</button>
        <input type="file" id="import-file-welcome" class="visually-hidden" data-import-file accept="application/json,.json" aria-label="选择备份文件">
      </div>
      <p class="onboarding-foot">之后可在「我的 → 数据与备份」随时导出、导入或重置。</p>
    </div>`;
  }

  function renderMe() {
    const total = totalCheckins();
    const longest = longestStreakOverall();
    const rate = overallMonthRate();
    const heat = renderHeatmap();
    const badges = computeBadges();
    const unlockedCount = badges.filter((b) => b.unlocked).length;
    const themeOpts = [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']];
    return `<div class="page zx-page">
      <header class="zx-page-head">
        <div class="zx-page-head-main">
          <h1 class="zx-title">我的</h1>
          <span class="zx-underline" aria-hidden="true"></span>
          <p class="zx-sub">把要紧的事，放在看得见的地方</p>
        </div>
        <span class="local-chip me-chip"><span class="type-dot success"></span>纯本地</span>
      </header>

      <section class="section me-tools-first">
        ${sectionHead('常用工具', '')}
        <div class="card settings-card zx-tool-card">
          <button type="button" class="setting-row" data-action="open-settings">
            <span class="setting-ico is-orange">${ic('bell-zx')}</span>
            <span class="row-main"><b>提醒设置</b><small>考试与截止提醒 · 每日打卡 · 免打扰</small></span>
            ${ic('chevron-right', 'chev')}
          </button>
          <div class="setting-row setting-row-theme">
            <span class="setting-ico is-blue">${ic('palette-zx')}</span>
            <span class="row-main"><b>外观主题</b><small>浅灰白晨光或深色夜间</small></span>
            <div class="seg me-theme-seg" role="group" aria-label="外观主题">${themeOpts.map(([v, l]) => `<button type="button" class="${state.theme === v ? 'active' : ''}" data-action="set-theme" data-pref="${v}" aria-pressed="${state.theme === v}">${l}</button>`).join('')}</div>
          </div>
          <button type="button" class="setting-row" data-action="open-data">
            <span class="setting-ico is-neutral">${ic('db-zx')}</span>
            <span class="row-main"><b>数据与备份</b><small>${esc(storageLabel())} · 导出 / 导入 / 重置</small></span>
            ${ic('chevron-right', 'chev')}
          </button>
          <!-- 天气显示开关预留（默认关闭）：本期不接定位与天气 API -->
          <div class="setting-row">
            <span class="setting-ico is-neutral">${ic('sun-zx')}</span>
            <span class="row-main"><b>天气显示</b><small>暂未开启 · 预留开关，不获取定位</small></span>
            <button type="button" class="switch" role="switch" aria-checked="false" aria-label="天气显示（暂未开启）" data-action="toggle-weather-placeholder"></button>
          </div>
        </div>
      </section>

      <section class="section">
        ${sectionHead('打卡概览', '截至今天')}
        <div class="stat-row">
          <div class="stat-item"><div class="stat-value">${total}<small>次</small></div><div class="stat-label">累计打卡</div></div>
          <div class="stat-item"><div class="stat-value">${longest}<small>天</small></div><div class="stat-label">最长连续</div></div>
          <div class="stat-item"><div class="stat-value">${rate === null ? '—' : rate}${rate === null ? '' : '<small>%</small>'}</div><div class="stat-label">本月完成率</div></div>
        </div>
      </section>

      <section class="section">
        ${sectionHead('本月记录', `共 ${heat.monthTotal} 次`)}
        <div class="card heat-card">
          <div class="heat-weekdays"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
          <div class="heat-grid">${heat.html}</div>
          <div class="heat-legend"><span>少</span><i class="lg0"></i><i class="lg1"></i><i class="lg2"></i><i class="lg3"></i><i class="lg4"></i><span>多</span></div>
        </div>
      </section>

      <section class="section">
        ${sectionHead('徽章', `${unlockedCount} / ${badges.length}`)}
        <div class="badge-grid">${badges.map((b) => `<div class="badge-card ${b.unlocked ? 'unlocked' : 'locked'}">
          <span class="badge-ico">${ic(b.icon)}</span>
          <span class="badge-body"><p class="badge-name">${esc(b.name)}</p><p class="badge-desc">${esc(b.desc)}</p><p class="badge-state">${b.unlocked ? '已点亮' : '未解锁'}</p></span>
        </div>`).join('')}</div>
      </section>

      <p class="page-foot">朝夕 · 纯本地日程与打卡<br>无需登录，不上传数据，支持导出与导入备份</p>
    </div>`;
  }

  // ---------- 提醒设置 ----------

  function renderSettings() {
    const s = state.settings;
    const nState = notificationState();
    const nText = {
      granted: '已开启。页面打开期间，到点会发出系统通知。',
      default: '未开启。授权后可在页面打开期间收到系统通知。',
      denied: '已被浏览器阻止。请在网站设置中允许通知后刷新页面。',
      unsupported: '当前浏览器不支持系统通知，将使用页面内提醒。',
    }[nState];
    return `<div class="page page-sub zx-page">
      <header class="sub-head">
        <button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button>
        <h1 class="sub-title">提醒设置</h1>
        <span class="spacer"></span>
      </header>
      <div class="note-card">${ic('bell-zx')}<p>以下设置决定提醒何时出现。考试与截止提醒会按设置的时间发出系统通知或页面内提醒；每日打卡与免打扰在页面打开期间生效。</p></div>

      <section class="card setting-block notify-block">
        <div class="setting-block-head"><div><h2>系统通知</h2><p>页面打开期间，到点会通过系统通知提醒你；未授权或不支持时，改用页面内提醒。</p></div></div>
        <div class="notify-state notify-${nState}">${ic('bell-zx')}<span>${esc(nText)}</span></div>
        <div class="notify-actions">
          ${nState === 'default' ? `<button type="button" class="btn btn-primary btn-sm" data-action="enable-notifications">${ic('bell-zx')} 开启系统通知</button>` : ''}
          ${nState === 'granted' ? `<button type="button" class="btn btn-soft btn-sm" data-action="test-notification">${ic('bell-zx')} 发送测试通知</button>` : ''}
          ${nState === 'denied' || nState === 'unsupported' ? `<button type="button" class="btn btn-soft btn-sm" data-action="refresh-notifications">${ic('refresh-zx')} 重新检测</button>` : ''}
        </div>
        <p class="reminder-hint">关闭页面或设备后不会触发：当前是纯本地 PWA，不连接服务器，也没有后台推送。若要彻底的后台定时提醒，后续需用原生壳（如 Capacitor）重新打包。</p>
      </section>

      <section class="card setting-block">
        <div class="setting-block-head"><div><h2>考试默认提醒</h2><p>新考试会默认带上这些提醒，创建后仍可单独调整。</p></div></div>
        ${reminderEditorHTML('exam-default', s.examReminders, '默认：前一天 20:00、当天 07:30。只有之后新建的考试会继承这里的修改。')}
      </section>

      <section class="card setting-block">
        <div class="setting-block-head"><div><h2>截止默认提醒</h2><p>新截止任务会默认带上这些提醒，创建后仍可单独调整。</p></div></div>
        ${reminderEditorHTML('deadline-default', s.deadlineReminders, '默认：提前 1 天 20:00、提前 1 小时。只有之后新建的截止任务会继承这里的修改。')}
      </section>

      <section class="card setting-block">
        <div class="switch-row">
          <div class="switch-body"><p class="switch-title">每日打卡提醒</p><p class="switch-sub">默认关闭；开启后每天在固定时间提醒你完成打卡。</p></div>
          <button type="button" class="switch ${s.dailyReminder.enabled ? 'on' : ''}" role="switch" aria-checked="${s.dailyReminder.enabled}" aria-label="每日打卡提醒" data-action="toggle-daily-reminder"></button>
        </div>
        ${s.dailyReminder.enabled ? `<div class="setting-inline-row"><span>提醒时间</span><input type="time" class="time-input" value="${esc(s.dailyReminder.time)}" data-setting="daily-time" aria-label="每日打卡提醒时间"></div>` : ''}
        <p class="reminder-hint">开启后，每天到点且还有未完成的习惯时会提醒；当天全部完成则不打扰。</p>
      </section>

      <section class="card setting-block">
        <div class="switch-row">
          <div class="switch-body"><p class="switch-title">免打扰时段</p><p class="switch-sub">以下时段内不发送提醒。默认 23:00 – 07:00。</p></div>
          <button type="button" class="switch ${s.quiet.enabled ? 'on' : ''}" role="switch" aria-checked="${s.quiet.enabled}" aria-label="免打扰时段" data-action="toggle-quiet"></button>
        </div>
        ${s.quiet.enabled ? `<div class="setting-inline-row"><span>时段</span><span class="quiet-range"><input type="time" class="time-input" value="${esc(s.quiet.start)}" data-setting="quiet-start" aria-label="免打扰开始时间"><span class="tilde">至</span><input type="time" class="time-input" value="${esc(s.quiet.end)}" data-setting="quiet-end" aria-label="免打扰结束时间"></span></div>` : ''}
        <p class="reminder-hint">免打扰时段内不发送系统通知，也不补发。</p>
      </section>

      <p class="page-foot">提醒时间与开关保存在本机，刷新后仍保留。</p>
    </div>`;
  }

  function renderData() {
    const total = totalCheckins();
    const memory = state.storageMode === 'memory';
    return `<div class="page page-sub zx-page">
      <header class="sub-head">
        <button type="button" class="back-btn" data-action="back" aria-label="返回">${ic('chevron-left')}</button>
        <h1 class="sub-title">数据与备份</h1>
        <span class="spacer"></span>
      </header>
      <div class="note-card">${ic('db-zx')}<p>所有内容保存在这台设备的浏览器里；没有账号，也不会上传。换设备或清理浏览器数据前，请先导出备份。</p></div>

      <section class="card data-block">
        <h2>本机保存</h2>
        <p>当前使用：<b>${esc(storageLabel())}</b>。安排、习惯、打卡记录、每日备注与提醒设置会自动保存。</p>
        ${memory ? `<p class="data-warn">${ic('bell-zx')} 当前浏览器未能写入本机存储；关闭页面后数据会丢失，请尽快导出备份，或在浏览器允许站点存储后刷新重试。</p>` : `<p class="muted">数据只保存在此浏览器中；清除浏览器站点数据会一并清空。</p>`}
      </section>

      <section class="card data-block">
        <h2>备份与迁移</h2>
        <button type="button" class="data-row data-row-action" data-action="export-data">
          <span class="zx-row-ico is-orange">${ic('download-zx')}</span>
          <div class="data-row-main"><b>导出备份</b><small>JSON 文件，包含安排、习惯、打卡与设置</small></div>
          <span class="row-arrow">${ic('chevron-right')}</span>
        </button>
        <button type="button" class="data-row data-row-action" data-action="import-data">
          <span class="zx-row-ico is-blue">${ic('upload-zx')}</span>
          <div class="data-row-main"><b>导入备份</b><small>在新手机或清理数据后恢复全部内容</small></div>
          <span class="row-arrow">${ic('chevron-right')}</span>
        </button>
        <input type="file" id="import-file" class="visually-hidden" data-import-file accept="application/json,.json" aria-label="选择备份文件">
        <p class="muted">备份文件只在你自己的设备上生成与保存，不经过任何服务器。导入会替换当前全部内容。</p>
      </section>

      <section class="card data-block">
        <h2>当前数据</h2>
        <div class="data-count"><span>安排</span><span><b>${state.events.length}</b> 项</span></div>
        <div class="data-count"><span>习惯</span><span><b>${state.habits.length}</b> 个</span></div>
        <div class="data-count"><span>打卡记录</span><span><b>${total}</b> 次</span></div>
      </section>

      <div class="data-actions">
        <button type="button" class="btn btn-ghost btn-block" data-action="reset-demo">${ic('refresh-zx')} 重置为示例数据</button>
        <button type="button" class="btn btn-danger-ghost btn-block" data-action="clear-data">${ic('trash-zx')} 清空全部数据</button>
      </div>
      <p class="muted data-foot-note">重置示例与清空全部都会替换当前内容，且不可撤销；操作前建议先导出备份。</p>
      <p class="page-foot">朝夕 · 纯本地日程与打卡<br>备份文件由你自行保管</p>
    </div>`;
  }

  // ---------- 新建安排 / 新建习惯（底部抽屉） ----------

  function fieldText(label, id, field, value, placeholder, extra = '') {
    return `<div class="field"><label for="${id}">${esc(label)}</label><input id="${id}" type="text" data-field="${field}" value="${esc(value)}" placeholder="${esc(placeholder || '')}" maxlength="80" autocomplete="off" ${extra}></div>`;
  }

  function fieldDate(label, id, field, value) {
    return `<div class="field"><label for="${id}">${esc(label)}</label><input id="${id}" type="date" data-field="${field}" value="${esc(value)}"></div>`;
  }

  function fieldTime(label, id, field, value) {
    return `<div class="field"><label for="${id}">${esc(label)}</label><input id="${id}" type="time" data-field="${field}" value="${esc(value)}"></div>`;
  }

  function fieldSelect(label, id, field, options, selected) {
    const opts = options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(selected) ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<div class="field"><label for="${id}">${esc(label)}</label><div class="select-wrap"><select id="${id}" data-field="${field}">${opts}</select></div></div>`;
  }

  function fieldTextarea(label, id, field, value, placeholder) {
    return `<div class="field"><label for="${id}">${esc(label)}</label><textarea id="${id}" data-field="${field}" placeholder="${esc(placeholder || '')}" maxlength="300">${esc(value)}</textarea></div>`;
  }

  function renderEventSheet() {
    const d = state.eventDraft;
    if (!d) return '';
    const t = d.type;
    const editing = !!d.editingId;
    const titleCfg = {
      exam: ['考试名称', '如：概率论 期末考试'],
      deadline: ['任务名称', '如：英语作文二稿'],
      project: ['任务名称', '如：课程设计：图书管理系统'],
      course: ['课程名称', '如：高等数学'],
      schedule: ['日程名称', '如：小组讨论'],
    }[t];
    const typeChips = NEW_TYPE_ORDER.map((x) => {
      const locked = editing && x !== t;
      return `<button type="button" class="${t === x ? 'active' : ''} ${editing ? 'editing' : ''}" data-action="new-type" data-type="${x}" aria-pressed="${t === x}" ${locked ? 'disabled aria-disabled="true" title="编辑时不能更改类型"' : ''}><span class="type-dot ${x}"></span>${typeMeta(x).short}</button>`;
    }).join('');
    let fields = '';
    const reminderHint = '到点后发出系统通知；未授权时改用页面内提醒，需保持页面打开。';
    const editHint = editing ? '<p class="form-hint edit-hint">正在编辑已有安排；修改会保留它的提醒设置与完成状态。</p>' : '';

    if (t === 'exam') {
      fields = `<div class="form-row two">${fieldDate('考试日期', 'f-date', 'date', d.date)}${fieldTime('开始时间', 'f-time', 'startTime', d.startTime)}</div>
        ${fieldText('考试地点', 'f-loc', 'location', d.location, '如：教二 105')}
        <div class="reminder-field"><span class="field-label">提醒</span>${reminderEditorHTML('draft', d.reminders, reminderHint)}</div>
        ${fieldTextarea('备注', 'f-note', 'note', d.note, '闭卷 / 可带计算器 / 考场要求…')}`;
    } else if (t === 'deadline') {
      fields = `<div class="form-row two">${fieldDate('截止日期', 'f-date', 'date', d.date)}${fieldTime('截止时间', 'f-time', 'time', d.time)}</div>
        <div class="reminder-field"><span class="field-label">提醒</span>${reminderEditorHTML('draft', d.reminders, reminderHint)}</div>
        ${fieldTextarea('备注', 'f-note', 'note', d.note, '课程 / 提交方式 / 要求…')}`;
    } else if (t === 'project') {
      fields = `<div class="form-row two">${fieldDate('开始日期', 'f-start', 'start', d.start)}${fieldDate('结束日期', 'f-end', 'end', d.end)}</div>
        <p class="form-hint">进度按起止日期自动计算：第 X 天 / 共 Y 天。</p>
        ${fieldTextarea('备注', 'f-note', 'note', d.note, '目标 / 检查节点 / 备注…')}`;
    } else if (t === 'schedule') {
      fields = `${fieldDate('日期', 'f-date', 'date', d.date)}
        <div class="form-row two">${fieldTime('开始时间', 'f-time', 'startTime', d.startTime)}${fieldTime('结束时间', 'f-endtime', 'endTime', d.endTime)}</div>
        ${fieldText('地点', 'f-loc', 'location', d.location, '如：图书馆研讨室 3')}
        ${fieldTextarea('备注', 'f-note', 'note', d.note, '带上什么 / 和谁见面…')}`;
    } else if (t === 'course') {
      const weekOpts = [];
      for (let w = 1; w <= TOTAL_WEEKS; w++) weekOpts.push({ value: w, label: `第 ${w} 周` });
      const periodOpts = [];
      for (let p = 1; p <= 8; p++) periodOpts.push({ value: p, label: `第 ${p} 节（${PERIODS[p][0]}）` });
      const dayOpts = [];
      for (let wd = 1; wd <= 7; wd++) dayOpts.push({ value: wd, label: weekdayLabel(wd) });
      const parityOpts = [{ value: 'all', label: '每周' }, { value: 'odd', label: '单周' }, { value: 'even', label: '双周' }];
      fields = `<div class="form-row two">${fieldSelect('星期', 'f-weekday', 'weekday', dayOpts, d.weekday)}${fieldSelect('单双周', 'f-parity', 'parity', parityOpts, d.parity)}</div>
        <div class="form-row two">${fieldSelect('开始节', 'f-startp', 'startPeriod', periodOpts, d.startPeriod)}${fieldSelect('结束节', 'f-endp', 'endPeriod', periodOpts, d.endPeriod)}</div>
        <div class="form-row two">${fieldSelect('开始周', 'f-startw', 'startWeek', weekOpts, d.startWeek)}${fieldSelect('结束周', 'f-endw', 'endWeek', weekOpts, d.endWeek)}</div>
        ${fieldText('教室', 'f-loc', 'location', d.location, '如：教二 201')}
        <p class="form-hint">课程会按“起止周 + 单双周”出现在课表和月历中；第 1–18 周。</p>
        ${fieldTextarea('备注', 'f-note', 'note', d.note, '任课老师 / 考核方式…')}`;
    }

    return `<div class="sheet-layer">
      <button type="button" class="sheet-backdrop" data-action="close-sheet" aria-label="${editing ? '关闭编辑安排' : '关闭新建安排'}"></button>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div class="sheet-handle"></div>
        <header class="sheet-head"><h2 class="sheet-title" id="sheet-title">${editing ? '编辑安排' : '新建安排'}</h2><button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${ic('x')}</button></header>
        <form class="sheet-form" id="event-form" novalidate>
          <div class="sheet-body">
            <div class="type-seg" role="group" aria-label="安排类型">${typeChips}</div>
            ${editHint}
            <div class="form-grid">
              ${fieldText(titleCfg[0], 'f-title', 'title', d.title, titleCfg[1])}
              ${fields}
            </div>
          </div>
          <div class="sheet-footer">
            <p class="form-error" id="sheet-error" role="alert">${esc(state.sheetError || '')}</p>
            <div class="footer-btns"><button type="button" class="btn btn-ghost" data-action="close-sheet">取消</button><button type="submit" class="btn btn-primary">${editing ? '保存修改' : '添加安排'}</button></div>
          </div>
        </form>
      </section>
    </div>`;
  }

  function renderHabitSheet() {
    const d = state.habitDraft;
    if (!d) return '';
    const editing = !!d.editingId;
    const iconBtns = HABIT_ICONS.map((it) => `<button type="button" class="icon-pick ${d.icon === it.id ? 'active' : ''}" data-action="habit-icon" data-icon="${it.id}" aria-label="${esc(it.label)}" aria-pressed="${d.icon === it.id}">${ic(zxLegacyIcon(it.id))}</button>`).join('');
    return `<div class="sheet-layer">
      <button type="button" class="sheet-backdrop" data-action="close-sheet" aria-label="${editing ? '关闭编辑习惯' : '关闭新建习惯'}"></button>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div class="sheet-handle"></div>
        <header class="sheet-head"><h2 class="sheet-title" id="sheet-title">${editing ? '编辑习惯' : '新建习惯'}</h2><button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${ic('x')}</button></header>
        <form class="sheet-form" id="habit-form" novalidate>
          <div class="sheet-body">
            <div class="field"><label for="h-name">习惯名称</label><input id="h-name" type="text" data-hfield="name" value="${esc(d.name)}" placeholder="如：每天背单词 30 分钟" maxlength="30" autocomplete="off"></div>
            <div class="field"><span class="field-label">图标</span><div class="icon-picker">${iconBtns}</div></div>
            <div class="field">
              <span class="field-label">频率</span>
              <div class="seg" role="group" aria-label="习惯频率">
                <button type="button" class="${d.freq === 'daily' ? 'active' : ''}" data-action="habit-freq" data-freq="daily" aria-pressed="${d.freq === 'daily'}">每天</button>
                <button type="button" class="${d.freq === 'weekly' ? 'active' : ''}" data-action="habit-freq" data-freq="weekly" aria-pressed="${d.freq === 'weekly'}">每周</button>
              </div>
              ${d.freq === 'weekly' ? `<div class="freq-row"><span>每周</span><span class="select-wrap"><select data-hfield="weeklyTarget" aria-label="每周次数">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${Number(d.weeklyTarget) === n ? 'selected' : ''}>${n} 次</option>`).join('')}</select></span><span>，按自然周统计</span></div>` : ''}
            </div>
            <p class="form-hint">${editing ? '修改名称、图标或频率不会清除已有打卡与记录。' : '每天固定或每周 N 次；可暂停，可补卡（最近 7 天、每月 3 次）。'}</p>
          </div>
          <div class="sheet-footer">
            <p class="form-error" id="sheet-error" role="alert">${esc(state.sheetError || '')}</p>
            <div class="footer-btns"><button type="button" class="btn btn-ghost" data-action="close-sheet">取消</button><button type="submit" class="btn btn-primary">${editing ? '保存修改' : '创建习惯'}</button></div>
          </div>
        </form>
      </section>
    </div>`;
  }

  function renderSheet() {
    if (!state.sheet) { sheetRoot.innerHTML = ''; return; }
    if (state.sheet.type === 'new-event') sheetRoot.innerHTML = renderEventSheet();
    else if (state.sheet.type === 'new-habit') sheetRoot.innerHTML = renderHabitSheet();
    else sheetRoot.innerHTML = '';
  }

  // ---------- Toast ----------

  function renderToast() {
    if (!state.toast) { toastRoot.innerHTML = ''; return; }
    const t = state.toast;
    toastRoot.innerHTML = `<div class="toast" role="status">${ic(t.icon || 'check', 'toast-ico')}<span class="toast-msg">${esc(t.message)}</span>${t.action ? `<button type="button" class="toast-action" data-action="toast-action">${esc(t.action)}</button>` : ''}</div>`;
  }

  function hideToast() {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    state.toast = null;
    renderToast();
  }

  function showToast(message, opts = {}) {
    const id = ++toastSeq;
    state.toast = { id, message, action: opts.action || null, icon: opts.icon || 'check', onClick: typeof opts.onClick === 'function' ? opts.onClick : null };
    renderToast();
    if (toastTimer) clearTimeout(toastTimer);
    const duration = opts.duration || (opts.action ? 5000 : 3200);
    toastTimer = setTimeout(() => {
      if (state.toast && state.toast.id === id) {
        state.toast = null;
        toastTimer = null;
        renderToast();
      }
    }, duration);
  }

  function handleToastAction() {
    const t = state.toast;
    if (!t) return;
    hideToast();
    if (t.onClick) t.onClick();
  }

  // ==========================================================================
  // 交互与动作
  // ==========================================================================

  function resetData() {
    state.events = seedEvents();
    state.habits = seedHabits();
    state.settings = defaultSettings();
    state.patchBudget = {};
    state.perfectDays = new Set();
    state.reminderLog = {};
    state.patchSelection = [];
    state.reminderInputs = {};
    state.justChecked = null;
    state.dayNote = '';
    state.dayNoteDate = TODAY;
    state.installedAt = Date.now();
    state.onboarded = true;
    state.hydrated = true;
    state.recordDraft = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheet = null;
    state.sheetError = '';
    eventSeq = 0;
    habitSeq = 0;
    reminderSeq = 0;
    notifiedReset();
    syncPerfectToday();
  }

  function startBlankState() {
    state.events = [];
    state.habits = [];
    state.settings = defaultSettings();
    state.patchBudget = {};
    state.perfectDays = new Set();
    state.reminderLog = {};
    state.patchSelection = [];
    state.reminderInputs = {};
    state.justChecked = null;
    state.dayNote = '';
    state.dayNoteDate = TODAY;
    state.installedAt = Date.now();
    state.onboarded = true;
    state.hydrated = true;
    state.subpage = null;
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.recordDraft = null;
    state.tab = 'today';
    state.calMonth = { year: TODAY_YEAR, month: TODAY_MONTH - 1 };
    state.selectedDate = TODAY;
    state.timetableWeek = CURRENT_WEEK;
    state.storageMode = detectStorageMode();
    eventSeq = 0;
    habitSeq = 0;
    reminderSeq = 0;
    notifiedReset();
    syncPerfectToday();
  }

  function detectStorageMode() {
    if (idbAvailable()) return 'indexeddb';
    try {
      const k = '__zhaoxi_probe__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return 'local';
    } catch (e) { return 'memory'; }
  }

  function finishOnboarding(mode) {
    hideToast();
    if (mode === 'sample') resetData();
    else startBlankState();
    state.storageMode = state.storageMode || detectStorageMode();
    applyRoute();
    applyTheme();
    render();
    persistNow();
    startReminderScheduler();
    if (mode === 'sample') showToast('已载入示例数据，可在「数据与备份」里随时更换。');
    else showToast('已从空白开始，先记下第一件事吧。');
  }

  function exportData() {
    try {
      const payload = { app: 'zhaoxi', exportedAt: new Date().toISOString(), data: serializeState() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `朝夕-备份-${TODAY}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('已导出备份文件。');
    } catch (e) {
      showToast('导出失败，请重试。');
    }
  }

  function openImportPicker() {
    const input = document.querySelector('[data-import-file]');
    if (input) input.click();
  }

  async function handleImportFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('备份文件过大，无法导入。');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = normalizeData(parsed);
      const wasOnboarding = !state.onboarded;
      applyLoadedData(data, { installedAt: Date.now() });
      state.onboarded = true;
      state.hydrated = true;
      state.storageMode = detectStorageMode();
      state.tab = 'today';
      state.calMonth = { year: TODAY_YEAR, month: TODAY_MONTH - 1 };
      state.selectedDate = TODAY;
      state.timetableWeek = CURRENT_WEEK;
      applyTheme();
      if (wasOnboarding) applyRoute();
      else { state.tab = 'me'; state.subpage = { type: 'data' }; }
      render();
      await persistNow();
      startReminderScheduler();
      showToast(`已导入备份：${state.events.length} 项安排、${state.habits.length} 个习惯。`);
    } catch (e) {
      const msg = e instanceof SyntaxError ? '文件内容无法识别' : (e && e.message ? e.message : '文件内容无法识别');
      showToast(`导入失败：${msg}`);
    }
  }

  async function clearAllData() {
    let ok = false;
    try { ok = window.confirm('清空全部数据？安排、习惯、打卡记录和设置都会被删除，且无法撤销。'); } catch (e) { ok = false; }
    if (!ok) return;
    hideToast();
    startBlankState();
    state.subpage = { type: 'data' };
    state.tab = 'me';
    await clearStoredState();
    state.installedAt = Date.now();
    state.reminderLog = {};
    render();
    await persistNow();
    showToast('已清空全部数据。');
  }

  function goTab(tab) {
    if (!['today', 'calendar', 'checkin', 'me'].includes(tab)) return;
    state.tab = tab;
    state.subpage = null;
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.patchSelection = [];
    render({ scrollTop: true });
  }

  function jumpTo(target) {
    if (!state.onboarded) return;
    switch (target) {
      case 'today': goTab('today'); break;
      case 'checkin': goTab('checkin'); break;
      case 'me': goTab('me'); break;
      case 'calendar':
        state.tab = 'calendar'; state.calendarMode = 'month'; state.subpage = null; state.sheet = null;
        state.selectedDate = TODAY; state.calMonth = { year: TODAY_YEAR, month: TODAY_MONTH - 1 };
        render({ scrollTop: true }); break;
      case 'timetable':
        state.tab = 'calendar'; state.calendarMode = 'timetable'; state.subpage = null; state.sheet = null;
        state.timetableWeek = CURRENT_WEEK;
        render({ scrollTop: true }); break;
      case 'new-event':
        state.tab = 'today'; state.subpage = null; state.sheet = null;
        openNewEvent('deadline', TODAY); break;
      case 'new-habit':
        state.tab = 'checkin'; state.subpage = null; state.sheet = null;
        openNewHabit(); break;
      default: break;
    }
  }

  function openSubpage(sub) {
    state.subpage = sub;
    state.sheet = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.patchSelection = [];
    state.recordDraft = null;
    if (sub.type === 'settings' || sub.type === 'data') state.tab = 'me';
    render();
  }

  function goBack() {
    if (state.subpage) {
      state.subpage = null;
      state.patchSelection = [];
      state.sheet = null;
      state.reminderInputs = {};
      state.recordDraft = null;
      render();
      return;
    }
    if (state.sheet) closeSheet();
  }

  function openEventDetail(id) {
    const ev = findEvent(id);
    if (!ev) return;
    state.subpage = { type: 'event', id: ev.id };
    state.sheet = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.recordDraft = null;
    render();
  }

  function openHabitDetail(id) {
    const h = findHabit(id);
    if (!h) return;
    state.patchSelection = [];
    state.subpage = { type: 'habit', id: h.id };
    state.sheet = null;
    state.reminderInputs = {};
    loadRecordDraft(h);
    render();
  }

  function openNewEvent(type, date) {
    const t = TYPE_META[type] ? type : 'deadline';
    state.sheet = { type: 'new-event' };
    state.eventDraft = createEventDraft(t, date || TODAY);
    state.sheetError = '';
    state.reminderInputs = {};
    state.focusAfter = '#f-title';
    render();
  }

  function openNewEventFrom(target) {
    let type = target.dataset.type || null;
    let date = target.dataset.date || null;
    if (!type) type = (state.tab === 'calendar' && state.calendarMode === 'timetable') ? 'course' : 'deadline';
    if (!date) date = (state.tab === 'calendar' && state.calendarMode === 'month') ? state.selectedDate : TODAY;
    openNewEvent(type, date);
  }

  function openNewHabit() {
    state.sheet = { type: 'new-habit' };
    state.habitDraft = createHabitDraft();
    state.sheetError = '';
    state.focusAfter = '#h-name';
    render();
  }

  function openEditEvent(id) {
    const ev = findEvent(id);
    if (!ev) return;
    state.eventDraft = eventDraftFromEvent(ev);
    state.sheet = { type: 'new-event' };
    state.sheetError = '';
    state.reminderInputs = {};
    state.focusAfter = '#f-title';
    render();
  }

  function openEditHabit(id) {
    const h = findHabit(id);
    if (!h) return;
    state.habitDraft = habitDraftFromHabit(h);
    state.sheet = { type: 'new-habit' };
    state.sheetError = '';
    state.focusAfter = '#h-name';
    render();
  }

  function closeSheet() {
    if (!state.sheet) return;
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.focusAfter = null;
    render();
  }

  function switchEventType(type) {
    const d = state.eventDraft;
    if (!d || !TYPE_META[type] || d.type === type) return;
    if (d.editingId) return;
    const old = d.type;
    // 从项目切回别的类型时，把日期同步为开始日期；切到项目时，从日期同步起止日期
    if (old === 'project' && d.start) d.date = d.start;
    if (type === 'project' && old !== 'project') {
      d.start = d.date || TODAY;
      d.end = addDays(d.start, 7);
    }
    if (type === 'course' && old !== 'course') {
      d.weekday = weekdayMon(d.date || TODAY);
    }
    d.type = type;
    if (type === 'exam') d.reminders = cloneReminders(state.settings.examReminders);
    else if (type === 'deadline') d.reminders = cloneReminders(state.settings.deadlineReminders);
    else d.reminders = [];
    state.sheetError = '';
    state.reminderInputs = {};
    state.focusAfter = `.type-seg button[data-type="${type}"]`;
    render();
  }

  // ---------- 打卡动作 ----------

  function setCheck(habit, done) {
    if (!habit) return;
    if (done) habit.checkins.add(TODAY); else habit.checkins.delete(TODAY);
    state.justChecked = done ? habit.id : null;
    syncPerfectToday();
    render();

    if (justTimer) { clearTimeout(justTimer); justTimer = null; }
    if (state.justChecked) {
      const jid = state.justChecked;
      justTimer = setTimeout(() => { if (state.justChecked === jid) state.justChecked = null; }, 520);
    }

    let message;
    if (done) {
      const perfect = perfectTodayState().perfect;
      const due = dueHabitsToday();
      const allDueDone = due.length > 0 && due.every((h) => h.checkins.has(TODAY));
      const pendingWeekly = state.habits.filter((h) => {
        if (h.frequency !== 'weekly' || isPausedOn(h, TODAY)) return false;
        const wi = weeklyWeekInfo(h, CURRENT_WEEK);
        return !wi.achieved && !wi.protected;
      }).length;
      const wi = habit.frequency === 'weekly' ? weeklyWeekInfo(habit, CURRENT_WEEK) : null;
      if (perfect) {
        message = '全勤日，今天都完成了。';
      } else if (wi && wi.achieved) {
        message = allDueDone ? `今天的都完成了，本周目标也达成。` : `已打卡，本周目标达成。`;
      } else if (allDueDone && pendingWeekly) {
        message = `今天的都完成了，本周还有 ${pendingWeekly} 项待达标。`;
      } else if (habit.frequency === 'weekly') {
        message = `已打卡，本周 ${wi.done} / ${habit.weeklyTarget}。`;
      } else {
        const streak = currentDailyStreak(habit);
        if (streak === 7) message = '连续 7 天，保持就好。';
        else if (streak === 21) message = '连续 21 天，已经成习惯了。';
        else if (streak === 100) message = '连续 100 天，很了不起。';
        else message = `已打卡，连续 ${streak} 天。`;
      }
    } else {
      message = '已撤销打卡。';
    }
    const onClick = () => {
      const h = findHabit(habit.id);
      if (!h) { showToast('这个习惯已不存在'); return; }
      setCheck(h, !done);
    };
    showToast(message, { action: done ? '撤销' : '恢复', onClick });
  }

  function toggleHabitCheck(habitId) {
    const habit = findHabit(habitId);
    if (!habit) return;
    if (isPausedOn(habit, TODAY)) { showToast('这个习惯已暂停，恢复后再打卡'); return; }
    setCheck(habit, !habit.checkins.has(TODAY));
  }

  function loadRecordDraft(habit) {
    const rec = habit && habit.records && habit.records[TODAY];
    state.recordDraft = rec
      ? { minutes: rec.minutes ? String(rec.minutes) : '', mood: rec.mood || null, note: rec.note || '' }
      : { minutes: '', mood: null, note: '' };
  }

  function saveHabitRecord() {
    const habit = currentHabit();
    if (!habit) return;
    if (!habit.checkins.has(TODAY)) { showToast('今天打卡后才能记录'); return; }
    if (!habit.records) habit.records = {};
    const draft = state.recordDraft || { minutes: '', mood: null, note: '' };
    const minutesRaw = String(draft.minutes ?? '').trim();
    let minutes = null;
    if (minutesRaw !== '') {
      if (!/^\d+$/.test(minutesRaw) || Number(minutesRaw) < 1 || Number(minutesRaw) > 600) {
        showToast('用时请填写 1–600 分钟。');
        return;
      }
      minutes = Number(minutesRaw);
    }
    const mood = MOODS.some((m) => m.id === draft.mood) ? draft.mood : null;
    const note = String(draft.note || '').trim().slice(0, 60);
    const hasExisting = !!habit.records[TODAY];
    if (minutes === null && !mood && !note) {
      if (hasExisting) {
        delete habit.records[TODAY];
        state.recordDraft = { minutes: '', mood: null, note: '' };
        state.focusAfter = '[data-action="save-record"]';
        render();
        showToast('今日记录已清除。');
        return;
      }
      showToast('写点什么，或选一个心情再保存。');
      return;
    }
    habit.records[TODAY] = { minutes, mood, note };
    state.recordDraft = { minutes: minutes === null ? '' : String(minutes), mood, note };
    state.focusAfter = '[data-action="save-record"]';
    render();
    showToast('今日记录已保存。');
  }

  function togglePauseHabit(habitId) {
    const habit = findHabit(habitId);
    if (!habit) return;
    if (isPausedOn(habit, TODAY)) resumeHabit(habitId);
    else pauseHabit(habitId);
  }

  function pauseHabit(habitId, opts = {}) {
    const habit = findHabit(habitId);
    if (!habit || isPausedOn(habit, TODAY)) return;
    habit.pausedRanges.push({ start: TODAY, end: null });
    syncPerfectToday();
    render();
    showToast('已暂停，连续记录保留。', {
      action: '撤销',
      onClick: () => {
        const h = findHabit(habitId);
        if (!h) return;
        resumeHabit(habitId);
      },
    });
  }

  function resumeHabit(habitId) {
    const habit = findHabit(habitId);
    if (!habit) return;
    const open = [...habit.pausedRanges].reverse().find((r) => r.start <= TODAY && (r.end == null || r.end >= TODAY));
    if (open) {
      const end = addDays(TODAY, -1);
      if (open.start > end) habit.pausedRanges = habit.pausedRanges.filter((r) => r !== open);
      else open.end = end;
    }
    syncPerfectToday();
    render();
    showToast('已恢复打卡。', {
      action: '撤销',
      onClick: () => {
        const h = findHabit(habitId);
        if (!h) return;
        if (!isPausedOn(h, TODAY)) pauseHabit(habitId);
      },
    });
  }

  function deleteHabit(habitId) {
    const idx = state.habits.findIndex((h) => h.id === habitId);
    if (idx < 0) return;
    const removed = state.habits.splice(idx, 1)[0];
    state.subpage = null;
    state.patchSelection = [];
    syncPerfectToday();
    render();
    showToast(`已删除「${removed.name}」`, {
      action: '撤销',
      onClick: () => {
        if (state.habits.some((h) => h.id === removed.id)) return;
        state.habits.splice(Math.min(idx, state.habits.length), 0, removed);
        syncPerfectToday();
        render();
        showToast('已恢复习惯。');
      },
    });
  }

  function togglePatchDate(iso) {
    const habit = currentHabit();
    if (!habit) return;
    const eligible = patchEligibleDates(habit);
    if (!eligible.includes(iso)) return;
    const budget = patchBudgetRemaining();
    if (state.patchSelection.includes(iso)) {
      state.patchSelection = state.patchSelection.filter((d) => d !== iso);
      render();
      return;
    }
    const selectedCount = state.patchSelection.filter((d) => eligible.includes(d)).length;
    if (budget <= 0) { showToast('本月补卡次数已用完。'); return; }
    if (selectedCount >= budget) { showToast(`本月最多还能补 ${budget} 天。`); return; }
    state.patchSelection = [...state.patchSelection.filter((d) => eligible.includes(d)), iso];
    render();
  }

  function confirmPatch() {
    const habit = currentHabit();
    if (!habit) return;
    const eligible = patchEligibleDates(habit);
    const selected = state.patchSelection.filter((d) => eligible.includes(d));
    if (!selected.length) { showToast('先点选要补的日期。'); return; }
    const budget = patchBudgetRemaining();
    if (selected.length > budget) { showToast('本月补卡次数不够。'); return; }
    const key = monthKeyOf(TODAY);
    state.patchBudget[key] = budget - selected.length;
    for (const iso of selected) habit.checkins.add(iso);
    state.patchSelection = [];
    syncPerfectToday();
    render();
    showToast(`已补卡 ${selected.length} 天。`);
  }

  // ---------- 新建提交 ----------

  function validateEventDraft(d) {
    const title = (d.title || '').trim();
    if (!title) return '先给这件事起个名字。';
    if (d.type === 'exam') {
      if (!d.date) return '请选择考试日期。';
      if (!d.startTime) return '请选择考试开始时间。';
      if (!(d.date >= '1900-01-01')) return '考试日期无效。';
    } else if (d.type === 'deadline') {
      if (!d.date) return '请选择截止日期。';
      if (!d.time) return '请选择截止时间。';
    } else if (d.type === 'project') {
      if (!d.start || !d.end) return '请选择开始和结束日期。';
      if (d.end < d.start) return '结束日期不能早于开始日期。';
    } else if (d.type === 'schedule') {
      if (!d.date) return '请选择日期。';
      if (!d.startTime) return '请选择开始时间。';
      if (!d.endTime) return '请选择结束时间。';
      if (d.endTime <= d.startTime) return '结束时间要晚于开始时间。';
    } else if (d.type === 'course') {
      const s = Number(d.startPeriod), e = Number(d.endPeriod);
      const sw = Number(d.startWeek), ew = Number(d.endWeek);
      if (!Number.isFinite(s) || !Number.isFinite(e) || s < 1 || e > 8 || s > e) return '结束节次不能早于开始节次。';
      if (!Number.isFinite(sw) || !Number.isFinite(ew) || sw < 1 || ew > TOTAL_WEEKS || sw > ew) return '结束周不能早于开始周（第 1–18 周）。';
      if (![1, 2, 3, 4, 5, 6, 7].includes(Number(d.weekday))) return '请选择星期。';
    }
    return '';
  }

  function buildEventFromDraft(d, existing) {
    const base = {
      ...(existing || {}),
      id: existing ? existing.id : `ev-${++eventSeq}`,
      type: d.type,
      title: (d.title || '').trim(),
      note: (d.note || '').trim(),
    };
    if (d.type === 'exam') {
      return { ...base, date: d.date, startTime: d.startTime, location: (d.location || '').trim(), reminders: cloneReminders(d.reminders) };
    }
    if (d.type === 'deadline') {
      return { ...base, date: d.date, time: d.time, reminders: cloneReminders(d.reminders) };
    }
    if (d.type === 'project') {
      return { ...base, start: d.start, end: d.end };
    }
    if (d.type === 'schedule') {
      return { ...base, date: d.date, startTime: d.startTime, endTime: d.endTime, location: (d.location || '').trim() };
    }
    return {
      ...base,
      weekday: Number(d.weekday), startPeriod: Number(d.startPeriod), endPeriod: Number(d.endPeriod),
      location: (d.location || '').trim(), startWeek: Number(d.startWeek), endWeek: Number(d.endWeek), parity: d.parity || 'all',
    };
  }

  function submitEventForm() {
    const d = state.eventDraft;
    if (!d) return;
    const existing = d.editingId ? findEvent(d.editingId) : null;
    if (d.editingId && !existing) { setSheetError('这个安排已不存在，可能已被删除。'); return; }
    const err = validateEventDraft(d);
    if (err) { setSheetError(err); return; }
    const ev = buildEventFromDraft(d, existing);
    const wasTab = state.tab;
    if (existing) Object.assign(existing, ev);
    else state.events.push(ev);

    state.sheet = null;
    state.eventDraft = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.focusAfter = null;

    if (!existing && wasTab === 'calendar') {
      if (ev.type === 'course') {
        state.calendarMode = 'timetable';
        state.timetableWeek = nearestCourseWeek(ev, state.timetableWeek || CURRENT_WEEK);
      } else {
        const focusDate = ev.type === 'project' ? ev.start : ev.date;
        state.selectedDate = focusDate;
        state.calMonth = { year: isoYear(focusDate), month: isoMonth(focusDate) - 1 };
        state.calendarMode = 'month';
      }
    }
    render();

    if (existing) {
      if (ev.type === 'exam' || ev.type === 'deadline') {
        if (notificationState() === 'default' && (ev.reminders || []).length) {
          showToast(`已保存「${ev.title}」`, {
            action: '开启通知',
            onClick: () => enableNotifications(),
          });
        } else {
          showToast(`已保存「${ev.title}」`);
        }
      } else {
        showToast(`已保存「${ev.title}」`);
      }
      return;
    }

    if (ev.type === 'course') {
      if (wasTab === 'calendar') {
        showToast(`已添加课程「${ev.title}」`);
      } else {
        showToast(`已添加课程「${ev.title}」`, {
          action: '查看课表',
          onClick: () => {
            state.tab = 'calendar';
            state.calendarMode = 'timetable';
            state.subpage = null;
            state.timetableWeek = nearestCourseWeek(ev, CURRENT_WEEK);
            render({ scrollTop: true });
          },
        });
      }
    } else if ((ev.type === 'exam' || ev.type === 'deadline') && notificationState() === 'default' && (ev.reminders || []).length) {
      showToast(`已添加「${ev.title}」`, {
        action: '开启通知',
        onClick: () => enableNotifications(),
      });
    } else {
      showToast(`已添加「${ev.title}」`, {
        action: '查看',
        onClick: () => {
          state.subpage = { type: 'event', id: ev.id };
          state.reminderInputs = {};
          render();
        },
      });
    }
  }

  function submitHabitForm() {
    const d = state.habitDraft;
    if (!d) return;
    const name = (d.name || '').trim();
    if (!name) { setSheetError('给习惯起个名字。'); return; }
    const freq = d.freq === 'weekly' ? 'weekly' : 'daily';
    let weeklyTarget = null;
    if (freq === 'weekly') {
      const n = parseInt(d.weeklyTarget, 10);
      if (!(n >= 1 && n <= 7)) { setSheetError('每周次数需在 1–7 之间。'); return; }
      weeklyTarget = n;
    }
    const icon = HABIT_ICONS.some((i) => i.id === d.icon) ? d.icon : 'book';
    const existing = d.editingId ? findHabit(d.editingId) : null;
    if (d.editingId && !existing) { setSheetError('这个习惯已不存在，可能已被删除。'); return; }

    if (existing) {
      existing.name = name;
      existing.icon = icon;
      existing.frequency = freq;
      existing.weeklyTarget = weeklyTarget;
      state.sheet = null;
      state.habitDraft = null;
      state.sheetError = '';
      state.focusAfter = null;
      syncPerfectToday();
      render();
      showToast(`已保存习惯「${name}」`);
      return;
    }

    const habit = makeHabit(`h-${++habitSeq}`, name, icon, freq, TODAY, weeklyTarget);
    state.habits.push(habit);
    state.sheet = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.focusAfter = null;
    if (state.tab !== 'checkin') { state.tab = 'checkin'; state.subpage = null; }
    syncPerfectToday();
    render();
    showToast(`已创建习惯「${name}」`, {
      action: '查看',
      onClick: () => {
        state.tab = 'checkin';
        state.subpage = { type: 'habit', id: habit.id };
        state.patchSelection = [];
        render();
      },
    });
  }

  function toggleDoneEvent(id) {
    const ev = findEvent(id);
    if (!ev || (ev.type !== 'deadline' && ev.type !== 'project')) return;
    if (isDoneEvent(ev)) {
      delete ev.doneAt;
      render();
      showToast('已恢复为未完成。');
    } else {
      ev.doneAt = new Date().toISOString();
      render();
      showToast('已标记完成。');
    }
  }

  function deleteEvent(id) {
    const idx = state.events.findIndex((e) => e.id === id);
    if (idx < 0) return;
    const removed = state.events.splice(idx, 1)[0];
    state.subpage = null;
    state.reminderInputs = {};
    render();
    showToast(`已删除「${removed.title}」`, {
      action: '撤销',
      onClick: () => {
        if (state.events.some((e) => e.id === removed.id)) return;
        state.events.splice(Math.min(idx, state.events.length), 0, removed);
        render();
        showToast('已恢复。');
      },
    });
  }

  // ---------- 日历动作 ----------

  function setCalendarMode(mode) {
    if (mode !== 'month' && mode !== 'timetable') return;
    state.calendarMode = mode;
    if (mode === 'timetable' && !state.timetableWeek) state.timetableWeek = CURRENT_WEEK;
    state.focusAfter = `.cal-seg button[data-mode="${mode}"]`;
    render();
  }

  function shiftMonth(delta) {
    let { year, month } = state.calMonth;
    let m = month + delta;
    let y = year;
    if (m < 0) { m = 11; y -= 1; } else if (m > 11) { m = 0; y += 1; }
    state.calMonth = { year: y, month: m };
    const key = `${y}-${pad2(m + 1)}`;
    state.selectedDate = monthKeyOf(TODAY) === key ? TODAY : `${key}-01`;
    render();
  }

  function calendarGoToday() {
    state.calMonth = { year: TODAY_YEAR, month: TODAY_MONTH - 1 };
    state.selectedDate = TODAY;
    render();
  }

  function selectCalendarDate(iso) {
    state.selectedDate = iso;
    if (monthKeyOf(iso) !== `${state.calMonth.year}-${pad2(state.calMonth.month + 1)}`) {
      state.calMonth = { year: isoYear(iso), month: isoMonth(iso) - 1 };
    }
    render();
  }

  function shiftWeek(delta) {
    const w = Math.min(TOTAL_WEEKS, Math.max(1, (state.timetableWeek || CURRENT_WEEK) + delta));
    state.timetableWeek = w;
    render();
  }

  function timetableGoCurrent() {
    state.timetableWeek = CURRENT_WEEK;
    render();
  }

  // ---------- 设置 / 外观 ----------

  function setThemePref(pref) {
    if (!['system', 'light', 'dark'].includes(pref)) return;
    state.theme = pref;
    applyTheme();
    state.focusAfter = `[data-action="set-theme"][data-pref="${pref}"]`;
    render();
  }

  function toggleDailyReminder() {
    state.settings.dailyReminder.enabled = !state.settings.dailyReminder.enabled;
    state.focusAfter = '[data-action="toggle-daily-reminder"]';
    render();
  }

  function toggleQuiet() {
    state.settings.quiet.enabled = !state.settings.quiet.enabled;
    state.focusAfter = '[data-action="toggle-quiet"]';
    render();
  }

  function resetDemo() {
    hideToast();
    resetData();
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.recordDraft = null;
    state.subpage = { type: 'data' };
    state.tab = 'me';
    state.focusAfter = null;
    render();
    persistNow();
    showToast('已恢复示例数据。');
  }

  // ---------- 输入事件 ----------

  function handleFormInput(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches('[data-field]')) {
      if (!state.eventDraft) return;
      state.eventDraft[t.dataset.field] = t.value;
      clearSheetError();
    } else if (t.matches('[data-hfield]')) {
      if (!state.habitDraft) return;
      state.habitDraft[t.dataset.hfield] = t.value;
      clearSheetError();
    } else if (t.matches('[data-reminder-input]')) {
      const ctx = t.dataset.reminderInput;
      if (!state.reminderInputs[ctx]) state.reminderInputs[ctx] = { n: '', unit: 'min' };
      state.reminderInputs[ctx].n = t.value;
    } else if (t.matches('[data-reminder-unit]')) {
      const ctx = t.dataset.reminderUnit;
      if (!state.reminderInputs[ctx]) state.reminderInputs[ctx] = { n: '', unit: 'min' };
      state.reminderInputs[ctx].unit = t.value;
    } else if (t.matches('[data-day-note]')) {
      state.dayNote = t.value.slice(0, 80);
      state.dayNoteDate = TODAY;
    } else if (t.matches('[data-record-field]')) {
      if (!state.recordDraft) state.recordDraft = { minutes: '', mood: null, note: '' };
      state.recordDraft[t.dataset.recordField] = t.value;
    } else if (t.matches('[data-setting]')) {
      const key = t.dataset.setting;
      if (key === 'daily-time') state.settings.dailyReminder.time = t.value;
      else if (key === 'quiet-start') state.settings.quiet.start = t.value;
      else if (key === 'quiet-end') state.settings.quiet.end = t.value;
    } else if (t.matches('[data-import-file]')) {
      const f = t.files && t.files[0];
      if (f) handleImportFile(f);
      t.value = '';
    }
  }

  // ---------- 所有点击动作（事件委托） ----------

  function handleClick(e) {
    const target = e.target instanceof Element ? e.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    switch (action) {
      case 'nav': goTab(target.dataset.tab); break;
      case 'jump': jumpTo(target.dataset.target); break;
      case 'new-event': openNewEventFrom(target); break;
      case 'new-habit': openNewHabit(); break;
      case 'close-sheet': closeSheet(); break;
      case 'open-event': openEventDetail(target.dataset.id); break;
      case 'open-habit': openHabitDetail(target.dataset.id); break;
      case 'back': goBack(); break;
      case 'new-type': switchEventType(target.dataset.type); break;
      case 'edit-event': openEditEvent(target.dataset.id); break;
      case 'edit-habit': openEditHabit(target.dataset.id); break;
      case 'toggle-done': toggleDoneEvent(target.dataset.id); break;
      case 'open-missed': openMissedReminder(target.dataset.key, target.dataset.id || null); break;
      case 'dismiss-missed': dismissMissedReminders(); break;
      case 'weather-notice':
        showToast('天气功能尚未开启（UI 占位预留，后期接入定位与天气服务）', { icon: 'sun-zx' });
        break;
      case 'toggle-weather-placeholder':
        showToast('天气开关为预留项，暂未接入定位与天气接口', { icon: 'sun-zx' });
        break;
      case 'quick-note-add': {
        const inp = document.getElementById('td-quick-input');
        const text = inp ? inp.value.trim() : '';
        openNewEvent('deadline', TODAY);
        if (text && state.eventDraft) {
          state.eventDraft.title = text;
          render();
        }
        break;
      }
      case 'reminder-add': addReminder(target.dataset.context); break;
      case 'reminder-remove': removeReminder(target.dataset.context, target.dataset.id); break;
      case 'toggle-check': toggleHabitCheck(target.dataset.habit); break;
      case 'save-record': saveHabitRecord(); break;
      case 'record-mood': {
        if (!currentHabit()) break;
        if (!state.recordDraft) state.recordDraft = { minutes: '', mood: null, note: '' };
        const m = target.dataset.mood;
        state.recordDraft.mood = state.recordDraft.mood === m ? null : m;
        state.focusAfter = `.mood-chip[data-mood="${m}"]`;
        render();
        break;
      }
      case 'toggle-patch': togglePatchDate(target.dataset.date); break;
      case 'confirm-patch': confirmPatch(); break;
      case 'toggle-pause': togglePauseHabit(target.dataset.id); break;
      case 'delete-habit': deleteHabit(target.dataset.id); break;
      case 'delete-event': deleteEvent(target.dataset.id); break;
      case 'set-theme': setThemePref(target.dataset.pref); break;
      case 'open-settings': openSubpage({ type: 'settings' }); break;
      case 'open-data': openSubpage({ type: 'data' }); break;
      case 'toggle-daily-reminder': toggleDailyReminder(); break;
      case 'toggle-quiet': toggleQuiet(); break;
      case 'enable-notifications': enableNotifications(); break;
      case 'test-notification': sendTestNotification(); break;
      case 'refresh-notifications': refreshNotifications(); break;
      case 'cal-mode': setCalendarMode(target.dataset.mode); break;
      case 'cal-prev': shiftMonth(-1); break;
      case 'cal-next': shiftMonth(1); break;
      case 'cal-today': calendarGoToday(); break;
      case 'select-date': selectCalendarDate(target.dataset.date); break;
      case 'week-prev': shiftWeek(-1); break;
      case 'week-next': shiftWeek(1); break;
      case 'week-now': timetableGoCurrent(); break;
      case 'habit-icon': {
        if (!state.habitDraft) break;
        state.habitDraft.icon = target.dataset.icon;
        state.focusAfter = `.icon-pick[data-icon="${target.dataset.icon}"]`;
        break;
      }
      case 'habit-freq': {
        if (!state.habitDraft) break;
        state.habitDraft.freq = target.dataset.freq === 'weekly' ? 'weekly' : 'daily';
        state.focusAfter = `[data-action="habit-freq"][data-freq="${state.habitDraft.freq}"]`;
        break;
      }
      case 'reset-demo': resetDemo(); break;
      case 'start-sample': finishOnboarding('sample'); break;
      case 'start-blank': finishOnboarding('blank'); break;
      case 'export-data': exportData(); break;
      case 'import-data': openImportPicker(); break;
      case 'clear-data': clearAllData(); break;
      case 'toast-action': handleToastAction(); break;
      default: break;
    }
    if (action === 'habit-icon' || action === 'habit-freq') {
      clearSheetError();
      render();
    }
  }

  // ---------- 键盘 / 提交 / 初始化 ----------

  function handleKeydown(e) {
    if (e.key === 'Enter' && e.target instanceof Element && e.target.id === 'td-quick-input') {
      e.preventDefault();
      const text = e.target.value.trim();
      openNewEvent('deadline', TODAY);
      if (text && state.eventDraft) {
        state.eventDraft.title = text;
        render();
      }
      return;
    }
    if (e.key !== 'Escape') return;
    if (state.sheet) { closeSheet(); return; }
    if (state.subpage) { goBack(); }
  }

  function handleSubmit(e) {
    if (!(e.target instanceof Element)) return;
    if (e.target.id === 'event-form') { e.preventDefault(); submitEventForm(); }
    else if (e.target.id === 'habit-form') { e.preventDefault(); submitHabitForm(); }
  }

  function updateStatusTime() {
    const el = document.getElementById('status-time');
    if (!el) return;
    const d = new Date();
    el.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function applyRoute() {
    if (!state.onboarded) return;
    const params = new URLSearchParams(location.search);
    const themeParam = params.get('theme');
    if (themeParam === 'light' || themeParam === 'dark' || themeParam === 'system') state.theme = themeParam;
    const screen = params.get('screen') || 'today';
    const id = params.get('id');

    state.tab = 'today';
    state.subpage = null;
    state.sheet = null;
    state.eventDraft = null;
    state.habitDraft = null;
    state.sheetError = '';
    state.reminderInputs = {};
    state.patchSelection = [];
    state.recordDraft = null;
    state.selectedDate = TODAY;
    state.calMonth = { year: TODAY_YEAR, month: TODAY_MONTH - 1 };
    state.timetableWeek = CURRENT_WEEK;

    switch (screen) {
      case 'calendar':
        state.tab = 'calendar'; state.calendarMode = 'month';
        break;
      case 'timetable':
        state.tab = 'calendar'; state.calendarMode = 'timetable';
        break;
      case 'checkin':
        state.tab = 'checkin';
        break;
      case 'me':
        state.tab = 'me';
        break;
      case 'habit': {
        state.tab = 'checkin';
        const h = (id && findHabit(id)) || state.habits[0];
        if (h) {
          state.subpage = { type: 'habit', id: h.id };
          loadRecordDraft(h);
        }
        break;
      }
      case 'event': {
        state.tab = 'today';
        const ex = (id && findEvent(id)) || nextExam() || state.events.find((e) => e.type === 'exam') || state.events[0];
        if (ex) state.subpage = { type: 'event', id: ex.id };
        break;
      }
      case 'new-event':
        state.tab = 'today';
        state.sheet = { type: 'new-event' };
        state.eventDraft = createEventDraft('deadline', TODAY);
        state.focusAfter = '#f-title';
        break;
      case 'new-habit':
        state.tab = 'checkin';
        state.sheet = { type: 'new-habit' };
        state.habitDraft = createHabitDraft();
        state.focusAfter = '#h-name';
        break;
      case 'settings':
        state.tab = 'me';
        state.subpage = { type: 'settings' };
        break;
      case 'data':
        state.tab = 'me';
        state.subpage = { type: 'data' };
        break;
      case 'today':
      default:
        state.tab = 'today';
        break;
    }
  }

  async function init() {
    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleFormInput);
    document.addEventListener('change', handleFormInput);
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('submit', handleSubmit);

    const themeEarly = new URLSearchParams(location.search).get('theme');
    if (themeEarly === 'light' || themeEarly === 'dark' || themeEarly === 'system') state.theme = themeEarly;
    state.storageMode = detectStorageMode();

    let loaded = null;
    try { loaded = await loadStoredState(); } catch (err) { loaded = null; }

    let hydratedFromStore = false;
    if (loaded && loaded.data) {
      try {
        const data = normalizeData(loaded.data);
        state.storageMode = loaded.mode;
        applyLoadedData(data);
        state.onboarded = true;
        state.hydrated = true;
        hydratedFromStore = true;
      } catch (err) {
        hydratedFromStore = false;
      }
    }

    if (hydratedFromStore) {
      applyRoute();
    } else {
      state.events = [];
      state.habits = [];
      state.settings = defaultSettings();
      state.patchBudget = {};
      state.perfectDays = new Set();
      state.reminderLog = {};
      state.dayNote = '';
      state.dayNoteDate = TODAY;
      state.onboarded = false;
      state.hydrated = true;
      state.tab = 'today';
      state.subpage = null;
      state.sheet = null;
      state.installedAt = 0;
    }

    applyTheme();
    updateStatusTime();
    setInterval(updateStatusTime, 30000);

    window.addEventListener('pagehide', () => { flushPersist(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushPersist();
      else ensureFreshDay();
    });
    window.addEventListener('focus', ensureFreshDay);

    render();
    startReminderScheduler();

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
