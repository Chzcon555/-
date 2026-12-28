/* ============ 工作台 · 标注导航（v1.10.0） ============
 * 两件事：
 *  1) 一键跳到下一条（正文栏头部的「标注 N」胶囊，点一下走一条，循环）
 *  2) 跳到指定那条（点胶囊右侧箭头 / ⋯ 菜单「标注清单」，列表点行即定位）
 * 定位要同时支持「阅读态（#dkDoc 里的 mark）」和「编辑态（#dkTa 自动撑高的 textarea）」，
 * 后者靠镜像 div 量出字符偏移对应的行高，再把外层的 #dkDocWrap 滚过去。
 */

/* 正文里所有待处理的标注，按文档顺序 */
MQ.deskAnnoList = function (p) {
  p = p || MQ.project(MQ.deskState.pid);
  if (!p) return [];
  return (p.annotations || [])
    .filter(a => a && a.status === 'open' && typeof a.start === 'number' && a.end > a.start)
    .sort((a, b) => a.start - b.start || (a.seq || 0) - (b.seq || 0));
};

/* 头部胶囊的文案：还没定位过只报总数，定位过报第几条 */
MQ.deskAnnoPaint = function () {
  const p = MQ.project(MQ.deskState.pid);
  const txt = $('#dkAnnoNavTxt'), nav = $('#dkAnnoNav');
  if (!txt) return;
  const list = MQ.deskAnnoList(p);
  if (!list.length) {
    txt.textContent = '标注';
    if (nav) { nav.classList.add('none'); nav.setAttribute('aria-label', '还没有标注'); }
    return;
  }
  if (nav) { nav.classList.remove('none'); nav.setAttribute('aria-label', '跳到下一条标注'); }
  const i = list.findIndex(a => a.id === MQ.deskState.annoAt);
  txt.textContent = i < 0 ? ('标注 ' + list.length) : ((i + 1) + '/' + list.length);
};

/* 镜像测量：textarea 里第 pos 个字符落在哪一行（相对内容顶部） */
MQ.taOffsetY = function (ta, pos) {
  const cs = getComputedStyle(ta);
  const box = document.createElement('div');
  const st = box.style;
  st.position = 'absolute';
  st.left = '-9999px';
  st.top = '0';
  st.visibility = 'hidden';
  st.pointerEvents = 'none';
  st.whiteSpace = 'pre-wrap';
  st.wordBreak = 'break-word';
  st.overflowWrap = 'break-word';
  st.boxSizing = 'border-box';
  st.width = ta.clientWidth + 'px';
  st.fontFamily = cs.fontFamily;
  st.fontSize = cs.fontSize;
  st.fontWeight = cs.fontWeight;
  st.lineHeight = cs.lineHeight;
  st.letterSpacing = cs.letterSpacing;
  st.paddingLeft = cs.paddingLeft;
  st.paddingRight = cs.paddingRight;
  st.paddingTop = cs.paddingTop;
  st.paddingBottom = cs.paddingBottom;
  box.textContent = String(ta.value || '').slice(0, Math.max(0, pos));
  const tip = document.createElement('span');
  tip.textContent = '\u200b';
  box.appendChild(tip);
  document.body.appendChild(box);
  const y = tip.offsetTop;   // box 是定位元素，offsetTop 相对 padding 顶部
  const padTop = parseFloat(cs.paddingTop) || 0;
  box.remove();
  return y + padTop;
};

MQ.deskScrollTo = function (wrap, top) {
  if (!wrap) return;
  const max = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
  const y = clamp(top, 0, max);
  try { wrap.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { wrap.scrollTop = y; }
};

/* 定位到某条标注；id 为空则取第一条 */
MQ.deskJumpAnno = function (id, opt) {
  const p = MQ.project(MQ.deskState.pid);
  if (!p) return false;
  const list = MQ.deskAnnoList(p);
  if (!list.length) { MQ.toast('还没有标注：选中一段文字就能标'); return false; }
  const a = id ? list.find(x => x.id === id) : list[0];
  if (!a) return false;
  const idx = list.indexOf(a);
  const col = MQ.DESK_COLORS[a.color % 6] || MQ.DESK_COLORS[0];
  MQ.deskState.annoAt = a.id;

  const wrap = $('#dkDocWrap');
  const ta = $('#dkTa');

  if (ta) {
    /* 编辑态：偏移以「编辑框现在的文字」为准，免得手改过的内容错位 */
    let pos = a.start, end = a.end;
    if (ta.value !== p.text) {
      const near = ta.value.indexOf(a.quote, Math.max(0, a.start - 240));
      const far = near >= 0 ? near : ta.value.indexOf(a.quote);
      if (far >= 0) { pos = far; end = far + a.quote.length; }
    }
    const y = MQ.taOffsetY(ta, pos);
    try { ta.focus({ preventScroll: true }); } catch (e) {}
    try { ta.setSelectionRange(pos, Math.min(end, ta.value.length)); } catch (e) {}
    if (wrap) MQ.deskScrollTo(wrap, (ta.offsetTop || 0) + y - wrap.clientHeight * 0.3);
    if (wrap) {
      wrap.classList.remove('dk-flash');
      void wrap.offsetWidth;
      wrap.classList.add('dk-flash');
      setTimeout(() => wrap.classList.remove('dk-flash'), 900);
    }
  } else {
    /* 阅读态：先找 mark，找不到就找它所在的段落，再不行按比例估 */
    let el = null;
    if (wrap) el = wrap.querySelector('mark.dk-mk[data-a="' + a.id + '"]');
    if (!el) {
      const blocks = $$('#dkDoc [data-t]');
      for (let i = 0; i < blocks.length; i++) {
        const s = +blocks[i].dataset.t, e = +blocks[i].dataset.e;
        if (a.start >= s && a.start <= e) { el = blocks[i]; break; }
      }
    }
    if (wrap && el) {
      const r = el.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      MQ.deskScrollTo(wrap, wrap.scrollTop + (r.top - wr.top) - wr.height * 0.32);
      const mk = el.tagName === 'MARK' ? el : el.querySelector('mark.dk-mk');
      if (mk) {
        mk.classList.remove('dk-ping');
        void mk.offsetWidth;
        mk.classList.add('dk-ping');
        setTimeout(() => mk.classList.remove('dk-ping'), 1600);
      }
    } else if (wrap) {
      const len = Math.max(1, (p.text || '').length);
      MQ.deskScrollTo(wrap, (a.start / len) * wrap.scrollHeight - wrap.clientHeight * 0.3);
    }
  }

  MQ.deskAnnoPaint();
  if (!opt || opt.toast !== false) {
    MQ.toast(`第 ${idx + 1}/${list.length} 处 · ${col.name}${a.suggestion ? ' · 已写说明' : ''}`);
  }
  if (MQ.deskState.editing) MQ.deskAnnoPaint();
  return true;
};

/* 上一条 / 下一条，循环 */
MQ.deskAnnoStep = function (delta) {
  const p = MQ.project(MQ.deskState.pid);
  if (!p) return;
  const list = MQ.deskAnnoList(p);
  if (!list.length) { MQ.toast('还没有标注：选中一段文字就能标'); return; }
  let i = list.findIndex(a => a.id === MQ.deskState.annoAt);
  if (i < 0) i = delta > 0 ? -1 : 0;
  const next = (i + (delta || 1) + list.length * 2) % list.length;
  MQ.deskJumpAnno(list[next].id);
};

/* 第几段：按正文的非空行数，跳过 # 标题行——用户数段落不会把标题算进去 */
MQ.deskParaNo = function (text, pos) {
  const lines = String(text || '').split('\n');
  let cur = 0, n = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim() && !/^#{1,6}\s+/.test(raw)) {
      n++;
      if (pos <= cur + raw.length) return n;
    }
    cur += raw.length + 1;
  }
  return n || 1;
};

/* 清单：点一行跳过去，行尾的「改」打开标注面板 */
MQ.deskAnnoNavSheet = function (p) {
  p = p || MQ.project(MQ.deskState.pid);
  if (!p) return;
  const list = MQ.deskAnnoList(p);
  const total = MQ.annoCount(p);

  const rows = list.map((a, i) => {
    const c = MQ.DESK_COLORS[a.color % 6] || MQ.DESK_COLORS[0];
    const on = a.id === MQ.deskState.annoAt;
    const para = MQ.deskParaNo(p.text || '', a.start);
    return `<div class="an-row ${on ? 'on' : ''}" data-jump="${a.id}" role="button" tabindex="0">
      <i class="an-dot" style="background:${c.c}"></i>
      <div class="an-txt">
        <b>第 ${i + 1} 处 · ${c.name} · 正文第 ${para} 段${a.suggestion ? '' : ' · 未写说明'}</b>
        <span>${esc(a.quote)}</span>
        ${a.suggestion ? `<em>→ ${esc(a.suggestion)}</em>` : ''}
      </div>
      <button class="an-pen" data-pen="${a.id}" aria-label="改这条标注">${MQ.icon('pen')}</button>
      <button class="an-del" data-del="${a.id}" aria-label="删掉这条标注">${MQ.icon('trash')}</button>
    </div>`;
  }).join('');

  MQ.openSheet({
    title: `标注 · ${total} 处`,
    tall: true,
    body: list.length
      ? `<p class="hint" style="margin-top:0">点一条直接跳到正文那一处；右边的笔改说明，垃圾桶只删这一条。</p>
         <div class="an-list">${rows}</div>`
      : `<div style="padding:34px 0;text-align:center;color:var(--ink3);font-size:13px;line-height:1.9">
          还没有标注。<br>在正文里选中一段文字，选个颜色就标上了。</div>`,
    foot: list.length
      ? `<button class="btn btn-ghost" id="dkAnnoClr">清空</button><button class="btn btn-primary grow" id="dkAnnoAll">全部交给 AI</button>`
      : `<button class="btn btn-primary grow" data-close>知道了</button>`,
    onMount(sheet) {
      $$('[data-jump]', sheet).forEach(el => el.addEventListener('click', e => {
        if (e.target.closest('[data-pen]') || e.target.closest('[data-del]')) return;
        const id = el.dataset.jump;
        MQ.closeSheet();
        setTimeout(() => MQ.deskJumpAnno(id), 240);
      }));
      $$('[data-pen]', sheet).forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const a = (p.annotations || []).find(x => x.id === b.dataset.pen);
        if (!a) return;
        MQ.closeSheet();
        setTimeout(() => MQ.deskJumpAnno(a.id, { toast: false }), 240);
        setTimeout(() => MQ.deskAnnoSheet(a), 300);
      }));
      $$('[data-del]', sheet).forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const row = b.closest('[data-jump]');
        MQ.annoDelete(p, b.dataset.del);
        if (row) row.remove();
        MQ.deskAnnoPaint();
        if (!MQ.deskAnnoList(p).length) MQ.closeSheet();
        MQ.toast('已删掉这条标注');
      }));
      const all = $('#dkAnnoAll', sheet);
      if (all) all.addEventListener('click', () => { MQ.closeSheet(); setTimeout(() => MQ.applyAllAnnos(p), 220); });
      const clr = $('#dkAnnoClr', sheet);
      if (clr) clr.addEventListener('click', () => {
        MQ.closeSheet();
        setTimeout(() => MQ.annoClearAll(p), 200);
      });
    }
  });
};
