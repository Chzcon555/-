/* ============ 工作台（三栏 · 对话 · 拖入） ============ */
/* 左：素材库（多色 + 看/关）  中：对话  右：正文（多色标注）
 * 横屏三列，竖屏左栏收成色条 + 上下分屏。比例可拖，按方向分别记忆。 */

MQ.DESK_COLORS = [
  { name: '设定', c: '#BCEFC9', ink: '#2F7D52' },
  { name: '人物', c: '#BEE2FF', ink: '#2C6C96' },
  { name: '冲突', c: '#FFE9A8', ink: '#8A6412' },
  { name: '伏笔', c: '#FFD2DE', ink: '#9B3F5C' },
  { name: '待改', c: '#E0D3FF', ink: '#5B47A6' },
  { name: '弃用', c: '#E2E1EA', ink: '#6E6B80' }
];
MQ.DESK_KINDS = { ref: '参考', draft: '初稿' };

MQ.deskState = { pid: '', editing: false, busy: false, taskId: null, rail: false, drag: null };
MQ.deskScratch = { undo: null, undoEl: null };

MQ.deskCfg = function () {
  const c = MQ.cfg();
  if (!c.desk || typeof c.desk !== 'object') c.desk = {};
  const d = c.desk;
  d.split = d.split || {};
  d.split.port = Array.isArray(d.split.port) && d.split.port.length === 2 ? d.split.port : [0.42, 0.58];
  d.split.land = Array.isArray(d.split.land) && d.split.land.length === 2 ? d.split.land : [0.22, 0.56];
  d.sources = Array.isArray(d.sources) ? d.sources : [];
  d.colors = Object.assign({}, { 0: '设定', 1: '人物', 2: '冲突', 3: '伏笔', 4: '待改', 5: '弃用' }, d.colors || {});
  d.lastPid = d.lastPid || '';
  return d;
};

/* ---------- 打开 ---------- */
MQ.deskOpen = function (pid) {
  const d = MQ.deskCfg();
  let p = pid ? MQ.project(pid) : (d.lastPid ? MQ.project(d.lastPid) : null);
  if (!p) p = MQ.store.projects[0];
  if (!p) { MQ.newProjectSheet(); return; }
  d.lastPid = p.id;
  MQ.save();
  MQ.nav('desk', { id: p.id });
};

/* ---------- 渲染 ---------- */
MQ.renderDesk = function (v, id) {
  const d = MQ.deskCfg();
  let p = id ? MQ.project(id) : null;
  if (!p) p = MQ.project(d.lastPid) || MQ.store.projects[0];
  if (!p) { MQ.nav('home', {}, true); return; }
  d.lastPid = p.id; MQ.save();
  MQ.deskState.pid = p.id;
  MQ.deskState.editing = false;
  MQ.deskState.busy = false;
  MQ.deskState.taskId = null;
  MQ.deskState.caret = null;
  MQ.deskScratch.undo = null;

  v.innerHTML = `
  <div class="dk" id="dk">
    <div class="dk-bar" id="dkBar">
      <button class="icon-btn" id="dkBack" aria-label="返回">${MQ.icon('back')}</button>
      <div class="dk-ttl" id="dkTtl">
        <b class="ellipsis">${esc(p.title)}</b>
        <span id="dkMeta">${fmtNum(words(p.text))} 字 · ${MQ.annoCount(p)} 标注</span>
      </div>
      <button class="chip dk-ori" id="dkOri"><span id="dkOriTxt">横屏</span></button>
      <button class="icon-btn" id="dkMenu" aria-label="更多">${MQ.icon('more')}</button>
    </div>
    <div class="dk-body" id="dkBody">
      <aside class="dk-src" id="dkSrc">
        <div class="dk-src-hd"><span id="dkSrcTitle">素材</span><button class="dk-mini" id="dkAddSrc" aria-label="导入素材">${MQ.icon('plus')}</button></div>
        <div class="dk-src-list" id="dkSrcList"></div>
      </aside>
      <div class="dk-vsp" id="dkSp1" data-sp="src"></div>
      <div class="dk-main" id="dkMain">
        <section class="dk-chat" id="dkChat">
          <div class="dk-hd">
            <span>对话</span>
            <button class="dk-mini" id="dkChatMenu" aria-label="对话选项">${MQ.icon('more')}</button>
          </div>
          <div class="dk-msgs" id="dkMsgs"></div>
          <div class="dk-inbar" id="dkInbar">
            <textarea id="dkIn" rows="1" placeholder="直接说，不用答题"></textarea>
            <button class="dk-send" id="dkSend" aria-label="发送">${MQ.icon('arrow')}</button>
          </div>
        </section>
        <div class="dk-hsp" id="dkSp2" data-sp="chath"></div>
        <section class="dk-write" id="dkWrite">
          <div class="dk-hd">
            <span id="dkWrTitle">正文</span>
            <div class="grow"></div>
            <div class="dk-anno-nav" id="dkAnnoNav">
              <button class="dk-anno-go" id="dkAnnoGo" aria-label="跳到下一条标注">
                ${MQ.icon('scan')}<span id="dkAnnoNavTxt">标注</span>
              </button>
              <button class="dk-anno-more" id="dkAnnoMore" aria-label="标注清单">▾</button>
            </div>
            <button class="dk-mini" id="dkPen" aria-label="标注颜色">${MQ.icon('mark')}</button>
            <button class="dk-mini" id="dkEdit" aria-label="编辑">${MQ.icon('pen')}</button>
          </div>
          <div class="dk-doc-wrap" id="dkDocWrap"><div class="dk-doc" id="dkDoc"></div></div>
        </section>
      </div>
    </div>
  </div>`;

  MQ.deskApplyMode();
  MQ.deskPaintSrc();
  MQ.deskPaintMsgs();
  MQ.deskDoc();
  MQ.deskLayout();

  $('#dkBack', v).addEventListener('click', () => {
    if (MQ.deskState.editing) { MQ.deskEdit(false); return; }
    MQ.nav('home', {}, true);
  });
  $('#dkTtl', v).addEventListener('click', () => MQ.renameSheet(p));
  $('#dkMenu', v).addEventListener('click', MQ.deskMenu);
  $('#dkOri', v).addEventListener('click', MQ.deskToggleOrient);
  $('#dkAddSrc', v).addEventListener('click', MQ.deskImportSheet);
  $('#dkEdit', v).addEventListener('click', () => MQ.deskEdit(!MQ.deskState.editing));
  $('#dkPen', v).addEventListener('click', MQ.deskPenSheet);
  $('#dkAnnoGo', v).addEventListener('click', () => MQ.deskAnnoStep(1));
  $('#dkAnnoMore', v).addEventListener('click', () => MQ.deskAnnoNavSheet(p));
  $('#dkChatMenu', v).addEventListener('click', MQ.deskChatMenu);
  $('#dkSend', v).addEventListener('click', MQ.deskSend);

  const inp = $('#dkIn', v);
  inp.addEventListener('input', () => {
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 104) + 'px';
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); MQ.deskSend(); }
  });

  MQ.deskBindSplit();
  MQ.deskBindSel();
  MQ.deskScrollMsgs();

  /* 工作台里也有草稿：上次改到一半退出，进来问一句 */
  setTimeout(() => {
    if (MQ.route.name !== 'desk') return;
    if ((MQ.route.params || {}).id && MQ.route.params.id !== p.id) return;
    if (MQ.deskState.editing) return;
    MQ.draftAsk(p.id, 'desk', d => MQ.draftRestoreDesk(p, d));
  }, 340);
};

/* ---------- 朝向 ---------- */
MQ.deskIsLand = function () {
  const dk = $('#dk');
  if (dk && dk.classList.contains('land')) return true;
  return window.innerWidth >= 620 && window.innerWidth > window.innerHeight * 1.05;
};
MQ.deskApplyMode = function () {
  const dk = $('#dk'); if (!dk) return;
  const land = MQ.deskIsLand();
  const changed = MQ._deskLand !== land;
  MQ._deskLand = land;
  dk.classList.toggle('land', land);
  dk.classList.toggle('port', !land);
  const t = $('#dkOriTxt');
  if (t) t.textContent = land ? '竖屏' : '横屏';
  MQ.deskLayout();
  if (changed) MQ.deskPaintSrc();
};
MQ.deskToggleOrient = function () {
  const land = MQ.deskIsLand();
  MQ._deskLand = !land;   // 立刻记下目标态，退出时据此恢复竖屏
  const dk = $('#dk');
  if (dk) { dk.classList.toggle('land', !land); dk.classList.toggle('port', land); }
  const t = $('#dkOriTxt'); if (t) t.textContent = land ? '横屏' : '竖屏';
  try { if (window.Native && window.Native.setOrientation) window.Native.setOrientation(land ? 'port' : 'land'); } catch (e) {}
  setTimeout(() => { MQ.deskApplyMode(); MQ.deskLayout(); }, 60);
};

/* ---------- 布局与拖拽 ---------- */
MQ.deskLayout = function () {
  const dk = $('#dk'); if (!dk) return;
  const d = MQ.deskCfg();
  const land = dk.classList.contains('land');
  const bar = $('#dkBar'), main = $('#dkMain'), src = $('#dkSrc'), chat = $('#dkChat'), write = $('#dkWrite');
  if (!bar || !main || !src || !chat || !write) return;
  const W = dk.clientWidth;
  const H = dk.clientHeight - bar.offsetHeight;
  if (land) {
    const a = d.split.land[0], b = d.split.land[1];
    src.style.width = Math.max(120, Math.round(W * a)) + 'px';
    chat.style.flex = '0 0 ' + Math.max(210, Math.round(W * (b - a))) + 'px';
    chat.style.height = '';
    src.style.height = '';
  } else {
    src.style.width = '52px';
    chat.style.flex = '0 0 ' + Math.round(Math.max(96, (H - 7) * d.split.port[0])) + 'px';
    chat.style.height = '';
  }
};

MQ.deskBindSplit = function () {
  ['#dkSp1', '#dkSp2'].forEach(sel => {
    const el = $(sel); if (!el) return;
    el.addEventListener('pointerdown', e => {
      const dk = $('#dk'); if (!dk) return;
      e.preventDefault();
      const land = dk.classList.contains('land');
      const kind = el.dataset.sp;
      if (kind === 'src' && !land) return;
      const W = dk.clientWidth;
      const src = $('#dkSrc'), chat = $('#dkChat');
      let started = false;
      const move = ev => {
        started = true;
        if (kind === 'src') {
          const w = clamp(ev.clientX - dk.getBoundingClientRect().left, 132, W * 0.42);
          src.style.width = w + 'px';
        } else if (kind === 'chatw') {
          const left = src.getBoundingClientRect().right;
          const w = clamp(ev.clientX - left, 210, W * 0.58);
          chat.style.flex = '0 0 ' + w + 'px';
        } else {
          const bar = $('#dkBar');
          const top = (bar ? bar.getBoundingClientRect().bottom : 0);
          const h = clamp(ev.clientY - top, 96, dk.clientHeight - top - 110);
          chat.style.flex = '0 0 ' + h + 'px';
        }
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.body.classList.remove('dk-dragging');
        if (!started) return;
        const d = MQ.deskCfg();
        if (kind === 'src') d.split.land[0] = clamp(src.getBoundingClientRect().width / W, 0.14, 0.40);
        else if (kind === 'chatw') d.split.land[1] = clamp(chat.getBoundingClientRect().right / W - (dk.getBoundingClientRect().left + src.getBoundingClientRect().width) / W + d.split.land[0], 0.34, 0.72);
        else {
          const bar = $('#dkBar');
          const H = dk.clientHeight - (bar ? bar.offsetHeight : 0);
          d.split.port[0] = clamp(chat.getBoundingClientRect().height / H, 0.25, 0.68);
        }
        MQ.save();
        MQ.deskLayout();
      };
      document.body.classList.add('dk-dragging');
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  });
};

/* ---------- 素材 ---------- */
MQ.deskPaintSrc = function () {
  const d = MQ.deskCfg();
  const list = $('#dkSrcList'); if (!list) return;
  const land = MQ.deskIsLand();
  const items = d.sources || [];
  if (!items.length) {
    list.innerHTML = `<div class="dk-src-empty">${land ? '还没有素材<br>点 + 导入' : ''}</div>`;
    return;
  }
  list.innerHTML = items.map((s, i) => {
    const col = MQ.DESK_COLORS[(s.color || 0) % 6];
    const off = s.on === false;
    if (!land) {
      return `<button class="dk-dot-item ${off ? 'off' : ''}" data-src="${s.id}" title="${esc(s.title)}">
        <i style="background:${col.c}"></i><span style="color:${col.ink}">${esc(s.title.slice(0, 1))}</span></button>`;
    }
    return `<div class="dk-src-item ${off ? 'off' : ''}" data-src="${s.id}">
      <i style="background:${col.c}"></i>
      <div class="dk-src-txt"><b class="ellipsis">${esc(s.title)}</b>
        <span>${MQ.DESK_KINDS[s.kind || 'ref']} · ${fmtNum(words(s.text))} 字</span></div>
      <button class="dk-eye" data-eye="${s.id}" aria-label="给 AI 看">${MQ.icon(off ? 'eyeoff' : 'eye')}</button>
    </div>`;
  }).join('');
  $$('[data-src]', list).forEach(el => el.addEventListener('click', e => {
    if (e.target.closest('[data-eye]')) return;
    const s = MQ.deskCfg().sources.find(x => x.id === el.dataset.src);
    if (s) MQ.deskSrcSheet(s);
  }));
  $$('[data-eye]', list).forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const s = MQ.deskCfg().sources.find(x => x.id === b.dataset.eye);
    if (!s) return;
    s.on = s.on === false;
    MQ.save();
    MQ.deskPaintSrc();
    MQ.toast(s.on === false ? '这篇不发给 AI 了' : '已加入上下文');
  }));
  const hd = $('#dkSrcTitle');
  if (hd) hd.textContent = land ? `素材 ${items.length}` : '';
};

MQ.deskAddSources = function (arr, kind) {
  const d = MQ.deskCfg();
  let added = 0, skipped = 0, chars = 0;
  (d.sources || []).forEach(s => chars += s.text.length);
  arr.forEach(f => {
    let text = String((f && f.text) || '').replace(/\r\n/g, '\n').trim();
    if (!text || text.length < 6) { skipped++; return; }
    if (text.length > 120000) text = text.slice(0, 120000);
    if (chars + text.length > 400000) { skipped++; return; }
    chars += text.length;
    d.sources.push({
      id: uid('s'), title: String((f && f.name) || '未命名').replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || '未命名',
      text, color: (d.sources.length % 5), on: true, kind: kind || 'ref', ts: nowTs()
    });
    added++;
  });
  MQ.save(true);
  MQ.deskPaintSrc();
  if (!added) { MQ.toast(skipped ? '这些文件没有可用正文，或素材库已满' : '没读到内容'); return; }
  MQ.toast(`已放入 ${added} 份素材` + (skipped ? `，跳过 ${skipped} 份` : ''));
};

MQ.deskSrcSheet = function (s) {
  const d = MQ.deskCfg();
  MQ.openSheet({
    title: '素材',
    tall: true,
    body: `
      <p class="field-label">标题</p>
      <input class="input" id="dsName" value="${esc(s.title)}">
      <p class="field-label">这份是</p>
      <div class="dk-seg" id="dsKind">
        <button data-k="ref" class="${(s.kind || 'ref') === 'ref' ? 'on' : ''}">参考（只给 AI 看）</button>
        <button data-k="draft" class="${s.kind === 'draft' ? 'on' : ''}">初稿（可并入正文）</button>
      </div>
      <p class="field-label">颜色 · 给 AI 的提示</p>
      <div class="dk-color-row" id="dsColor">
        ${MQ.DESK_COLORS.slice(0, 5).map((c, i) => `<button class="dk-cd ${i === (s.color || 0) % 6 ? 'on' : ''}" data-c="${i}" style="--c:${c.c}"><span>${c.name}</span></button>`).join('')}
      </div>
      <p class="field-label">正文前 600 字</p>
      <div class="dk-peek">${esc(s.text.slice(0, 600))}</div>
      <div class="row gap8" style="margin-top:12px">
        <button class="btn btn-ghost grow" id="dsEye">${s.on === false ? '让 AI 看这篇' : '暂时不看这篇'}</button>
      </div>`,
    foot: `<button class="btn btn-danger" id="dsDel" style="width:52px;padding:0">${MQ.icon('trash')}</button>
      <button class="btn btn-primary grow" id="dsDone">好了</button>`,
    onMount(sheet) {
      $$('#dsKind button', sheet).forEach(b => b.addEventListener('click', () => {
        s.kind = b.dataset.k;
        $$('#dsKind button', sheet).forEach(x => x.classList.toggle('on', x === b));
        MQ.save(); MQ.deskPaintSrc();
      }));
      $$('#dsColor .dk-cd', sheet).forEach(b => b.addEventListener('click', () => {
        s.color = +b.dataset.c;
        $$('#dsColor .dk-cd', sheet).forEach(x => x.classList.toggle('on', x === b));
        MQ.save(); MQ.deskPaintSrc();
      }));
      $('#dsEye', sheet).addEventListener('click', () => {
        s.on = s.on === false;
        MQ.save(); MQ.deskPaintSrc(); MQ.closeSheet();
      });
      $('#dsDel', sheet).addEventListener('click', () => {
        MQ.closeSheet();
        MQ.confirmSheet('删除这份素材', `「${s.title}」会从素材库移除，正文不受影响。`, '删除', () => {
          d.sources = d.sources.filter(x => x.id !== s.id);
          MQ.save(true); MQ.deskPaintSrc();
        });
      });
      $('#dsDone', sheet).addEventListener('click', () => {
        const nm = $('#dsName', sheet).value.trim();
        if (nm) s.title = nm.slice(0, 40);
        MQ.save(); MQ.closeSheet(); MQ.deskPaintSrc();
      });
    }
  });
};

MQ.deskImportSheet = function () {
  MQ.openSheet({
    title: '导入素材',
    body: `<div class="set-group card" style="padding:4px 16px">
      <button class="set-row" style="width:100%;text-align:left" data-act="file"><div class="lab"><b>本地文件</b><span>txt / md，可一次选多个</span></div>${MQ.icon('folder')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="proj"><div class="lab"><b>App 里的作品</b><span>把旧稿放进素材库</span></div>${MQ.icon('file')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="paste"><div class="lab"><b>粘贴一段</b><span>设定、片段、笔记</span></div>${MQ.icon('copy')}</button>
    </div><p class="hint">素材只存在本机。默认「参考」只给 AI 看，不会进正文；标成「初稿」的可以拖进写作区合并。</p>`,
    onMount(sheet) {
      $$('[data-act]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.act;
        MQ.closeSheet();
        if (a === 'file') { MQ.__pickFor = 'desk'; setTimeout(() => { if (window.Native && window.Native.pickStyleFiles) window.Native.pickStyleFiles(); else MQ.toast('预览模式不能选文件'); }, 180); }
        if (a === 'proj') setTimeout(MQ.deskPickProjects, 200);
        if (a === 'paste') setTimeout(() => MQ.deskAddSources([{ name: '粘贴的素材', text: '' }], 'ref'), 200);
      }));
    }
  });
};

MQ.deskPickProjects = function () {
  const cur = MQ.deskState.pid;
  const list = MQ.store.projects.filter(p => p.id !== cur);
  if (!list.length) { MQ.toast('还没有别的作品'); return; }
  MQ.openSheet({
    title: '放进素材库',
    tall: true,
    body: list.map(p => `<button class="dk-pick" data-p="${p.id}">
      <b class="ellipsis">${esc(p.title)}</b><span>${fmtNum(words(p.text))} 字 · ${MQ.timeAgo(p.updatedAt)}</span></button>`).join(''),
    onMount(sheet) {
      $$('[data-p]', sheet).forEach(b => b.addEventListener('click', () => {
        const p = MQ.project(b.dataset.p);
        MQ.closeSheet();
        if (p) MQ.deskAddSources([{ name: p.title, text: p.text }], 'draft');
      }));
    }
  });
};

/* 多选文件的回调（与文风库、记忆共用同一个原生回调，用 __pickFor 分流） */
(function () {
  const prev = window.__onStyleFiles;
  window.__onStyleFiles = function (json) {
    if (MQ.__pickFor === 'desk') {
      MQ.__pickFor = '';
      let arr = [];
      try { arr = JSON.parse(json || '[]'); } catch (e) { arr = []; }
      MQ.deskAddSources(arr, 'ref');
      return;
    }
    if (prev) prev(json);
  };
})();

/* ---------- 对话 ---------- */
MQ.deskScrollMsgs = function () {
  const box = $('#dkMsgs');
  if (box) box.scrollTop = box.scrollHeight;
};

MQ.deskPaintMsgs = function (only) {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  p.desk = p.desk || {};
  const chat = p.desk.chat || [];
  const box = $('#dkMsgs'); if (!box) return;
  if (!chat.length) {
    box.innerHTML = `<div class="dk-hello">
      <b>说说你想怎么写</b>
      <p>左边勾上要它看的素材，右边就是要改的正文。<br>它只回话，不问你一串问题。</p>
      <div class="dk-eg">
        <button data-eg="帮我把开场改得更冷一点，别解释设定">开场再冷一点</button>
        <button data-eg="用左栏「设定」里的词，把这段的规则藏进动作里">把设定藏进动作</button>
      </div>
    </div>`;
    $$('[data-eg]', box).forEach(b => b.addEventListener('click', () => {
      const inp = $('#dkIn'); if (inp) { inp.value = b.dataset.eg; inp.focus(); }
    }));
    return;
  }
  if (only) {
    const el = box.querySelector(`[data-mid="${only}"]`);
    const m = chat.find(x => x.id === only);
    if (el && m) {
      const body = el.querySelector('.dk-bubble');
      if (body) body.innerHTML = MQ.deskBodyHTML(m);
      const fw = el.querySelector('.dk-frags');
      if (fw) fw.innerHTML = MQ.deskFragsHTML(m);
      MQ.deskBindFrags(el);
      MQ.deskScrollMsgs();
      return;
    }
  }
  box.innerHTML = chat.map(m => `<div class="dk-msg ${m.role}" data-mid="${m.id}">
      <div class="dk-bubble">${MQ.deskBodyHTML(m)}</div>
      <div class="dk-frags">${MQ.deskFragsHTML(m)}</div>
    </div>`).join('');
  box.querySelectorAll('.dk-msg').forEach(el => MQ.deskBindFrags(el));
  MQ.deskScrollMsgs();
};

MQ.deskBodyHTML = function (m) {
  const t = String(m.text || '');
  if (!t && m.pending) return '<span class="dk-dots"><i></i><i></i><i></i></span>';
  return esc(t).replace(/\n/g, '<br>');
};

MQ.deskFragsHTML = function (m) {
  return (m.frags || []).map((f, i) => `<div class="dk-frag" data-fid="${m.id}:${i}">
      <div class="dk-frag-hd"><b>${esc(f.title || '片段')}</b>
        <span class="dk-grip" data-grip="${m.id}:${i}" aria-label="拖到正文"><i></i><i></i><i></i></span></div>
      <p>${esc(f.text)}</p>
      <div class="dk-frag-ft"><button class="dk-ins" data-ins="${m.id}:${i}">插入到光标处</button></div>
    </div>`).join('');
};

MQ.deskBindFrags = function (el) {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  $$('[data-ins]', el).forEach(b => b.addEventListener('click', () => {
    const [mid, i] = b.dataset.ins.split(':');
    const m = (p.desk.chat || []).find(x => x.id === mid);
    const f = m && m.frags && m.frags[+i];
    if (f) MQ.deskInsert(f, null);
  }));
  $$('[data-grip]', el).forEach(g => g.addEventListener('pointerdown', e => MQ.deskDragStart(e, g.dataset.grip)));
};

MQ.deskParse = function (raw) {
  const text = String(raw || '');
  const frags = [];
  const re = /<frag[^>]*?title\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/frag>/gi;
  let m, body = text;
  while ((m = re.exec(text))) {
    const t = m[2].trim();
    if (t) frags.push({ title: (m[1] || '片段').slice(0, 24), text: t });
    body = body.replace(m[0], '');
  }
  body = body.replace(/<frag[^>]*>/gi, '').replace(/<\/frag>/gi, '').trim();
  return { text: body, frags: frags.slice(0, 3) };
};

MQ.deskSend = function () {
  if (MQ.deskState.busy) { MQ.toast('等它说完这句'); return; }
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  const inp = $('#dkIn'); if (!inp) return;
  const q = inp.value.trim();
  if (!q) return;
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }

  p.desk = p.desk || { chat: [] };
  p.desk.chat = p.desk.chat || [];
  const mine = { id: uid('m'), role: 'you', text: q, ts: nowTs() };
  const ai = { id: uid('m'), role: 'ai', text: '', ts: nowTs(), pending: true, frags: [] };
  p.desk.chat.push(mine, ai);
  MQ.save();
  inp.value = ''; inp.style.height = 'auto';
  MQ.deskPaintMsgs();

  MQ.deskState.busy = true;
  const btn = $('#dkSend'); if (btn) btn.classList.add('busy');

  const messages = MQ.deskCtx(p, q);
  MQ.aiChat({
    messages,
    title: '工作台 · ' + p.title,
    onStatus: (s, id) => { if (s === 'running') MQ.deskState.taskId = id; },
    onDelta: t => {
      const parsed = MQ.deskParse(t);
      ai.text = parsed.text;
      ai.frags = parsed.frags;
      MQ.deskPaintMsgs(ai.id);
    }
  }).then(() => {
    ai.pending = false;
    if (!String(ai.text || '').trim() && !(ai.frags || []).length) ai.text = '（这次没有拿到内容，再说一次？）';
    MQ.save();
    MQ.deskPaintMsgs(ai.id);
    if (ai.frags && ai.frags.length) MQ.toast('它可以拖到右边');
    try { MQ.memAuto && MQ.memAuto(p); } catch (e) {}
  }).catch(err => {
    ai.pending = false;
    ai.text = '（没成功：' + (err && err.message ? err.message : '未知错误') + '）';
    MQ.save();
    MQ.deskPaintMsgs(ai.id);
  }).then(() => {
    MQ.deskState.busy = false;
    MQ.deskState.taskId = null;
    const b = $('#dkSend'); if (b) b.classList.remove('busy');
  });
};

MQ.deskChatMenu = function () {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  const n = ((p.desk && p.desk.chat) || []).length;
  MQ.openSheet({
    title: '这段对话',
    body: `<div class="set-group card" style="padding:4px 16px">
      <button class="set-row" style="width:100%;text-align:left" data-act="copy"><div class="lab"><b>复制这段对话</b><span>纯文本，${n} 条</span></div>${MQ.icon('copy')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="clear"><div class="lab"><b style="color:#C83838">清空对话</b><span>正文与素材不动</span></div>${MQ.icon('trash')}</button>
    </div>`,
    onMount(sheet) {
      $$('[data-act]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.act; MQ.closeSheet();
        if (a === 'copy') {
          const txt = ((p.desk && p.desk.chat) || []).map(m => (m.role === 'you' ? '我：' : 'AI：') + m.text).join('\n\n');
          Native.copy(txt); MQ.toast('已复制');
        }
        if (a === 'clear') {
          MQ.confirmSheet('清空这段对话', '消息会删掉，正文和素材不受影响。', '清空', () => {
            p.desk.chat = []; MQ.save(); MQ.deskPaintMsgs();
          });
        }
      }));
    }
  });
};

/* ---------- 上下文 ---------- */
MQ.deskGrams = function (q) {
  const s = String(q || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
};

MQ.deskPickPara = function (src, q, max) {
  const paras = String(src.text || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!paras.length) return '';
  const g = MQ.deskGrams(q);
  let picked = paras;
  if (g.length) {
    const scored = paras.map((t, i) => {
      let n = 0; g.forEach(x => { if (t.indexOf(x) >= 0) n++; });
      return { t, i, n };
    }).filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
    if (scored.length) picked = scored.slice(0, 3).map(x => x.t);
  }
  if (picked === paras) picked = paras.slice(0, 3);
  let out = '';
  picked.forEach(t => { if (out.length < max) out += t + '\n'; });
  return out.slice(0, max);
};

MQ.deskCtx = function (p, q) {
  const cfg = MQ.cfg();
  const d = MQ.deskCfg();
  const colors = MQ.DESK_COLORS.map((c, i) => `${c.name}=${i}`).join('、');
  const rules = [
    '【工作台】你在一个三栏工作台里：左边是作者给的素材，右边是他正在写的正文，你只在中栏说话。',
    '像搭档一样直接回话。不要列编号问题清单，不要让他先做选择题；他让你改你就给改好的版本。',
    '默认 120 字以内。需要给正文时，把可插入的段落放进 <frag title="短语">段落</frag>，一次最多 2 个；标签外只写一两句说明。',
    '信息确实不够时最多反问一句，然后仍然给一版能用的。',
    '引用素材时写「《标题》」，不要编造素材里没有的设定。不要输出 Markdown 标题、加粗、代码块。',
    '作者可以在素材和正文上标颜色，颜色含义：' + MQ.DESK_COLORS.map(c => c.name).join('、') + '。看到标注时按含义理解。'
  ].join('\n');

  const budget = Number(cfg.contextChars) || 6000;
  let left = budget;

  const onSrc = (d.sources || []).filter(s => s.on !== false);
  let srcBlock = '';
  onSrc.slice(0, 8).forEach(s => {
    if (left < 300) return;
    const txt = MQ.deskPickPara(s, q, Math.min(900, left - 120));
    if (!txt) return;
    left -= txt.length;
    srcBlock += `\n【素材·${MQ.DESK_COLORS[(s.color || 0) % 6].name}】《${s.title}》(${MQ.DESK_KINDS[s.kind || 'ref']})\n${txt}\n`;
  });

  const text = p.text || '';
  let body = '';
  if (text) {
    if (text.length <= budget) body = text;
    else {
      const pick = MQ.deskPickPara({ text }, q, Math.min(2200, left - 100));
      body = (pick || text.slice(0, 1800)) + '\n……（后文省略）';
    }
  }

  const annos = (p.annotations || []).filter(a => a.status === 'open').slice(0, 12);
  const annoBlock = annos.length
    ? '\n【正文标注】\n' + annos.map(a => `- 「${a.quote.slice(0, 40)}」→ ${MQ.DESK_COLORS[a.color % 6].name}${a.suggestion ? '（' + a.suggestion.slice(0, 60) + '）' : ''}`).join('\n')
    : '';

  let memBlock = '';
  try { memBlock = MQ.memPrompt ? (MQ.memPrompt(p, q) || '') : ''; } catch (e) { memBlock = ''; }

  const sys = [
    cfg.system || '',
    rules,
    memBlock,
    srcBlock,
    body ? `\n【正在写的正文】《${p.title}》\n${body}` : '',
    annoBlock
  ].filter(Boolean).join('\n\n');

  const hist = ((p.desk && p.desk.chat) || []).slice(-9, -1).map(m => {
    let t = m.text || '';
    (m.frags || []).forEach(f => { t += '\n' + f.text; });
    return { role: m.role === 'you' ? 'user' : 'assistant', content: t.slice(0, 700) };
  }).filter(m => m.content.trim());

  return [{ role: 'system', content: sys }].concat(hist).concat([{ role: 'user', content: q }]);
};

/* ---------- 写作区 ---------- */
MQ.deskDoc = function () {
  const p = MQ.project(MQ.deskState.pid);
  const root = $('#dkDoc'); if (!p || !root) return;
  if (MQ.deskState.editing) return;
  const annos = (p.annotations || []).filter(a => a.status === 'open').sort((a, b) => a.start - b.start);
  const blocks = MQ.parseBlocks(p.text);
  const frag = document.createDocumentFragment();
  let skipped = false;
  blocks.forEach(b => {
    if (b.type === 'blank') return;
    const ts = b.start + b.prefixLen;
    if (b.type === 'h1' && !skipped && b.text.trim() === String(p.title).trim()) { skipped = true; return; }
    if (b.type === 'h1' || b.type === 'h2') skipped = true;
    let el;
    if (b.type === 'hr') el = document.createElement('hr');
    else {
      el = document.createElement(b.type === 'h1' ? 'h2' : b.type === 'h3' ? 'h3' : b.type === 'quote' ? 'blockquote' : b.type === 'li' ? 'li' : 'p');
      el.dataset.t = String(ts);
      el.dataset.e = String(ts + b.text.length);
      const te = ts + b.text.length;
      const hits = annos.filter(a => a.end > ts && a.start < te);
      if (!hits.length) el.textContent = b.text;
      else {
        let cur = ts; const nodes = [];
        hits.forEach(a => {
          const s = Math.max(a.start, ts), e = Math.min(a.end, te);
          if (e <= s) return;
          if (s > cur) nodes.push(document.createTextNode(p.text.slice(cur, s)));
          const mk = document.createElement('mark');
          mk.className = 'dk-mk';
          mk.dataset.a = a.id;
          mk.style.setProperty('--c', MQ.DESK_COLORS[a.color % 6].c);
          mk.textContent = p.text.slice(s, e);
          nodes.push(mk);
          cur = e;
        });
        if (cur < te) nodes.push(document.createTextNode(p.text.slice(cur, te)));
        nodes.forEach(n => el.appendChild(n));
      }
    }
    frag.appendChild(el);
  });
  root.innerHTML = '';
  if (!String(p.text || '').trim()) {
    root.innerHTML = '<p class="dk-empty">正文还是空的。<br>可以直接点右上铅笔写，也可以把左边的初稿拖进来。</p>';
  } else {
    root.appendChild(frag);
  }
  root.querySelectorAll('mark.dk-mk').forEach(mk => {
    mk.addEventListener('click', e => {
      e.stopPropagation();
      const a = (p.annotations || []).find(x => x.id === mk.dataset.a);
      if (a) MQ.deskAnnoSheet(a);
    });
  });
  const meta = $('#dkMeta');
  if (meta) meta.textContent = `${fmtNum(words(p.text))} 字 · ${MQ.annoCount(p)} 标注`;
  MQ.deskAnnoPaint();
};

MQ.deskEdit = function (on) {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  const wrap = $('#dkDocWrap'); if (!wrap) return;
  const st = MQ.deskState;
  if (on === st.editing) return;
  if (on) {
    st.editing = true;
    st.y0 = wrap.scrollTop;
    const ta = document.createElement('textarea');
    ta.className = 'dk-ta';
    ta.id = 'dkTa';
    ta.value = p.text;
    ta.spellcheck = false;
    wrap.innerHTML = '';
    wrap.appendChild(ta);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight, wrap.clientHeight) + 'px'; };
    ta.addEventListener('input', () => { grow(); MQ.draftSaveSoon(p.id, ta.value, 'desk'); });
    grow();
    wrap.scrollTop = st.y0;
    try { ta.focus({ preventScroll: true }); } catch (e) {}
    const btn = $('#dkEdit'); if (btn) btn.classList.add('on');
    MQ.deskAnnoPaint();   // 编辑态下也要能跳标注
    MQ.toast('改完点右上铅笔旁的「完成」');
  } else {
    const ta = $('#dkTa');
    const y0 = wrap.scrollTop;
    const old = p.text;
    const nv = ta ? ta.value : old;
    wrap.innerHTML = '<div class="dk-doc" id="dkDoc"></div>';
    st.editing = false;
    const btn = $('#dkEdit'); if (btn) btn.classList.remove('on');
    if (nv !== old) {
      p.text = nv;
      (p.annotations || []).forEach(a => {
        const idx = nv.indexOf(a.quote, Math.max(0, a.start - 80));
        if (idx >= 0) { a.start = idx; a.end = idx + a.quote.length; }
        else a.status = 'lost';
      });
      p.annotations = (p.annotations || []).filter(a => a.status !== 'lost');
      MQ.commit(p, '工作台手改', 'you', nv);
      MQ.toast('已存为一版');
      // 手稿先落盘，再让 AI 查一遍刚改的地方（自动弹清单）
      MQ.revAutoDesk(p, old);
    }
    MQ.deskDoc();
    wrap.scrollTop = y0;
    MQ.draftClear(p.id, 'desk');       // 手改已落盘，草稿不再需要
  }
};

/* 工作台里上次没写完的改动 */
MQ.draftRestoreDesk = function (p, d) {
  if (!d || typeof d.t !== 'string') return;
  if (!MQ.deskState.editing) MQ.deskEdit(true);
  const ta = $('#dkTa');
  if (!ta) return;
  ta.value = d.t;
  ta.dispatchEvent(new Event('input'));
  MQ.toast('已恢复上次的改动，改完点「完成」');
};

/* 选区 → 上色 */
MQ.deskBindSel = function () {
  const root = $('#dkDoc');
  if (!root) return;
  const pick = () => {
    if (MQ._lp) return;
    const sel = window.getSelection && window.getSelection();
    if (!sel || !sel.rangeCount) { MQ.deskKillBar(); return; }
    const r = sel.getRangeAt(0);
    if (!root.contains(r.commonAncestorContainer)) { MQ.deskKillBar(); return; }
    const off = MQ.rangeOffsets(r);
    if (!off) { MQ.deskKillBar(); return; }
    /* 只是点了一下（没选字）：记成插入光标，AI 片段就落在这里 */
    if (sel.isCollapsed) { MQ.deskState.caret = off.start; MQ.deskKillBar(); return; }
    if (off.end - off.start < 1) { MQ.deskKillBar(); return; }
    MQ.deskBar(r, off);
  };
  root.addEventListener('pointerup', () => setTimeout(pick, 60));
  root.addEventListener('touchend', () => setTimeout(pick, 120));
  MQ.bindLongPress(root, {
    project: () => MQ.project(MQ.deskState.pid),
    render: () => MQ.deskDoc(),
    sheet: a => MQ.deskAnnoSheet(a),
    gate: () => !MQ.deskState.editing
  });
  document.addEventListener('selectionchange', () => {
    if (MQ._deskSelT) clearTimeout(MQ._deskSelT);
    MQ._deskSelT = setTimeout(() => { if (window.getSelection && !window.getSelection().isCollapsed) pick(); }, 420);
  });
};

MQ.deskKillBar = function () {
  const b = $('#dkBar2');
  if (b) b.remove();
};

MQ.deskBar = function (range, off) {
  MQ.deskKillBar();
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const el = document.createElement('div');
  el.className = 'dk-selbar';
  el.id = 'dkBar2';
  el.innerHTML = `<span class="dk-selbar-k">标给 AI</span>` +
    MQ.DESK_COLORS.slice(0, 5).map((c, i) => `<button class="dk-cd sm" data-c="${i}" style="--c:${c.c}" aria-label="${c.name}"></button>`).join('');
  const wrap = $('#dkDocWrap').getBoundingClientRect();
  el.style.left = clamp(rect.left - wrap.left + rect.width / 2 - 110, 8, wrap.width - 228) + 'px';
  el.style.top = Math.max(6, rect.top - wrap.top - 46) + 'px';
  $('#dkDocWrap').appendChild(el);
  $$('[data-c]', el).forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    const color = +b.dataset.c;
    const a = MQ.createAnno(MQ.project(MQ.deskState.pid), off.start, off.end, color);
    MQ.deskKillBar();
    try { window.getSelection().removeAllRanges(); } catch (err) {}
    if (a) { MQ.deskDoc(); MQ.deskAnnoSheet(a); }
  }));
};

MQ.deskAnnoSheet = function (a) {
  const p = MQ.project(MQ.deskState.pid);
  const col = MQ.DESK_COLORS[a.color % 6];
  MQ.openSheet({
    title: '标注',
    body: `<div class="anno-quote" style="--c:${col.c}"><span class="tag">${col.name}</span>${esc(a.quote)}</div>
      <p class="field-label">给它一句说明（AI 会看到）</p>
      <textarea class="input" id="dkAnnoNote" placeholder="例如：这里的设定不能一次说完，留到后面的冲突里。">${esc(a.suggestion || '')}</textarea>
      <p class="field-label">颜色</p>
      <div class="dk-color-row" id="dkAnnoColor">
        ${MQ.DESK_COLORS.slice(0, 5).map((c, i) => `<button class="dk-cd ${i === a.color % 6 ? 'on' : ''}" data-c="${i}" style="--c:${c.c}"><span>${c.name}</span></button>`).join('')}
      </div>
      ${MQ.annoChatEntry(p, a)}`,
    foot: `<button class="btn btn-danger" id="dkAnnoDel" style="width:52px;padding:0">${MQ.icon('trash')}</button>
      <button class="btn btn-primary grow" id="dkAnnoOk">保存</button>`,
    onMount(sheet) {
      const anc = $('[data-anc]', sheet);
      if (anc) anc.addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => MQ.annoChatOpen(p, a), 180);
      });
      $$('#dkAnnoColor .dk-cd', sheet).forEach(b => b.addEventListener('click', () => {
        a.color = +b.dataset.c;
        $$('#dkAnnoColor .dk-cd', sheet).forEach(x => x.classList.toggle('on', x === b));
        const q = $('.anno-quote', sheet); if (q) q.style.setProperty('--c', MQ.DESK_COLORS[a.color % 6].c);
      }));
      $('#dkAnnoDel', sheet).addEventListener('click', () => {
        MQ.closeSheet();
        MQ.annoDelete(p, a.id);
        MQ.toast('已删除这条标注');
      });
      $('#dkAnnoOk', sheet).addEventListener('click', () => {
        a.suggestion = $('#dkAnnoNote', sheet).value.trim();
        MQ.save(); MQ.closeSheet(); MQ.deskDoc();
      });
    }
  });
};

MQ.deskPenSheet = function () {
  MQ.openSheet({
    title: '颜色含义',
    body: `<p class="hint" style="margin-top:0">选中正文里的文字，用这些颜色标出来；左边素材也用同一套色。AI 收到的是含义，不是色号。</p>
      <div class="dk-legend">
        ${MQ.DESK_COLORS.map(c => `<div class="dk-lg"><i style="background:${c.c}"></i><b>${c.name}</b><span>${c.ink}</span></div>`).join('')}
      </div>`,
    foot: `<button class="btn btn-primary grow" data-close>知道了</button>`
  });
};

/* ---------- 拖入 ---------- */
MQ.deskDragStart = function (e, fid) {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  const [mid, idx] = String(fid).split(':');
  const m = (p.desk.chat || []).find(x => x.id === mid);
  const f = m && m.frags && m.frags[+idx];
  if (!f) return;
  e.preventDefault();
  const sx = e.clientX, sy = e.clientY;
  let armed = false, ghost = null, line = null, off = null;
  const timer = setTimeout(() => {
    armed = true;
    ghost = document.createElement('div');
    ghost.className = 'dk-ghost';
    ghost.textContent = f.text.slice(0, 90);
    document.body.appendChild(ghost);
    moveGhost(sx, sy);
    line = document.createElement('div');
    line.className = 'dk-drop-line';
    const wrap = $('#dkDocWrap');
    if (wrap) wrap.appendChild(line);
    document.body.classList.add('dk-dragging');
    try { navigator.vibrate && navigator.vibrate(12); } catch (err) {}
  }, 240);

  const moveGhost = (x, y) => {
    if (!ghost) return;
    ghost.style.left = (x - 90) + 'px';
    ghost.style.top = (y - 24) + 'px';
  };

  const hit = (y, x) => {
    const wrap = $('#dkDocWrap'), root = $('#dkDoc');
    if (!wrap || !root) return;
    const wr = wrap.getBoundingClientRect();
    if (x < wr.left || x > wr.right || y < wr.top || y > wr.bottom) { off = null; if (line) line.style.display = 'none'; return; }
    const els = $$('[data-t]', root);
    let best = null;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (y < r.top) { best = { el: els[i], at: 'top' }; break; }
      if (y <= r.bottom) { best = { el: els[i], at: y < r.top + r.height / 2 ? 'top' : 'bottom' }; break; }
    }
    if (!best && els.length) best = { el: els[els.length - 1], at: 'bottom' };
    if (!best) { off = 0; return; }
    const r = best.el.getBoundingClientRect();
    off = best.at === 'top' ? +best.el.dataset.t : +best.el.dataset.e;
    if (line) {
      line.style.display = 'block';
      line.style.top = (r.top - wr.top + wrap.scrollTop + (best.at === 'bottom' ? r.height : -2)) + 'px';
    }
    const edge = 52;
    if (y < wr.top + edge) wrap.scrollTop -= 10;
    else if (y > wr.bottom - edge) wrap.scrollTop += 10;
  };

  const move = ev => {
    if (!armed) {
      if (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8) { clearTimeout(timer); cleanup(); }
      return;
    }
    moveGhost(ev.clientX, ev.clientY);
    hit(ev.clientY, ev.clientX);
  };
  const up = () => {
    clearTimeout(timer);
    const go = armed && off != null;
    cleanup();
    if (go) MQ.deskInsert(f, off);
    else if (armed) MQ.toast('松手的位置不在正文里');
  };
  const cleanup = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    if (ghost) ghost.remove();
    if (line) line.remove();
    document.body.classList.remove('dk-dragging');
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
};

/* 光标：编辑态取 textarea 的选区，阅读态取最后点在正文里的位置 */
MQ.deskCaretOffset = function () {
  const ta = $('#dkTa');
  if (ta && typeof ta.selectionStart === 'number') return ta.selectionStart;
  if (typeof MQ.deskState.caret === 'number') return MQ.deskState.caret;
  return null;
};

MQ.deskInsert = function (f, off) {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  const old = p.text || '';
  const body = String(f.text || '').trim();
  if (!body) return;

  /* 编辑框里有没保存的手改时别动，否则偏移对不上 */
  const ta = $('#dkTa');
  if (ta && ta.value !== old && (typeof off !== 'number')) {
    MQ.toast('先点「完成」保存这次手改，再插入');
    return;
  }

  let at = (typeof off === 'number') ? clamp(off, 0, old.length) : MQ.deskCaretOffset();
  if (at == null) at = old.length;
  at = clamp(at, 0, old.length);

  /* 落点在某条标注里 = 这段 AI 文字就是给那条标注的。
   * 替换它盖住的那一段，只清这一条；别的标注按长度顺移，一条不动。 */
  const hit = (p.annotations || [])
    .filter(a => a && a.status === 'open' && at >= a.start && at < a.end)
    .sort((x, y) => (y.end - y.start) - (x.end - x.start))[0];

  if (hit) {
    const was = old.slice(hit.start, hit.end);
    if (body === was) { MQ.toast('和原文一模一样，没有替换'); return; }
    const annosBefore = JSON.parse(JSON.stringify(p.annotations || []));
    const delta = body.length - (hit.end - hit.start);
    p.text = old.slice(0, hit.start) + body + old.slice(hit.end);
    p.annotations = (p.annotations || []).filter(a => {
      if (a.id === hit.id) return false;
      if (a.start >= hit.end) { a.start += delta; a.end += delta; return true; }
      if (a.end <= hit.start) return true;
      return false;   // 与替换区间重叠的（理论上不该有）一并丢掉
    });
    p.annotations.forEach(a => { a.quote = p.text.slice(a.start, a.end); });
    MQ.deskState.annoAt = '';
    MQ.deskState.caret = hit.start + body.length;
    MQ.commit(p, '按标注采用 AI 片段', 'ai', p.text);
    MQ.deskDoc();
    const wrap = $('#dkDocWrap');
    if (wrap) {
      const el = $$('[data-t]', $('#dkDoc')).find(x => +x.dataset.t <= hit.start + body.length && +x.dataset.e >= hit.start);
      if (el) MQ.deskScrollTo(wrap, el.offsetTop - 60);
    }
    MQ.deskFlash();
    MQ.deskScratch.undo = { text: old, id: p.id, annos: annosBefore };
    MQ.deskScratch.revBase = MQ.deskScratch.revBase || old;
    MQ.revBar(p.id, MQ.deskScratch.revBase);
    MQ.toast('已替换那一处标注 · 6 秒内可撤销');
    setTimeout(() => { if (MQ.deskScratch.undo && MQ.deskScratch.undo.text === old) MQ.deskScratch.undo = null; }, 6200);
    return;
  }

  /* 不在任何标注里：就是普通插入。光标落在句子中间时先贴到本行末尾，别把句子劈开 */
  if (typeof off !== 'number' && at > 0 && at < old.length) {
    const lineStart = old.lastIndexOf('\n', at - 1) + 1;
    const lineEnd = old.indexOf('\n', at);
    const endPos = lineEnd < 0 ? old.length : lineEnd;
    if (at > lineStart && at < endPos) at = endPos;
  }

  const before = old.slice(0, at), after = old.slice(at);
  const pre = !before ? '' : (before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n');
  const post = !after ? '' : (after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n');
  const ins = pre + body + post;
  const next = before + ins + after;
  if (next === old) return;

  const annosBefore = JSON.parse(JSON.stringify(p.annotations || []));
  p.text = next;
  (p.annotations || []).forEach(a => {
    if (a.start >= at) { a.start += ins.length; a.end += ins.length; }
    else if (a.end > at) { a.status = 'dropped'; }
  });
  p.annotations = (p.annotations || []).filter(a => a.status !== 'dropped');
  MQ.deskState.caret = at + ins.length;
  MQ.commit(p, '拖入片段', 'ai', next);
  MQ.deskDoc();
  const wrap = $('#dkDocWrap');
  if (wrap) {
    const el = $$('[data-t]', $('#dkDoc')).find(x => +x.dataset.t <= at + ins.length && +x.dataset.e >= at + ins.length);
    if (el) wrap.scrollTop = Math.max(0, el.offsetTop - 60);
  }
  MQ.deskFlash();
  MQ.deskScratch.undo = { text: old, id: p.id, annos: annosBefore };
  MQ.deskScratch.revBase = MQ.deskScratch.revBase || old;
  MQ.revBar(p.id, MQ.deskScratch.revBase);
  MQ.toast('已插入 · 6 秒内可撤销');
  setTimeout(() => { if (MQ.deskScratch.undo && MQ.deskScratch.undo.text === old) MQ.deskScratch.undo = null; }, 6200);
};

MQ.deskFlash = function () {
  const wrap = $('#dkDocWrap'); if (!wrap) return;
  let bar = $('#dkUndo');
  if (bar) bar.remove();
  bar = document.createElement('div');
  bar.className = 'dk-undo';
  bar.id = 'dkUndo';
  bar.innerHTML = `<span>已插入片段</span><button id="dkUndoB">撤销</button>`;
  wrap.appendChild(bar);
  bar.querySelector('#dkUndoB').addEventListener('click', () => {
    const u = MQ.deskScratch.undo;
    if (u) {
      const p = MQ.project(u.id);
      if (p) {
        p.text = u.text;
        if (u.annos) p.annotations = u.annos;   // 撤销要把标注一起还回来
        MQ.deskState.annoAt = '';
        MQ.commit(p, '撤销插入', 'you', u.text);
        MQ.deskDoc();
      }
      MQ.deskScratch.undo = null;
    }
    MQ.deskScratch.revBase = '';
    const rb = $('#dkRevBar'); if (rb) rb.remove();
    bar.remove();
  });
  setTimeout(() => { if (bar && bar.parentElement) bar.remove(); }, 6200);
};

/* ---------- 素材库管理（设置页入口） ---------- */
MQ.deskSourceManager = function () {
  const d = MQ.deskCfg();
  const chars = (d.sources || []).reduce((n, s) => n + String(s.text || '').length, 0);
  const body = (d.sources || []).length
    ? `<p class="hint" style="margin-top:0">共 ${d.sources.length} 份 · ${fmtNum(chars)} 字。删除只影响素材库，正文不受影响。</p>`
      + d.sources.map(s => {
        const c = MQ.DESK_COLORS[(s.color || 0) % 6];
        return `<div class="dk-src-item" style="margin-bottom:7px">
          <i style="background:${c.c}"></i>
          <div class="dk-src-txt"><b class="ellipsis">${esc(s.title)}</b>
            <span>${MQ.DESK_KINDS[s.kind || 'ref']} · ${c.name} · ${fmtNum(words(s.text))} 字</span></div>
          <button class="dk-eye" data-del="${s.id}" aria-label="删除">${MQ.icon('trash')}</button>
        </div>`;
      }).join('')
      + `<p class="hint">素材在「工作台」左栏使用，勾掉眼睛就不会发给 AI。</p>`
    : `<p class="hint" style="line-height:1.9">素材库还是空的。<br>进「工作台」，点左栏的 + 导入 txt / md，或把 App 里的旧稿放进来。</p>`;

  MQ.openSheet({
    title: '素材库',
    tall: true,
    body,
    onMount(sheet) {
      $$('[data-del]', sheet).forEach(b => b.addEventListener('click', () => {
        const s = d.sources.find(x => x.id === b.dataset.del);
        if (!s) return;
        MQ.closeSheet();
        MQ.confirmSheet('删除这份素材', `「${s.title}」会从素材库移除。`, '删除', () => {
          const dd = MQ.deskCfg();
          dd.sources = dd.sources.filter(x => x.id !== s.id);
          MQ.save(true);
          if (MQ.route.name === 'desk') MQ.deskPaintSrc();
          MQ.toast('已删除');
        });
      }));
    }
  });
};

/* ---------- 菜单 ---------- */
MQ.deskMenu = function () {
  const p = MQ.project(MQ.deskState.pid); if (!p) return;
  MQ.openSheet({
    title: '工作台',
    body: `<div class="set-group card" style="padding:4px 16px">
      <button class="set-row" style="width:100%;text-align:left" data-act="mem"><div class="lab"><b>写作记忆</b><span>它记住的偏好与忌讳</span></div>${MQ.icon('info')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="anno"><div class="lab"><b>标注导航</b><span>${MQ.annoCount(p)} 条，点一条跳到正文那一处</span></div>${MQ.icon('scan')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="tree"><div class="lab"><b>版本树</b><span>${(p.commits || []).length} 版</span></div>${MQ.icon('tree')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="editor"><div class="lab"><b>单篇编辑页</b><span>批注、AI 改写、校对</span></div>${MQ.icon('pen')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="export"><div class="lab"><b>导出这一篇</b><span>JSON 备份</span></div>${MQ.icon('download')}</button>
    </div>`,
    onMount(sheet) {
      $$('[data-act]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.act; MQ.closeSheet();
        if (a === 'mem') setTimeout(() => MQ.memPanel && MQ.memPanel(), 180);
        if (a === 'anno') setTimeout(() => MQ.deskAnnoNavSheet(p), 180);
        if (a === 'tree') MQ.nav('tree', { id: p.id });
        if (a === 'editor') MQ.nav('editor', { id: p.id });
        if (a === 'export') MQ.exportSheet([p]);
      }));
    }
  });
};

/* 窗口尺寸变化 */
window.addEventListener('resize', () => {
  if (MQ.route.name === 'desk') { MQ.deskApplyMode(); }
});
