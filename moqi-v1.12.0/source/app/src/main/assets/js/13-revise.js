/* ============ 改订台（检查 → 清单 → AI 落笔 → 保存） ============ */
/* 两个入口共用同一套流程：
 *   1) 工作台编辑完成 → 自动检测新增段/改动段 → AI 只查错字与标点 → 清单 → AI 落笔 → 保存
 *   2) 语音修正清单 → 用户勾选/填写 → AI 落笔（不再做 indexOf 硬替换）→ 保存
 * 红线：用户填的东西一律作为「指令」交给 AI 落笔，前端不做字符串替换；
 *      AI 返回后必须过越界校验，没勾的地方一个字都不许动。 */

MQ.REV = {
  open: false,
  src: 'desk',          // desk | proof
  pid: '',
  base: '',             // 手改前的文本（desk）或语音原文（proof），只用于比对
  text: '',             // 当前文本：清单段号、落笔基线都以它为准
  stat: { add: 0, chg: 0, del: 0, chars: 0 },
  blocks: [],           // [{no, kind, text, old}]
  items: [],            // 统一清单：typo / punct / unify / unsure
  warns: [],
  stage: 'check',       // check | list | result
  result: '',
  applied: [],          // [{p, kind, orig, fix, restored}]
  chat: [],             // [{role:'you'|'ai', text}]
  hist: [],             // 改订稿历史（撤销）
  busy: false,
  cancel: false,
  prog: { i: 0, n: 0 },
  over: 0,              // 越界被还原的次数
  filter: 'all'
};

MQ.revReset = function () {
  MQ.REV = {
    open: false, src: 'desk', pid: '', base: '', text: '', stat: { add: 0, chg: 0, del: 0, chars: 0 },
    blocks: [], items: [], warns: [], stage: 'check', result: '', applied: [], chat: [], hist: [],
    busy: false, cancel: false, prog: { i: 0, n: 0 }, over: 0, filter: 'all'
  };
};

/* ---------- 段级比对 ---------- */
MQ.revDice = function (a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  const g = s => {
    const m = new Map();
    const t = s.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    for (let i = 0; i < t.length - 1; i++) {
      const k = t.slice(i, i + 2);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  };
  const ma = g(a), mb = g(b);
  let inter = 0, na = 0, nb = 0;
  ma.forEach((v, k) => { na += v; if (mb.has(k)) inter += Math.min(v, mb.get(k)); });
  mb.forEach(v => nb += v);
  if (!na || !nb) return 0;
  return (2 * inter) / (na + nb);
};

/* 通用 LCS（返回 ops：eq/del/ins） */
MQ.revLCS = function (A, B) {
  const n = A.length, m = B.length, W = m + 1;
  const ops = [];
  if (!n || !m) {
    for (let i = 0; i < n; i++) ops.push({ t: 'del', i });
    for (let j = 0; j < m; j++) ops.push({ t: 'ins', j });
    return ops;
  }
  const dp = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * W + j] = A[i] === B[j]
        ? dp[(i + 1) * W + j + 1] + 1
        : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ t: 'eq', i, j }); i++; j++; }
    else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { ops.push({ t: 'del', i }); i++; }
    else { ops.push({ t: 'ins', j }); j++; }
  }
  while (i < n) { ops.push({ t: 'del', i }); i++; }
  while (j < m) { ops.push({ t: 'ins', j }); j++; }
  return ops;
};

/* 段级比对：返回新增段、改动段、删除段 */
MQ.revDiff = function (oldT, newT) {
  const A = MQ.splitSegments(oldT).map((s, i) => ({ no: i + 1, text: s.text }));
  const B = MQ.splitSegments(newT).map((s, i) => ({ no: i + 1, text: s.text }));
  const out = { blocks: [], add: 0, chg: 0, del: 0, chars: 0 };

  // 先剥掉公共前后缀，把 DP 压到很小的范围
  let head = 0;
  while (head < A.length && head < B.length && A[head].text === B[head].text) head++;
  let ta = A.length, tb = B.length;
  while (ta > head && tb > head && A[ta - 1].text === B[tb - 1].text) { ta--; tb--; }

  const AA = A.slice(head, ta), BB = B.slice(head, tb);
  let ops;
  if (!AA.length) ops = BB.map((_, j) => ({ t: 'ins', j }));
  else if (!BB.length) ops = AA.map((_, i) => ({ t: 'del', i }));
  else if (AA.length * BB.length > 260000) {
    // 太长就按序号近似（手改通常只动局部，走不到这里）
    ops = [];
    const n = Math.max(AA.length, BB.length);
    for (let k = 0; k < n; k++) {
      if (k < AA.length && k < BB.length) {
        if (AA[k].text === BB[k].text) ops.push({ t: 'eq', i: k, j: k });
        else { ops.push({ t: 'del', i: k }); ops.push({ t: 'ins', j: k }); }
      } else if (k < AA.length) ops.push({ t: 'del', i: k });
      else ops.push({ t: 'ins', j: k });
    }
  } else {
    ops = MQ.revLCS(AA.map(x => x.text), BB.map(x => x.text));
  }

  // 把连续的 del/ins 合成一个 hunk，再在里面配对
  let i = 0;
  while (i < ops.length) {
    if (ops[i].t === 'eq') { i++; continue; }
    const dels = [], inss = [];
    while (i < ops.length && ops[i].t !== 'eq') {
      if (ops[i].t === 'del') dels.push(AA[ops[i].i]);
      else inss.push(BB[ops[i].j]);
      i++;
    }
    out.del += dels.length;
    const used = new Set();
    inss.forEach(b => {
      let best = -1, score = 0;
      dels.forEach((a, k) => {
        if (used.has(k)) return;
        const s = MQ.revDice(a.text, b.text);
        if (s > score) { score = s; best = k; }
      });
      if (best >= 0 && score >= 0.42) {
        used.add(best);
        out.chg++;
        out.chars += b.text.length;
        out.blocks.push({ no: b.no, kind: 'chg', text: b.text, old: dels[best].text, sim: score });
      } else {
        out.add++;
        out.chars += b.text.length;
        out.blocks.push({ no: b.no, kind: 'add', text: b.text, old: '' });
      }
    });
    out.del -= used.size;
  }
  out.blocks.sort((a, b) => a.no - b.no);
  return out;
};

/* 字符级差异：返回相对 a 的替换区间 [{s,e,t}]（s/e 是 a 的坐标，t 是新文本） */
MQ.revCharDiff = function (a, b) {
  a = String(a == null ? '' : a); b = String(b == null ? '' : b);
  if (a === b) return [];
  const minl = Math.min(a.length, b.length);
  let p = 0;
  while (p < minl && a[p] === b[p]) p++;
  let s = 0;
  while (s < minl - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const A = a.slice(p, a.length - s), B = b.slice(p, b.length - s);
  const edits = [];
  const push = (as, ae, txt) => {
    if (as === ae && !txt) return;
    const last = edits[edits.length - 1];
    if (last && last.e === as) { last.e = ae; last.t += txt; return; }
    edits.push({ s: as, e: ae, t: txt });
  };
  if (!A.length || !B.length || A.length * B.length > 1600000) {
    push(p, p + A.length, B);
  } else {
    const ops = MQ.revLCS(A.split(''), B.split(''));
    let ai = 0, buf = '', started = false, bufStart = 0;
    const flush = () => {
      if (!started) return;
      push(p + bufStart, p + ai, buf);
      started = false; buf = '';
    };
    ops.forEach(op => {
      if (op.t === 'eq') {
        flush();
        ai++;
      } else if (op.t === 'del') {
        if (!started) { started = true; bufStart = ai; }
        ai++;
      } else {
        if (!started) { started = true; bufStart = ai; }
        buf += B[op.j];
      }
    });
    flush();
  }
  return edits;
};

/* 越界校验：不在允许区间内的改动，一律用原文还原 */
MQ.revGuard = function (orig, out, allows, free) {
  orig = String(orig == null ? '' : orig);
  out = String(out == null ? '' : out);
  if (out === orig) return { text: orig, restored: 0, changed: false };
  if (free) return { text: out, restored: 0, changed: true };
  const list = (allows || []).slice().sort((x, y) => x.s - y.s);
  if (!list.length) return { text: orig, restored: 1, changed: false };
  const edits = MQ.revCharDiff(orig, out);
  // 熔断：整段重写（改动量超过原段一半）直接退回原文
  const bulk = edits.reduce((n, e) => n + (e.e - e.s) + e.t.length, 0);
  if (orig.length >= 24 && bulk > Math.max(30, orig.length * 0.5)) {
    return { text: orig, restored: edits.length, changed: false, bulk: true };
  }
  const near = (e, a) => {
    if (e.e <= a.s) return a.s - e.e;
    if (e.s >= a.e) return e.s - a.e;
    return 0;
  };
  // 单个允许点上的改动量不能超过它本身的体量，防止 AI 用一串相邻小改把整句换掉
  const bad = new Set();
  list.forEach((a, idx) => {
    let vol = 0;
    edits.forEach(e => { if (near(e, a) <= (a.r == null ? 3 : a.r)) vol += (e.e - e.s) + e.t.length; });
    if (vol > (a.e - a.s) * 2 + 4) bad.add(idx);
  });
  let restored = 0, changed = false;
  const keep = edits.map(e => {
    let ok = false;
    list.forEach((a, idx) => { if (!bad.has(idx) && near(e, a) <= (a.r == null ? 3 : a.r)) ok = true; });
    if (ok) { changed = true; return e; }
    restored++;
    return { s: e.s, e: e.e, t: orig.slice(e.s, e.e) };
  });
  let text = '', cur = 0;
  keep.forEach(e => { text += orig.slice(cur, e.s) + e.t; cur = e.e; });
  text += orig.slice(cur);
  return { text, restored, changed };
};

/* 取 orig 里 [s,e) 所在的整句范围（存疑项按句放行，不跨句） */
MQ.revSentence = function (t, s, e) {
  const END = '。！？!?…\n';
  let a = s, b = e;
  while (a > 0 && END.indexOf(t[a - 1]) < 0) a--;
  while (b < t.length && END.indexOf(t[b]) < 0) b++;
  if (b < t.length) b++;
  return { s: a, e: b };
};

/* 把一条指令定位到原文里的允许区间 */
MQ.revAllows = function (orig, cmd) {
  const out = [];
  const hit = (needle) => {
    const n = String(needle || '');
    if (!n) return;
    let from = 0, guard = 0;
    while (guard++ < 80) {
      const i = orig.indexOf(n, from);
      if (i < 0) break;
      if (cmd.kind === 'unsure') {
        const sn = MQ.revSentence(orig, i, i + n.length);
        out.push({ s: sn.s, e: sn.e, r: 4 });
      } else {
        out.push({ s: i, e: i + n.length, r: cmd.kind === 'unify' ? 1 : 2 });
      }
      from = i + Math.max(1, n.length);
    }
  };
  if (cmd.kind === 'unify') (cmd.variants || []).forEach(hit);
  else hit(cmd.orig);
  return out;
};

/* 拆段并记住原来的分隔符，拼回去时不能改排版 */
MQ.revLayout = function (text) {
  const t = String(text == null ? '' : text);
  const segs = MQ.splitSegments(t);
  const texts = [], seps = [];
  let cur = 0;
  segs.forEach(s => {
    seps.push(t.slice(cur, s.start));
    texts.push(s.text);
    cur = s.end;
  });
  return { texts, seps, tail: t.slice(cur) };
};

/* 分块：保留原段号，超长才切 */
MQ.revChunks = function (blocks, max, maxChunks) {
  const chunks = [];
  let cur = [], size = 0;
  blocks.forEach(b => {
    const n = b.text.length + 30;
    if (cur.length && size + n > max) { chunks.push(cur); cur = []; size = 0; }
    cur.push({ no: b.no, text: b.text, start: 0 });
    size += n;
  });
  if (cur.length) chunks.push(cur);
  return chunks.slice(0, maxChunks || 8);
};

/* 段级对照：把改动的字标出来 */
MQ.revDiffHTML = function (a, b) {
  const edits = MQ.revCharDiff(a, b);
  let out = '', cur = 0;
  edits.forEach(e => {
    out += esc(String(a).slice(cur, e.s));
    if (e.e > e.s) out += `<del>${esc(String(a).slice(e.s, e.e))}</del>`;
    if (e.t) out += (e.e > e.s ? '<i class="rv-ar">→</i>' : '') + `<ins>${esc(e.t)}</ins>`;
    cur = e.e;
  });
  out += esc(String(a).slice(cur));
  return out;
};

/* ---------- 提示词 ---------- */
/* 落笔：把用户的决定交给 AI 生成改订稿（不做前端替换） */
MQ.revWriteMessages = function (blocks, cmds, extra) {
  const sys = [
    '你是中文文稿的改订手。作者已经定好了要改哪里、改成什么，你负责把改动落到句子里。',
    '你只改指令点到的位置。没被点到的字、词、标点，逐字照抄原文。',
    '指令里给出「换成」的整句，必须一字不改地写进正文，不许改写、缩写或只保留意思。',
    '不调整语序，不增删句子，不润色，不改情节和人物设定。',
    '只输出一个 JSON 对象，不要代码块，不要解释。'
  ].join('\n');
  const body = blocks.map(b => `[${b.no}] ${b.text}`).join('\n\n');
  const lines = cmds.map(c => {
    if (c.kind === 'unify') return `· 第 ${c.p} 段：把「${(c.variants || []).join('」「')}」统一成「${c.pick}」`;
    if (c.kind === 'unsure') return `· 第 ${c.p} 段：把「${c.orig}」这一处换成「${c.target || c.answer}」。给出的这句必须原样出现在这一段里，不要改写它，也不要只保留意思；除这一处外逐字照抄。`;
    return `· 第 ${c.p} 段：「${c.orig}」改成「${c.fix}」（${c.kind === 'typo' ? '错别字' : '标点'}）`;
  }).join('\n');
  const user = `【要改的段落，方括号里是段号】
${body}

【作者定下的改动，必须全部落实】
${lines}
${extra ? '\n【作者另外交代的】\n' + extra + '\n' : ''}
【输出格式】只输出这个 JSON，只包含你改过的段：
{"segs":[{"p":段号,"text":"改好后的整段文字"}]}

【硬规则】
1. p 必须是方括号里的段号，不要改段号，不要合并段落。
2. text 是这一段的完整文字，不是片段，不是解释。
3. 除了指令点到的地方，其余每个字、每个标点都必须与原文一致。
4. 一条指令只改一处；同一处不要重复改。
5. 指令要求的改动做不到时，这一段不要输出，不要用别的改法凑。`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
};

/* 对话轮次：作者对改订稿提新要求 */
MQ.revSayMessages = function (text, say, segs) {
  const sys = [
    '你是中文文稿的改订手。作者看了你上一版改订稿，提了新要求。',
    '只按这条要求改动，其余部分逐字照抄。写完就停，不要解释你的思路。',
    '只输出一个 JSON 对象，不要代码块。'
  ].join('\n');
  const body = segs.map(s => `[${s.no}] ${s.text}`).join('\n\n');
  const user = `【当前改订稿，方括号里是段号】
${body}

【作者的新要求】
${say}

【输出格式】只输出这个 JSON，只包含你真的改过的段：
{"segs":[{"p":段号,"text":"改好后的整段文字"}]}

【硬规则】
1. 只改作者这条要求涉及的地方，其他段落不要输出。
2. text 是整段完整文字，不是片段。
3. 不要顺手润色没被要求的地方。`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
};

MQ.revParseSegs = function (raw) {
  let s = String(raw || '').trim();
  if (!s) return [];
  s = s.replace(/^```[a-zA-Z]*\s*/g, '').replace(/```\s*$/g, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  let data = null;
  if (a >= 0 && b > a) {
    try { data = JSON.parse(s.slice(a, b + 1)); } catch (e) { data = null; }
    if (!data) {
      try { data = JSON.parse(s.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1')); } catch (e) { data = null; }
    }
  }
  if (!data) {
    const m = s.match(/\[[\s\S]*\]/);
    if (m) { try { data = JSON.parse(m[0]); } catch (e) { data = null; } }
  }
  if (!data) return [];
  const arr = Array.isArray(data) ? data : (Array.isArray(data.segs) ? data.segs : []);
  return arr.map(x => ({
    p: parseInt(x && (x.p == null ? x.no : x.p), 10),
    text: String((x && (x.text == null ? x.t : x.text)) || '').trim()
  })).filter(x => x.p > 0 && x.text);
};

/* ---------- 打开 ---------- */
MQ.revOpenDesk = function (pid, baseText) {
  const p = MQ.project(pid); if (!p) return;
  const diff = MQ.revDiff(baseText, p.text);
  if (!diff.add && !diff.chg) { MQ.toast('这次没有新增或改动的段落'); return; }
  MQ.revReset();
  const R = MQ.REV;
  R.open = true;
  R.src = 'desk';
  R.pid = p.id;
  R.base = baseText;
  R.text = p.text;
  R.blocks = diff.blocks;
  R.stat = { add: diff.add, chg: diff.chg, del: diff.del, chars: diff.chars };
  R.stage = 'check';
  MQ.deskScratch.revBase = '';
  const rb = $('#dkRevBar'); if (rb) rb.remove();
  const tr = $('#toastRoot'); if (tr) tr.innerHTML = '';
  MQ.revRender();
  MQ.revCheck();
};

MQ.revOpenProof = function () {
  const P = MQ.PROOF;
  if (!P) return;
  const items = [];
  P.items.filter(i => i.on).forEach(i => items.push({
    id: i.id, kind: i.kind, p: i.p, orig: i.orig, fix: i.fix, why: i.why, on: true
  }));
  P.unify.filter(u => u.on && u.pick).forEach(u => items.push({
    id: u.id, kind: 'unify', p: 0, variants: u.variants, pick: u.pick, orig: u.variants.join('/'), fix: u.pick, why: u.why, on: true
  }));
  P.unsure.forEach(s => {
    if (!s.on) return;
    const tgt = MQ.unsureTarget(s);
    if (!tgt) return;
    items.push({ id: s.id, kind: 'unsure', p: s.p, orig: s.orig, answer: tgt, target: tgt, fix: '', why: s.ask, on: true });
  });
  if (!items.length) { MQ.toast('还没勾选任何一条'); return; }

  MQ.revReset();
  const R = MQ.REV;
  R.open = true;
  R.src = 'proof';
  R.base = P.src;
  R.text = P.src;
  R.items = items;
  R.stage = 'write';
  R.stat = { add: 0, chg: items.length, del: 0, chars: items.length };
  MQ.revRender();
  MQ.revWrite();
};

/* ---------- 渲染 ---------- */
MQ.revRender = function () {
  const R = MQ.REV;
  if (!R.open) { MQ.revClose(); return; }
  let root = $('#rv');
  if (!root) {
    root = document.createElement('div');
    root.className = 'rv';
    root.id = 'rv';
    document.body.appendChild(root);
  }
  const done = R.applied.filter(a => a.changed).length;
  const meta = R.stage === 'result'
    ? `改订稿 · ${done} 段 · 未保存`
    : (R.src === 'proof'
      ? `语音修正 · ${R.items.length} 条`
      : `改了 ${R.stat.add + R.stat.chg} 处 · ${R.stat.chars} 字`);

  root.innerHTML = `
    <div class="rv-bar">
      <button class="icon-btn" id="rvBack" aria-label="返回">${MQ.icon('back')}</button>
      <div class="rv-ttl"><b id="rvTitle">改订</b><span id="rvMeta">${esc(meta)}</span></div>
      <button class="chip" id="rvClose" style="flex:none">${R.stage === 'result' ? '先不存' : '这次跳过'}</button>
    </div>
    <div class="rv-body" id="rvBody">${MQ.revBodyHTML()}</div>
    <div class="rv-foot" id="rvFoot">${MQ.revFootHTML()}</div>`;

  $('#rvBack').onclick = () => MQ.revCloseConfirm();
  $('#rvClose').onclick = () => MQ.revCloseConfirm();
  MQ.revBind();
};

MQ.revBodyHTML = function () {
  const R = MQ.REV;
  if (R.stage === 'check') {
    return `<div class="rv-card card" style="text-align:center;padding:34px 20px">
      <div class="pf-spin"></div>
      <b style="display:block;margin-top:14px;font-size:14.5px">正在读你刚改的地方</b>
      <p class="hint" id="rvProg" style="margin-top:6px">第 ${R.prog.i} / ${R.prog.n} 块</p>
      <div class="pf-bar" id="rvBar"><i style="width:${Math.round((R.prog.i - 1) / Math.max(1, R.prog.n) * 100)}%"></i></div>
      <p class="hint" style="margin-top:14px">只查错别字、标点、专有名词写法。查完先给你一张清单，不动正文。</p>
    </div>`;
  }
  if (R.stage === 'write') return MQ.revWriteHTML();
  if (R.stage === 'list') return MQ.revListHTML();
  return MQ.revResultHTML();
};

MQ.revListHTML = function () {
  const R = MQ.REV;
  const kinds = [
    { k: 'all', name: '全部' },
    { k: 'typo', name: '错字', n: R.items.filter(i => i.kind === 'typo').length },
    { k: 'punct', name: '标点', n: R.items.filter(i => i.kind === 'punct').length },
    { k: 'unify', name: '统一', n: R.items.filter(i => i.kind === 'unify').length },
    { k: 'unsure', name: '存疑', n: R.items.filter(i => i.kind === 'unsure').length }
  ];
  const items = R.items.filter(i => R.filter === 'all' || R.filter === i.kind);
  const picked = R.items.filter(i => MQ.revItemReady(i)).length;
  return `
    <div class="pf-sum">
      <div><b>${picked}</b><span>已选</span></div>
      <div><b>${R.items.length}</b><span>合计</span></div>
      <div><b>${R.stat.add + R.stat.chg}</b><span>改过段落</span></div>
    </div>
    ${R.stat.del ? `<p class="hint" style="margin:-4px 6px 10px">另有 ${R.stat.del} 段被删掉，删掉的内容不查错字。</p>` : ''}
    <div class="pf-filter">
      ${kinds.map(x => `<button class="${R.filter === x.k ? 'on' : ''}" data-f="${x.k}">${x.name}${x.n != null ? `<em>${x.n}</em>` : ''}</button>`).join('')}
    </div>
    <div class="pf-list">
      ${items.length ? items.map(MQ.revItemHTML).join('') : '<div class="pf-none">这一类没有查出问题。</div>'}
      ${!R.items.length ? '<div class="pf-none">你改的这几段没查出需要动的地方。<br>可以直接关掉，正文保持你改完的样子。</div>' : ''}
    </div>
    ${R.warns.length ? `<div class="pf-warn"><b>有 ${R.warns.length} 处没能查完</b>${R.warns.slice(0, 5).map(w => `<span>${esc(w)}</span>`).join('')}</div>` : ''}
    <p class="hint" style="margin:14px 6px 0">每张卡片左边的勾才是「改不改」的准数。存疑项可以点「用这句」采纳建议，也可以自己填一句；勾上之后，正文就换成你看到的那一句。</p>`;
};

MQ.revItemReady = function (i) {
  if (!i.on) return false;
  if (i.kind === 'unsure') return !!MQ.unsureTarget(i);
  if (i.kind === 'unify') return !!String(i.pick || '').trim();
  return !!String(i.fix || '').trim();
};

MQ.revItemHTML = function (it) {
  const R = MQ.REV;
  if (it.kind === 'unify') {
    return `<div class="pf-item unify ${it.on ? 'on' : ''}" data-uid="${it.id}">
      <button class="pf-check ${it.on ? 'on' : ''}" data-utg="${it.id}" aria-label="这处改不改">${MQ.icon('check')}</button>
      <div class="pf-body">
        <div class="pf-line"><span class="pf-kind unify">统一用词</span></div>
        <div class="pf-cmp" style="margin-bottom:6px"><b class="pf-variants">${esc((it.variants || []).join('  /  '))}</b></div>
        ${it.why ? `<div class="pf-why">${esc(it.why)}</div>` : ''}
        <div class="pf-choice" data-ch="${it.id}">
          ${(it.variants || []).map(v => `<button class="${it.on && it.pick === v ? 'on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}
          <button class="${it.on && !(it.variants || []).includes(it.pick) ? 'on' : ''}" data-v="__custom">其他</button>
        </div>
        ${it.on && !(it.variants || []).includes(it.pick) ? `<input class="input pf-custom" data-custom="${it.id}" value="${esc(it.pick)}" placeholder="填你要统一用的写法">` : ''}
      </div>
    </div>`;
  }
  if (it.kind === 'unsure') {
    const tgt = MQ.unsureTarget(it);
    return `<div class="pf-item unsure ${it.on ? 'on' : ''}" data-sid="${it.id}">
      <button class="pf-check ${it.on ? 'on' : ''}" data-stg="${it.id}" aria-label="这处改不改">${MQ.icon('check')}</button>
      <div class="pf-body">
        <div class="pf-line"><span class="pf-no">第 ${it.p} 段</span><span class="pf-kind unsure">存疑</span></div>
        <div class="pf-cmp"><s>${esc(it.orig)}</s>${it.guess ? `<i>?</i><b class="pf-guess">${esc(it.guess)}</b>` : ''}</div>
        <div class="pf-why">${esc(it.why || '听不出原意，需要你确认')}</div>
        ${it.guess ? `<div class="pf-choice"><button class="pf-useg" data-useg="${it.id}">用这句</button></div>` : ''}
        <input class="input pf-ans" data-ans="${it.id}" value="${esc(it.answer || '')}" placeholder="可留空用上面那句；也可以填别的写法">
        <div class="pf-eff ${it.on ? '' : 'off'}">${it.on && tgt ? `会改成：<b>${esc(tgt)}</b>` : (it.on ? '还没有要换成的句子' : '这处不改')}</div>
      </div>
    </div>`;
  }
  const kindName = it.kind === 'typo' ? '错字' : '标点';
  return `<div class="pf-item ${it.on ? 'on' : ''}" data-id="${it.id}">
    <button class="pf-check ${it.on ? 'on' : ''}" data-tg="${it.id}" aria-label="勾选">${MQ.icon('check')}</button>
    <div class="pf-body" data-open2="${it.id}">
      <div class="pf-line"><span class="pf-no">第 ${it.p} 段</span><span class="pf-kind ${it.kind}">${kindName}</span></div>
      <div class="pf-cmp"><s>${esc(it.orig)}</s><i>→</i><b>${esc(it.fix)}</b></div>
      ${it.why ? `<div class="pf-why">${esc(it.why)}</div>` : ''}
    </div>
  </div>`;
};

MQ.revWriteHTML = function () {
  const R = MQ.REV;
  return `<div class="rv-card card" style="text-align:center;padding:34px 20px">
      <div class="pf-spin"></div>
      <b style="display:block;margin-top:14px;font-size:14.5px">AI 正在按你的决定落笔</b>
      <p class="hint" id="rvProg" style="margin-top:6px">第 ${R.prog.i} / ${R.prog.n} 块</p>
      <div class="pf-bar" id="rvBar"><i style="width:${Math.round((R.prog.i - 1) / Math.max(1, R.prog.n) * 100)}%"></i></div>
      <p class="hint" style="margin-top:14px">它只动你点过的地方，其余字句逐字照抄。写完给你看，不满意可以继续说。</p>
    </div>`;
};

MQ.revResultHTML = function () {
  const R = MQ.REV;
  const before = words(R.text), after = words(R.result);
  const n = R.applied.filter(a => a.changed).length;
  const rows = R.applied.filter(a => a.changed).map(a => {
    const tag = a.kind === 'unsure' ? '换成你定的句子' : a.kind === 'unify' ? '统一用词' : a.kind === 'say' ? '按你的要求改' : '改字';
    return `<div class="rv-seg">
      <div class="rv-seg-hd"><span class="pf-no">第 ${a.p} 段</span><span class="rv-tag">${tag}</span></div>
      <div class="rv-cmp">${MQ.revDiffHTML(a.orig, a.text)}</div>
    </div>`;
  }).join('');
  return `
    <div class="rv-sum card">
      <div class="rv-sum-l"><b>${n}</b><span>段改订</span></div>
      <div class="rv-sum-l"><b>${R.over}</b><span>越界已还原</span></div>
      <div class="rv-sum-r"><span>${fmtNum(before)} 字 → ${fmtNum(after)} 字</span></div>
    </div>
    <div class="set-title">改了什么</div>
    ${rows || '<div class="pf-none">这次没有落到正文的改动。</div>'}
    ${R.warns.length ? `<div class="pf-warn"><b>${R.warns.length} 处需要看一眼</b>${R.warns.slice(0, 5).map(w => `<span>${esc(w)}</span>`).join('')}</div>` : ''}
    <div class="set-title">改订稿全文</div>
    <div class="card" style="padding:14px">
      <div class="rv-full" id="rvFull">${esc(R.result)}</div>
      <button class="link-btn" id="rvToggle" style="padding:8px 0 0">展开全部</button>
    </div>
    <div class="set-title">还想让它改什么</div>
    <div class="rv-chat" id="rvChat">
      ${R.chat.length ? R.chat.map(m => `<div class="rv-msg ${m.role}">${esc(m.text).replace(/\n/g, '<br>')}</div>`).join('') : ''}
    </div>
    <div class="rv-inbar">
      <textarea id="rvIn" rows="1" placeholder="例如：第 3 段再短一点，别解释"></textarea>
      <button class="rv-send" id="rvSay" aria-label="发送">${MQ.icon('arrow')}</button>
    </div>
    <p class="hint" style="margin:10px 6px 0">这句话会连着改订稿一起交给 AI，只改你说的地方。不满意可以点「退回上一版」。</p>`;
};

MQ.revFootHTML = function () {
  const R = MQ.REV;
  if (R.stage === 'check') return `<button class="btn btn-ghost" id="rvStop">停下</button><button class="btn btn-primary grow" disabled>正在查</button>`;
  if (R.stage === 'write') return `<button class="btn btn-ghost" id="rvStop">停下</button><button class="btn btn-primary grow" disabled>正在落笔</button>`;
  if (R.stage === 'list') {
    const picked = R.items.filter(i => MQ.revItemReady(i)).length;
    return `<button class="btn btn-ghost" id="rvIgnore">不改，保持原样</button>
      <button class="btn btn-primary grow" id="rvGo" ${picked ? '' : 'disabled'}>按这 ${picked} 条改</button>`;
  }
  return `<button class="btn btn-ghost" id="rvUndo">退回上一版</button>
    <button class="btn btn-primary grow" id="rvSave">${MQ.icon('check')}保存改订稿</button>`;
};

/* ---------- 绑定 ---------- */
MQ.revBind = function () {
  const R = MQ.REV;
  const root = $('#rv'); if (!root) return;

  if (R.stage === 'list') {
    $$('[data-f]', root).forEach(b => b.onclick = () => {
      R.filter = b.dataset.f;
      MQ.revRender();
    });
    $$('[data-tg]', root).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const it = R.items.find(x => x.id === b.dataset.tg);
      if (!it) return;
      it.on = !it.on;
      MQ.revRender();
    });
    $$('[data-open2]', root).forEach(el => el.onclick = () => {
      const it = R.items.find(x => x.id === el.dataset.open2);
      if (it) MQ.revEditSheet(it);
    });
    $$('[data-ch]', root).forEach(box => box.onclick = e => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      e.stopPropagation();
      const u = R.items.find(x => x.id === box.dataset.ch);
      if (!u) return;
      if (b.dataset.v === '__custom') {
        u.pick = (u.variants || []).includes(u.pick) ? '' : u.pick;
        u.on = true;
        MQ.revRender();
        const inp = document.querySelector(`[data-custom="${u.id}"]`);
        if (inp) inp.focus();
        return;
      }
      u.pick = b.dataset.v;
      u.on = true;
      MQ.revRender();
    });
    $$('[data-custom]', root).forEach(inp => inp.oninput = () => {
      const u = R.items.find(x => x.id === inp.dataset.custom);
      if (!u) return;
      u.pick = inp.value.trim();
      u.on = !!u.pick;
      MQ.revFootCount();
    });
    $$('[data-utg]', root).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const u = R.items.find(x => x.id === b.dataset.utg);
      if (!u) return;
      u.on = !u.on;
      if (u.on && !u.pick) u.pick = (u.variants || [])[0] || '';
      MQ.revRenderKeep();
    });
    $$('[data-stg]', root).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const s = R.items.find(x => x.id === b.dataset.stg);
      if (!s) return;
      if (!s.on && !MQ.unsureTarget(s)) { MQ.toast('先点「用这句」采纳建议，或自己填一句要换成的'); return; }
      s.on = !s.on;
      MQ.revRenderKeep();
    });
    $$('[data-useg]', root).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const s = R.items.find(x => x.id === b.dataset.useg);
      if (!s) return;
      s.answer = String(s.guess || '').trim();
      s.on = true;
      MQ.revRenderKeep();
      MQ.toast('按建议这句改，想换写法可以直接改输入框');
    });
    $$('[data-ans]', root).forEach(inp => inp.oninput = () => {
      const s = R.items.find(x => x.id === inp.dataset.ans);
      if (!s) return;
      s.answer = inp.value;
      if (inp.value.trim()) s.on = true;    // 打字视为明确要改；清空不会把勾撤掉
      const card = inp.closest('.pf-item');
      if (card) {
        card.classList.toggle('on', s.on);
        const chk = card.querySelector('.pf-check');
        if (chk) chk.classList.toggle('on', s.on);
        const eff = card.querySelector('.pf-eff');
        const tgt = MQ.unsureTarget(s);
        if (eff) {
          eff.classList.toggle('off', !s.on);
          eff.innerHTML = s.on && tgt ? `会改成：<b>${esc(tgt)}</b>` : (s.on ? '还没有要换成的句子' : '这处不改');
        }
      }
      MQ.revFootCount();
    });
    if ($('#rvStop', root)) $('#rvStop').onclick = () => { R.cancel = true; MQ.toast('正在停下'); };
    if ($('#rvIgnore', root)) $('#rvIgnore').onclick = () => MQ.revClose(true);
    if ($('#rvGo', root)) $('#rvGo').onclick = () => MQ.revWrite();
    return;
  }

  if (R.stage === 'result') {
    const tg = $('#rvToggle', root);
    if (tg) tg.onclick = () => {
      const full = $('#rvFull');
      if (!full) return;
      const open = full.classList.toggle('open');
      tg.textContent = open ? '收起' : '展开全部';
    };
    const inp = $('#rvIn', root);
    if (inp) {
      inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 96) + 'px'; };
      inp.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); MQ.revSay(); } };
    }
    if ($('#rvSay', root)) $('#rvSay').onclick = () => MQ.revSay();
    if ($('#rvUndo', root)) $('#rvUndo').onclick = () => MQ.revUndo();
    if ($('#rvSave', root)) $('#rvSave').onclick = () => MQ.revSave();
    return;
  }

  if ($('#rvStop', root)) $('#rvStop').onclick = () => { R.cancel = true; MQ.toast('正在停下'); };
};

MQ.revFootCount = function () {
  const R = MQ.REV;
  const b = $('#rvGo'); if (!b) return;
  const n = R.items.filter(i => MQ.revItemReady(i)).length;
  b.textContent = `按这 ${n} 条改`;
  b.disabled = !n;
};

/* 勾选后重绘，但把清单的滚动位置留在原处 */
MQ.revRenderKeep = function () {
  const body = $('#rvBody');
  const y = body ? body.scrollTop : 0;
  MQ.revRender();
  const b2 = $('#rvBody');
  if (b2) b2.scrollTop = y;
};

MQ.revEditSheet = function (it) {
  const R = MQ.REV;
  const seg = MQ.splitSegments(R.text)[it.p - 1];
  const ctx = seg ? seg.text : '';
  MQ.openSheet({
    title: '这一处怎么改',
    body: `<div class="pf-ctx">
        <span class="pf-no">第 ${it.p} 段</span>
        <p>${esc(ctx.length > 240 ? ctx.slice(0, 110) + '……' + ctx.slice(-110) : ctx)}</p>
      </div>
      <p class="field-label">原文</p>
      <input class="input" id="reOrig" value="${esc(it.orig)}">
      <p class="field-label" style="margin-top:14px">改成</p>
      <input class="input" id="reFix" value="${esc(it.fix)}">
      <p class="hint">改这里只是把「改成什么」写给 AI 看。AI 会自己落到句子里，不会把你填的字直接剪进正文。</p>`,
    foot: `<button class="btn btn-ghost" id="reOff">这处不改</button><button class="btn btn-primary grow" id="reOk">好了</button>`,
    onMount(sheet) {
      $('#reOk', sheet).onclick = () => {
        it.orig = $('#reOrig', sheet).value.trim() || it.orig;
        it.fix = $('#reFix', sheet).value.trim() || it.fix;
        it.on = true;
        MQ.closeSheet(); MQ.revRender();
      };
      $('#reOff', sheet).onclick = () => { it.on = false; MQ.closeSheet(); MQ.revRender(); };
      const f = $('#reFix', sheet);
      setTimeout(() => { try { f.focus(); f.select(); } catch (e) {} }, 300);
    }
  });
};

/* ---------- 检查（工作台） ---------- */
MQ.revCheck = async function () {
  const R = MQ.REV, cfg = MQ.cfg();
  if (R.busy) return;
  if (!cfg.apiKey) {
    MQ.REV.stage = 'list';
    R.warns.push('还没有填 API Key，这次没法检查');
    MQ.revRender();
    return;
  }
  const blocks = R.blocks.filter(b => b.text && b.text.trim());
  const chunks = MQ.revChunks(blocks, 1900, 8);
  R.busy = true; R.cancel = false;
  R.prog = { i: 1, n: Math.max(1, chunks.length) };
  R.items = []; R.warns = [];
  R.stage = 'check';
  MQ.revRender();

  const opt = Object.assign({}, cfg.proofOpts || {}, { mode: 'desk' });
  for (let k = 0; k < chunks.length; k++) {
    if (R.cancel) break;
    R.prog.i = k + 1;
    MQ.revProg();
    try {
      const raw = await MQ.aiChat({
        messages: MQ.proofMessages(chunks[k], opt),
        title: `改订检查 ${k + 1}/${chunks.length}`,
        temp: 0.15,
        maxTokens: 2200
      });
      const data = MQ.parseProofJson(raw);
      if (!data) {
        R.warns.push(`第 ${k + 1} 块没有返回可解析的清单`);
      } else {
        MQ.revMerge(data);
      }
    } catch (e) {
      R.warns.push(`第 ${k + 1} 块失败：` + MQ.friendlyError(e.message || e));
      if (/401|403|Key|权限/.test(String(e.message || '') + MQ.friendlyError(e.message || e))) R.cancel = true;
    }
    MQ.revProg();
  }

  R.busy = false;
  R.stage = 'list';
  MQ.revRender();
  if (!R.items.length && !R.warns.length) MQ.toast('你改的这几段没查出问题', 2400);
};

MQ.revProg = function () {
  const R = MQ.REV;
  const el = $('#rvProg');
  if (el) el.textContent = `第 ${R.prog.i} / ${R.prog.n} 块`;
  const bar = $('#rvBar i');
  if (bar) bar.style.width = Math.round((R.prog.i - 1) / Math.max(1, R.prog.n) * 100) + '%';
};

/* 把 AI 返回的清单收进改订台（结构同语音修正） */
MQ.revMerge = function (data) {
  const R = MQ.REV;
  if (!data || typeof data !== 'object') return;
  const add = (x, kind) => {
    if (!x) return;
    const p = parseInt(x.p, 10);
    const orig = String(x.orig == null ? '' : x.orig).trim();
    const fix = String(x.fix == null ? '' : x.fix).trim();
    if (!p || !orig || !fix || orig === fix) return;
    if (R.items.some(i => i.p === p && i.orig === orig)) return;
    R.items.push({ id: uid('i'), kind, p, orig, fix, why: String(x.why || ''), on: true });
  };
  (data.typos || []).forEach(x => add(x, 'typo'));
  (data.puncts || []).forEach(x => add(x, 'punct'));
  (data.unify || []).forEach(u => {
    const vs = (u.variants || []).map(v => String(v || '').trim()).filter(Boolean);
    const pick = String(u.pick || '').trim();
    if (vs.length < 2 || !pick || !vs.includes(pick)) return;
    if (R.items.some(x => x.kind === 'unify' && (x.variants || []).slice().sort().join('/') === vs.slice().sort().join('/'))) return;
    R.items.push({ id: uid('u'), kind: 'unify', p: 0, variants: vs, pick, orig: vs.join('/'), fix: pick, why: String(u.why || ''), on: true });
  });
  (data.unsure || []).forEach(u => {
    const p = parseInt(u.p, 10);
    const orig = String(u.orig == null ? '' : u.orig).trim();
    if (!p || !orig) return;
    if (R.items.some(x => x.p === p && x.orig === orig)) return;
    R.items.push({ id: uid('s'), kind: 'unsure', p, orig, guess: String(u.guess || ''), why: String(u.ask || ''), answer: '', on: false });
  });
};

/* ---------- 落笔 ---------- */
/* 存疑项：句子是用户看过的，必须原样落进去。AI 改写了就按原文位置直接换回来。 */
MQ.revReplaceUnsure = function (txt, cmd) {
  const tgt = String(cmd.target || cmd.answer || '').trim();
  const t = String(txt == null ? '' : txt);
  if (!tgt || t.indexOf(tgt) >= 0) return t;
  const i = t.indexOf(cmd.orig);
  if (i < 0) return t;
  return t.slice(0, i) + tgt + t.slice(i + cmd.orig.length);
};

MQ.revEnsureUnsure = function (txt, cmds, R, origText) {
  let out = String(txt == null ? '' : txt);
  (cmds || []).filter(c => c.kind === 'unsure').forEach(c => {
    const tgt = String(c.target || c.answer || '').trim();
    if (!tgt || out.indexOf(tgt) >= 0) return;
    if (out.indexOf(c.orig) >= 0) {
      out = out.replace(c.orig, tgt);
      if (R) R.warns.push(`第 ${c.p} 段：AI 没把「${tgt.slice(0, 12)}…」原样写进去，已按你填的直接换`);
      return;
    }
    // AI 把原句改得面目全非：回到原段，只做这一处替换，别让用户的决定白点
    if (origText != null && String(origText).indexOf(c.orig) >= 0) {
      out = String(origText).replace(c.orig, tgt);
      if (R) R.warns.push(`第 ${c.p} 段：AI 改写了这一处，已按原段还原并换成你定的句子`);
      return;
    }
    if (R) R.warns.push(`第 ${c.p} 段：没找到「${String(c.orig || '').slice(0, 12)}」，这处存疑没改`);
  });
  return out;
};

MQ.revWrite = async function () {
  const R = MQ.REV, cfg = MQ.cfg();
  if (R.busy) return;
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); return; }
  const cmds = R.items.filter(i => MQ.revItemReady(i))
    .map(i => i.kind === 'unsure' ? Object.assign({}, i, { target: MQ.unsureTarget(i) }) : i);
  if (!cmds.length) { MQ.toast('还没勾选任何一条'); return; }

  // 按段分组：只有被点到的段才送给 AI
  const segs = MQ.splitSegments(R.text);
  const bySeg = new Map();
  cmds.forEach(c => {
    if (c.kind === 'unify') {
      // 统一用词关系到全文，命中哪段就算哪段
      segs.forEach((s, k) => {
        (c.variants || []).forEach(v => {
          if (v && v !== c.pick && s.text.indexOf(v) >= 0) {
            const no = k + 1;
            if (!bySeg.has(no)) bySeg.set(no, []);
            bySeg.get(no).push(Object.assign({}, c, { p: no }));
          }
        });
      });
    } else {
      if (!bySeg.has(c.p)) bySeg.set(c.p, []);
      bySeg.get(c.p).push(c);
    }
  });

  const nos = Array.from(bySeg.keys()).sort((a, b) => a - b);
  if (!nos.length) { MQ.toast('这些条目在正文里找不到对应段落'); return; }
  const blocks = nos.map(no => ({ no, text: (segs[no - 1] || {}).text || '' })).filter(b => b.text);

  // 分块（每块 ≤ 2400 字）
  const chunks = [];
  let cur = [], size = 0;
  blocks.forEach(b => {
    const n = b.text.length + 40;
    if (cur.length && size + n > 2400) { chunks.push(cur); cur = []; size = 0; }
    cur.push(b); size += n;
  });
  if (cur.length) chunks.push(cur);

  R.busy = true; R.cancel = false;
  R.prog = { i: 1, n: chunks.length };
  R.stage = 'write';
  R.over = 0;
  const resultSegs = new Map();
  const applied = [];
  R.warns = [];
  MQ.revRender();

  for (let k = 0; k < chunks.length; k++) {
    if (R.cancel) break;
    R.prog.i = k + 1;
    MQ.revProg();
    const chunk = chunks[k];
    const chunkCmds = [];
    chunk.forEach(b => (bySeg.get(b.no) || []).forEach(c => chunkCmds.push(Object.assign({}, c, { p: b.no }))));
    try {
      const raw = await MQ.aiChat({
        messages: MQ.revWriteMessages(chunk, chunkCmds, ''),
        title: `改订落笔 ${k + 1}/${chunks.length}`,
        temp: 0.15,
        maxTokens: 2600
      });
      const got = MQ.revParseSegs(raw);
      if (!got.length) R.warns.push(`第 ${k + 1} 块没有返回改好的段落`);
      got.forEach(g => {
        const blk = chunk.find(b => b.no === g.p);
        if (!blk) return;
        const allows = [];
        (bySeg.get(g.p) || []).forEach(c => MQ.revAllows(blk.text, c).forEach(a => allows.push(a)));
        const free = !allows.length;   // 定位不到原文时整段放行，但仍记一条提示
        if (free) R.warns.push(`第 ${g.p} 段没找到要改的原词，按整段处理`);
        const gd = MQ.revGuard(blk.text, g.text, allows, free);
        R.over += gd.restored || 0;
        const segCmds = bySeg.get(g.p) || [];
        const txt = MQ.revEnsureUnsure(gd.text, segCmds, R, blk.text);
        if (txt !== blk.text) {
          resultSegs.set(g.p, txt);
          applied.push({ p: g.p, kind: segCmds[0] ? segCmds[0].kind : 'typo', orig: blk.text, text: txt, changed: true, restored: gd.restored || 0 });
        }
      });
      // AI 整段漏掉、但里面有存疑项：按用户定下的句子直接落，不让决定白点
      chunk.forEach(b => {
        if (got.some(g => g.p === b.no)) return;
        const uns = (bySeg.get(b.no) || []).filter(c => c.kind === 'unsure' && String(c.target || c.answer || '').trim());
        if (!uns.length) return;
        let txt = b.text;
        uns.forEach(c => { txt = MQ.revReplaceUnsure(txt, c); });
        if (txt !== b.text) {
          R.warns.push(`第 ${b.no} 段：AI 没返回这段，存疑处已按你填的直接换`);
          resultSegs.set(b.no, txt);
          applied.push({ p: b.no, kind: 'unsure', orig: b.text, text: txt, changed: true, restored: 0 });
        }
      });
    } catch (e) {
      R.warns.push(`第 ${k + 1} 块失败：` + MQ.friendlyError(e.message || e));
    }
    MQ.revProg();
  }

  // 拼回全文（沿用原来的段落分隔，不改排版）
  const L = MQ.revLayout(R.text);
  let out = '';
  L.texts.forEach((tx, k) => {
    out += L.seps[k] + (resultSegs.has(k + 1) ? resultSegs.get(k + 1) : tx);
  });
  out += L.tail;

  R.busy = false;
  R.result = out;
  R.applied = applied;
  R.stage = 'result';
  R.hist = [];
  R.chat = [];
  MQ.revRender();
  if (!applied.length) MQ.toast('一条都没能落进正文，看看下面的提示', 3000);
};

/* ---------- 对话再改 ---------- */
MQ.revSay = async function () {
  const R = MQ.REV;
  if (R.busy) return;
  const cfg = MQ.cfg();
  const inp = $('#rvIn'); if (!inp) return;
  const say = inp.value.trim();
  if (!say) return;
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); return; }

  const before = R.result;
  R.chat.push({ role: 'you', text: say });
  inp.value = ''; inp.style.height = 'auto';
  MQ.revPaintChat();
  R.busy = true;
  R.hist.push({ text: before, applied: R.applied.slice() });
  const segs = MQ.splitSegments(before).map((s, i) => ({ no: i + 1, text: s.text }));
  try {
    const raw = await MQ.aiChat({
      messages: MQ.revSayMessages(before, say, segs),
      title: '改订 · 继续改',
      temp: 0.5,
      maxTokens: 2600
    });
    const got = MQ.revParseSegs(raw);
    if (!got.length) {
      R.chat.push({ role: 'ai', text: '这句我没能落成改动，可以再说具体一点，比如「第 3 段删掉最后一句」。' });
    } else {
      const map = new Map();
      got.forEach(g => {
        const old = segs[g.p - 1];
        if (!old) return;
        // 这一轮是作者主动要求改的，整段接受，但仍统计改了多少
        const gd = MQ.revGuard(old.text, g.text, [], true);
        if (gd.text !== old.text) map.set(g.p, gd.text);
      });
      const L = MQ.revLayout(before);
      let out = '';
      L.texts.forEach((tx, k) => {
        out += L.seps[k] + (map.has(k + 1) ? map.get(k + 1) : tx);
      });
      out += L.tail;
      R.result = out;
      R.applied = R.applied.filter(a => {
        const s = segs[a.p - 1];
        return s && (map.has(a.p) ? false : true);
      });
      map.forEach((t, no) => {
        R.applied.push({ p: no, kind: 'say', orig: segs[no - 1].text, text: t, changed: true, restored: 0 });
      });
      R.applied.sort((a, b) => a.p - b.p);
      R.chat.push({ role: 'ai', text: `改好了，动了 ${map.size} 段。不满意可以退回上一版。` });
    }
  } catch (e) {
    R.chat.push({ role: 'ai', text: '这次没成功：' + MQ.friendlyError(e.message || e) });
  }
  R.busy = false;
  MQ.revRender();
  const box = $('#rvChat');
  if (box) box.scrollTop = box.scrollHeight;
};

MQ.revPaintChat = function () {
  const R = MQ.REV;
  const box = $('#rvChat'); if (!box) return;
  box.innerHTML = R.chat.map(m => `<div class="rv-msg ${m.role}">${esc(m.text).replace(/\n/g, '<br>')}</div>`).join('');
  box.scrollTop = box.scrollHeight;
};

MQ.revUndo = function () {
  const R = MQ.REV;
  const h = R.hist.pop();
  if (!h) { MQ.toast('没有更早的版本了'); return; }
  R.result = h.text;
  R.applied = h.applied;
  R.chat.push({ role: 'ai', text: '已退回上一版。' });
  MQ.revRender();
};

/* ---------- 保存 ---------- */
MQ.revSave = function () {
  const R = MQ.REV;
  if (!R.result) { MQ.toast('还没有改订稿'); return; }
  if (R.src === 'desk') {
    const p = MQ.project(R.pid); if (!p) { MQ.revClose(); return; }
    const n = R.applied.filter(a => a.changed).length;
    p.text = R.result;
    MQ.revRemapAnnos(p);
    MQ.commit(p, `AI 改订 ${n} 段`, 'ai', p.text);
    MQ.save();
    MQ.revClose(true);
    MQ.deskDoc();
    MQ.toast(`已存为新版本，改订 ${n} 段`);
    return;
  }
  // 语音修正：写回校对台，由它自己的「存成作品」落库
  const P = MQ.PROOF;
  const segs = MQ.splitSegments(R.text);
  const applied = [];
  R.applied.forEach(a => {
    const seg = segs[a.p - 1];
    if (!seg) return;
    const ed = MQ.revCharDiff(a.orig, a.text)[0];
    if (!ed) return;
    applied.push({
      start: seg.start + ed.s, end: seg.start + ed.e, text: ed.t,
      src: { p: a.p, orig: a.orig, fix: a.text, kind: a.kind }
    });
  });
  applied.sort((x, y) => x.start - y.start);
  P.result = R.result;
  P.applied = applied;
  P.appliedCount = R.applied.filter(a => a.changed).length;
  P.warns = (P.warns || []).concat(R.warns).slice(0, 12);
  P.stage = 3;
  MQ.revClose(true);
  MQ.render();
  MQ.toast('改订稿已就绪，确认后存成作品');
};

MQ.revRemapAnnos = function (p) {
  const t = p.text || '';
  (p.annotations || []).forEach(a => {
    const idx = t.indexOf(a.quote, Math.max(0, (a.start || 0) - 120));
    if (idx >= 0) { a.start = idx; a.end = idx + a.quote.length; }
    else a.status = 'lost';
  });
  p.annotations = (p.annotations || []).filter(a => a.status !== 'lost');
};

/* ---------- 关闭 ---------- */
MQ.revClose = function (force) {
  const root = $('#rv');
  if (root) root.remove();
  MQ.REV.open = false;
  if (force === true) MQ.revReset();
};

MQ.revCloseConfirm = function () {
  const R = MQ.REV;
  if (R.stage === 'result' && R.result) {
    MQ.confirmSheet('先不保存？', '这次改订不会写进正文，你手改的内容已经存过一版了。', '不保存', () => MQ.revClose(true));
    return;
  }
  MQ.revClose(true);
};

/* ---------- 工作台正文顶部窄条（拖入片段后出现） ---------- */
MQ.revBar = function (pid, baseText) {
  const wrap = $('#dkDocWrap'); if (!wrap) return;
  const old = $('#dkRevBar');
  if (old) old.remove();
  const diff = MQ.revDiff(baseText, (MQ.project(pid) || {}).text || '');
  const n = diff.add + diff.chg;
  if (!n) return;
  const bar = document.createElement('div');
  bar.className = 'dk-revbar';
  bar.id = 'dkRevBar';
  bar.innerHTML = `<span>刚动了 ${n} 处 · ${diff.chars} 字</span><button id="dkRevGo">交给 AI 检查</button>`;
  wrap.appendChild(bar);
  bar.querySelector('#dkRevGo').onclick = () => {
    bar.remove();
    MQ.revOpenDesk(pid, baseText);
  };
};

/* 工作台编辑完成：自动检查（手稿已经先落盘了） */
MQ.revAutoDesk = function (p, baseText) {
  if (!p || !MQ.cfg().apiKey) return;
  const diff = MQ.revDiff(baseText, p.text || '');
  if (!diff.add && !diff.chg) return;
  setTimeout(() => {
    if (MQ.route.name !== 'desk') return;
    if (MQ.deskState.editing) return;
    if (MQ.REV.open) return;
    MQ.revOpenDesk(p.id, baseText);
  }, 260);
};
