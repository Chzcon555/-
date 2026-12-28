/* ============ 墨栖 · 核心层 ============ */
const MQ = {};
window.MQ = MQ;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const words = t => (t || '').replace(/\s+/g, '').length;
const fmtNum = n => n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : String(n);
const nowTs = () => Date.now();

const ANNO_COLORS = [
  { key: 'mint', name: '浅绿', c: '#BCEFC9' },
  { key: 'sky', name: '浅蓝', c: '#BEE2FF' },
  { key: 'sun', name: '浅黄', c: '#FFE9A8' },
  { key: 'rose', name: '浅粉', c: '#FFD2DE' },
  { key: 'lilac', name: '浅紫', c: '#E0D3FF' }
];
MQ.ANNO_COLORS = ANNO_COLORS;

const ICONS = {
  spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  tree: '<circle cx="7" cy="6" r="2.2"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="12" r="2.2"/><path d="M7 8.2v7.6M9.2 6h3.3a2.3 2.3 0 0 1 2.3 2.3v1.5M9.2 18h3.3a2.3 2.3 0 0 0 2.3-2.3v-1.5"/>',
  pen: '<path d="M15.5 4.5l4 4L8 20H4v-4z"/><path d="M13 7l4 4"/>',
  mark: '<path d="M9 4h6l-1 9H10z"/><path d="M10 13l-1 7h6l-1-7"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  send: '<path d="M4 12l16-8-6 16-3.2-6.2z"/><path d="M10.8 13.8L20 4"/>',
  download: '<path d="M12 4v11"/><path d="M7.5 11l4.5 4.5L16.5 11"/><path d="M5 19h14"/>',
  upload: '<path d="M12 20V9"/><path d="M7.5 13L12 8.5 16.5 13"/><path d="M5 5h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M16 4l4 4M14 6l3 3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M4 4l16 16"/><path d="M9.6 5.9A10.6 10.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.9M6.2 7.9A17 17 0 0 0 2.5 12S6 18.5 12 18.5c1 0 1.9-.2 2.7-.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 5 2 6 2 6H4.5s2-1 2-6z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  split: '<path d="M5 4v6a4 4 0 0 0 4 4h10"/><path d="M16 11l3 3-3 3"/><circle cx="5" cy="19" r="1.6"/>',
  restore: '<path d="M4 10a8 8 0 1 1 2 5"/><path d="M4 4v6h6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21M9 21h6"/>',
  scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M7.5 12h9"/>',
  style: '<path d="M5 19c4 0 5.5-2.5 7-8.5"/><path d="M11.5 6.5c1.6 0 2.6 1.1 2.6 2.6 0 3.4-4.2 6.4-8.1 7.4"/><path d="M15.5 14.5c1.8.6 2.8 1.8 3 4.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.9 19a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 5 8.9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9.5a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  file: '<path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M13.5 3v5.5H19"/>',
  folder: '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17z"/>',
  share: '<circle cx="18" cy="5.5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="M8.4 10.8l7.2-4M8.4 13.2l7.2 4"/>',
  wechat: '<path d="M4 5.5h16v11H9.5L4 20z"/><path d="M8.5 10h.01M12 10h.01M15.5 10h.01"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V6"/><path d="M5 12v6c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-6"/>',
  quote: '<path d="M9 6.5C6.5 7.6 5 9.9 5 12.6V18h5.5v-5.5H8c0-1.9.4-3.3 2-4.2z"/><path d="M19 6.5c-2.5 1.1-4 3.4-4 6.1V18h5.5v-5.5H18c0-1.9.4-3.3 2-4.2z"/>'
};
MQ.icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24">${ICONS[name] || ''}</svg>`;

/* ---------- 原生桥 ---------- */
const hasNative = () => !!(window.Native && window.Native.saveStore);
const Native = {
  saveStore(json) {
    if (hasNative()) return window.Native.saveStore(json);
    try { localStorage.setItem('moqi.store', json); } catch (e) {}
  },
  loadStore() {
    if (hasNative()) return window.Native.loadStore();
    try { return localStorage.getItem('moqi.store') || ''; } catch (e) { return ''; }
  },
  startTask(url, headers, body, title, stream) {
    if (hasNative()) return window.Native.startTask(url, headers, body, title, !!stream);
    return MockTask.start(url, headers, body, title);
  },
  startChain(chainJson, title) {
    if (hasNative() && window.Native.startChain) return window.Native.startChain(chainJson, title);
    return MockTask.startChain(chainJson, title);
  },
  taskState(id) {
    if (hasNative()) return window.Native.taskState(id);
    return MockTask.state(id);
  },
  cancelTask(id) { if (hasNative()) window.Native.cancelTask(id); else MockTask.cancel(id); },
  exportFile(name, mime, b64) {
    if (hasNative()) return window.Native.exportFile(name, mime, b64);
    const blob = new Blob([b64], { type: mime });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    return '已下载到本机';
  },
  pickFile() { if (hasNative()) window.Native.pickFile(); else $('#mockImport').click(); },
  toast(m, long) { if (hasNative()) window.Native.toast(m, !!long); },
  notifyNow(t, b) { if (hasNative()) window.Native.notifyNow(t, b); },
  listResults() { if (hasNative() && window.Native.listResults) return window.Native.listResults(); return '[]'; },
  ackResult(id) { if (hasNative() && window.Native.ackResult) window.Native.ackResult(id); },
  copy(t) { if (hasNative()) window.Native.copy(t); else navigator.clipboard && navigator.clipboard.writeText(t); },
  readClipboard() {
    if (hasNative() && window.Native.readClipboard) { try { return window.Native.readClipboard() || ''; } catch (e) { return ''; } }
    return '';
  },
  pickStyleFiles() { if (hasNative() && window.Native.pickStyleFiles) window.Native.pickStyleFiles(); },
  shareText(t, title, pkg) {
    if (hasNative() && window.Native.shareText) { try { window.Native.shareText(t, title || '', pkg || ''); return true; } catch (e) {} }
    return false;
  },
  storageStats() {
    if (hasNative() && window.Native.storageStats) { try { return window.Native.storageStats(); } catch (e) {} }
    return '';
  },
  clearCache() {
    if (hasNative() && window.Native.clearCache) { try { return +window.Native.clearCache() || 0; } catch (e) {} }
    return 0;
  },
  info() { try { return hasNative() ? JSON.parse(window.Native.info()) : { version: '1.0.0', sdk: 0 }; } catch (e) { return { version: '1.0.0', sdk: 0 }; } }
};

/* 浏览器预览用的假任务，便于本地联调 */
const MockTask = (() => {
  const tasks = {};
  return {
    start(url, headers, body, title) {
      const id = uid('t');
      tasks[id] = { status: 'running', text: '', error: '' };
      const demo = '（预览模式）这里会显示模型返回的正文。安装 APK 后，请求由系统原生通道发出，不受浏览器跨域限制。';
      let i = 0;
      const timer = setInterval(() => {
        const t = tasks[id]; if (!t || t.status !== 'running') return clearInterval(timer);
        t.text += demo.slice(i, i + 3); i += 3;
        if (i >= demo.length) { t.status = 'done'; clearInterval(timer); }
      }, 60);
      tasks[id]._timer = timer;
      return id;
    },
    state(id) { const t = tasks[id]; return JSON.stringify(t ? { status: t.status, text: t.text, error: t.error, stage: t.stage || 0, stages: t.stages || 1, stageName: t.stageName || '', draft: t.draft || '', review: t.review || '' } : { status: 'error', text: '', error: '任务不存在' }); },
    cancel(id) { if (tasks[id]) { tasks[id].status = 'error'; tasks[id].error = '已取消'; clearInterval(tasks[id]._timer); } },
    startChain(chainJson, title) {
      const id = uid('t');
      let stages = [];
      try { stages = JSON.parse(chainJson) || []; } catch (e) {}
      const texts = [
        '（预览）初稿：雨停在第七天，巷口那家旧书店换了招牌。',
        '（预览）审稿：第二段节奏偏慢，两个比喻靠得太近，「闷响」与「合上书」取一个就够。',
        '（预览）终稿：雨停在第七天。巷口的旧书店换了块木招牌，字是手写的。'
      ];
      const t = { status: 'running', text: '', error: '', stage: 0, stages: stages.length || 3, stageName: '', draft: '', review: '' };
      tasks[id] = t;
      let i = 0;
      const run = () => {
        if (i >= (stages.length || 3)) {
          const cur = tasks[id]; if (!cur) return;
          cur.status = 'done';
          cur.text = texts[Math.min(texts.length - 1, i - 1)] || cur.draft;
          return;
        }
        const st = stages[i] || { name: '阶段' + (i + 1) };
        t.stage = i + 1;
        t.stageName = st.name || ('阶段' + (i + 1));
        t.text = '';
        const val = texts[Math.min(i, texts.length - 1)];
        let k = 0;
        const timer = setInterval(() => {
          const cur = tasks[id];
          if (!cur || cur.status !== 'running') { clearInterval(timer); return; }
          cur.text = val.slice(0, k); k += 4;
          if (k > val.length) {
            cur.text = val;
            clearInterval(timer);
            if (i === 0) cur.draft = val;
            if (String(cur.stageName).indexOf('审') >= 0) cur.review = val;
            i++;
            setTimeout(run, 100);
          }
        }, 18);
        t._timer = timer;
      };
      setTimeout(run, 40);
      return id;
    }
  };
})();

/* ---------- 数据层 ---------- */
const DEFAULTS = {
  v: 1,
  settings: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat' }],
    model: 'deepseek-chat',
    temp: 0.85,
    maxTokens: 2600,
    contextChars: 6000,
    system: '你是一位资深的中文文学编辑与写作搭档。文字干净、克制、有画面感，善于延续作者的语感而不是覆盖它。除非用户明确要求，不要使用 Markdown 标记，不要解释你在做什么。',
    styleSample: '',
    styleNotes: '',
    styles: [],
    styleId: '',
    proofOpts: { typo: true, punct: true, unify: true, unsure: true, terms: '' },
    review: true,
    reviewModel: '',
    reviewRounds: 1,
    desk: {
      split: { port: [0.42, 0.58], land: [0.22, 0.56] },
      sources: [], colors: {}, lastPid: '', memoryScope: 'project'
    },
    memory: { core: [], pending: [], sessions: [], off: [], imported: [] },
    onboarded: false,
    bgTask: true
  },
  projects: []
};
MQ.DEFAULTS = DEFAULTS;
MQ.store = null;

MQ.load = function () {
  let raw = '';
  try { raw = Native.loadStore() || ''; } catch (e) {}
  if (!raw) { try { raw = localStorage.getItem('moqi.store') || ''; } catch (e) {} }
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
  if (!data || typeof data !== 'object') data = JSON.parse(JSON.stringify(DEFAULTS));
  data.settings = Object.assign({}, DEFAULTS.settings, data.settings || {});
  data.settings.proofOpts = Object.assign({}, DEFAULTS.settings.proofOpts, data.settings.proofOpts || {});
  data.settings.styles = Array.isArray(data.settings.styles) ? data.settings.styles : [];
  /* 工作台 / 记忆：老存档没有这两块，补默认值并深拷贝，避免改到 DEFAULTS */
  {
    const dd = DEFAULTS.settings.desk;
    const d = Object.assign({}, dd, data.settings.desk || {});
    {
      const ds = (data.settings.desk || {}).split || {};
      d.split = {
        port: Array.isArray(ds.port) && ds.port.length === 2 ? ds.port.slice() : dd.split.port.slice(),
        land: Array.isArray(ds.land) && ds.land.length === 2 ? ds.land.slice() : dd.split.land.slice()
      };
    }
    d.sources = Array.isArray((data.settings.desk || {}).sources) ? data.settings.desk.sources : [];
    d.colors = Object.assign({}, (data.settings.desk || {}).colors || {});
    data.settings.desk = d;
    delete data.settings.work;
    const dm = DEFAULTS.settings.memory;
    const m = Object.assign({}, dm, data.settings.memory || {});
    ['core', 'pending', 'sessions', 'off', 'imported'].forEach(k => {
      m[k] = Array.isArray((data.settings.memory || {})[k]) ? data.settings.memory[k] : [];
    });
    data.settings.memory = m;
  }
  /* 旧版单一样本自动升级成一份文风 */
  if (!data.settings.styles.length && String(data.settings.styleSample || '').trim()) {
    const sid = 'st_legacy';
    data.settings.styles.push({
      id: sid, name: '我的文风（旧）', notes: data.settings.styleNotes || '',
      files: [{ name: '粘贴的旧稿', text: data.settings.styleSample, chars: words(data.settings.styleSample) }],
      ts: nowTs()
    });
    data.settings.styleId = sid;
  }
  if (data.settings.styles.length && !data.settings.styles.some(s => s.id === data.settings.styleId)) {
    data.settings.styleId = data.settings.styles[0].id;
  }
  data.projects = Array.isArray(data.projects) ? data.projects : [];
  data.projects.forEach(pr => (pr.chat || []).forEach(m => {
    if (m.pending) { m.pending = false; if (!m.content) m.content = '（这条没有写完）'; }
  }));
  MQ.store = data;
  return data;
};

/* ---------- 未保存草稿 ----------
 * 编辑中途手滑退出 / 切后台被系统杀掉，textarea 里的内容只在内存里，一退就没。
 * 这里按「项目 + 场景」旁路存一份到 localStorage（不写进 store，不污染版本树），
 * 再次进入时问一句要不要恢复。恢复只是放回编辑框，仍然要点「完成」才进版本树。 */
MQ.DRAFT_KEY = 'moqi.drafts.v1';
MQ.DRAFT_MAX = 400000;                 // 单篇上限，防止把 localStorage 撑爆
MQ.drafts = function () {
  try { return JSON.parse(localStorage.getItem(MQ.DRAFT_KEY) || '{}') || {}; } catch (e) { return {}; }
};
MQ.draftsPut = function (map) {
  try { localStorage.setItem(MQ.DRAFT_KEY, JSON.stringify(map)); }
  catch (e) { try { localStorage.removeItem(MQ.DRAFT_KEY); } catch (e2) {} }
};
MQ.draftSave = function (pid, text, scope) {
  if (!pid || typeof text !== 'string') return;
  if (text.length > MQ.DRAFT_MAX) text = text.slice(0, MQ.DRAFT_MAX);
  const map = MQ.drafts();
  map[(scope || 'ed') + ':' + pid] = { t: text, at: nowTs() };
  const keys = Object.keys(map);
  if (keys.length > 20) {
    keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
    keys.slice(0, keys.length - 20).forEach(k => { delete map[k]; });
  }
  MQ.draftsPut(map);
};
let draftTimer = null, draftPending = null;
MQ.draftSaveSoon = function (pid, text, scope) {
  draftPending = { pid: pid, text: text, scope: scope };
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (!draftPending) return;
    MQ.draftSave(draftPending.pid, draftPending.text, draftPending.scope);
    draftPending = null;
  }, 350);
};
MQ.draftFlush = function () {
  if (!draftPending) return;
  clearTimeout(draftTimer);
  MQ.draftSave(draftPending.pid, draftPending.text, draftPending.scope);
  draftPending = null;
};
MQ.draftGet = function (pid, scope) {
  return MQ.drafts()[(scope || 'ed') + ':' + pid] || null;
};
/* 全部草稿一次清掉（清空本机数据用），连防抖队列一起撤 */
MQ.draftWipe = function () {
  clearTimeout(draftTimer);
  draftPending = null;
  MQ.draftsPut({});
};
MQ.draftClear = function (pid, scope) {
  const k = (scope || 'ed') + ':' + pid;
  /* 防抖里还排着队的写入要一起撤掉，否则清完又被补回来 */
  if (draftPending && (draftPending.scope || 'ed') + ':' + draftPending.pid === k) {
    clearTimeout(draftTimer);
    draftPending = null;
  }
  const map = MQ.drafts();
  if (!map[k]) return;
  delete map[k];
  MQ.draftsPut(map);
};
MQ.ago = function (ts) {
  const d = Math.max(0, Date.now() - (+ts || 0));
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.round(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.round(d / 3600000) + ' 小时前';
  const t = new Date(+ts);
  return `${t.getMonth() + 1} 月 ${t.getDate()} 日 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};
/* 有草稿就问一句；返回 true 表示弹了框 */
MQ.draftAsk = function (pid, scope, onRestore) {
  const d = MQ.draftGet(pid, scope);
  if (!d || typeof d.t !== 'string') return false;
  const p = MQ.project(pid);
  if (!p) { MQ.draftClear(pid, scope); return false; }
  if (d.t === p.text) { MQ.draftClear(pid, scope); return false; }   // 和正文一致，没什么可恢复
  MQ.openSheet({
    title: '上次的编辑还没保存',
    body: `<p class="hint" style="line-height:1.75">上次写到 <b>${fmtNum(words(d.t))}</b> 字（${MQ.ago(d.at)}），没有存成一版就退出了。</p>
      <p class="hint" style="line-height:1.75;margin-top:10px">恢复只是把它放回编辑框，不会自动保存；点「完成」才会进版本树。</p>`,
    foot: `<button class="btn btn-ghost" id="dfDrop">丢弃</button><button class="btn btn-primary grow" id="dfKeep">恢复</button>`,
    onMount(sheet) {
      const drop = $('#dfDrop', sheet), keep = $('#dfKeep', sheet);
      if (drop) drop.addEventListener('click', () => {
        MQ.draftClear(pid, scope);
        MQ.closeSheet();
        MQ.toast('已丢弃那份草稿');
      });
      if (keep) keep.addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => { try { onRestore(d); } catch (e) {} }, 140);
      });
    }
  });
  return true;
};

document.addEventListener('visibilitychange', () => { if (document.hidden) MQ.draftFlush(); });
window.addEventListener('pagehide', () => MQ.draftFlush());
window.addEventListener('beforeunload', () => MQ.draftFlush());

let saveTimer = null;
MQ.save = function (immediate) {
  const run = () => {
    try { Native.saveStore(JSON.stringify(MQ.store)); } catch (e) {}
    try { localStorage.setItem('moqi.store', JSON.stringify(MQ.store)); } catch (e) {}
  };
  clearTimeout(saveTimer);
  if (immediate) return run();
  saveTimer = setTimeout(run, 350);
};
MQ.cfg = () => MQ.store.settings;

MQ.project = id => MQ.store.projects.find(p => p.id === id);
MQ.touch = p => { p.updatedAt = nowTs(); MQ.save(); };

/* ---------- 初始化一篇示例作品 ---------- */
MQ.seedProject = function () {
  const text = [
    '# 雨停在第七天',
    '',
    '巷口的旧书店换了一块招牌，木头的，字是手写体。我经过时，老板正踩着梯子把最后一枚钉子敲进去，锤子落下，木头发出很轻的一声闷响，像有人在很远的地方合上了一本书。',
    '',
    '这座城已经下了七天的雨。第七天的下午，雨忽然停了，天色没有变亮，只是把声音收走了。屋檐还在滴水，一滴一滴，敲在遮雨棚上，节奏比刚才慢了些。',
    '',
    '我推门进去，纸和灰尘的味道先出来。老板从梯子上下来，说随便看。',
    '',
    '我问他，店名为什么叫「留白」。',
    '',
    '他说，写字的人都知道，写满容易，留白难。',
    '',
    '我把这句话记在手机备忘录里，站着看了很久，没有买书。'
  ].join('\n');
  const ts = nowTs();
  const id = uid('p');
  const commit = {
    id: uid('c'), parent: null, actor: 'you', msg: '开始写作', text, ts: ts - 86400000 * 2, add: words(text), del: 0, branch: 'main'
  };
  const p = {
    id, title: '雨停在第七天', text, createdAt: ts - 86400000 * 2, updatedAt: ts - 3600000,
    annotations: [], commits: [commit], head: commit.id, chat: []
  };
  p.annotations = [
    { id: uid('a'), start: text.indexOf('木头的，字是手写体'), end: text.indexOf('木头的，字是手写体') + 9, color: 0, seq: 1, suggestion: '这里可以再具体一点，比如招牌的颜色或字体给人的感觉。', status: 'open', quote: '木头的，字是手写体', ts: ts - 7200000 }
  ];
  MQ.store.projects.unshift(p);
  MQ.save(true);
  return p;
};

/* ---------- 时间 ---------- */
MQ.timeAgo = function (ts) {
  const d = nowTs() - ts;
  if (d < 60e3) return '刚刚';
  if (d < 3600e3) return Math.floor(d / 60e3) + ' 分钟前';
  if (d < 86400e3) return Math.floor(d / 3600e3) + ' 小时前';
  const dt = new Date(ts), n = new Date();
  const pad = x => String(x).padStart(2, '0');
  if (dt.getFullYear() === n.getFullYear()) return `${dt.getMonth() + 1}月${dt.getDate()}日`;
  return `${dt.getFullYear()}/${pad(dt.getMonth() + 1)}/${pad(dt.getDate())}`;
};
MQ.timeFull = function (ts) {
  const d = new Date(ts), pad = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/* ---------- 提示 ---------- */
MQ.toast = function (msg, ms) {
  const root = $('#toastRoot');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; el.style.transition = '.25s'; }, ms || 2000);
  setTimeout(() => el.remove(), (ms || 2000) + 300);
};

/* ---------- 弹层 ---------- */
let sheetCleanup = null;
MQ.closeSheet = function () {
  const sc = $('#sheetRoot');
  sc.innerHTML = '';
  if (sheetCleanup) { try { sheetCleanup(); } catch (e) {} sheetCleanup = null; }
  document.body.style.overflow = '';
  MQ._chatPaint = null;
};
MQ.openSheet = function ({ title, body, foot, tall, onMount, onClose }) {
  MQ.closeSheet();
  const root = $('#sheetRoot');
  root.innerHTML = `
    <div class="scrim" data-close></div>
    <section class="sheet ${tall ? 'tall' : ''}" role="dialog">
      <div class="sheet-head">
        <div class="grab"></div>
        <div class="sheet-title"><h3>${esc(title || '')}</h3>
          <button class="icon-btn" data-close aria-label="关闭">${MQ.icon('close')}</button></div>
      </div>
      <div class="sheet-body">${body || ''}</div>
      ${foot ? `<div class="sheet-foot">${foot}</div>` : ''}
    </section>`;
  root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => { MQ.closeSheet(); onClose && onClose(); }));
  sheetCleanup = onMount ? (onMount(root.querySelector('.sheet')) || null) : null;
  return root.querySelector('.sheet');
};

/* ---------- 确认弹层 ---------- */
MQ.confirmSheet = function (title, desc, okLabel, onOk) {
  MQ.openSheet({
    title: title,
    body: `<p class="hint" style="line-height:1.7">${esc(desc)}</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="cfmOk">${esc(okLabel || '确定')}</button>`,
    onMount(sheet) {
      $('#cfmOk', sheet).addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => { try { onOk(); } catch (e) {} }, 120);
      });
    }
  });
};

/* ---------- 路由 ---------- */
MQ.route = { name: 'home', params: {} };
MQ.nav = function (name, params, replace) {
  const st = { name, params: params || {} };
  MQ.route = st;
  try {
    if (replace) history.replaceState(st, '', '#' + name);
    else history.pushState(st, '', '#' + name);
  } catch (e) {}
  MQ.render();
};
/* 工作台横屏是临时态：离开 desk 一定把屏幕交回竖屏，
 * 否则回到首页/编辑器还横着，系统栏和布局全错。 */
MQ.releaseDeskOrient = function () {
  if (MQ.route.name === 'desk') return;
  if (!MQ._deskLand) return;
  MQ._deskLand = false;
  try { if (window.Native && window.Native.setOrientation) window.Native.setOrientation('port'); } catch (e) {}
};

MQ.render = function () {
  MQ.draftFlush();                 // 切页前把最后 500ms 的输入落成草稿，别被重建吃掉
  if (MQ._lpClose) MQ._lpClose();
  MQ.releaseDeskOrient();
  if (MQ.PLAG && MQ.PLAG.open) MQ.plagClose();
  if (MQ.REV && MQ.REV.open) MQ.revClose(true);
  const v = $('#view');
  const full = ['editor', 'tree', 'proof', 'desk', 'storage'].indexOf(MQ.route.name) >= 0;
  v.className = 'view' + (full ? ' editor-view' : '');
  $('#tabbar').classList.toggle('hide', full);
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === MQ.route.name));
  window.scrollTo(0, 0);
  const r = MQ.route.name;
  if (r === 'editor') MQ.renderEditor(v, MQ.route.params.id);
  else if (r === 'tree') MQ.renderTree(v, MQ.route.params.id);
  else if (r === 'proof') MQ.renderProof(v);
  else if (r === 'desk') MQ.renderDesk(v, MQ.route.params.id);
  else if (r === 'settings') MQ.renderSettings(v);
  else if (r === 'storage') MQ.renderStorage(v);
  else MQ.renderHome(v);
  if (window.__afterRender) { const f = window.__afterRender; window.__afterRender = null; f(); }
};
window.addEventListener('popstate', e => {
  if (e.state && e.state.name) { MQ.route = e.state; MQ.closeSheet(); MQ.render(); }
  else { MQ.route = { name: 'home', params: {} }; MQ.render(); }
});

/* 原生返回键 */
window.__back = function () {
  if (MQ.PLAG && MQ.PLAG.open) { MQ.plagConfirmQuit(); return 'ok'; }
  if (MQ.REV && MQ.REV.open) { MQ.revCloseConfirm(); return 'ok'; }
  if ($('#sheetRoot').children.length) { MQ.closeSheet(); return 'ok'; }
  if (['editor', 'tree', 'proof', 'desk'].indexOf(MQ.route.name) >= 0) {
    MQ.nav('home', {}, true); return 'ok';
  }
  if (MQ.route.name === 'settings') { MQ.nav('home', {}, true); return 'ok'; }
  if (MQ.route.name === 'storage') { MQ.nav('settings', {}, true); return 'ok'; }
  return 'exit';
};

/* ---------- 通用 UI 片段 ---------- */
MQ.emptyHTML = function (icon, title, desc, actionLabel, actionId) {
  return `<div class="empty">
    <div class="ico">${MQ.icon(icon)}</div>
    <h4>${esc(title)}</h4><p>${esc(desc)}</p>
    ${actionLabel ? `<button class="btn btn-primary btn-sm" id="${actionId}">${esc(actionLabel)}</button>` : ''}
  </div>`;
};
MQ.annoCount = p => (p.annotations || []).filter(a => a.status === 'open').length;
MQ.commitOf = (p, id) => (p.commits || []).find(c => c.id === id);
MQ.headText = p => { const c = MQ.commitOf(p, p.head); return c ? c.text : p.text; };

MQ.commit = function (p, msg, actor, text) {
  const parent = MQ.commitOf(p, p.head);
  const oldText = parent ? parent.text : '';
  const st = MQ.diffStat(oldText, text);
  const c = {
    id: uid('c'), parent: p.head || null, actor, msg,
    text: text, ts: nowTs(), add: st.add, del: st.del, branch: 'main'
  };
  p.commits.push(c);
  p.head = c.id;
  p.text = text;
  p.updatedAt = c.ts;
  MQ.save();
  /* 只要正文落过一次盘，之前攒的草稿就过期了（否则下次进来会把旧内容顶回来） */
  MQ.draftClear(p.id, 'ed');
  MQ.draftClear(p.id, 'desk');
  return c;
};

/* ---------- 行级 diff ---------- */
MQ.splitLines = t => String(t || '').replace(/\r\n/g, '\n').split('\n');
MQ.diffStat = function (a, b) {
  const la = MQ.splitLines(a), lb = MQ.splitLines(b);
  let add = 0, del = 0;
  if (la.length * lb.length > 250000) { add = lb.length; del = la.length; return { add, del }; }
  const n = la.length, m = lb.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = la[i] === lb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (la[i] === lb[j]) { i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { del++; i++; }
    else { add++; j++; }
  }
  del += n - i; add += m - j;
  return { add, del };
};
MQ.diffHTML = function (a, b, limit = 400) {
  const la = MQ.splitLines(a), lb = MQ.splitLines(b);
  // 去掉公共前后缀
  let s = 0; while (s < la.length && s < lb.length && la[s] === lb[s]) s++;
  let ea = la.length, eb = lb.length;
  while (ea > s && eb > s && la[ea - 1] === lb[eb - 1]) { ea--; eb--; }
  const A = la.slice(s, ea), B = lb.slice(s, eb);
  const out = [];
  if (s > 0) out.push(`<div class="skipped">⋯ 前 ${s} 行未变</div>`);
  let n = A.length, m = B.length;
  if (n * m > 200000) {
    A.forEach(l => out.push(`<div class="del">- ${esc(l)}</div>`));
    B.forEach(l => out.push(`<div class="add">+ ${esc(l)}</div>`));
  } else {
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push(`<div class="same">${esc(A[i]) || '&nbsp;'}</div>`); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(`<div class="del">- ${esc(A[i])}</div>`); i++; }
      else { out.push(`<div class="add">+ ${esc(B[j])}</div>`); j++; }
    }
    while (i < n) { out.push(`<div class="del">- ${esc(A[i])}</div>`); i++; }
    while (j < m) { out.push(`<div class="add">+ ${esc(B[j])}</div>`); j++; }
  }
  if (ea < la.length) out.push(`<div class="skipped">⋯ 后 ${la.length - ea} 行未变</div>`);
  if (out.length > limit * 3) out.length = limit * 3;
  return `<div class="diff">${out.join('')}</div>`;
};

window.MQ = MQ;
