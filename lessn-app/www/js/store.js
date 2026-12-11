// Local persistence: account, settings, cache, personal data (notes, done homework).

const KEY = 'lessn:';

function read(name, fallback) {
  try { const v = localStorage.getItem(KEY + name); return v == null ? fallback : JSON.parse(v); }
  catch { return fallback; }
}
function write(name, value) {
  const v = JSON.stringify(value);
  try { localStorage.setItem(KEY + name, v); } catch {
    // storage full: saved timetable caches can be loaded again, so drop them and try once more
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(`${KEY}cache:`) && k !== KEY + name).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(KEY + name, v);
    } catch { /* still full or blocked */ }
  }
}
function remove(name) { try { localStorage.removeItem(KEY + name); } catch { /* ignore */ } }

/** iPhone / iPad (the iOS app, or Safari and the home screen web app; iPads also say "Macintosh" but have touch). */
export const isAppleMobile = () => {
  try {
    return window.Capacitor?.getPlatform?.() === 'ios' || /iPhone|iPad|iPod/.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  } catch { return false; }
};
export const DEFAULTS = {
  // Visible settings
  tabs: ['today', 'week', 'tasks', 'exams'],
  onboarded: false,
  iservNotify: true,
  lang: (navigator.language || 'en').slice(0, 2) === 'de' ? 'de' : 'en',
  startView: 'today',
  notifyLessons: true,
  notifyMinutes: 5,
  notifyChanges: true,
  dndLessons: false,
  dndBreaks: false,
  presenceCheck: false,
  presenceRadius: 250,
  schoolLoc: null,
  aiModel: 'gemini-flash-latest',
  aiProvider: 'gemini',
  aiModels: {},
  aiBaseUrl: '',
  aiFallback: true,
  pcSync: true,
  studyCheckins: true,
  classAutoShare: true,
  serverUrl: '', // empty: the address built into the app (lessn.config.json)
  backupSecrets: true,
  checkinDays: '7,3,1',
  checkinHour: 17,
  recAsk: true,
  recAskMinutes: 10,
  aiTitles: true,
  aiHolidayNames: true,
  aiKnowsSchedule: true,
  aiAutoDo: true,
  aiSeesChats: true,
  pcSyncSecrets: true,
  ai_chat: '',
  ai_plan: '',
  ai_summary: '',
  ai_files: '',
  aiLang: 'auto',
  keepAudio: false,
  weekDays: 'auto', // auto | 5 | 6 | 7
  weekLayout: 'list', // list | grid
  autoRefresh: true,
  // Customization (Menu → Customize)
  iconAnim: true,
  bgStyle: 'soft', // plain | soft | gradient | mesh | dots | grid
  cardStyle: 'filled', // filled | outlined | elevated | glass | flat
  headerSize: 'large', // large | medium | small
  navStyle: 'floating', // bar | floating | minimal
  navLabels: 'always', // always | active | never
  menuStyle: 'sheet', // sheet | pop
  msgTheme: 'whatsapp', msgWallpaper: 'doodle', msgBubble: 'tail', msgFont: 'normal', msgEnter: true,
  msgNotify: true, msgInstant: true, msgBanner: true, msgSound: true,
  layout: {}, // per tab: { home: [{id,on}], tasks: {...}, exams: {...}, menu: {...} }
  theme: isAppleMobile() ? 'glass' : 'lessn', // a style from STYLES (core.js); iPhones start with Liquid Glass
  mode: 'auto', // auto | light | dark | midnight
  animations: true,
  accent: '#6d4aff',
  radius: 16,
  fontScale: 1,
  density: 'comfortable', // comfortable | compact
  colorMode: 'subject', // subject | accent | mono
  mergeDoubles: true,
  hideCancelled: false,
  showTeacher: true,
  showRoom: true,
  showBreaks: true,
  showPeriodNumbers: true,
  teacherLongNames: false,
  subjectLongNames: true,
  showNowLine: true,
  showCountdown: true,
  appTitle: '',
  font: 'theme', // theme default or a bundled font
  subjectShortInGrid: true,
  subjectColors: {},
  subjectNames: {},
};

export const store = {
  account: () => read('account', null),
  setAccount: (a) => write('account', a),
  clearAccount: () => remove('account'),

  settings: () => ({ ...DEFAULTS, ...read('settings', {}) }),
  saveSettings: (s) => write('settings', s),
  resetCustomization: () => {
    const s = store.settings();
    const keys = ['weekLayout', 'tabs', 'onboarded', 'lang', 'startView', 'weekDays', 'autoRefresh', 'notifyLessons', 'notifyMinutes', 'notifyChanges', 'dndLessons',
      'dndBreaks', 'presenceCheck', 'presenceRadius', 'schoolLoc', 'aiModel', 'aiProvider', 'aiModels', 'aiBaseUrl', 'aiLang', 'keepAudio', 'aiFallback', 'ai_chat', 'ai_plan', 'ai_summary', 'ai_files'];
    const keep = Object.fromEntries(keys.map((k) => [k, s[k]]));
    write('settings', keep);
  },

  cache: (name) => read('cache:' + name, null),
  setCache: (name, data) => write('cache:' + name, { t: Date.now(), data }),
  clearCache: () => {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(KEY + 'cache:')).forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
  },

  iserv: () => read('iserv', null),
  setIServ: (v) => (v ? write('iserv', v) : remove('iserv')),
  /** API keys per AI provider. The single key of older versions belongs to Gemini. */
  aiKeys: () => {
    const keys = read('aikeys', null);
    if (keys) return keys;
    const legacy = read('aikey', '');
    return legacy ? { gemini: legacy } : {};
  },
  aiKey: (provider) => {
    const p = provider || ({ ...DEFAULTS, ...read('settings', {}) }).aiProvider || 'gemini';
    return store.aiKeys()[p] || '';
  },
  setAiKey: (v, provider) => {
    const p = provider || ({ ...DEFAULTS, ...read('settings', {}) }).aiProvider || 'gemini';
    const keys = store.aiKeys();
    if (v) keys[p] = v; else delete keys[p];
    write('aikeys', keys);
  },

  manualGrades: () => read('grades', []),
  setManualGrades: (v) => write('grades', v),
  summaries: () => read('summaries', []),
  setSummaries: (v) => write('summaries', v),
  myExams: () => read('myexams', []),
  setMyExams: (v) => write('myexams', v),
  seenChanges: () => read('seen', {}),
  setSeenChanges: (v) => write('seen', v),

  notes: () => read('notes', {}),
  setNote: (key, text) => { const n = read('notes', {}); if (text) n[key] = text; else delete n[key]; write('notes', n); },

  doneHomework: () => read('hwdone', {}),
  setHomeworkDone: (id, val) => { const d = read('hwdone', {}); d[id] = !!val; write('hwdone', d); },
};
