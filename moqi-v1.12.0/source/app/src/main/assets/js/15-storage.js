/* ============ 存储与清理 ============ */
/* 设置里原来的「清空本机数据」只有一句确认，看不出到底占了多少、删掉的是什么。
 * 这一页把占用拆成 作品 / 草稿 / 对话 / 文风素材 / 记忆设置 / 缓存，
 * 每项给出真实字节数，可以逐项勾选清理，也可以一次性清空。 */

MQ.ST_COLORS = {
  proj: '#5B58D6', chat: '#2FB6A3', draft: '#FF8A66',
  src: '#9A8BFF', style: '#6FC3D9', mem: '#FFB655',
  cfg: '#C3BEDD', cache: '#A9B3C9', other: '#D6D3E6'
};

/* UTF-8 字节数：中文一个字 3 字节，直接数字符会少算三分之二 */
MQ.byteLen = function (v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v == null ? '' : v);
  try { return new TextEncoder().encode(s).length; }
  catch (e) { try { return unescape(encodeURIComponent(s)).length; } catch (e2) { return s.length * 2; } }
};

MQ.fmtSize = function (b) {
  const n = Math.max(0, Math.round(+b || 0));
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + ' MB';
};

/* 原生侧只报两个数：应用私有目录 + 缓存目录 */
MQ.nativeStats = function () {
  try {
    if (window.Native && window.Native.storageStats) {
      const raw = window.Native.storageStats();
      const o = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
      if (o && typeof o === 'object') return o;
    }
  } catch (e) {}
  return null;
};

MQ.storageProjBytes = function (p) {
  return MQ.byteLen(JSON.stringify({
    a: p.title || '', b: p.text || '',
    c: p.commits || [], d: p.annotations || []
  }));
};

/* 扫描一次，返回分组与合计；页面上所有数字都从这里来 */
MQ.storageScan = function () {
  const st = MQ.store || { projects: [], settings: {} };
  const cfg = st.settings || {};
  const groups = [];
  const mk = (key, title, hint) => {
    const g = { key, title, hint, color: MQ.ST_COLORS[key] || '#C3BEDD', items: [], bytes: 0 };
    groups.push(g);
    return g;
  };

  /* 作品：正文 + 版本树 + 批注 */
  const gProj = mk('proj', '作品', '正文 · 版本 · 批注');
  (st.projects || []).forEach(p => {
    const it = {
      id: 'proj:' + p.id, kind: 'proj', pid: p.id,
      name: p.title || '未命名',
      note: [`${fmtNum(words(p.text))} 字`, `${(p.commits || []).length} 版`]
        .concat((p.annotations || []).length ? [`${p.annotations.length} 批注`] : [])
        .concat([MQ.timeAgo(p.updatedAt || p.createdAt || Date.now())]).join(' · '),
      bytes: MQ.storageProjBytes(p), ts: p.updatedAt || 0
    };
    gProj.items.push(it); gProj.bytes += it.bytes;
  });

  /* 对话记录：单独拎出来，删了不影响正文 */
  const gChat = mk('chat', 'AI 对话记录', '删掉不影响正文');
  (st.projects || []).forEach(p => {
    const c = p.chat || [];
    if (!c.length) return;
    const it = {
      id: 'chat:' + p.id, kind: 'chat', pid: p.id,
      name: p.title || '未命名',
      note: `${c.length} 条消息`,
      bytes: MQ.byteLen(JSON.stringify(c)), ts: p.updatedAt || 0
    };
    gChat.items.push(it); gChat.bytes += it.bytes;
  });

  /* 未保存草稿：存在 localStorage 里，不在 store.json 里 */
  const gDraft = mk('draft', '未保存的草稿', '中途退出时留的那一份');
  const dm = MQ.drafts();
  Object.keys(dm).forEach(k => {
    const d = dm[k] || {};
    const i = k.indexOf(':');
    const scope = i < 0 ? 'ed' : k.slice(0, i);
    const pid = i < 0 ? k : k.slice(i + 1);
    const p = (st.projects || []).find(x => x.id === pid);
    const it = {
      id: 'draft:' + k, kind: 'draft', key: k, pid,
      name: (p ? p.title : '已删除的作品') + (scope === 'desk' ? ' · 工作台' : ' · 编辑中'),
      note: `${fmtNum(words(d.t))} 字 · ${MQ.ago(d.at)}`,
      bytes: MQ.byteLen(JSON.stringify(d)), ts: d.at || 0
    };
    gDraft.items.push(it); gDraft.bytes += it.bytes;
  });

  /* 素材库 */
  const gSrc = mk('src', '素材库', '工作台左栏的参考稿');
  ((cfg.desk || {}).sources || []).forEach(s => {
    const it = {
      id: 'src:' + s.id, kind: 'src', sid: s.id,
      name: s.name || '未命名素材',
      note: `${fmtNum(words(s.text))} 字`,
      bytes: MQ.byteLen(s.text || ''), ts: s.ts || 0
    };
    gSrc.items.push(it); gSrc.bytes += it.bytes;
  });

  /* 文风样本 */
  const gStyle = mk('style', '文风样本', '照着你的语感写的那几篇旧稿');
  (cfg.styles || []).forEach(s => {
    const files = s.files || [];
    const chars = files.reduce((n, f) => n + words(f.text), 0);
    const it = {
      id: 'style:' + s.id, kind: 'style', sid: s.id,
      name: s.name || '未命名文风',
      note: `${files.length} 份样本 · ${fmtNum(chars)} 字${s.id === cfg.styleId ? ' · 当前使用' : ''}`,
      bytes: MQ.byteLen(JSON.stringify(s)), ts: s.ts || 0
    };
    gStyle.items.push(it); gStyle.bytes += it.bytes;
  });

  /* 写作记忆 */
  const gMem = mk('mem', '写作记忆', '它记住的偏好与忌讳');
  const m = cfg.memory || {};
  const memBytes = MQ.byteLen(JSON.stringify({
    a: m.core || [], b: m.pending || [], c: m.sessions || [], d: m.off || [], e: m.imported || []
  }));
  const hasMem = ['core', 'pending', 'sessions', 'imported', 'off'].some(k => (m[k] || []).length > 0);
  if (hasMem && memBytes > 8) {
    gMem.items.push({
      id: 'mem', kind: 'mem',
      name: '记忆库',
      note: [`${(m.core || []).length} 条偏好`]
        .concat((m.sessions || []).length ? [`${m.sessions.length} 次会话`] : [])
        .concat((m.off || []).length ? [`${m.off.length} 条不再记`] : []).join(' · '),
      bytes: memBytes, ts: 0
    });
    gMem.bytes = memBytes;
  }

  /* 接口与偏好：把已经单列的几块剔掉再算，避免重复计 */
  const gCfg = mk('cfg', '接口与偏好', 'Key、模型、参数、提示词');
  const c2 = Object.assign({}, cfg);
  ['styles', 'memory', 'desk', 'styleSample', 'styleNotes'].forEach(k => { delete c2[k]; });
  const cfgBytes = MQ.byteLen(JSON.stringify(c2));
  if (cfgBytes > 8) {
    gCfg.items.push({
      id: 'cfg', kind: 'cfg',
      name: '设置与 API Key',
      note: `${cfg.apiKey ? '已填 Key' : '未填 Key'} · ${cfg.model ? '模型 ' + cfg.model : '未选模型'}`,
      bytes: cfgBytes, ts: 0
    });
    gCfg.bytes = cfgBytes;
  }

  /* 原生侧的真实占用：缓存可删，其余是数据文件 */
  const ns = MQ.nativeStats();
  const gCache = mk('cache', '缓存', '临时文件，删了不影响任何内容');
  if (ns && (ns.cache || 0) > 0) {
    gCache.items.push({
      id: 'cache', kind: 'cache',
      name: '临时缓存',
      note: `${ns.cacheN || 0} 个文件 · 缩略图与临时解包`,
      bytes: ns.cache || 0, ts: 0
    });
    gCache.bytes = ns.cache || 0;
  }

  const logical = groups.reduce((n, g) => n + g.bytes, 0);
  const filesBytes = (ns && ns.files) || 0;
  const total = ns ? (filesBytes + (ns.cache || 0)) : logical;

  /* 数据目录里还有后台任务记录之类的零碎，对不上账时单独列一行，不给删 */
  const rest = ns ? Math.max(0, total - logical) : 0;
  if (rest > 512) {
    const gOther = mk('other', '其他文件', '后台任务记录等，随应用一起删');
    gOther.items.push({
      id: 'other', kind: 'other', pickable: false,
      name: '应用数据文件',
      note: `${ns.filesN || 0} 个文件 · 含后台任务与临时存档`,
      bytes: rest, ts: 0
    });
    gOther.bytes = rest;
  }

  return {
    groups: groups.filter(g => g.items.length),
    logical, total, filesBytes,
    cache: (ns && ns.cache) || 0,
    free: (ns && ns.free) || 0,
    diskTotal: (ns && ns.diskTotal) || 0,
    projects: (st.projects || []).length,
    words: (st.projects || []).reduce((n, p) => n + words(p.text), 0),
    items: groups.reduce((n, g) => n + g.items.filter(i => i.pickable !== false).length, 0)
  };
};

/* 设置页副标题只要一个总数，不必整页扫描 */
MQ.storageTotal = function () {
  const ns = MQ.nativeStats();
  if (ns) return (ns.files || 0) + (ns.cache || 0);
  try { return MQ.storageScan().total; } catch (e) { return 0; }
};

MQ.renderStorage = function (v) {
  const sc = MQ.storageScan();
  MQ._stSel = new Set();
  MQ._stScan = sc;

  const segs = sc.groups.filter(g => g.bytes > 0)
    .map(g => `<i style="flex:${Math.max(0.6, g.bytes / Math.max(1, sc.total) * 100)} 1 0;background:${g.color}"></i>`).join('');

  const legend = sc.groups.filter(g => g.bytes > 0)
    .map(g => `<span><i style="background:${g.color}"></i>${g.title}<b>${MQ.fmtSize(g.bytes)}</b></span>`).join('');

  const rowHTML = it => it.pickable === false
    ? `<div class="st-row ro"><span class="st-ck ro"></span>
        <div class="lab"><b>${esc(it.name)}</b><span>${esc(it.note)}</span></div>
        <span class="st-size">${MQ.fmtSize(it.bytes)}</span></div>`
    : `<button class="st-row" data-id="${esc(it.id)}" data-g="${it.kind}">
        <span class="st-ck"></span>
        <div class="lab"><b>${esc(it.name)}</b><span>${esc(it.note)}</span></div>
        <span class="st-size">${MQ.fmtSize(it.bytes)}</span>
      </button>`;

  const groupHTML = g => {
    if (!g.items.length) return '';
    const pickable = g.items.filter(i => i.pickable !== false).length;
    return `
      <div class="st-sec">
        <div class="st-sec-hd">
          <b>${g.title}</b><span>${g.items.length} 项 · ${MQ.fmtSize(g.bytes)}</span>
          <div class="grow"></div>
          ${pickable > 1 ? `<button class="st-all" data-g="${g.key}">全选</button>` : ''}
        </div>
        <div class="card st-list">${g.items.map(rowHTML).join('')}</div>
      </div>`;
  };

  const empty = !sc.groups.length;

  v.innerHTML = `
    <div class="st-page">
      <div class="st-top">
        <button class="icon-btn" id="stBack" aria-label="返回">${MQ.icon('back')}</button>
        <div class="st-top-t"><b>存储空间</b><span>全部只在这台设备上</span></div>
      </div>

      <div class="st-hero card">
        <div class="st-hero-k">已用空间</div>
        <div class="st-hero-n"><b>${MQ.fmtSize(sc.total).split(' ')[0]}</b><i>${MQ.fmtSize(sc.total).split(' ')[1] || 'B'}</i></div>
        <div class="st-hero-sub">${sc.projects} 篇作品 · ${fmtNum(sc.words)} 字 · ${sc.items} 项可清理</div>
        <div class="st-bar">${segs || '<i style="flex:1;background:#E6E3F2"></i>'}</div>
        <div class="st-legend">${legend || '<span class="muted">还是空的</span>'}</div>
        ${sc.filesBytes ? `<div class="st-hero-foot">数据文件 ${MQ.fmtSize(sc.filesBytes)} · 缓存 ${MQ.fmtSize(sc.cache)}${sc.free ? ` · 手机剩余 ${MQ.fmtSize(sc.free)}` : ''}</div>` : ''}
      </div>

      ${empty ? `<div class="empty" style="margin-top:18px">
          <div class="ico">${MQ.icon('folder')}</div>
          <h4>占地方的东西都清掉了</h4>
          <p>现在只剩应用本身。<br>下次写的内容会重新记在这里。</p>
        </div>` : sc.groups.map(groupHTML).join('')}

      <div class="set-title">全部清空</div>
      <div class="set-card card" style="padding:0 16px">
        <button class="set-row" style="width:100%;text-align:left" id="stWipe">
          <div class="lab"><b style="color:#C83838">清空本机数据</b><span>作品、草稿、文风、记忆与 Key，一次删干净</span></div>${MQ.icon('trash')}
        </button>
      </div>
      <p class="hint" style="line-height:1.75">清理只发生在这台设备上，没有云端副本可以找回。删之前建议先在「设置 → 数据」导出一份备份。</p>

      <div class="st-foot" id="stFoot">
        <div class="grow"><b id="stSelN">还没勾选</b><span id="stSelB">勾选要清理的项目</span></div>
        <button class="btn btn-danger" id="stDel" disabled>清理所选</button>
      </div>
    </div>`;

  $('#stBack', v).addEventListener('click', () => MQ.nav('settings', {}, true));

  v.querySelectorAll('.st-row[data-id]').forEach(row => {
    row.addEventListener('click', () => {
      const id = row.dataset.id;
      if (MQ._stSel.has(id)) MQ._stSel.delete(id); else MQ._stSel.add(id);
      const ck = row.querySelector('.st-ck');
      const on = MQ._stSel.has(id);
      ck.classList.toggle('on', on);
      ck.innerHTML = on ? MQ.icon('check') : '';
      MQ.storageSyncFoot();
    });
  });

  v.querySelectorAll('.st-all').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = sc.groups.find(x => x.key === btn.dataset.g);
      if (!g) return;
      const ids = g.items.filter(i => i.pickable !== false).map(i => i.id);
      const all = ids.every(id => MQ._stSel.has(id));
      ids.forEach(id => { if (all) MQ._stSel.delete(id); else MQ._stSel.add(id); });
      v.querySelectorAll(`.st-row[data-g="${g.key}"]`).forEach(row => {
        const on = MQ._stSel.has(row.dataset.id);
        const ck = row.querySelector('.st-ck');
        ck.classList.toggle('on', on);
        ck.innerHTML = on ? MQ.icon('check') : '';
      });
      btn.textContent = all ? '全选' : '取消全选';
      MQ.storageSyncFoot();
    });
  });

  $('#stDel', v).addEventListener('click', () => MQ.storageCleanConfirm());
  $('#stWipe', v).addEventListener('click', () => MQ.storageClearAll());

  MQ.storageSyncFoot();
};

MQ.storageSyncFoot = function () {
  const sel = MQ._stSel || new Set();
  const sc = MQ._stScan || { groups: [] };
  let bytes = 0;
  const byKind = {};
  sel.forEach(id => {
    const kind = String(id).split(':')[0];
    byKind[kind] = (byKind[kind] || 0) + 1;
  });
  sc.groups.forEach(g => g.items.forEach(it => { if (sel.has(it.id)) bytes += it.bytes; }));

  const n = $('#stSelN'), b = $('#stSelB'), btn = $('#stDel');
  if (!n || !b || !btn) return;
  if (!sel.size) {
    n.textContent = '还没勾选';
    b.textContent = '勾选要清理的项目';
    btn.disabled = true;
    return;
  }
  n.textContent = `已选 ${sel.size} 项`;
  b.textContent = `预计释放 ${MQ.fmtSize(bytes)}`;
  btn.disabled = false;
  MQ._stSelBytes = bytes;
  MQ._stSelKind = byKind;
};

MQ.storageCleanConfirm = function () {
  const sel = Array.from(MQ._stSel || []);
  if (!sel.length) { MQ.toast('先勾选要清理的项目'); return; }
  const kind = {};
  sel.forEach(id => { const k = String(id).split(':')[0]; kind[k] = (kind[k] || 0) + 1; });
  const line = [];
  if (kind.proj) line.push(`${kind.proj} 篇作品（含全部版本与批注）`);
  if (kind.chat) line.push(`${kind.chat} 份 AI 对话`);
  if (kind.draft) line.push(`${kind.draft} 份未保存草稿`);
  if (kind.src) line.push(`${kind.src} 份素材`);
  if (kind.style) line.push(`${kind.style} 份文风样本`);
  if (kind.mem) line.push('全部写作记忆');
  if (kind.cfg) line.push('接口配置与偏好');
  if (kind.cache) line.push('临时缓存');

  MQ.openSheet({
    title: '清理所选',
    body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2)">将删除：${line.join('、')}。</p>
      <p style="font-size:13px;line-height:1.7;color:var(--ink3);margin-top:8px">预计释放 <b style="color:var(--ink)">${MQ.fmtSize(MQ._stSelBytes || 0)}</b>。删除后无法恢复，也没有云端副本。</p>
      <button class="btn btn-ghost btn-sm" id="stBackup" style="margin-top:12px">先导出一份备份</button>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-danger grow" id="stOk">确认清理</button>`,
    onMount(sheet) {
      $('#stBackup', sheet).addEventListener('click', () => MQ.exportData(null));
      $('#stOk', sheet).addEventListener('click', () => {
        const res = MQ.storageDelete(sel);
        MQ.closeSheet();
        MQ.render();
        MQ.toast(res.n ? `已清理 ${res.n} 项，释放 ${MQ.fmtSize(res.freed)}` : '没什么可清的', 2400);
      });
    }
  });
};

/* 真正的删除动作；返回清掉的项数与字节数 */
MQ.storageDelete = function (ids) {
  const st = MQ.store;
  const cfg = st.settings;
  let n = 0, freed = 0;

  (ids || []).forEach(raw => {
    const s = String(raw);
    const i = s.indexOf(':');
    const kind = i < 0 ? s : s.slice(0, i);
    const key = i < 0 ? '' : s.slice(i + 1);

    if (kind === 'proj') {
      const p = (st.projects || []).find(x => x.id === key);
      if (!p) return;
      freed += MQ.storageProjBytes(p);
      st.projects = st.projects.filter(x => x.id !== key);
      MQ.draftClear(key, 'ed'); MQ.draftClear(key, 'desk');
      n++;
      return;
    }
    if (kind === 'chat') {
      const p = (st.projects || []).find(x => x.id === key);
      if (!p || !(p.chat || []).length) return;
      freed += MQ.byteLen(JSON.stringify(p.chat));
      p.chat = [];
      n++;
      return;
    }
    if (kind === 'draft') {
      const d = MQ.drafts()[key];
      if (!d) return;
      freed += MQ.byteLen(JSON.stringify(d));
      const c = key.indexOf(':');
      MQ.draftClear(c < 0 ? key : key.slice(c + 1), c < 0 ? 'ed' : key.slice(0, c));
      n++;
      return;
    }
    if (kind === 'src') {
      const list = (cfg.desk || {}).sources || [];
      const s2 = list.find(x => x.id === key);
      if (!s2) return;
      freed += MQ.byteLen(JSON.stringify(s2));
      cfg.desk.sources = list.filter(x => x.id !== key);
      n++;
      return;
    }
    if (kind === 'style') {
      const list = cfg.styles || [];
      const s2 = list.find(x => x.id === key);
      if (!s2) return;
      freed += MQ.byteLen(JSON.stringify(s2));
      cfg.styles = list.filter(x => x.id !== key);
      if (cfg.styleId === key) cfg.styleId = (cfg.styles[0] || {}).id || '';
      n++;
      return;
    }
    if (kind === 'mem') {
      const m = cfg.memory || {};
      freed += MQ.byteLen(JSON.stringify(m));
      cfg.memory = JSON.parse(JSON.stringify(MQ.DEFAULTS.settings.memory));
      n++;
      return;
    }
    if (kind === 'cfg') {
      const c2 = JSON.parse(JSON.stringify(cfg));
      ['styles', 'memory', 'desk', 'styleSample', 'styleNotes'].forEach(k => { delete c2[k]; });
      freed += MQ.byteLen(JSON.stringify(c2));
      const keep = { styles: cfg.styles || [], memory: cfg.memory, desk: cfg.desk };
      const base = JSON.parse(JSON.stringify(MQ.DEFAULTS.settings));
      Object.keys(keep).forEach(k => { if (keep[k] !== undefined) base[k] = keep[k]; });
      st.settings = base;
      n++;
      return;
    }
    if (kind === 'cache') {
      try {
        const f = window.Native && window.Native.clearCache ? window.Native.clearCache() : 0;
        freed += Math.max(0, +f || 0);
        n++;
      } catch (e) {}
    }
  });

  MQ.save(true);
  return { n, freed };
};

MQ.storageClearAll = function () {
  const sc = MQ.storageScan();
  const drafts = Object.keys(MQ.drafts()).length;
  MQ.openSheet({
    title: '清空本机数据',
    body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2)">将删除 ${sc.projects} 篇作品及其全部版本与批注、${drafts} 份未保存草稿、文风样本、素材、写作记忆和 API 配置。</p>
      <p style="font-size:13px;line-height:1.7;color:#C83838;margin-top:8px">这一步不可撤销，也没有云端副本。</p>
      <button class="btn btn-ghost btn-sm" id="stBackup2" style="margin-top:12px">先导出一份备份</button>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-danger grow" id="wipeOk">确认清空</button>`,
    onMount(sheet) {
      $('#stBackup2', sheet).addEventListener('click', () => MQ.exportData(null));
      $('#wipeOk', sheet).addEventListener('click', () => {
        MQ.store = JSON.parse(JSON.stringify(MQ.DEFAULTS));
        MQ.draftWipe();
        try { if (window.Native && window.Native.clearCache) window.Native.clearCache(); } catch (e) {}
        MQ.save(true);
        MQ.closeSheet();
        MQ.nav('home', {}, true);
        MQ.render();
        MQ.toast('已清空');
      });
    }
  });
};
