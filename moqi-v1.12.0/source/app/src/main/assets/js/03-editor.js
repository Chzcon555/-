/* ============ 写作台 ============ */
MQ.editorState = { editing: false, pen: true, projectId: null, mode: 'anno' };

/* ---------- 滚动保持 ----------
 * 病根：doc 用 innerHTML='' 重建的那一瞬高度归零，window.scrollY 会被浏览器夹到 0；
 * 编辑模式又把 doc display:none 后再量高度（此时必然是 0），于是「编辑完跳到顶 / 跳到尾」。
 * 对策：重建前后都记住 y 与可滚动高度，用比例换算 + 连补两帧，任何调用都不会丢位置。
 */
MQ._sy = () => window.scrollY || document.documentElement.scrollTop || 0;
MQ._docMax = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
MQ.scrollRestore = function (y, oldMax) {
  const apply = () => {
    const nm = MQ._docMax();
    const t = (oldMax > 120 && nm > 120) ? Math.round(y * nm / oldMax) : y;
    window.scrollTo(0, clamp(t, 0, nm));
  };
  apply();
  requestAnimationFrame(() => { apply(); requestAnimationFrame(apply); });
};

/* 当前视口顶部落在正文的哪个字符偏移（顶栏之下 96px 起算） */
MQ._viewOffset = function (p) {
  const doc = $('#doc');
  if (!doc || doc.style.display === 'none') return 0;
  const els = $$('[data-t]', doc);
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect();
    if (r.bottom > 96) return +els[i].dataset.t;
  }
  return p && p.text ? p.text.length : 0;
};

/* 编辑框里视口顶部对应的字符偏移：按「文本比例」估，比按高度比例准得多
 * （textarea 没有段间距、doc 有，两边总高度天然对不上，用高度换算会偏出十几行） */
MQ._taOffset = function (ta) {
  const r = ta.getBoundingClientRect();
  const yIn = Math.max(0, -r.top);
  const total = Math.max(ta.scrollHeight, 1);
  return Math.round(ta.value.length * clamp(yIn / total, 0, 1));
};

/* 把某个字符偏移还原到视口顶部（按块内比例，误差不到一行） */
MQ.scrollToOffset = function (off) {
  const go = () => {
    const doc = $('#doc');
    if (!doc) return;
    const els = $$('[data-t]', doc);
    if (!els.length) return;
    let hit = els[0];
    for (let i = 0; i < els.length; i++) {
      if (+els[i].dataset.t <= off) hit = els[i]; else break;
    }
    const t0 = +hit.dataset.t, t1 = +hit.dataset.e || (t0 + 1);
    const r = hit.getBoundingClientRect();
    const frac = clamp((off - t0) / Math.max(1, t1 - t0), 0, 1);
    const absTop = r.top + MQ._sy();
    window.scrollTo(0, Math.max(0, Math.round(absTop + r.height * frac)));
  };
  go();
  requestAnimationFrame(() => { go(); requestAnimationFrame(go); });
};

MQ.renderEditor = function (v, id) {
  const p = MQ.project(id);
  if (!p) { MQ.nav('home', {}, true); return; }
  MQ.editorState.projectId = id;
  MQ.editorState.editing = false;
  const annos = MQ.annoCount(p);
  const commits = (p.commits || []).length;
  MQ.editorState.mode = 'anno';
  MQ.editorState.pen = true;

  v.innerHTML = `
    <div class="ed-bar">
      <button class="icon-btn" id="edBack" aria-label="返回">${MQ.icon('back')}</button>
      <div class="ed-title"><b class="ellipsis" id="edTitle">${esc(p.title)}</b><span id="edMeta">${fmtNum(words(p.text))} 字 · ${commits} 版 · ${annos} 批注</span></div>
      <button class="btn btn-primary btn-done" id="edDone" style="display:none">完成</button>
      <button class="icon-btn" id="edMenu" aria-label="更多">${MQ.icon('more')}</button>
    </div>
    <div class="ed-tools" id="edTools">
      <div class="ed-seg" id="edSeg">
        <button class="ed-seg-b on" data-mode="anno">批注</button>
        <button class="ed-seg-b" data-mode="edit">编辑</button>
      </div>
      <div class="grow"></div>
      <button class="chip" id="aiChip">${MQ.icon('spark')}AI</button>
      <button class="chip" id="workChip">工作台</button>
      <button class="chip" id="proofChip">校对</button>
      <button class="chip" id="plagChip">查重</button>
    </div>
    <div class="paper-wrap">
      <article class="paper" id="paper">
        <div class="paper-hd">
          <div class="k">MANUSCRIPT · 第 ${commits} 稿</div>
          <h1 id="paperTitle">${esc(p.title)}</h1>
        </div>
        <div class="doc" id="doc"></div>
      </article>
      <p class="tip-line" id="edTip">长按选中文字 → 用颜色笔写下修改建议</p>
    </div>
  `;

  MQ.paintDoc(p, false);

  $('#edBack', v).addEventListener('click', () => {
    if (MQ.editorState.mode === 'edit') { MQ.setEdMode(p, 'anno'); return; }
    MQ.nav('home', {}, true);
  });
  $('#edMenu', v).addEventListener('click', () => MQ.editorMenu(p));
  $('#edDone', v).addEventListener('click', () => MQ.setEdMode(p, 'anno'));
  $('#paperTitle', v).addEventListener('click', () => MQ.renameSheet(p));
  $$('#edSeg .ed-seg-b', v).forEach(b => b.addEventListener('click', () => {
    MQ.setEdMode(p, b.dataset.mode);
  }));
  $('#aiChip', v).addEventListener('click', () => MQ.openAiPanel(p));
  $('#workChip', v).addEventListener('click', () => MQ.deskOpen(p.id));
  $('#proofChip', v).addEventListener('click', () => {
    const P = MQ.PROOF;
    if (P.src && P.src !== p.text && P.stage !== 1) {
      MQ.toast('校对台里还有一份没存稿，先去处理');
      MQ.nav('proof');
      return;
    }
    MQ.PROOF.src = p.text;
    MQ.PROOF.srcId = p.id;
    MQ.PROOF.srcTitle = p.title;
    MQ.PROOF.stage = 1;
    MQ.nav('proof');
  });
  $('#plagChip', v).addEventListener('click', () => MQ.plagOpen(p));

  MQ.bindSelection(p);

  /* 上次有没保存完的编辑：进来问一句。延时一下，别和首屏渲染抢焦点 */
  setTimeout(() => {
    if (MQ.route.name !== 'editor') return;
    if ((MQ.route.params || {}).id !== p.id) return;
    if (MQ.editorState.mode === 'edit') return;
    MQ.draftAsk(p.id, 'ed', d => MQ.draftRestoreEditor(p, d));
  }, 320);
};

/* 把草稿放回编辑框（不提交，仍然要点「完成」才进版本树） */
MQ.draftRestoreEditor = function (p, d) {
  if (!d || typeof d.t !== 'string') return;
  if (MQ.editorState.mode !== 'edit') MQ.setEdMode(p, 'edit');
  const ta = $('#docEditor');
  if (!ta) return;
  ta.value = d.t;
  ta.dispatchEvent(new Event('input'));
  try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
  MQ.toast('已恢复上次的编辑，改完点右上「完成」');
};

MQ.editorMenu = function (p) {
  const annos = MQ.annoCount(p);
  const vv = (p.commits || []).length;
  MQ.openSheet({
    title: '这篇作品',
    body: `<div class="set-group card" style="padding:4px 16px">
      <button class="set-row" style="width:100%;text-align:left" data-act="tree"><div class="lab"><b>版本树</b><span>共 ${vv} 版，随时回到任一版</span></div>${MQ.icon('tree')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="anno"><div class="lab"><b>批注清单</b><span>${annos} 条待处理</span></div>${MQ.icon('mark')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="plag"><div class="lab"><b>查重</b><span>标出套路段，给改写建议</span></div>${MQ.icon('scan')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="rename"><div class="lab"><b>改标题</b><span>${esc(p.title)}</span></div>${MQ.icon('pen')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="share"><div class="lab"><b>分享到微信</b><span>正文直接发过去，不用先复制</span></div>${MQ.icon('share')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="export"><div class="lab"><b>导出这一篇</b><span>JSON 备份</span></div>${MQ.icon('download')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="copy"><div class="lab"><b>复制全文</b><span>纯文本</span></div>${MQ.icon('copy')}</button>
      <button class="set-row" style="width:100%;text-align:left" data-act="del"><div class="lab"><b style="color:#C83838">删除作品</b><span>不可恢复</span></div>${MQ.icon('trash')}</button>
    </div>`,
    onMount(sheet) {
      $$('[data-act]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.act; MQ.closeSheet();
        if (a === 'tree') MQ.nav('tree', { id: p.id });
        if (a === 'anno') setTimeout(() => MQ.annoListSheet(p), 200);
        if (a === 'plag') setTimeout(() => MQ.plagOpen(p), 200);
        if (a === 'rename') setTimeout(() => MQ.renameSheet(p), 200);
        if (a === 'export') MQ.exportSheet([p]);
        if (a === 'share') setTimeout(() => MQ.shareSheet(p), 200);
        if (a === 'copy') { Native.copy(p.text); MQ.toast('全文已复制'); }
        if (a === 'del') setTimeout(() => MQ.confirmDelete(p), 200);
      }));
    }
  });
};

/* ---------- 文档渲染 ---------- */
MQ.parseBlocks = function (text) {
  const out = [];
  let pos = 0;
  const lines = String(text || '').split('\n');
  for (const line of lines) {
    const raw = line;
    let type = 'p', prefix = 0;
    if (/^\s*$/.test(raw)) type = 'blank';
    else if (/^###\s+/.test(raw)) { type = 'h3'; prefix = 4; }
    else if (/^##\s+/.test(raw)) { type = 'h2'; prefix = 3; }
    else if (/^#\s+/.test(raw)) { type = 'h1'; prefix = 2; }
    else if (/^>\s?/.test(raw)) { type = 'quote'; prefix = 2; }
    else if (/^[-*]\s+/.test(raw)) { type = 'li'; prefix = 2; }
    else if (/^---+$/.test(raw)) { type = 'hr'; }
    out.push({ type, start: pos, end: pos + raw.length, text: raw.slice(prefix), prefixLen: prefix });
    pos += raw.length + 1;
  }
  return out;
};

MQ.paintDoc = function (p, keepScroll) {
  const doc = $('#doc');
  if (!doc) return;
  const y0 = MQ._sy(), max0 = MQ._docMax();
  const annos = (p.annotations || []).filter(a => a.status === 'open').sort((a, b) => a.start - b.start);
  const blocks = MQ.parseBlocks(p.text);
  const frag = document.createDocumentFragment();
  let skippedTitle = false;

  blocks.forEach(b => {
    if (b.type === 'blank') return;
    const textStart = b.start + b.prefixLen;
    if (b.type === 'h1' && !skippedTitle && b.text.trim() === p.title.trim()) { skippedTitle = true; return; }
    if (b.type === 'h1' || b.type === 'h2') skippedTitle = true;

    let el;
    if (b.type === 'hr') { el = document.createElement('hr'); }
    else {
      el = document.createElement(b.type === 'h1' ? 'h2' : b.type === 'h3' ? 'h3' : b.type === 'quote' ? 'blockquote' : b.type === 'li' ? 'li' : 'p');
      el.dataset.t = String(textStart);
      el.dataset.e = String(textStart + b.text.length);

      const textEnd = textStart + b.text.length;
      const hits = annos.filter(a => a.end > textStart && a.start < textEnd);
      if (!hits.length) {
        el.textContent = b.text;
      } else {
        let cursor = textStart;
        const nodes = [];
        hits.forEach(a => {
          const s = Math.max(a.start, textStart), e = Math.min(a.end, textEnd);
          if (e <= s) return;
          if (s > cursor) nodes.push(document.createTextNode(p.text.slice(cursor, s)));
          const m = document.createElement('mark');
          m.className = 'anno';
          m.dataset.id = a.id;
          m.style.setProperty('--c', ANNO_COLORS[a.color % ANNO_COLORS.length].c);
          m.textContent = p.text.slice(s, e);
          nodes.push(m);
          cursor = e;
        });
        if (cursor < textEnd) nodes.push(document.createTextNode(p.text.slice(cursor, textEnd)));
        nodes.forEach(n => el.appendChild(n));
      }
    }
    frag.appendChild(el);
  });

  doc.innerHTML = '';
  if (!p.text.trim()) {
    doc.innerHTML = '<p class="placeholder">还没有正文。点上面的「直接编辑」写几句，或让 AI 起个头。</p>';
  } else {
    doc.appendChild(frag);
  }

  doc.querySelectorAll('mark.anno').forEach(m => {
    m.addEventListener('click', e => {
      e.stopPropagation();
      const a = (p.annotations || []).find(x => x.id === m.dataset.id);
      if (a) MQ.annoSheet(p, a);
    });
  });

  const meta = $('#edMeta');
  const vcount = (p.commits || []).length;
  if (meta) meta.textContent = `${fmtNum(words(p.text))} 字 · ${vcount} 版 · ${MQ.annoCount(p)} 批注`;
  const ab = $('#edTip');
  if (ab && MQ.editorState.mode === 'edit') ab.textContent = '编辑中 · 内容只在这台设备上，点右上「完成」存为一版';
  const draft = document.querySelector('.paper-hd .k');
  if (draft) draft.textContent = `MANUSCRIPT · 第 ${vcount} 稿`;
  if (keepScroll !== false) MQ.scrollRestore(y0, max0);
};

/* ---------- 选区与批注 ---------- */
MQ.bindSelection = function (p) {
  const doc = $('#doc');
  if (!doc) return;
  if (MQ._selCleanup) { try { MQ._selCleanup(); } catch (e) {} MQ._selCleanup = null; }

  let savedRange = null;
  let timer = null;

  const hide = () => { const t = $('#selTools'); if (t) t.remove(); };

  const show = () => {
    if (MQ.editorState.mode !== 'anno') { hide(); return; }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hide(); return; }
    const range = sel.getRangeAt(0);
    if (!doc.contains(range.startContainer) || !doc.contains(range.endContainer)) { hide(); return; }
    if (!range.toString().trim()) { hide(); return; }
    savedRange = range.cloneRange();
    const rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { hide(); return; }
    hide();
    const bar = document.createElement('div');
    bar.className = 'sel-tools';
    bar.id = 'selTools';
    const nextColor = (p.annotations || []).length % ANNO_COLORS.length;
    bar.innerHTML = `<button class="sel-main" data-auto="1"><i style="--c:${ANNO_COLORS[nextColor].c}"></i>批注</button>` +
      `<span class="lbl">换色</span>` + ANNO_COLORS.map((c, i) =>
      `<button class="swatch" data-c="${i}" aria-label="${c.name}"><i style="--c:${c.c}"></i></button>`).join('');
    bar.style.top = Math.max(rect.top - 10, 130) + 'px';
    document.body.appendChild(bar);
    const half = bar.offsetWidth / 2 + 8;
    bar.style.left = clamp(rect.left + rect.width / 2, half, window.innerWidth - half) + 'px';
    const addAnno = color => {
      const r = savedRange;
      const off = r ? MQ.rangeOffsets(r, doc) : null;
      if (!off || off.end - off.start < 1) { MQ.toast('这段选不中，换个位置试试'); return; }
      const anno = MQ.createAnno(p, off.start, off.end, color);
      hide();
      try { window.getSelection().removeAllRanges(); } catch (err) {}
      if (anno) MQ.annoSheet(p, anno);
    };
    const autoBtn = $('[data-auto]', bar);
    if (autoBtn) autoBtn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      addAnno((p.annotations || []).length % ANNO_COLORS.length);
    });
    $$('.swatch', bar).forEach(b => {
      const kill = e => { e.preventDefault(); e.stopPropagation(); };
      b.addEventListener('touchstart', kill, { passive: false });
      b.addEventListener('mousedown', kill);
      b.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        addAnno(+b.dataset.c);
      });
    });
  };

  const onDocEnd = () => { clearTimeout(timer); timer = setTimeout(show, 240); };
  const onSel = () => {
    if (MQ._lp) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) { hide(); return; }
    // 拖动选择手柄时先收起，松手后重新定位
    if ($('#selTools')) hide();
  };
  const onDown = e => {
    if (!e.target.closest('#selTools') && !e.target.closest('mark.anno')) hide();
  };

  doc.addEventListener('touchend', onDocEnd, { passive: true });
  doc.addEventListener('mouseup', onDocEnd);
  document.addEventListener('selectionchange', onSel);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('touchstart', onDown, { passive: true });
  document.addEventListener('mousedown', onDown);

  MQ.bindLongPress(doc, {
    project: () => p,
    render: () => MQ.paintDoc(p),
    sheet: a => MQ.annoSheet(p, a),
    gate: () => MQ.editorState.mode === 'anno',
    gateHint: () => MQ.toast('先点顶部「批注」，再长按要标的那一句')
  });

  MQ._selCleanup = () => {
    doc.removeEventListener('touchend', onDocEnd);
    doc.removeEventListener('mouseup', onDocEnd);
    document.removeEventListener('selectionchange', onSel);
    document.removeEventListener('scroll', hide, true);
    document.removeEventListener('touchstart', onDown);
    document.removeEventListener('mousedown', onDown);
    hide();
  };
};

/* ---------- 长按取句标注 ----------
   背景：MainActivity 把 WebView.startActionMode 返回 null，系统选择菜单被整个掐掉，
   长按不会产生 Selection，靠 selectionchange 的旧路径在真机上永远不触发。
   这里改用 pointer 计时 + caretRangeFromPoint 自己取范围，只依赖几何定位。 */
MQ.LP_END = '。！？!?…\n';
MQ.LP_CUT = '，,、；;：:';

MQ.caretAt = function (x, y) {
  if (document.caretRangeFromPoint) {
    try { return document.caretRangeFromPoint(x, y); } catch (e) {}
  }
  if (document.caretPositionFromPoint) {
    try {
      const cp = document.caretPositionFromPoint(x, y);
      if (cp && cp.offsetNode) {
        const r = document.createRange();
        r.setStart(cp.offsetNode, cp.offset);
        r.collapse(true);
        return r;
      }
    } catch (e) {}
  }
  return null;
};

/* 以落点为中心取一句；不超过段落 [ts, te) */
MQ.sentAt = function (text, pos, ts, te) {
  let s = pos, e = pos;
  while (s > ts && MQ.LP_END.indexOf(text[s - 1]) < 0) s--;
  while (e < te && MQ.LP_END.indexOf(text[e]) < 0) e++;
  if (e < te) e++;
  if (e <= s) e = Math.min(s + 1, te);
  return [s, e];
};

/* 绝对字符偏移 → 段落内 DOM 位置（mark 里的文字也算长度） */
MQ.domPosIn = function (block, abs) {
  let left = abs - (+block.dataset.t);
  if (left < 0) left = 0;
  const walk = node => {
    if (node.nodeType === 3) {
      if (left <= node.nodeValue.length) return { node: node, offset: left };
      left -= node.nodeValue.length;
      return null;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      const r = walk(node.childNodes[i]);
      if (r) return r;
    }
    return null;
  };
  return walk(block) || { node: block, offset: 0 };
};

MQ._lpOpen = function (root, x, y) {
  const o = root._lpOpts || {};
  const p = o.project ? o.project() : null;
  if (!p) return false;
  const caret = MQ.caretAt(x, y);
  if (!caret || !caret.startContainer) return false;
  const host = caret.startContainer.nodeType === 3 ? caret.startContainer.parentElement : caret.startContainer;
  const block = host && host.closest ? host.closest('[data-t]') : null;
  if (!block || !root.contains(block)) return false;
  const off = MQ.rangeOffsets(caret);
  if (!off) return false;
  const ts = +block.dataset.t;
  const te = +block.dataset.e || (ts + 1);
  if (!(te > ts)) return false;
  let pos = off.start;
  if (pos < ts) pos = ts;
  if (pos >= te) pos = te - 1;
  MQ._lp = { p: p, block: block, ts: ts, te: te, pos: pos, anchor: pos, s: pos, e: pos + 1,
    step: 0, extra: 0, sel: false, at: Date.now(), root: root, bx: x, by: y,
    project: o.project, render: o.render, sheet: o.sheet };
  const rg = MQ._lpCalc(MQ._lp);
  MQ._lp.s = rg[0]; MQ._lp.e = rg[1];
  MQ._lpBar(x, y);
  MQ._lpPaint();
  MQ.lpArm(root);
  return true;
};

/* ---------- 长按之后接着拖：选到哪标到哪 ----------
   旧版长按只按句取一段，而且锁死在落点所在的那一个段落里（_lpCalc 的 [ts,te)），
   想标半句、跨两句、跨段都做不到——这就是「只能一句一句地画」。
   现在长按落下之后手指不抬继续拖，就按「落点 → 当前位置」实时扩选（可跨段），
   只按不拖仍然是原来那一句，老用法不受影响。 */
MQ.lpOffAt = function (root, x, y) {
  const c = MQ.caretAt(x, y);
  if (!c || !c.startContainer) return null;
  const host = c.startContainer.nodeType === 3 ? c.startContainer.parentElement : c.startContainer;
  if (!host || !root || !root.contains(host)) return null;
  if (!host.closest || !host.closest('[data-t]')) return null;
  const off = MQ.rangeOffsets(c);
  return off ? off.start : null;
};

/* 正文可能装在可滚动的容器里（工作台是 #dkDocWrap），滚动要找对人 */
MQ.scrollHostOf = function (el) {
  let n = el && el.parentElement;
  while (n && n !== document.body) {
    const s = getComputedStyle(n);
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 4) return n;
    n = n.parentElement;
  }
  return null;
};

MQ.lpArm = function (root) {
  MQ.lpDisarm();
  const st = MQ._lp; if (!st) return;
  const host = MQ.scrollHostOf(root);
  let lastX = st.bx, lastY = st.by, timer = null;

  const setBy = cur => {
    if (cur == null) return;
    if (!st.sel && Math.abs(cur - st.anchor) < 1) return;
    st.sel = true;
    st.s = Math.min(st.anchor, cur);
    st.e = Math.max(st.anchor, cur);
    if (st.e - st.s < 1) st.e = Math.min(st.s + 1, st.p.text.length);
    MQ._lpPaint();
  };

  /* 拖到屏幕上下边缘就自己滚，不然长文跨段选不到 */
  const edge = () => {
    if (!MQ._lp || MQ._lp !== st || !st.sel) return;
    const box = root.getBoundingClientRect();
    const top = Math.max(box.top, 0) + 54;
    const bot = Math.min(box.bottom, window.innerHeight) - 54;
    let dy = 0;
    if (lastY < top) dy = -Math.min(14, Math.ceil((top - lastY) / 4));
    else if (lastY > bot) dy = Math.min(14, Math.ceil((lastY - bot) / 4));
    if (!dy) return;
    const before = host ? host.scrollTop : window.scrollY;
    if (host) host.scrollTop += dy; else window.scrollBy(0, dy);
    if ((host ? host.scrollTop : window.scrollY) === before) return;
    setBy(MQ.lpOffAt(root, lastX, lastY));
  };

  const onMove = e => {
    if (!MQ._lp || MQ._lp !== st) { MQ.lpDisarm(); return; }
    const t = e.touches && e.touches[0];
    if (!t) return;
    if (e.cancelable) e.preventDefault();   // 已经在划字了，别让页面跟着滚
    lastX = t.clientX; lastY = t.clientY;
    setBy(MQ.lpOffAt(root, lastX, lastY));
  };
  const onPtr = e => {
    if (!MQ._lp || MQ._lp !== st) { MQ.lpDisarm(); return; }
    if (e.pointerType === 'touch') return;
    lastX = e.clientX; lastY = e.clientY;
    setBy(MQ.lpOffAt(root, lastX, lastY));
  };
  const off = () => { MQ.lpDisarm(); };

  document.addEventListener('touchmove', onMove, { passive: false, capture: true });
  document.addEventListener('touchend', off, true);
  document.addEventListener('touchcancel', off, true);
  document.addEventListener('pointermove', onPtr, true);
  document.addEventListener('pointerup', off, true);
  timer = setInterval(edge, 90);

  MQ._lpArm = {
    off() {
      document.removeEventListener('touchmove', onMove, true);
      document.removeEventListener('touchend', off, true);
      document.removeEventListener('touchcancel', off, true);
      document.removeEventListener('pointermove', onPtr, true);
      document.removeEventListener('pointerup', off, true);
      clearInterval(timer);
      MQ._lpArm = null;
    }
  };
};

MQ.lpDisarm = function () {
  const a = MQ._lpArm;
  MQ._lpArm = null;
  if (a && a.off) { try { a.off(); } catch (e) {} }
};

/* 绝对偏移 → 正文里的 DOM 位置；跨段时按所在块取 */
MQ.domPosAt = function (root, abs) {
  const blocks = (root || document).querySelectorAll('[data-t]');
  let last = null;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i], ts = +b.dataset.t, te = +b.dataset.e;
    if (abs >= ts && abs <= te) return MQ.domPosIn(b, Math.min(abs, te));
    if (ts < abs) last = b;
  }
  return last ? MQ.domPosIn(last, +last.dataset.e) : null;
};

MQ._lpBar = function (x, y) {
  const old = $('#lpBar'); if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'lp-bar';
  el.id = 'lpBar';
  el.innerHTML = '<div class="lp-info"><span>标给 AI</span><b class="lp-n">0 字</b></div>' +
    '<div class="lp-colors">' + MQ.DESK_COLORS.slice(0, 5).map((c, i) =>
      '<button class="dk-cd" data-c="' + i + '" style="--c:' + c.c + '" aria-label="' + c.name + '"></button>').join('') + '</div>' +
    '<div class="lp-steps">' +
    '<button class="lp-step" data-step="-1" aria-label="缩小范围">缩</button>' +
    '<button class="lp-step" data-step="1" aria-label="扩大范围">扩</button></div>';
  document.body.appendChild(el);
  document.body.classList.add('lp-on');

  $$('[data-c]', el).forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    const st = MQ._lp; if (!st) return;
    const a = MQ.createAnno(st.p, st.s, st.e, +b.dataset.c, st.render);
    const sheet = st.sheet;
    MQ._lpClose();
    if (a && sheet) sheet(a);
  }));
  $$('.lp-step', el).forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    MQ._lpStep(+b.dataset.step);
  }));
};

/* 系统 Selection 在长按未抬手时会被浏览器清掉，所以自己画一层高亮 */
MQ._lpHi = function () {
  const st = MQ._lp; if (!st) return;
  let layer = $('#lpHi');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'lpHi';
    layer.className = 'lp-hi';
    document.body.appendChild(layer);
  }
  layer.innerHTML = '';
  const a = MQ.domPosAt(st.root || document, st.s);
  const b = MQ.domPosAt(st.root || document, st.e);
  if (!a || !b) return;
  const r = document.createRange();
  try { r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); } catch (e) { return; }
  const rects = r.getClientRects();
  for (let i = 0; i < rects.length; i++) {
    const q = rects[i];
    if (!q.width) continue;
    const d = document.createElement('i');
    d.style.left = q.left + 'px';
    d.style.top = q.top + 'px';
    d.style.width = q.width + 'px';
    d.style.height = q.height + 'px';
    layer.appendChild(d);
  }
};

MQ._lpPaint = function () {
  const st = MQ._lp; if (!st) return;
  const bar = $('#lpBar');
  if (bar) {
    const n = bar.querySelector('.lp-n');
    if (n) n.textContent = (st.e - st.s) + ' 字';
    const minus = bar.querySelector('[data-step="-1"]');
    if (minus) minus.disabled = st.sel ? (st.e - st.s <= 1) : (st.s >= st.pos);
    const plus = bar.querySelector('[data-step="1"]');
    if (plus) plus.disabled = st.sel ? (st.e >= st.p.text.length) : (st.e >= st.te && st.extra > 0);
  }
  MQ._lpHi();
};

/* step 越大越细（按分句切），extra 越大越粗（向右多吃整句） */
MQ._lpCalc = function (st) {
  const t = st.p.text, pos = st.pos, ts = st.ts, te = st.te;
  const base = MQ.sentAt(t, pos, ts, te);
  let s = base[0], e = base[1];
  for (let k = 0; k < st.step; k++) {
    let a = s, i = pos;
    while (i > s && MQ.LP_CUT.indexOf(t[i - 1]) < 0) i--;
    if (i > s) a = i;
    let b = e, j = pos;
    while (j < e && MQ.LP_CUT.indexOf(t[j]) < 0 && MQ.LP_END.indexOf(t[j]) < 0) j++;
    if (j < e) b = Math.max(j + 1, pos + 1);
    if (a <= s && b >= e) break;
    s = a; e = Math.min(b, te);
  }
  let add = st.extra;
  while (add > 0 && e < te) {
    while (e < te && MQ.LP_END.indexOf(t[e]) < 0) e++;
    if (e < te) e++;
    add--;
  }
  if (e <= s) e = Math.min(s + 1, te);
  return [s, e];
};

MQ._lpStep = function (dir) {
  const st = MQ._lp; if (!st) return;
  /* 手拖过之后，「缩 / 扩」改成在当前这一段的边界上按句走，不再跳回落点那一句 */
  if (st.sel) {
    const t = st.p.text;
    if (dir > 0) {
      let e = st.e;
      while (e < t.length && MQ.LP_END.indexOf(t[e]) < 0) e++;
      if (e < t.length) e++;
      if (e === st.e) {
        let s = st.s;
        while (s > 0 && MQ.LP_END.indexOf(t[s - 1]) < 0) s--;
        st.s = s;
      }
      st.e = e;
    } else {
      let e = Math.max(st.s + 1, st.e - 1);
      while (e > st.s + 1 && MQ.LP_END.indexOf(t[e - 1]) < 0) e--;
      st.e = Math.max(e, st.s + 1);
    }
    MQ._lpPaint();
    return;
  }
  const was = st.e - st.s;
  if (dir > 0) { if (st.step > 0) st.step--; else st.extra++; }
  else { if (st.extra > 0) st.extra--; else st.step++; }
  const rg = MQ._lpCalc(st);
  if (rg[1] - rg[0] === was) {
    if (dir > 0) { if (st.step > 0) st.step++; else st.extra--; }
    else { if (st.extra > 0) st.extra++; else st.step--; }
    return;
  }
  st.s = rg[0]; st.e = rg[1];
  MQ._lpPaint();
};

MQ._lpClose = function (clearSel) {
  MQ.lpDisarm();
  const b = $('#lpBar'); if (b) b.remove();
  const h = $('#lpHi'); if (h) h.remove();
  document.body.classList.remove('lp-on');
  MQ._lp = null;
  if (clearSel !== false) {
    try { window.getSelection().removeAllRanges(); } catch (e) {}
  }
};

MQ.bindLongPress = function (root, opts) {
  if (!root) return;
  root._lpOpts = opts || {};
  if (root._lpBound) return;
  root._lpBound = true;

  let tid = null, sx = 0, sy = 0, moved = false;
  const cancel = () => { if (tid) { clearTimeout(tid); tid = null; } };

  /* 统一入口：touch 与 pointer 都从这里起计时，避免两条路径各存一套状态 */
  const arm = (x, y) => {
    const o = root._lpOpts || {};
    if (o.gate && !o.gate()) {
      if (o.gateHint) {
        const now = Date.now();
        if (!MQ._lpHintAt || now - MQ._lpHintAt > 5000) { MQ._lpHintAt = now; o.gateHint(); }
      }
      return;
    }
    if (MQ.deskState && MQ.deskState.editing) return;
    moved = false; sx = x; sy = y;
    cancel();
    tid = setTimeout(() => {
      tid = null;
      if (moved) return;
      if (MQ._lpOpen(root, sx, sy)) {
        MQ._lpEat = true;
        setTimeout(() => { MQ._lpEat = false; }, 600);
      }
    }, 460);
  };

  /* 触摸优先。原因：Android WebView 长按文本时系统在 500ms 左右接管手势并发 pointercancel，
   * 只挂 pointerdown 的话计时会被掐断——这正是 v1.6/v1.7 在真机上「长按没反应」的根因。 */
  root.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    MQ._lpTouch = { x: t.clientX, y: t.clientY, at: Date.now() };
    arm(t.clientX, t.clientY);
  }, { passive: true });

  root.addEventListener('touchmove', e => {
    if (!tid) return;
    const t = e.touches[0]; if (!t) return;
    if (Math.abs(t.clientX - sx) > 9 || Math.abs(t.clientY - sy) > 9) { moved = true; cancel(); }
  }, { passive: true });

  root.addEventListener('touchend', () => {
    cancel();
    if (MQ._lp) setTimeout(() => { if (MQ._lp) MQ._lpPaint(); }, 30);
  }, { passive: true });
  root.addEventListener('touchcancel', () => { cancel(); }, { passive: true });

  root.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return;
    if (e.button > 0) return;
    arm(e.clientX, e.clientY);
  }, { passive: true });

  root.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    if (tid && (Math.abs(e.clientX - sx) > 9 || Math.abs(e.clientY - sy) > 9)) { moved = true; cancel(); }
  }, { passive: true });

  root.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch') return;
    cancel();
    if (MQ._lp) setTimeout(() => { if (MQ._lp) MQ._lpPaint(); }, 30);
  }, { passive: true });
  root.addEventListener('pointercancel', e => {
    if (e.pointerType !== 'touch') { moved = true; cancel(); }
  }, { passive: true });

  root.addEventListener('click', e => {
    if (MQ._lpEat) { MQ._lpEat = false; e.stopPropagation(); e.preventDefault(); }
  }, true);

  /* contextmenu 是长按的确定性信号：计时被打断时用它兜底，坐标取最后一次触摸点 */
  root.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (MQ._lp) return;
    const t = MQ._lpTouch;
    const x = e.clientX || (t && t.x) || 0;
    const y = e.clientY || (t && t.y) || 0;
    if (!x || !y) return;
    if (!t || Date.now() - t.at > 1800) return;
    if (MQ._lpOpen(root, x, y)) {
      MQ._lpEat = true;
      setTimeout(() => { MQ._lpEat = false; }, 600);
    }
  });

  if (!MQ._lpDocBound) {
    MQ._lpDocBound = true;
    document.addEventListener('pointerdown', e => {
      if (!MQ._lp) return;
      if (e.target && e.target.closest && e.target.closest('#lpBar')) return;
      MQ._lpClose();
    }, true);
    /* 打开瞬间 body 会加 padding-bottom（给底部色条让位），部分机型会把 scrollY 顶一下，
     * 立刻关掉就成了「闪一下就没」。给 320ms 宽限。 */
    document.addEventListener('scroll', () => {
      if (!MQ._lp) return;
      if (Date.now() - (MQ._lp.at || 0) < 320) return;
      MQ._lpClose(false);
    }, true);
  }
};

MQ.rangeOffsets = function (range, doc) {
  const blockOf = node => {
    let el = node.nodeType === 3 ? node.parentElement : node;
    return el && el.closest ? el.closest('[data-t]') : null;
  };
  const local = (container, offset, block) => {
    try {
      const pre = document.createRange();
      pre.selectNodeContents(block);
      pre.setEnd(container, offset);
      return pre.toString().length;
    } catch (e) {
      return null;
    }
  };
  const sb = blockOf(range.startContainer), eb = blockOf(range.endContainer);
  if (!sb || !eb) return null;
  const ls = local(range.startContainer, range.startOffset, sb);
  const le = local(range.endContainer, range.endOffset, eb);
  if (ls == null || le == null) return null;
  const s = +sb.dataset.t + ls, e = +eb.dataset.t + le;
  return s <= e ? { start: s, end: e } : { start: e, end: s };
};

MQ.annoColorName = function (i) {
  const list = (MQ.route.name === 'desk' ? MQ.DESK_COLORS : ANNO_COLORS) || ANNO_COLORS;
  return list[((i % list.length) + list.length) % list.length].name;
};

/* 标注的唯一入口：同一处只留一条
 * 旧版这里直接 push，同一句反复标就叠成一摞：颜色只显示最上面那条，
 * 交给 AI 的上下文里同一句出现好几次，删的时候还得一条条删。
 * 现在的规矩：
 *   - 区间完全一样 → 不新增，只改颜色 / 说明，返回原来那条；
 *   - 区间有部分重叠 → 旧的丢掉，写成过的那句说明带过来，只留新的一条。
 */
MQ.createAnno = function (p, s, e, color, render) {
  if (typeof s !== 'number' || typeof e !== 'number' || s < 0 || e > p.text.length || e <= s) return null;
  const quote = p.text.slice(s, e);
  if (!quote.trim()) return null;
  p.annotations = p.annotations || [];
  const col = typeof color === 'number' ? color : 0;
  const paint = () => { if (typeof render === 'function') render(p); else MQ.paintDoc(p); };

  const hit = p.annotations.filter(a => a && a.status === 'open' && a.start < e && a.end > s);

  if (hit.length) {
    const same = hit.find(a => a.start === s && a.end === e);
    if (same) {
      const changed = same.color !== col;
      same.color = col;
      same.quote = quote;
      p.updatedAt = nowTs();
      MQ.save();
      paint();
      if (changed) MQ.toast(`这一处已经标过，改成「${MQ.annoColorName(col)}」了`);
      return same;
    }
    const carry = (hit.map(a => (a.suggestion || '').trim()).filter(Boolean)[0]) || '';
    const dropped = hit.length;
    p.annotations = p.annotations.filter(a => hit.indexOf(a) < 0);
    const seq = p.annotations.reduce((n, a) => Math.max(n, a.seq || 0), 0) + 1;
    const a = {
      id: uid('a'), start: s, end: e, color: col,
      seq, suggestion: carry, status: 'open', quote, ts: nowTs()
    };
    p.annotations.push(a);
    p.updatedAt = nowTs();
    MQ.save();
    paint();
    MQ.toast(carry ? '这一处并成一条了，说明留着' : `这一处原来有 ${dropped} 条，合并成一条`);
    return a;
  }

  const seq = p.annotations.reduce((n, a) => Math.max(n, a.seq || 0), 0) + 1;
  const a = {
    id: uid('a'), start: s, end: e, color: col,
    seq, suggestion: '', status: 'open', quote, ts: nowTs()
  };
  p.annotations.push(a);
  p.updatedAt = nowTs();
  MQ.save();
  paint();
  return a;
};

/* 删一条（两个页面共用，顺手把工作台的「当前条」指针清掉） */
MQ.annoDelete = function (p, id) {
  if (!p) return 0;
  const before = (p.annotations || []).length;
  p.annotations = (p.annotations || []).filter(a => a.id !== id);
  const n = before - p.annotations.length;
  if (!n) return 0;
  if (MQ.deskState.annoAt === id) MQ.deskState.annoAt = '';
  p.updatedAt = nowTs();
  MQ.save(true);
  if (MQ.route.name === 'desk') { if (MQ.deskDoc) MQ.deskDoc(); }
  else if (MQ.paintDoc) MQ.paintDoc(p);
  return n;
};

/* 清空全部待处理标注；正文一个字不动 */
MQ.annoClearAll = function (p, after) {
  if (!p) return;
  const list = (p.annotations || []).filter(a => a.status === 'open');
  if (!list.length) { MQ.toast('现在没有标注'); return; }
  const byCol = {};
  list.forEach(a => { const k = a.color % 6; byCol[k] = (byCol[k] || 0) + 1; });
  const chips = Object.keys(byCol).map(k =>
    `<span class="an-tag"><i style="background:${(MQ.DESK_COLORS[k] || MQ.DESK_COLORS[0]).c}"></i>${MQ.annoColorName(+k)} ${byCol[k]}</span>`).join('');
  MQ.openSheet({
    title: '清空标注',
    body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2);margin:0 0 10px">
        将删掉 <b>${list.length}</b> 条待处理标注。正文、版本树、批注里写过的说明都不受影响。</p>
      <div class="an-tags">${chips}</div>
      <p class="hint">只想删其中几条的话，用清单里每行右边的删除按钮。</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-danger grow" id="anClearOk">全部删除</button>`,
    onMount(sh) {
      $('#anClearOk', sh).addEventListener('click', () => {
        p.annotations = (p.annotations || []).filter(a => a.status !== 'open');
        MQ.deskState.annoAt = '';
        p.updatedAt = nowTs();
        MQ.save(true);
        MQ.closeSheet();
        if (typeof after === 'function') after();
        else if (MQ.route.name === 'desk') { if (MQ.deskDoc) MQ.deskDoc(); }
        else if (MQ.paintDoc) MQ.paintDoc(p);
        MQ.toast(`已清掉 ${list.length} 条标注`);
      });
    }
  });
};

MQ.annoSheet = function (p, a) {
  const col = ANNO_COLORS[a.color % ANNO_COLORS.length];
  MQ.openSheet({
    title: '修改建议',
    body: `
      <div class="anno-quote" style="--c:${col.c}">
        <span class="tag">${col.name} · 第 ${a.seq} 处</span>
        ${esc(a.quote)}
      </div>
      <p class="field-label">我想改成（写给 AI 看）</p>
      <textarea class="input" id="sgInput" placeholder="例如：这里节奏太慢，删掉一半；把「闷响」换成更具体的声音。">${esc(a.suggestion || '')}</textarea>
      <div class="color-row" id="colorRow">
        ${ANNO_COLORS.map((c, i) => `<button class="color-dot ${i === (a.color % 5) ? 'on' : ''}" data-c="${i}" style="--c:${c.c}" aria-label="${c.name}"></button>`).join('')}
      </div>
      <p class="hint">AI 只会重写这一段，前后文会作为参考一起发过去，不会动别的部分。</p>
      ${MQ.annoChatEntry(p, a)}`,
    foot: `<button class="btn btn-danger" id="anDel" style="width:52px;padding:0">${MQ.icon('trash')}</button>
      <button class="btn btn-primary grow" id="anApply">${MQ.icon('spark')}让 AI 改写</button>`,
    onMount(sheet) {
      const anc = $('[data-anc]', sheet);
      if (anc) anc.addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => MQ.annoChatOpen(p, a), 180);
      });
      const input = $('#sgInput', sheet);
      input.addEventListener('input', () => { a.suggestion = input.value; MQ.save(); });
      setTimeout(() => { try { input.focus(); } catch (e) {} }, 320);
      $$('#colorRow .color-dot', sheet).forEach(b => b.addEventListener('click', () => {
        a.color = +b.dataset.c;
        $$('#colorRow .color-dot', sheet).forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        const q = $('.anno-quote', sheet); if (q) q.style.setProperty('--c', ANNO_COLORS[a.color % 5].c);
        MQ.save(); MQ.paintDoc(p);
      }));
      $('#anDel', sheet).addEventListener('click', () => {
        MQ.closeSheet();
        MQ.annoDelete(p, a.id);
        MQ.toast('已删除这条批注');
      });
      $('#anApply', sheet).addEventListener('click', () => {
        a.suggestion = input.value.trim();
        if (!a.suggestion) { MQ.toast('先写一句修改建议'); input.focus(); return; }
        MQ.save();
        MQ.applyAnno(p, a);
      });
    }
  });
};

MQ.annoListSheet = function (p) {
  const list = (p.annotations || []).filter(a => a.status === 'open').sort((x, y) => x.start - y.start);
  MQ.openSheet({
    title: `批注清单 · ${list.length}`,
    tall: true,
    body: list.length ? list.map(a => {
      const c = ANNO_COLORS[a.color % 5];
      return `<div class="card an-card" style="padding:13px;margin-bottom:10px" data-open="${a.id}">
        <button class="an-row-del" data-del="${a.id}" aria-label="删掉这条">${MQ.icon('trash')}</button>
        <div class="row gap8" style="margin-bottom:6px">
          <span style="width:16px;height:16px;border-radius:6px;background:${c.c};flex:none"></span>
          <b style="font-size:12px;color:var(--ink3);font-weight:600">第 ${a.seq} 处 · ${c.name}</b>
          <div class="grow"></div>
          ${a.suggestion ? '' : '<span class="badge-warn">未写建议</span>'}
        </div>
        <div style="font-size:13.5px;line-height:1.6;color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(a.quote)}</div>
        ${a.suggestion ? `<div style="margin-top:7px;font-size:12.5px;color:var(--brand);line-height:1.6">→ ${esc(a.suggestion)}</div>` : ''}
      </div>`;
    }).join('') + `<p class="hint">点开任意一条可以修改建议；右上角的删除只删这一条。全部写好后，用底部的按钮一次交给 AI。</p>`
      : `<div style="padding:30px 0;text-align:center;color:var(--ink3);font-size:13px">还没有批注。<br>回到正文，长按选中一段文字即可标记。</div>`,
    foot: list.length ? `<button class="btn btn-ghost" id="clrAnno">清空</button><button class="btn btn-primary grow" id="applyAll">全部交给 AI 改写</button>` : '',
    onMount(sheet) {
      $$('[data-open]', sheet).forEach(c => c.addEventListener('click', e => {
        if (e.target.closest('[data-del]')) return;
        const a = p.annotations.find(x => x.id === c.dataset.open);
        MQ.closeSheet(); setTimeout(() => MQ.annoSheet(p, a), 200);
      }));
      $$('[data-del]', sheet).forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const card = b.closest('[data-open]');
        MQ.annoDelete(p, b.dataset.del);
        if (card) card.remove();
        const left = (p.annotations || []).filter(x => x.status === 'open').length;
        if (!left) MQ.closeSheet();
        MQ.toast('已删掉这条批注');
      }));
      if ($('#applyAll')) $('#applyAll').addEventListener('click', () => MQ.applyAllAnnos(p));
      if ($('#clrAnno')) $('#clrAnno').addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => MQ.annoClearAll(p), 200);
      });
    }
  });
};

/* ---------- 应用批注 ---------- */
MQ.applyAnno = function (p, a, silent, hooks) {
  if (!a) return Promise.reject(new Error('这条批注已经不在了'));
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return Promise.reject(new Error('no key')); }
  const before = p.text.slice(Math.max(0, a.start - 900), a.start);
  const after = p.text.slice(a.end, Math.min(p.text.length, a.end + 600));
  const messages = [
    { role: 'system', content: MQ.sysPrompt() },
    { role: 'user', content: `我在修改一篇中文作品。下面是需要改写的那一段，以及我的修改意见。\n\n【前文】\n${before}\n\n【需要改写的段落】\n${a.quote}\n\n【后文】\n${after}\n\n【我的修改意见】\n${a.suggestion}\n\n只输出改写后的这一段文字本身。不要加引号、不要解释、不要重复前后文，保持与前后文的语气衔接。` }
  ];

  if (silent) {
    return MQ.generate({ messages: messages, p: p, title: `改写 · ${p.title}`, onStage: hooks && hooks.onStage }).then(res => {
      const txt = MQ.cleanAiText(res.final);
      if (!txt) throw new Error('模型没有返回内容');
      MQ.replaceAnno(p, a, txt, true, res.review);
      return txt;
    });
  }

  const labels = MQ.stageLabels();
  MQ.openSheet({
    title: cfg.review ? '双 AI 研讨 · 改写这一段' : 'AI 正在改写这一段',
    body: `<div class="anno-quote" style="--c:${ANNO_COLORS[a.color % 5].c}">${esc(a.quote)}</div>
      <div class="flow" id="flow">${labels.map((l, i) =>
        `<span class="flow-step" data-i="${i + 1}"><i></i>${esc(l)}</span>`).join('<em>›</em>')}</div>
      <p class="field-label" id="outLabel">${cfg.review ? '写作 AI 出初稿' : '改写结果'}</p>
      <div id="rwOut" style="font-size:15.5px;line-height:1.9;min-height:80px;white-space:pre-wrap"><span class="typing"><i></i><i></i><i></i></span></div>
      <div id="rwReviewWrap" style="display:none">
        <p class="field-label">审稿意见（不直接进正文）</p>
        <div class="rev-box" id="rwReview"></div>
      </div>
      <p class="hint" id="rwHint">${cfg.review ? '初稿先交给审稿 AI 挑问题，写作 AI 按意见改完才算交稿。可以先离开，好了会通知你。' : '可以先离开这个界面，写好后会通知你。'}</p>`,
    foot: `<button class="btn btn-ghost" id="rwCancel">停下</button><button class="btn btn-primary grow" id="rwOk" disabled>${cfg.review ? '采用终稿' : '替换这一段'}</button>`,
    onMount(sh) {
      const out = $('#rwOut', sh);
      const reviewWrap = $('#rwReviewWrap', sh);
      const reviewBox = $('#rwReview', sh);
      const label = $('#outLabel', sh);
      let curStage = 0;

      const mark = st => {
        curStage = st.stage || 0;
        $$('.flow-step', sh).forEach(el => {
          const i = +el.dataset.i;
          el.classList.toggle('done', i < curStage);
          el.classList.toggle('on', i === curStage);
        });
        const nm = st.stageName || labels[curStage - 1] || '生成中';
        if (label) label.textContent = nm === '初稿' ? '写作 AI 出初稿' : nm.indexOf('审') === 0 ? '审稿 AI 在读稿' : nm.indexOf('修订') === 0 ? '写作 AI 按意见改' : nm;
        if (String(st.stageName || '').indexOf('审') >= 0) reviewWrap.style.display = '';
      };

      MQ.generate({
        messages: messages, p: p, title: `改写 · ${p.title}`,
        onStage: mark,
        onDelta(t, st) {
          const isReview = String((st && st.stageName) || '').indexOf('审') >= 0;
          if (isReview) {
            reviewWrap.style.display = '';
            reviewBox.textContent = t;
          } else {
            out.textContent = t;
          }
          sh.querySelector('.sheet-body').scrollTop = 99999;
        },
        onStatus(s, id) {
          const btn = $('#rwCancel', sh);
          if (btn) btn.onclick = () => { Native.cancelTask(id); MQ.closeSheet(); };
        }
      }).then(res => {
        const clean = MQ.cleanAiText(res.final);
        out.textContent = clean || '（没有返回内容）';
        if (res.review) {
          reviewWrap.style.display = '';
          reviewBox.textContent = res.review;
        }
        $$('.flow-step', sh).forEach(el => { el.classList.remove('on'); el.classList.add('done'); });
        if (label) label.textContent = res.review ? '终稿（已过审）' : '改写结果';
        const ok = $('#rwOk', sh);
        if (ok) {
          ok.disabled = !clean;
          ok.onclick = () => { MQ.replaceAnno(p, a, clean, false, res.review); MQ.closeSheet(); };
        }
        const h = $('#rwHint', sh);
        if (h) h.textContent = res.review ? '终稿已吸收审稿意见。确认后替换，初稿与旧版都留在版本树里。' : '确认无误后替换，旧版本会留在版本树里。';
      }).catch(err => {
        out.textContent = '出错了：' + (err.message || err);
        const h = $('#rwHint', sh);
        if (h) h.textContent = cfg.review ? '研讨在中途停了。检查 API Key、模型名和网络后重试。' : '检查一下 API Key、模型名和网络。';
      });
    }
  });
};

MQ.cleanAiText = function (t) {
  let s = String(t || '').trim();
  s = s.replace(/^```[a-zA-Z]*\s*/g, '').replace(/```$/g, '').trim();
  s = s.replace(/^(初稿|终稿|修订稿|成稿|正文|改写后)[:：]\s*/, '');
  s = s.replace(/^["“「]([\s\S]*)["”」]$/, '$1');
  s = s.replace(/\n+(结论[:：].*)$/s, '');
  return s.trim();
};

MQ.replaceAnno = function (p, a, newText, silent, review) {
  const delta = newText.length - (a.end - a.start);
  p.text = p.text.slice(0, a.start) + newText + p.text.slice(a.end);
  p.annotations = (p.annotations || []).filter(x => {
    if (x.id === a.id) return false;
    if (x.start >= a.end) { x.start += delta; x.end += delta; return true; }
    if (x.end <= a.start) return true;
    return false; // 与改写区间重叠的批注自动丢弃
  });
  p.annotations.forEach(x => { x.quote = p.text.slice(x.start, x.end); });
  const msg = silent ? `按批注修改${review ? ' · 双人研讨' : ''}` : `按批注修改：${(a.suggestion || '').slice(0, 18)}${review ? ' · 已过审' : ''}`;
  const c = MQ.commit(p, msg, 'ai', p.text);
  if (review) { c.review = review; MQ.save(); }
  MQ.paintDoc(p);
  if (!silent) MQ.toast('已替换，旧版本在版本树里');
};

MQ.applyAllAnnos = function (p) {
  const list = (p.annotations || []).filter(a => a.status === 'open' && (a.suggestion || '').trim());
  const missing = (p.annotations || []).filter(a => a.status === 'open' && !(a.suggestion || '').trim());
  if (!list.length) { MQ.toast('还没有写建议的批注'); return; }
  if (missing.length) { MQ.toast(`还有 ${missing.length} 条批注没写建议，已跳过`); }
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); return; }

  const rows = list.map(a => `<div class="set-row" data-row="${a.id}" style="padding:11px 0">
      <span style="width:12px;height:12px;border-radius:5px;background:${ANNO_COLORS[a.color % 5].c};flex:none"></span>
      <div class="lab"><b style="font-size:13px;font-weight:550">第 ${a.seq} 处 · ${esc(a.quote.slice(0, 18))}${a.quote.length > 18 ? '…' : ''}</b>
      <span>${esc(a.suggestion.slice(0, 30))}</span></div>
      <span class="badge-warn" data-st>等待</span>
    </div>`).join('');

  const sh = MQ.openSheet({
    title: `批量改写 · ${list.length} 处`,
    tall: true,
    body: `<p class="hint" style="margin:0 0 8px">逐段改写，进度实时可见。中途可以离开，完成后会通知你。</p>
      <div class="card" style="padding:2px 14px" id="batchRows">${rows}</div>
      <p class="hint" id="batchHint">提示：每改完一段就会自动存一个版本，可在版本树里对比。</p>`,
    foot: `<button class="btn btn-ghost" id="batchStop">停下</button><button class="btn btn-primary grow" id="batchGo">开始</button>`,
    onMount(sheet) {
      let stopped = false;
      $('#batchStop', sheet).onclick = () => { stopped = true; MQ.closeSheet(); MQ.toast('已停止，已完成的部分都保留着'); };
      $('#batchGo', sheet).onclick = async e => {
        const btn = e.currentTarget;
        btn.disabled = true; btn.textContent = '正在改写…';
        let done = 0, fail = 0;
        for (const a of list.slice()) {
          if (stopped) break;
          const row = sheet.querySelector(`[data-row="${a.id}"] [data-st]`);
          if (row) { row.className = 'badge-warn'; row.textContent = '改写中'; }
          try {
            await MQ.applyAnno(p, a, true, {
              onStage(st) {
                if (row && st && st.stageName) row.textContent = st.stageName;
                const hint = $('#batchHint', sheet);
                if (hint) hint.textContent = `第 ${done + fail + 1} / ${list.length} 处 · ${st && st.stageName ? st.stageName : '改写中'}${fail ? ' · 失败 ' + fail : ''}`;
              }
            });
            done++;
            if (row) { row.className = 'badge-ok'; row.textContent = '已改'; }
          } catch (err) {
            fail++;
            if (row) { row.className = 'badge-warn'; row.textContent = '失败'; }
          }
          const hint = $('#batchHint', sheet);
          if (hint) hint.textContent = `已完成 ${done} / ${list.length}${fail ? ' · 失败 ' + fail : ''}`;
        }
        btn.textContent = `完成 ${done}`;
        btn.disabled = false;
        MQ.paintDoc(p);
        MQ.toast(`全部完成：${done} 处已改写${fail ? '，' + fail + ' 处失败' : ''}`, 2600);
        Native.notifyNow('墨栖 · 批量改写完成', `${p.title}：已改写 ${done} 处${fail ? '，失败 ' + fail : ''}`);
      };
    }
  });
};

/* ---------- 直接编辑 ----------
 * 三条硬规则，破一条就会「编辑完跳到顶或尾」：
 * ① 先进后出：textarea 的高度必须在 doc 还看得见的时候量（doc 隐藏后 scrollHeight 恒为 0）
 * ② 不许抖：输入时高度只增不减，绝不写 height='auto'（那一瞬间整页高度归零，滚动位置被夹）
 * ③ 结束要归位：记录 y 与最大可滚高度，重建后按比例补回去
 */
MQ.setEdMode = function (p, mode) {
  const want = mode === 'edit';
  if (want === (MQ.editorState.mode === 'edit')) return;
  if (want) MQ._enterEdit(p); else MQ._leaveEdit(p);
};

MQ._enterEdit = function (p) {
  const paper = $('#paper'), doc = $('#doc'), seg = $('#edSeg');
  if (!paper || !doc) return;

  const y0 = MQ._sy(), max0 = MQ._docMax();
  const caret = MQ._viewOffset(p);          // 光标落在用户正在看的地方，而不是文末
  const docH = doc.scrollHeight;            // ① 先量，再隐藏
  const minH = Math.max(window.innerHeight * 0.55, 220);

  MQ.editorState.mode = 'edit';
  MQ.editorState.editing = true;
  MQ.editorState.pen = false;
  const st = $('#selTools'); if (st) st.remove();

  if (seg) $$('.ed-seg-b', seg).forEach(b => b.classList.toggle('on', b.dataset.mode === 'edit'));
  const tools = $('#edTools'); if (tools) tools.classList.add('editing');
  const done = $('#edDone'); if (done) done.style.display = '';
  const tip = $('#edTip'); if (tip) tip.textContent = '编辑中 · 内容只在这台设备上，点右上「完成」存为一版';

  doc.style.display = 'none';
  paper.classList.add('editing');

  const ta = document.createElement('textarea');
  ta.className = 'doc-edit';
  ta.id = 'docEditor';
  ta.value = p.text;
  ta.style.height = Math.max(docH, minH) + 'px';
  ta.spellcheck = false;
  ta.setAttribute('autocorrect', 'off');
  ta.setAttribute('autocapitalize', 'off');

  const grow = () => {
    // ② 只增不减：内容比框高时才撑高，绝不先把高度打回 0
    if (ta.scrollHeight > ta.clientHeight + 2) {
      ta.style.height = Math.max(ta.scrollHeight, minH) + 'px';
    }
  };
  const syncMeta = () => {
    const m = $('#edMeta');
    if (m) m.textContent = `${fmtNum(words(ta.value))} 字 · ${(p.commits || []).length} 版 · ${MQ.annoCount(p)} 批注`;
  };
  ta.addEventListener('input', () => { grow(); syncMeta(); MQ.draftSaveSoon(p.id, ta.value, 'ed'); });

  if (doc.nextSibling) paper.insertBefore(ta, doc.nextSibling);
  else paper.appendChild(ta);

  /* 关键：doc 的高度和 textarea 的高度不是一回事——doc 的段间距是 margin（约 15px），
   * textarea 里空行是一整行（约 32px），长文能差出十几个段落的高度。
   * 所以插入 DOM 后必须按 textarea 自己的 scrollHeight 重设一次，否则底部内容被 overflow 裁掉。 */
  const realH = ta.scrollHeight;
  if (realH > parseInt(ta.style.height, 10) + 2) ta.style.height = realH + 'px';

  try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); }
  const pos = clamp(caret, 0, ta.value.length);
  try { ta.setSelectionRange(pos, pos); } catch (e) {}
  const back = () => window.scrollTo(0, Math.min(y0, MQ._docMax()));
  back();                                 // ③ 压住 focus 带来的自动滚动
  requestAnimationFrame(() => { back(); requestAnimationFrame(back); });
  MQ._editTA = ta;
  MQ.toast('直接写吧，完成后点右上「完成」存档');
};

MQ._leaveEdit = function (p) {
  const ta = $('#docEditor');
  const doc = $('#doc'), seg = $('#edSeg');
  const y0 = MQ._sy(), max0 = MQ._docMax();

  MQ.editorState.mode = 'anno';
  MQ.editorState.editing = false;
  MQ.editorState.pen = true;
  MQ._editTA = null;

  if (seg) $$('.ed-seg-b', seg).forEach(b => b.classList.toggle('on', b.dataset.mode === 'anno'));
  const tools = $('#edTools'); if (tools) tools.classList.remove('editing');
  const paper = $('#paper'); if (paper) paper.classList.remove('editing');
  const done = $('#edDone'); if (done) done.style.display = 'none';
  const tip = $('#edTip'); if (tip) tip.textContent = '长按选中文字 → 用颜色笔写下修改建议';

  if (ta) {
    const newText = ta.value;
    const keep = y0;                       // 用编辑态的真实滚动值，别做比例换算：
    ta.remove();                           // 两种排版的高度差是结构性的，换算反而更偏
    if (doc) doc.style.display = '';
    if (newText !== p.text) {
      const old = p.text;
      p.text = newText;
      MQ.realignAnnotations(p, old, newText);
      MQ.commit(p, '手动修改', 'you', newText);
      MQ.toast('已存为一版');
    }
    MQ.draftClear(p.id, 'ed');          // 已经落盘（或用户主动收手），草稿不再需要
    MQ.paintDoc(p, false);              // 内部不自行恢复，由下面统一归位
    const fix = () => window.scrollTo(0, Math.min(keep, MQ._docMax()));
    fix();
    requestAnimationFrame(() => { fix(); requestAnimationFrame(fix); });
  } else if (doc) {
    doc.style.display = '';
    MQ.scrollRestore(y0, max0);
  }
};

/* 兼容旧调用（08/11 里没有引用，留着防外部脚本） */
MQ.toggleEdit = function (p) {
  MQ.setEdMode(p, MQ.editorState.mode === 'edit' ? 'anno' : 'edit');
};

MQ.realignAnnotations = function (p, oldText, newText) {
  (p.annotations || []).forEach(a => {
    const idx = newText.indexOf(a.quote, Math.max(0, a.start - 80));
    if (idx >= 0) { a.start = idx; a.end = idx + a.quote.length; }
    else { a.status = 'lost'; }
  });
  p.annotations = (p.annotations || []).filter(a => a.status !== 'lost');
};
