/* ============ 查重（AI 相似风险自查 · 改写建议） ============ */
/* 思路来自「聚核查重」：按段切分 → 分块交给 AI 判「与公开语料 / 教材 / 常见套话的重合风险」
 * → 汇总成分数 + 逐段改写建议。区别在于这里不直接改正文：
 * 采用建议只是草稿，点「存成一版」才 commit，和改订台一个规矩。
 * 注意：这是模型判断，不是与知网 / 万方逐字比对，UI 里必须写清楚。 */

MQ.PLAG_SEG_MAX = 320;   // 单段超过这个长度就按句切
MQ.PLAG_CHUNK = 1800;    // 每次请求喂多少字
MQ.PLAG_MAX_CHUNKS = 12; // 最多分几块，防长稿把额度打光
MQ.PLAG_MAX_CHARS = 16000;

MQ.PLAG = {
  open: false, stage: 'idle', pid: '', title: '',
  work: '', segs: [], hits: [], score: 0, self: null, segRate: 0,
  summary: '', before: null, modified: {}, busy: false,
  prog: { i: 0, n: 0 }, err: '', note: '', cancel: false
};

MQ.plagReset = function () {
  const P = MQ.PLAG;
  P.stage = 'idle'; P.work = ''; P.segs = []; P.hits = []; P.score = 0;
  P.self = null; P.segRate = 0; P.summary = ''; P.before = null;
  P.modified = {}; P.busy = false; P.prog = { i: 0, n: 0 };
  P.err = ''; P.note = ''; P.cancel = false;
};

MQ.plagOpen = function (p) {
  if (!p) return;
  MQ.plagReset();
  const P = MQ.PLAG;
  P.open = true; P.pid = p.id; P.title = p.title; P.work = p.text;
  const tr = $('#toastRoot'); if (tr) tr.innerHTML = '';
  MQ.plagRender();
};

MQ.plagClose = function () {
  const P = MQ.PLAG;
  P.open = false; P.busy = false; P.cancel = true;
  const el = $('#pl'); if (el) el.remove();
  const on = document.body.classList.contains('pl-on');
  if (on) document.body.classList.remove('pl-on');
};

/* ---------- 段落切分：先按空行，超长再按句 ---------- */
MQ.plagSplit = function (text) {
  const t = String(text || '').replace(/\r\n/g, '\n');
  const out = [];
  const len = t.length;
  let i = 0;
  while (i < len) {
    while (i < len && /\s/.test(t[i])) i++;
    if (i >= len) break;
    const start = i;
    while (i < len) {
      if (t[i] === '\n') {
        let j = i + 1;
        while (j < len && (t[j] === ' ' || t[j] === '\t')) j++;
        if (j >= len || t[j] === '\n') break;
        i = j; continue;
      }
      i++;
    }
    const end = i;
    const raw = t.slice(start, end).replace(/\s+$/, '');
    if (raw.trim()) {
      if (raw.length <= MQ.PLAG_SEG_MAX) out.push({ start, end: start + raw.length, text: raw });
      else {
        // 一段太长：按句切，攒到 260 字换块，段号仍是连续的自然段
        const parts = raw.match(/[^。！？!?；;\n]+[。！？!?；;]?/g) || [raw];
        let buf = '', bufStart = start, cur = start;
        parts.forEach(part => {
          if (buf && buf.length + part.length > 260) {
            out.push({ start: bufStart, end: bufStart + buf.length, text: buf });
            bufStart = cur;
            buf = '';
          }
          if (!buf) bufStart = cur;
          buf += part; cur += part.length;
        });
        if (buf.trim()) out.push({ start: bufStart, end: bufStart + buf.length, text: buf });
      }
    }
    i++;
  }
  return out;
};

MQ.plagChunks = function (segs, max, maxChunks) {
  const chunks = [];
  let cur = [], size = 0;
  segs.forEach((s, i) => {
    const n = s.text.length + 8;
    if (cur.length && size + n > max) { chunks.push(cur); cur = []; size = 0; }
    cur.push({ no: i + 1, text: s.text });
    size += n;
  });
  if (cur.length) chunks.push(cur);
  if (chunks.length > maxChunks) {
    return { chunks: chunks.slice(0, maxChunks), cut: true, total: chunks.length };
  }
  return { chunks, cut: false, total: chunks.length };
};

/* ---------- 提示词 ---------- */
MQ.plagMessages = function (chunk, totalSegs) {
  const sys = [
    '你是中文文稿的原创性审核员。你的任务是判断每一段与公开语料、教材、网络文章、常见套话的重合风险。',
    '判断依据：是否属于通用模板句、是否堆叠四字套话、是否与常见表达高度雷同、是否缺少具体信息。',
    '文字朴素不等于重复，文采好也不等于原创。独立判断，不迎合作者。',
    '只输出一个 JSON 对象，不要代码块，不要任何解释文字。'
  ].join('\n');
  const body = chunk.map(s => `[P${s.no}] ${s.text}`).join('\n\n');
  const a = chunk[0].no, b = chunk[chunk.length - 1].no;
  const user = `【全文共 ${totalSegs} 个段落，这里是第 ${a} 到 ${b} 段，方括号里是段号，不要重新编号】

${body}

输出严格 JSON：
{"similarity":0-100,"summary":"一句话总体判断","segments":[{"id":"P3","quote":"该段开头10字","reason":"为什么判为重复，60字内","risk":"high|mid|low","suggestion":"改写后的完整段落"}]}

要求：
1. similarity 要有区分度，不要一律给 50。
2. 只标确实有风险的段落，宁缺毋滥；这一批风险都低就返回空数组。
3. suggestion 必须完整可替换：保留原意与专有名词，改句式和措辞，不添加原文没有的事实，长度与原文相当。
4. 最多标 12 段。
5. 全部用中文，id 与原文段号一致。`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
};

/* ---------- 解析与匹配 ---------- */
MQ.plagParse = function (txt) {
  let s = String(txt || '').trim();
  s = s.replace(/^```(?:json|JSON)?/i, '').replace(/```\s*$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) {}
  const t = s.replace(/，\s*([}\]])/g, '$1').replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
  try { return JSON.parse(t); } catch (e) {}
  return null;
};

MQ.plagNorm = s => String(s || '').replace(/[\s\u3000，。、；：！？“”‘’（）()【】\[\]…—\-.,;:!?"']/g, '').toLowerCase();

MQ.plagClean = function (s) {
  return String(s || '').trim()
    .replace(/^(修改建议|改写建议|建议|改写|优化后|修改后)\s*[:：]\s*/, '')
    .replace(/^["“]|["”]$/g, '').trim();
};

/* 按 quote 找段；quote 找不到再按 id 里的数字 */
MQ.plagMatch = function (hit, segs) {
  const q = MQ.plagNorm(hit && hit.quote);
  let byQuote = -1, byHead = -1;
  if (q.length >= 6) {
    for (let i = 0; i < segs.length; i++) {
      const t = MQ.plagNorm(segs[i].text);
      if (t.indexOf(q) >= 0 || q.indexOf(t) >= 0) { byQuote = i; break; }
    }
    if (byQuote < 0) {
      const head = q.slice(0, 10);
      for (let j = 0; j < segs.length; j++) {
        if (MQ.plagNorm(segs[j].text).indexOf(head) >= 0) { byHead = j; break; }
      }
    }
  }
  if (byQuote >= 0) return byQuote;
  if (byHead >= 0) return byHead;
  const m = String((hit && hit.id) || '').match(/\d+/);
  if (m) {
    const n = parseInt(m[0], 10) - 1;
    if (n >= 0 && n < segs.length) return n;
  }
  return -1;
};

/* ---------- 拼回正文：按段偏移替换，分隔与缩进一个字不动 ---------- */
MQ.plagText = function () {
  const P = MQ.PLAG;
  if (!Object.keys(P.modified).length) return P.work;
  let out = '', cur = 0;
  P.segs.forEach((s, i) => {
    out += P.work.slice(cur, s.start);
    out += (P.modified[i] != null ? P.modified[i] : s.text);
    cur = s.end;
  });
  out += P.work.slice(cur);
  return out;
};

MQ.plagBest = function (i) {
  const hits = (MQ.PLAG.hits[i] || []).filter(h => h.suggestion);
  if (!hits.length) return null;
  const order = { high: 2, mid: 1, low: 0 };
  const n = (MQ.PLAG.segs[i] || {}).text ? MQ.PLAG.segs[i].text.length : 0;
  hits.sort((x, y) => (order[y.risk] || 0) - (order[x.risk] || 0) ||
    Math.abs(x.suggestion.length - n) - Math.abs(y.suggestion.length - n));
  return hits[0];
};

MQ.plagLevel = function (v) {
  if (v >= 30) return { k: 'high', t: '高风险' };
  if (v >= 15) return { k: 'mid', t: '中等风险' };
  return { k: 'low', t: '低风险' };
};

/* ---------- 跑检测 ---------- */
MQ.plagRun = async function () {
  const P = MQ.PLAG;
  if (P.busy) return;
  const p = MQ.project(P.pid);
  if (!p) { MQ.toast('这篇作品不在了'); return; }

  const cfg = MQ.cfg();
  if (!cfg.apiKey) {
    MQ.toast('先去设置里填 API Key');
    MQ.nav('settings');
    return;
  }

  // 复检：以当前草稿为基线，原分数留作对比
  const text0 = MQ.plagText();
  if (text0 !== P.work) {
    P.before = P.stage === 'report' ? P.score : null;
    P.work = text0;
    P.modified = {};   // 采用过的段已经并进 work，段号要重新对
  }
  let text = P.work;
  if (words(text) < 40) { MQ.toast('太短了，至少 40 个字'); return; }

  let cutChars = false;
  if (text.length > MQ.PLAG_MAX_CHARS) { text = text.slice(0, MQ.PLAG_MAX_CHARS); cutChars = true; }

  P.segs = MQ.plagSplit(text);
  if (P.segs.length > 160) P.segs = P.segs.slice(0, 160);
  if (!P.segs.length) { MQ.toast('没有可检测的段落'); return; }

  const packed = MQ.plagChunks(P.segs, MQ.PLAG_CHUNK, MQ.PLAG_MAX_CHUNKS);
  P.note = (cutChars ? `只检测了前 ${MQ.PLAG_MAX_CHARS} 字。` : '') +
    (packed.cut ? `段落较多，只检测了前 ${packed.chunks.length} 批。` : '');
  if (cutChars || packed.cut) MQ.toast(P.note);

  P.busy = true; P.err = ''; P.cancel = false;
  P.stage = 'run';
  P.hits = P.segs.map(() => []);
  P.prog = { i: 0, n: packed.chunks.length };
  P.summary = '';
  MQ.plagRender();

  const sims = [];
  for (let k = 0; k < packed.chunks.length; k++) {
    if (P.cancel) break;
    P.prog = { i: k + 1, n: packed.chunks.length };
    MQ.plagProgress();
    let data = null, lastErr = '';
    for (let attempt = 0; attempt < 2 && !data; attempt++) {
      try {
        const raw = await MQ.aiChat({
          messages: MQ.plagMessages(packed.chunks[k], P.segs.length),
          title: `查重 ${k + 1}/${packed.chunks.length}`,
          temp: attempt ? 0.05 : 0.2,
          maxTokens: 3000
        });
        data = MQ.plagParse(raw);
        if (!data) lastErr = '模型没有按 JSON 返回';
      } catch (e) {
        lastErr = (e && e.message) || '请求失败';
      }
    }
    if (!data) { P.err = lastErr; break; }

    const sim = parseFloat(String(data.similarity).replace(/[^\d.]/g, ''));
    if (!isNaN(sim)) sims.push(clamp(sim, 0, 100));
    if (data.summary && !P.summary) P.summary = String(data.summary).slice(0, 120);

    (Array.isArray(data.segments) ? data.segments : []).forEach(x => {
      const i = MQ.plagMatch(x, P.segs);
      if (i < 0) return;
      const sug = MQ.plagClean(x.suggestion);
      const why = String(x.reason || '').slice(0, 220);
      if (!sug && !why) return;
      if ((P.hits[i] || []).length) return;
      P.hits[i].push({
        why: why || '与常见表达高度重合',
        suggestion: sug,
        risk: ['high', 'mid', 'low'].indexOf(x.risk) >= 0 ? x.risk : 'mid'
      });
    });
  }

  P.busy = false;
  if (P.cancel) return;

  // 分数：命中段字数占比 与 模型自评 各半。单模型没有多模型投票，权重就是 0.5。
  let hitChars = 0, totalChars = 0;
  P.segs.forEach((s, i) => {
    totalChars += s.text.length;
    if ((P.hits[i] || []).length) hitChars += s.text.length;
  });
  P.segRate = totalChars ? (hitChars / totalChars) * 100 : 0;
  P.self = sims.length ? sims.reduce((a, b) => a + b, 0) / sims.length : null;
  const selfV = P.self == null ? P.segRate : P.self;
  P.score = Math.round((P.segRate * 0.5 + selfV * 0.5) * 10) / 10;

  P.stage = 'report';
  MQ.plagRender();
};

MQ.plagProgress = function () {
  const P = MQ.PLAG;
  const bar = $('#plBar');
  const lab = $('#plProg');
  if (lab) lab.textContent = `第 ${P.prog.i} / ${P.prog.n} 批`;
  if (bar) bar.style.width = Math.round(P.prog.i / Math.max(1, P.prog.n) * 100) + '%';
};

/* ---------- 采用 / 还原 ---------- */
MQ.plagApply = function (i) {
  const P = MQ.PLAG;
  const h = MQ.plagBest(i);
  if (!h) return;
  P.modified[i] = h.suggestion;
  MQ.plagRender();
  MQ.toast(`第 ${i + 1} 段已改用建议，保存后才落库`);
};

MQ.plagUndo = function (i) {
  const P = MQ.PLAG;
  delete P.modified[i];
  MQ.plagRender();
};

MQ.plagApplyAll = function () {
  const P = MQ.PLAG;
  let n = 0;
  P.segs.forEach((s, i) => {
    if (P.modified[i] != null) return;
    const h = MQ.plagBest(i);
    if (h && h.suggestion) { P.modified[i] = h.suggestion; n++; }
  });
  if (!n) { MQ.toast('没有可自动套用的建议'); return; }
  MQ.plagRender();
  MQ.toast(`套用了 ${n} 段，先自己过一遍再保存`);
};

MQ.plagRestoreAll = function () {
  MQ.PLAG.modified = {};
  MQ.plagRender();
  MQ.toast('已全部还原成原文');
};

/* ---------- 保存 ---------- */
MQ.plagSave = function () {
  const P = MQ.PLAG;
  if (P.busy) return;
  const p = MQ.project(P.pid);
  if (!p) { MQ.toast('这篇作品不在了'); return; }
  const text = MQ.plagText();
  if (text === p.text) { MQ.toast('正文没有变化'); return; }
  const n = Object.keys(P.modified).length;
  MQ.commit(p, n ? `查重改写 ${n} 段` : '查重后保存', 'ai', text);
  MQ.save(true);
  MQ.plagClose();
  MQ.nav('editor', { id: p.id });
  setTimeout(() => MQ.toast(n ? `已存成一版，改写 ${n} 段` : '已存成一版'), 350);
};

/* ---------- 单段对照 ---------- */
MQ.plagSegSheet = function (i) {
  const P = MQ.PLAG;
  const s = P.segs[i];
  if (!s) return;
  const hits = P.hits[i] || [];
  const cur = P.modified[i];
  const rows = hits.map((h, k) => `
    <div class="pl-op">
      <div class="pl-op-hd">
        <span class="pl-risk ${h.risk}">${h.risk === 'high' ? '高风险' : h.risk === 'mid' ? '中度' : '轻微'}</span>
        <span class="pl-op-k">建议 ${k + 1}</span>
      </div>
      <div class="pl-why">${esc(h.why)}</div>
      ${h.suggestion ? `<div class="pl-sug">${esc(h.suggestion)}</div>
        <div class="pl-delta">原文 ${s.text.length} 字 → 建议 ${h.suggestion.length} 字</div>` : '<div class="pl-delta">这条没有给出改写</div>'}
    </div>`).join('');

  MQ.openSheet({
    title: `第 ${i + 1} 段`,
    body: `
      <div class="pl-cmp-label">原文</div>
      <div class="pl-orig">${esc(s.text)}</div>
      ${cur != null ? `<div class="pl-cmp-label">当前采用的版本</div><div class="pl-cur">${esc(cur)}</div>` : ''}
      ${rows || '<p class="hint" style="margin:8px 2px">这一段没有风险标记。</p>'}
    `,
    foot: `<button class="btn btn-ghost" id="plSegClose">关闭</button>
      ${hits.some(h => h.suggestion) ? `<button class="btn btn-primary grow" id="plSegUse">${cur != null ? '还原原文' : '采用建议'}</button>` : ''}`,
    onMount(sheet) {
      $('#plSegClose', sheet).onclick = () => MQ.closeSheet();
      const use = $('#plSegUse', sheet);
      if (use) use.onclick = () => {
        if (cur != null) MQ.plagUndo(i); else MQ.plagApply(i);
        MQ.closeSheet();
      };
    }
  });
};

/* ---------- 渲染 ---------- */
MQ.plagRender = function () {
  const P = MQ.PLAG;
  if (!P.open) return;
  let el = $('#pl');
  const scroll = el ? (($('#plBody') || {}).scrollTop || 0) : 0;
  if (!el) {
    el = document.createElement('div');
    el.className = 'pl'; el.id = 'pl';
    document.body.appendChild(el);
    document.body.classList.add('pl-on');
  }
  document.body.classList.add('pl-on');
  el.innerHTML = `
    <div class="pl-bar">
      <button class="icon-btn" id="plBack" aria-label="返回">${MQ.icon('back')}</button>
      <div class="pl-ttl">
        <b>查重</b>
        <span id="plMeta">${esc(P.title)} · ${fmtNum(words(P.work))} 字</span>
      </div>
      <button class="icon-btn" id="plInfo" aria-label="说明">${MQ.icon('info')}</button>
    </div>
    <div class="pl-body" id="plBody">${MQ.plagBodyHTML()}</div>
    <div class="pl-foot" id="plFoot">${MQ.plagFootHTML()}</div>`;

  const body = $('#plBody');
  if (body && scroll) body.scrollTop = scroll;

  $('#plBack').onclick = () => {
    if (P.busy) { MQ.plagConfirmQuit(); return; }
    if (Object.keys(P.modified).length) { MQ.plagConfirmQuit(); return; }
    MQ.plagClose();
  };
  $('#plInfo').onclick = () => MQ.plagHelp();
  bind();
};

function bind() {
  const P = MQ.PLAG;
  const b = $('#plBody');
  if (!b) return;
  $$('[data-op]', b).forEach(n => n.addEventListener('click', () => {
    const i = +n.dataset.i, op = n.dataset.op;
    if (op === 'see') MQ.plagSegSheet(i);
    if (op === 'use') P.modified[i] != null ? MQ.plagUndo(i) : MQ.plagApply(i);
  }));
  const start = $('#plStart'); if (start) start.onclick = () => MQ.plagRun();
  const again = $('#plAgain'); if (again) again.onclick = () => MQ.plagRun();
  const all = $('#plAll'); if (all) all.onclick = () => MQ.plagApplyAll();
  const restore = $('#plRestore'); if (restore) restore.onclick = () => MQ.plagRestoreAll();
  const save = $('#plSave'); if (save) save.onclick = () => MQ.plagSave();
  const close = $('#plClose'); if (close) close.onclick = () => {
    if (P.busy) { MQ.plagConfirmQuit(); return; }
    MQ.plagClose();
  };
  const stop = $('#plStop'); if (stop) stop.onclick = () => {
    P.cancel = true; P.busy = false;
    MQ.toast('已停止，已完成的部分保留');
    P.stage = P.hits && P.hits.length ? 'report' : 'idle';
    MQ.plagRender();
  };
}

MQ.plagBodyHTML = function () {
  const P = MQ.PLAG;
  if (P.stage === 'run') {
    return `
      <div class="pl-card pl-running">
        <div class="pl-ico">${MQ.icon('scan')}</div>
        <b>正在查</b>
        <p id="plProg">第 ${P.prog.i} / ${P.prog.n} 批</p>
        <div class="pl-track"><i id="plBar" style="width:${Math.round(P.prog.i / Math.max(1, P.prog.n) * 100)}%"></i></div>
        <p class="pl-sub">一段一段看，越长的稿越慢</p>
      </div>
      <div class="pl-card pl-tip">
        <b>怎么判的</b>
        <p>看这一段是否像通用模板句、是否堆着四字套话、是否与常见表达高度雷同、有没有具体信息。文字朴素不算重复，文采好也不算原创。</p>
      </div>`;
  }
  if (P.stage === 'report') return MQ.plagReportHTML();
  return MQ.plagIdleHTML();
};

MQ.plagIdleHTML = function () {
  const P = MQ.PLAG;
  const n = words(P.work);
  return `
    <div class="pl-card pl-intro">
      <div class="pl-ico">${MQ.icon('scan')}</div>
      <b>查一遍像不像别人写的</b>
      <p>把这篇按段落交给 AI，标出与公开语料、教材、网络文章、常见套话重合得比较厉害的段落，并给可直接替换的改写。</p>
      <div class="pl-note">这是模型判断，不是与知网、万方逐字比对。结果拿来自查、改稿，不能当正式查重报告。</div>
    </div>
    <div class="pl-stats">
      <div><b>${fmtNum(n)}</b><span>字</span></div>
      <div><b>${MQ.plagSplit(P.work).length}</b><span>段</span></div>
      <div><b>${MQ.cfg().apiKey ? '就绪' : '未配置'}</b><span>接口</span></div>
    </div>
    ${n > MQ.PLAG_MAX_CHARS ? `<p class="pl-warn">稿子超过 ${fmtNum(MQ.PLAG_MAX_CHARS)} 字，只查前 ${fmtNum(MQ.PLAG_MAX_CHARS)} 字。</p>` : ''}
    <p class="hint" style="margin:14px 4px 0;line-height:1.7">整篇查一次大约 ${Math.ceil(Math.min(n, MQ.PLAG_MAX_CHARS) / MQ.PLAG_CHUNK) || 1} 次请求。采用建议不会马上写进正文，点「存成一版」才落库。</p>`;
};

MQ.plagReportHTML = function () {
  const P = MQ.PLAG;
  const v = clamp(P.score, 0, 100);
  const lv = MQ.plagLevel(v);
  const marked = P.hits.filter(h => h.length).length;
  const used = Object.keys(P.modified).length;
  const rows = [];
  P.segs.forEach((s, i) => {
    const hits = P.hits[i] || [];
    if (!hits.length) return;
    const h = hits[0], best = MQ.plagBest(i);
    const cur = P.modified[i];
    const rk = h.risk === 'high' ? 'high' : h.risk === 'mid' ? 'mid' : 'low';
    rows.push(`
      <div class="pl-item ${cur != null ? 'used' : ''}" data-i="${i}">
        <div class="pl-it-hd">
          <span class="pl-no">P${String(i + 1).padStart(2, '0')}</span>
          <span class="pl-risk ${rk}">${rk === 'high' ? '高' : rk === 'mid' ? '中' : '轻'}</span>
          <span class="pl-cnt">${s.text.length} 字</span>
          ${cur != null ? '<span class="pl-flag">已采用</span>' : ''}
        </div>
        <div class="pl-quote">${esc(s.text.slice(0, 64))}${s.text.length > 64 ? '…' : ''}</div>
        <div class="pl-why">${esc(h.why)}</div>
        <div class="pl-ops">
          <button class="pl-btn" data-op="see" data-i="${i}">对照</button>
          ${best ? `<button class="pl-btn ${cur != null ? '' : 'on'}" data-op="use" data-i="${i}">${cur != null ? '还原' : '采用建议'}</button>` : '<span class="pl-nosug">没有改写</span>'}
        </div>
      </div>`);
  });

  const delta = P.before != null ? (() => {
    const d = Math.round((v - P.before) * 10) / 10;
    if (Math.abs(d) < 0.1) return `<div class="pl-delta-row">改写后 <b>${v}%</b> │ 之前 <b>${P.before}%</b> │ 持平</div>`;
    return `<div class="pl-delta-row ${d < 0 ? 'down' : 'up'}">改写后 <b>${v}%</b> │ 之前 <b>${P.before}%</b> │ ${d < 0 ? '降' : '升'} <b>${Math.abs(d)}</b> 个百分点</div>`;
  })() : '';

  return `
    <div class="pl-score ${lv.k}">
      <div class="pl-num">${v < 10 ? v.toFixed(1) : Math.round(v)}<i>%</i></div>
      <div class="pl-tag">${lv.t}</div>
      <div class="pl-sub">${P.segs.length} 段 · ${fmtNum(words(P.work))} 字 · ${marked} 处标记${used ? ` · 已采用 ${used} 段` : ''}</div>
    </div>
    ${delta}
    ${P.err ? `<div class="pl-warn">有一批没跑通：${esc(P.err)}。已跑完的部分保留，可以点「再查一次」补。</div>` : ''}
    ${P.note ? `<p class="pl-warn">${esc(P.note)}</p>` : ''}
    <div class="pl-split">
      <span>命中段占比 <b>${P.segRate.toFixed(1)}%</b></span>
      <span>模型自评 <b>${P.self == null ? '—' : Math.round(P.self)}</b></span>
    </div>
    ${P.summary ? `<div class="pl-sum">${esc(P.summary)}</div>` : ''}
    <div class="pl-sec">风险段落 <span>${marked}</span></div>
    ${rows.join('') || '<div class="pl-card pl-tip"><b>这批没标出明显重复</b><p>模型认为整篇更像自己写的。分数低不代表一定安全，引用与事实仍需自己核对。</p></div>'}
    <div class="pl-sec">没被标记 <span>${P.segs.length - marked} 段</span></div>
    <p class="hint" style="margin:2px 4px 0;line-height:1.7">这些段没有风险标记，原文保留。点上面的「对照」可以逐段看理由与建议。</p>`;
};

MQ.plagFootHTML = function () {
  const P = MQ.PLAG;
  if (P.stage === 'run') {
    return `<button class="btn btn-ghost grow" id="plStop">停止</button>`;
  }
  if (P.stage === 'report') {
    const used = Object.keys(P.modified).length;
    return `
      <button class="btn btn-ghost" id="plAgain">再查一次</button>
      ${used ? `<button class="btn btn-ghost" id="plRestore">还原</button>` : ''}
      ${used
        ? `<button class="btn btn-primary grow" id="plSave">存成一版 · ${used} 段</button>`
        : `<button class="btn btn-primary grow" id="plAll">全部采用建议</button>`}`;
  }
  return `
    <button class="btn btn-ghost" id="plClose">关闭</button>
    <button class="btn btn-primary grow" id="plStart">开始检测</button>`;
};

MQ.plagHelp = function () {
  MQ.openSheet({
    title: '查重怎么算的',
    body: `
      <div class="pl-card pl-tip" style="margin:0">
        <b>两个数各占一半</b>
        <p><em>命中段占比</em>：被标风险的段落字数，占全文多少。<br><em>模型自评</em>：模型对整篇给的 0–100 相似度。</p>
      </div>
      <div class="pl-card pl-tip" style="margin:12px 0 0">
        <b>三个风险档</b>
        <p>30 以上高风险，15 以上中等，其余低。<br>这些阈值是给人看的提示，不是学术机构的认定标准。</p>
      </div>
      <div class="pl-card pl-tip" style="margin:12px 0 0">
        <b>能做什么、不能做什么</b>
        <p>能：找出套话密集、结构模板化、和常见表达撞车的段落，给一版可替换的改写。<br>不能：替代知网、万方这类全文库比对；也不能证明「没抄」。模型没见过的东西，它判不出来。</p>
      </div>`,
    foot: `<button class="btn btn-primary grow" id="plHelpOk">知道了</button>`,
    onMount(sheet) {
      const b = $('#plHelpOk', sheet);
      if (b) b.onclick = () => MQ.closeSheet();
    }
  });
};

MQ.plagConfirmQuit = function () {
  const P = MQ.PLAG;
  if (P.busy) {
    MQ.confirmSheet('正在查，先停下？', '已跑完的批次会保留，可以在结果页再查一次。', '停下并退出', () => {
      P.cancel = true; P.busy = false; MQ.plagClose();
    });
    return;
  }
  if (!Object.keys(P.modified).length) { MQ.plagClose(); return; }
  MQ.confirmSheet('这些改写还没保存', '退出后采用的建议会丢掉，正文一个字都没动过。', '退出', () => MQ.plagClose());
};

/* ---------- 入口 ---------- */
MQ.plagOpenFor = function (pid) {
  const p = MQ.project(pid || MQ.editorState.projectId);
  if (!p) { MQ.toast('先打开一篇作品'); return; }
  MQ.plagOpen(p);
};
