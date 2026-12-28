/* ============ 语音修正 · 校对台 ============ */
/* 语音稿 → （只查错字、标点、名词统一）→ 改动清单 → 你逐条勾选 → 生成全文。
   硬约束：只在命中的位置做等长/替换，不改语序、不加句子、不润色。 */

MQ.PROOF = {
  stage: 1,
  src: '', srcId: '', srcTitle: '',
  items: [], unify: [], unsure: [], warns: [], mis: [],
  result: '', applied: [],
  busy: false, cancel: false, prog: { i: 0, n: 0, got: 0 },
  filter: 'all'
};

MQ.proofReset = function () {
  MQ.PROOF = {
    stage: 1, src: '', srcId: '', srcTitle: '',
    items: [], unify: [], unsure: [], warns: [], mis: [],
    result: '', applied: [], busy: false, cancel: false,
    prog: { i: 0, n: 0, got: 0 }, filter: 'all'
  };
};

/* ---------- 分段 ---------- */
MQ.splitSegments = function (text) {
  const t = String(text || '').replace(/\r\n/g, '\n');
  const segs = [];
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
        i = j;
        continue;
      }
      i++;
    }
    const end = i;
    const segText = t.slice(start, end).replace(/\s+$/, '');
    if (segText.trim()) segs.push({ start, end: start + segText.length, text: segText });
    i++;
  }
  return segs;
};

MQ.proofChunks = function (segs, max, maxChunks) {
  const chunks = [];
  let cur = [], size = 0;
  segs.forEach((s, i) => {
    const n = s.text.length + 10;
    if (cur.length && size + n > max) { chunks.push(cur); cur = []; size = 0; }
    cur.push({ no: i + 1, text: s.text, start: s.start });
    size += n;
  });
  if (cur.length) chunks.push(cur);
  return chunks.slice(0, maxChunks || 12);
};

/* ---------- 提示词 ---------- */
MQ.proofMessages = function (chunk, opt) {
  const checks = [];
  if (opt.typo !== false) checks.push('· 错别字：语音识别造成的同音字、形近字（例如 隔心→槅心、渗人→瘆人、撇→瞥）');
  if (opt.punct !== false) checks.push('· 标点：引号是否成对、逗号在引号内还是外、破折号「——」、省略号「……」、拟声词是否加引号、句末标点缺失或多余');
  if (opt.unify !== false) checks.push('· 名词统一：同一个专有名词出现两三种写法时，指出并建议统一用哪个');
  checks.push('· 存疑：听不出原意、可能缺字或衍字的地方，只标记，不猜着改');
  const terms = String(opt.terms || '').trim();
  const deskMode = opt.mode === 'desk';
  const sys = [
    deskMode
      ? '你是一位中文文稿的机械校对员。作者刚在工作台里手改或新增了几段，你只查这几段里的错别字与标点。'
      : '你是一位中文文稿的机械校对员。你的唯一职责是找出语音输入造成的错别字与标点错误。',
    '你不评价文笔，不调整语序，不润色，不增删句子，不改情节和人物设定。',
    '只输出一个 JSON 对象，不要代码块，不要任何解释文字。'
  ].join('\n');
  const body = chunk.map(s => `[${s.no}] ${s.text}`).join('\n\n');
  const a = chunk[0].no, b = chunk[chunk.length - 1].no;
  const user = `【这次要查】
${checks.join('\n')}
${terms ? '\n【专有名词表】以下写法是唯一正确写法，出现别的写法就列进 unify：\n' + terms + '\n' : ''}
【正文】第 ${a} 到 ${b} 段${deskMode ? '（只有这几段是这次新写或改过的）' : ''}，方括号里是段号，不要重新编号：

${body}

【输出格式】只输出这个 JSON：
{"typos":[{"p":段号,"orig":"原文片段","fix":"改后","why":"一句话说明"}],"puncts":[{"p":段号,"orig":"原文片段","fix":"改后","why":"一句话说明"}],"unify":[{"variants":["写法甲","写法乙"],"pick":"建议用","why":"一句话说明"}],"unsure":[{"p":段号,"orig":"原文片段","guess":"我的猜测","ask":"需要确认什么"}]}

【硬规则】
1. p 必须是方括号里的段号。
2. orig 必须与原文逐字一致，长度 6 到 24 字；同段内重复出现时，带上前后文让它只匹配一次。
3. fix 只改必须改的字或标点，其余部分照抄 orig。
4. 一条只处理一处；同一处不要重复列。
5. 拿不准的放 unsure，不要猜着改；没有内容就给空数组，不要编造。
6. 中文标点用全角；对白引号必须成对；引号内的句末标点放在引号内。
7. 不要提「表达可以更好」「建议润色」这类意见，那不是你的工作。`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
};

/* ---------- 解析 ---------- */
MQ.parseProofJson = function (raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  s = s.replace(/^```[a-zA-Z]*\s*/g, '').replace(/```\s*$/g, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  s = s.replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(s); } catch (e) {}
  try {
    const t = s.replace(/[""]/g, '"').replace(/['']/g, "'").replace(/，(?=\s*["}\]])/g, ',');
    return JSON.parse(t);
  } catch (e) {}
  return null;
};

MQ.proofMerge = function (data) {
  const P = MQ.PROOF;
  if (!data || typeof data !== 'object') return;
  const add = (x, kind) => {
    if (!x) return;
    const p = parseInt(x.p, 10);
    const orig = String(x.orig == null ? '' : x.orig).trim();
    const fix = String(x.fix == null ? '' : x.fix).trim();
    if (!p || !orig || !fix || orig === fix) return;
    if (P.items.some(i => i.p === p && i.orig === orig)) return;
    P.items.push({ id: uid('i'), kind, p, orig, fix, why: String(x.why || ''), on: true });
  };
  (data.typos || []).forEach(x => add(x, 'typo'));
  (data.puncts || []).forEach(x => add(x, 'punct'));
  (data.unify || []).forEach(u => {
    const vs = (u.variants || []).map(v => String(v || '').trim()).filter(Boolean);
    const pick = String(u.pick || '').trim();
    if (vs.length < 2 || !pick || !vs.includes(pick)) return;
    if (P.unify.some(x => x.variants.slice().sort().join('/') === vs.slice().sort().join('/'))) return;
    P.unify.push({ id: uid('u'), variants: vs, pick, why: String(u.why || ''), on: true });
  });
  (data.unsure || []).forEach(u => {
    const p = parseInt(u.p, 10);
    const orig = String(u.orig == null ? '' : u.orig).trim();
    if (!p || !orig) return;
    if (P.unsure.some(x => x.p === p && x.orig === orig)) return;
    P.unsure.push({ id: uid('s'), p, orig, guess: String(u.guess || '').trim(), ask: String(u.ask || ''), answer: '', on: false });
  });
};

/* 存疑项最终要换成的句子：用户填的优先，留空就用 AI 给的建议。
   「按你的改」「用你的」「同意」这类话是表示采纳建议，不是正文，必须换成建议那句。 */
MQ.UNSURE_ACCEPT = /^(?:就)?(?:按|照|用|听|依)(?:你|您)(?:的|说的|给的|猜的|写的|那句|这句|句子)?(?:改|来|办|写|吧|就是|句子)*[。．.!！,，、\s]*$/;
MQ.UNSURE_YES = /^(?:同意|可以|好的?|行|就这样|按建议|用建议|按上句|用上面那句)[。．.!！,，、\s]*$/;

MQ.unsureTarget = function (s) {
  const a = String((s && s.answer) || '').trim();
  const g = String((s && s.guess) || '').trim();
  if (!a) return g;
  if (MQ.UNSURE_ACCEPT.test(a) || MQ.UNSURE_YES.test(a)) return g || '';
  return a;
};

MQ.proofPicked = function () {
  const P = MQ.PROOF;
  return P.items.filter(i => i.on).length
    + P.unify.filter(u => u.on && u.pick).length
    + P.unsure.filter(s => s.on && MQ.unsureTarget(s)).length;
};

/* ---------- 页面 ---------- */
MQ.renderProof = function (v) {
  const P = MQ.PROOF;
  const body = P.stage === 1 ? proofOpenHTML() : P.stage === 2 ? proofReviewHTML() : proofResultHTML();
  v.innerHTML = `
    <div class="ed-bar">
      <button class="icon-btn" id="pfBack" aria-label="返回">${MQ.icon('back')}</button>
      <div class="ed-title"><b>语音修正</b><span>错字 · 标点 · 名词统一</span></div>
      <button class="chip" id="pfReset" style="flex:none">${MQ.icon('restore')}清空重来</button>
    </div>
    <div class="pf-wrap">
      ${proofStepsHTML()}
      ${body}
    </div>
    <div class="pf-foot">${proofFootHTML()}</div>`;
  $('#pfBack').onclick = () => MQ.nav('home', {}, true);
  $('#pfReset').onclick = () => {
    if (P.busy) { P.cancel = true; P.busy = false; }
    MQ.proofReset();
    MQ.render();
    MQ.toast('已清空，重新贴一段');
  };
  if (P.stage === 1) bindProofOpen(); else if (P.stage === 2) bindProofReview(); else bindProofResult();
};

function proofStepsHTML() {
  const st = MQ.PROOF.stage;
  return `<div class="pf-steps">
    <span class="pf-step ${st === 1 ? 'on' : 'done'}"><i>1</i>贴原文</span><em></em>
    <span class="pf-step ${st === 2 ? 'on' : st > 2 ? 'done' : ''}"><i>2</i>核对清单</span><em></em>
    <span class="pf-step ${st === 3 ? 'on' : ''}"><i>3</i>成稿</span>
  </div>`;
}

function proofOpenHTML() {
  const P = MQ.PROOF, o = MQ.cfg().proofOpts;
  const n = words(P.src);
  const segs = P.src ? MQ.splitSegments(P.src).length : 0;
  return `
    <div class="pf-card card">
      <div class="pf-hd"><b>语音稿正文</b><span id="pfCount">${fmtNum(n)} 字 · ${segs} 段</span></div>
      <textarea class="pf-src" id="pfSrc" placeholder="用键盘上的麦克风把小说念一遍，转好的文字复制到这里。&#10;&#10;也可以先在别处听写、排版好再整段贴进来。">${esc(P.src)}</textarea>
      <div class="row gap8" style="margin-top:10px">
        <button class="btn btn-primary btn-sm grow" id="pfVoice">${MQ.icon('mic')}语音输入</button>
        <button class="btn btn-ghost btn-sm" id="pfPaste">粘贴</button>
        <button class="btn btn-ghost btn-sm" id="pfLoad">载入</button>
        <button class="btn btn-ghost btn-sm" id="pfClear" style="width:46px;padding:0" aria-label="清空">${MQ.icon('trash')}</button>
      </div>
      <p class="hint">语音输入调用系统识别，识别完自动接进正文；也可以直接用键盘上的麦克风键。识别由系统服务完成，文字不会经过墨栖。</p>
    </div>

    <div class="set-title">只查这几样</div>
    <div class="card" style="padding:0 16px">
      <div class="set-row">
        <div class="lab"><b>错别字与同音字</b><span>隔心→槅心、渗人→瘆人、撇一眼→瞥一眼</span></div>
        <div class="switch ${o.typo !== false ? 'on' : ''}" data-opt="typo"></div>
      </div>
      <div class="set-row">
        <div class="lab"><b>标点符号</b><span>引号成对、逗号在引号内、破折号与省略号</span></div>
        <div class="switch ${o.punct !== false ? 'on' : ''}" data-opt="punct"></div>
      </div>
      <div class="set-row">
        <div class="lab"><b>专有名词统一</b><span>同一名字的多种写法，给出建议用词让你选</span></div>
        <div class="switch ${o.unify !== false ? 'on' : ''}" data-opt="unify"></div>
      </div>
      <div class="set-row" style="border-bottom:0">
        <div class="lab"><b>存疑只标记</b><span>听不出原意的地方列出来，不猜着改</span></div>
        <div class="switch on" style="opacity:.55"></div>
      </div>
    </div>

    <div class="set-title">专有名词表（可空）</div>
    <div class="card" style="padding:14px 16px">
      <input class="input" id="pfTerms" value="${esc(o.terms || '')}" placeholder="例如：塔姊、箴言、槅心、叶霜雪" autocomplete="off">
      <p class="hint">写在这里的词视为唯一正确写法。同一个人物出现两种叫法时，AI 会列出来让你定，而不是自己改。</p>
    </div>

    <p class="hint" style="margin:14px 6px 0">改了哪些、为什么改，会先列成一张表给你过目；你勾掉的，我一个都不动。语序、情节、表述一律不碰。</p>`;
}

function proofReviewHTML() {
  const P = MQ.PROOF;
  const kinds = [
    { k: 'all', name: '全部' },
    { k: 'typo', name: '错字', n: P.items.filter(i => i.kind === 'typo').length },
    { k: 'punct', name: '标点', n: P.items.filter(i => i.kind === 'punct').length },
    { k: 'unify', name: '统一', n: P.unify.length },
    { k: 'unsure', name: '存疑', n: P.unsure.length }
  ];
  const items = P.items.filter(i => P.filter === 'all' || P.filter === i.kind);
  const showUnify = P.filter === 'all' || P.filter === 'unify';
  const showUnsure = P.filter === 'all' || P.filter === 'unsure';
  const total = P.items.length + P.unify.length + P.unsure.length;
  const picked = MQ.proofPicked();

  if (P.busy && !total) {
    return `<div class="pf-card card" style="text-align:center;padding:34px 20px">
      <div class="pf-spin"></div>
      <b style="display:block;margin-top:14px;font-size:14.5px">正在逐段读稿</b>
      <p class="hint" id="pfProg" style="margin-top:6px">第 ${P.prog.i} / ${P.prog.n} 块</p>
      <div class="pf-bar" id="pfBar"><i style="width:${Math.round((P.prog.i - 1) / Math.max(1, P.prog.n) * 100)}%"></i></div>
      <p class="hint" style="margin-top:14px">长稿会分几块依次校对。这一步只出清单，不动原文。</p>
    </div>`;
  }

  return `
    <div class="pf-sum">
      <div><b>${picked}</b><span>已选</span></div>
      <div><b>${total}</b><span>合计</span></div>
      <div><b>${P.warns.length}</b><span>异常</span></div>
    </div>
    ${P.busy ? `<div class="pf-busy"><i></i><span id="pfProg">第 ${P.prog.i} / ${P.prog.n} 块</span><div class="pf-bar" id="pfBar"><i style="width:${Math.round((P.prog.i - 1) / Math.max(1, P.prog.n) * 100)}%"></i></div></div>` : ''}

    <div class="pf-filter">
      ${kinds.map(x => `<button class="${P.filter === x.k ? 'on' : ''}" data-f="${x.k}">${x.name}${x.n != null ? `<em>${x.n}</em>` : ''}</button>`).join('')}
    </div>

    <div class="pf-list">
      ${items.length ? items.map(proofItemHTML).join('') : (P.filter === 'typo' || P.filter === 'punct' ? '<div class="pf-none">这一类没有查出问题。</div>' : '')}
      ${showUnify ? P.unify.map(proofUnifyHTML).join('') : ''}
      ${showUnsure ? P.unsure.map(proofUnsureHTML).join('') : ''}
      ${!total ? '<div class="pf-none">这一段没查出需要改的地方。如果确实有，把原文再贴全一点重试。</div>' : ''}
    </div>

    ${P.warns.length ? `<div class="pf-warn"><b>有 ${P.warns.length} 处没处理</b>${P.warns.slice(0, 6).map(w => `<span>${esc(w)}</span>`).join('')}</div>` : ''}

    <p class="hint" style="margin:14px 6px 0">每张卡片左边的勾才是「改不改」的准数：勾上的才会动，取消勾选就一个字不动。统一用词可以点别的写法改选；存疑项可以点「用这句」采纳上面那句，也可以自己填一句，填什么就换成什么。</p>`;
}

function proofItemHTML(it) {
  const kindName = it.kind === 'typo' ? '错字' : '标点';
  return `<div class="pf-item ${it.on ? 'on' : ''}" data-id="${it.id}">
    <button class="pf-check ${it.on ? 'on' : ''}" data-tg="${it.id}" aria-label="勾选">${MQ.icon('check')}</button>
    <div class="pf-body" data-open2="${it.id}">
      <div class="pf-line"><span class="pf-no">第 ${it.p} 段</span><span class="pf-kind ${it.kind}">${kindName}</span></div>
      <div class="pf-cmp"><s>${esc(it.orig)}</s><i>→</i><b>${esc(it.fix)}</b></div>
      ${it.why ? `<div class="pf-why">${esc(it.why)}</div>` : ''}
    </div>
  </div>`;
}

function proofUnifyHTML(u) {
  return `<div class="pf-item unify ${u.on ? 'on' : ''}" data-uid="${u.id}">
    <button class="pf-check ${u.on ? 'on' : ''}" data-utg="${u.id}" aria-label="这处改不改">${MQ.icon('check')}</button>
    <div class="pf-body">
      <div class="pf-line"><span class="pf-kind unify">统一用词</span></div>
      <div class="pf-cmp" style="margin-bottom:6px"><b class="pf-variants">${esc(u.variants.join('  /  '))}</b></div>
      ${u.why ? `<div class="pf-why">${esc(u.why)}</div>` : ''}
      <div class="pf-choice" data-ch="${u.id}">
        ${u.variants.map(v => `<button class="${u.on && u.pick === v ? 'on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}
        <button class="${u.on && !u.variants.includes(u.pick) ? 'on' : ''}" data-v="__custom">其他</button>
      </div>
      ${u.on && !u.variants.includes(u.pick) ? `<input class="input pf-custom" data-custom="${u.id}" value="${esc(u.pick)}" placeholder="填你要用的写法">` : ''}
    </div>
  </div>`;
}

function proofUnsureHTML(s) {
  const tgt = MQ.unsureTarget(s);
  return `<div class="pf-item unsure ${s.on ? 'on' : ''}" data-sid="${s.id}">
    <button class="pf-check ${s.on ? 'on' : ''}" data-stg="${s.id}" aria-label="这处改不改">${MQ.icon('check')}</button>
    <div class="pf-body">
      <div class="pf-line"><span class="pf-no">第 ${s.p} 段</span><span class="pf-kind unsure">存疑</span></div>
      <div class="pf-cmp"><s>${esc(s.orig)}</s>${s.guess ? `<i>?</i><b class="pf-guess">${esc(s.guess)}</b>` : ''}</div>
      <div class="pf-why">${esc(s.ask || '听不出原意，需要你确认')}</div>
      ${s.guess ? `<div class="pf-choice"><button class="pf-useg" data-useg="${s.id}">用这句</button></div>` : ''}
      <input class="input pf-ans" data-ans="${s.id}" value="${esc(s.answer || '')}" placeholder="可留空用上面那句；也可以填别的写法">
      <div class="pf-eff ${s.on ? '' : 'off'}">${s.on && tgt ? `会改成：<b>${esc(tgt)}</b>` : (s.on ? '还没有要换成的句子' : '这处不改')}</div>
    </div>
  </div>`;
}

function proofResultHTML() {
  const P = MQ.PROOF;
  const before = words(P.src), after = words(P.result);
  const n = P.appliedCount != null ? P.appliedCount : P.applied.length;
  return `
    <div class="pf-done card">
      <div class="pf-done-ico">${MQ.icon('check')}</div>
      <b>改订好了，${n} 段</b>
      <p>${fmtNum(before)} 字 → ${fmtNum(after)} 字 · 没勾的地方一个字没动</p>
    </div>

    ${P.warns.length ? `<div class="pf-warn" style="margin:14px 0 0"><b>${P.warns.length} 条没能处理</b>${P.warns.slice(0, 8).map(w => `<span>${esc(w)}</span>`).join('')}<span class="muted">这些位置正文里保持原样。</span></div>` : ''}

    <div class="set-title">改动对照</div>
    <div class="card" style="padding:14px">
      ${P.applied.length ? MQ.proofDiffHTML(P.src, P.applied) : '<p class="hint" style="margin:0">这次由 AI 落笔改订，逐段对照在改订台里看过；下面是最终全文。</p>'}
      <div class="pf-legend"><span class="del">删</span><span class="ins">改后</span>未标记的字句与原文完全一致</div>
    </div>

    <div class="set-title">修订后的全文</div>
    <div class="card" style="padding:16px">
      <div class="pf-full" id="pfFull">${esc(P.result)}</div>
      <button class="link-btn" id="pfToggle" style="padding:8px 0 0">展开全部</button>
    </div>

    <p class="hint" style="margin:14px 6px 0">存成作品后，旧稿会留在版本树里，随时能对比、回退。</p>`;
}

function proofFootHTML() {
  const P = MQ.PROOF;
  if (P.stage === 1) {
    return `<button class="btn btn-primary btn-block" id="pfGo" ${P.busy ? 'disabled' : ''}>${MQ.icon('scan')}开始检查</button>`;
  }
  if (P.stage === 2) {
    const picked = MQ.proofPicked();
    if (P.busy) return `<button class="btn btn-ghost" id="pfStop">停下</button><button class="btn btn-primary grow" disabled>正在校对第 ${P.prog.i} / ${P.prog.n} 块</button>`;
    return `<button class="btn btn-ghost" id="pfBackEdit">改原文</button>
      <button class="btn btn-primary grow" id="pfApply" ${picked ? '' : 'disabled'}>按这 ${picked} 条交给 AI 改</button>`;
  }
  return `<button class="btn btn-ghost" id="pfAgain">再查一遍</button>
    <button class="btn btn-primary grow" id="pfSave">${MQ.icon('check')}存成作品</button>`;
}

/* ---------- 交互：第一步 ---------- */
function bindProofOpen() {
  const P = MQ.PROOF;
  const ta = $('#pfSrc');
  const refresh = () => {
    P.src = ta.value;
    const n = words(ta.value);
    const segs = ta.value ? MQ.splitSegments(ta.value).length : 0;
    const c = $('#pfCount');
    if (c) c.textContent = `${fmtNum(n)} 字 · ${segs} 段`;
  };
  ta.addEventListener('input', refresh);

  $('#pfPaste').addEventListener('click', () => {
    let txt = '';
    try { txt = Native.readClipboard ? (Native.readClipboard() || '') : ''; } catch (e) { txt = ''; }
    if (!txt) { MQ.toast('读不到剪贴板，长按输入框手动粘贴'); return; }
    ta.value = txt;
    refresh();
    MQ.toast('已粘贴 ' + words(txt) + ' 字');
  });
  $('#pfVoice').addEventListener('click', () => {
    if (!(window.Native && window.Native.startVoice)) { MQ.toast('当前环境不支持语音识别，用键盘麦克风'); return; }
    try {
      window.Native.startVoice();
    } catch (e) {
      MQ.toast('唤起语音识别失败：' + ((e && e.message) || e), 2600); return;
    }
    MQ.toast('已唤起语音识别，说完停一秒', 1800);
  });
  $('#pfClear').addEventListener('click', () => { ta.value = ''; refresh(); ta.focus(); });
  $('#pfLoad').addEventListener('click', () => MQ.proofLoadSheet());
  $$('[data-opt]').forEach(sw => sw.addEventListener('click', () => {
    const k = sw.dataset.opt;
    const o = MQ.cfg().proofOpts;
    o[k] = o[k] === false;
    sw.classList.toggle('on', o[k] !== false);
    MQ.save();
  }));
  const terms = $('#pfTerms');
  if (terms) terms.addEventListener('change', () => { MQ.cfg().proofOpts.terms = terms.value.trim(); MQ.save(); });
  $('#pfGo').addEventListener('click', () => {
    P.src = ta.value;
    if (!P.src.trim()) { MQ.toast('先把语音稿贴进来'); ta.focus(); return; }
    MQ.proofRun();
  });
}

MQ.proofAppend = function (text) {
  const P = MQ.PROOF;
  const t = String(text || '').trim();
  if (!t) return;
  const ta = $('#pfSrc');
  if (MQ.route.name !== 'proof' || P.stage !== 1 || !ta) { MQ.toast('先回到第一步再语音输入'); return; }
  const cur = ta.value.replace(/\s+$/, '');
  ta.value = cur ? cur + '\n' + t : t;
  P.src = ta.value;
  const n = words(ta.value);
  const segs = ta.value ? MQ.splitSegments(ta.value).length : 0;
  const c = $('#pfCount');
  if (c) c.textContent = `${fmtNum(n)} 字 · ${segs} 段`;
  ta.scrollTop = ta.scrollHeight;
  MQ.toast('已接上 ' + words(t) + ' 字');
};

MQ.proofLoadSheet = function () {
  const list = (MQ.store.projects || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!list.length) { MQ.toast('还没有作品'); return; }
  MQ.openSheet({
    title: '从作品载入',
    tall: true,
    body: `<p class="hint" style="margin:0 0 10px">载入后可以在这里校对，改完存成这篇的新版本。</p>
      ${list.map(p => `<button class="st-pick" data-pick="${p.id}">
        <div class="grow" style="min-width:0"><b class="ellipsis">${esc(p.title)}</b><span>${fmtNum(words(p.text))} 字 · ${MQ.timeAgo(p.updatedAt)}</span></div>
        ${MQ.icon('chevron')}
      </button>`).join('')}`,
    onMount(sheet) {
      $$('[data-pick]', sheet).forEach(b => b.addEventListener('click', () => {
        const p = MQ.project(b.dataset.pick);
        if (!p) return;
        const P = MQ.PROOF;
        P.src = p.text;
        P.srcId = p.id;
        P.srcTitle = p.title;
        MQ.closeSheet();
        MQ.render();
        MQ.toast('已载入《' + p.title + '》');
      }));
    }
  });
};

/* ---------- 跑校对 ---------- */
MQ.proofRun = async function () {
  const P = MQ.PROOF, cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }
  const src = String(P.src || '').trim();
  if (!src) { MQ.toast('先把语音稿贴进来'); return; }
  if (P.busy) return;
  const segs = MQ.splitSegments(src);
  if (!segs.length) { MQ.toast('没有可校对的正文'); return; }
  const chunks = MQ.proofChunks(segs, 2000, 10);
  const covered = chunks.reduce((n, c) => n + c.length, 0);
  if (covered < segs.length) {
    MQ.toast(`稿子太长，这次先校前 ${covered} 段（约 2 万字），剩下的可以分次处理`, 3600);
  }
  P.items = []; P.unify = []; P.unsure = []; P.warns = []; P.mis = [];
  P.result = ''; P.applied = [];
  P.busy = true; P.cancel = false; P.filter = 'all';
  P.prog = { i: 1, n: chunks.length, got: 0 };
  P.stage = 2;
  MQ.render();

  for (let k = 0; k < chunks.length; k++) {
    if (P.cancel) break;
    P.prog.i = k + 1;
    P.prog.got = 0;
    MQ.proofProgress();
    try {
      const raw = await MQ.aiChat({
        messages: MQ.proofMessages(chunks[k], MQ.cfg().proofOpts),
        title: `语音修正 ${k + 1}/${chunks.length}`,
        temp: 0.15,
        maxTokens: 2400,
        onDelta: t => { P.prog.got = String(t || '').length; MQ.proofProgress(); }
      });
      const data = MQ.parseProofJson(raw);
      if (!data) {
        P.warns.push(`第 ${k + 1} 块（第 ${chunks[k][0].no}–${chunks[k][chunks[k].length - 1].no} 段）没有返回可解析的清单`);
      } else {
        MQ.proofMerge(data);
      }
    } catch (e) {
      P.warns.push(`第 ${k + 1} 块失败：` + MQ.friendlyError(e.message || e));
      if (/401|403|Key|权限/.test(String(e.message || '') + MQ.friendlyError(e.message || e))) P.cancel = true;
    }
    MQ.proofProgress();
    MQ.render();
  }

  P.busy = false;
  if (!P.items.length && !P.unify.length && !P.unsure.length && !P.warns.length) {
    MQ.toast('没查出需要改的地方', 2600);
  }
  MQ.render();
};

MQ.proofProgress = function () {
  const P = MQ.PROOF;
  const el = $('#pfProg');
  if (el) el.textContent = `第 ${P.prog.i} / ${P.prog.n} 块${P.prog.got ? ' · 已收到 ' + P.prog.got + ' 字' : ''}`;
  const bar = $('#pfBar i');
  if (bar) bar.style.width = Math.round((P.prog.i - 1) / Math.max(1, P.prog.n) * 100) + '%';
};

/* ---------- 交互：第二步 ---------- */
function bindProofReview() {
  const P = MQ.PROOF;
  $$('[data-f]').forEach(b => b.addEventListener('click', () => {
    P.filter = b.dataset.f;
    MQ.render();
  }));
  $$('[data-tg]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const it = P.items.find(x => x.id === b.dataset.tg);
    if (!it) return;
    it.on = !it.on;
    MQ.render();
  }));
  $$('[data-open2]').forEach(el => el.addEventListener('click', () => {
    const it = P.items.find(x => x.id === el.dataset.open2);
    if (it) MQ.proofEditSheet(it);
  }));
  $$('[data-ch]').forEach(box => box.addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    e.stopPropagation();
    const u = P.unify.find(x => x.id === box.dataset.ch);
    if (!u) return;
    if (b.dataset.v === '__custom') {
      u.pick = u.variants.includes(u.pick) ? '' : u.pick;
      u.on = true;
      MQ.proofRenderKeep();
      const inp = document.querySelector(`[data-custom="${u.id}"]`);
      if (inp) inp.focus();
      return;
    }
    u.pick = b.dataset.v;
    u.on = true;
    MQ.proofRenderKeep();
  }));
  $$('[data-custom]').forEach(inp => {
    inp.addEventListener('input', () => {
      const u = P.unify.find(x => x.id === inp.dataset.custom);
      if (!u) return;
      u.pick = inp.value.trim();
      u.on = !!u.pick;
      MQ.proofFootCount();
    });
  });
  $$('[data-utg]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const u = P.unify.find(x => x.id === b.dataset.utg);
    if (!u) return;
    u.on = !u.on;
    if (u.on && !u.pick) u.pick = u.variants[0] || '';
    MQ.proofRenderKeep();
  }));
  $$('[data-stg]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const s = P.unsure.find(x => x.id === b.dataset.stg);
    if (!s) return;
    if (!s.on && !MQ.unsureTarget(s)) { MQ.toast('先点「用这句」采纳建议，或自己填一句要换成的'); return; }
    s.on = !s.on;
    MQ.proofRenderKeep();
  }));
  $$('[data-useg]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const s = P.unsure.find(x => x.id === b.dataset.useg);
    if (!s) return;
    s.answer = String(s.guess || '').trim();
    s.on = true;
    MQ.proofRenderKeep();
    MQ.toast('按建议这句改，想换写法可以直接改输入框');
  }));
  $$('[data-ans]').forEach(inp => inp.addEventListener('input', () => {
    const s = P.unsure.find(x => x.id === inp.dataset.ans);
    if (!s) return;
    s.answer = inp.value;
    if (inp.value.trim()) s.on = true;      // 打字视为明确要改；清空不会把勾撤掉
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
    MQ.proofFootCount();
  }));
  if ($('#pfStop')) $('#pfStop').onclick = () => { P.cancel = true; MQ.toast('正在停下，已拿到的清单保留'); };
  if ($('#pfBackEdit')) $('#pfBackEdit').onclick = () => { P.stage = 1; MQ.render(); };
  if ($('#pfApply')) $('#pfApply').onclick = () => MQ.proofApply();
}

MQ.proofFootCount = function () {
  const b = $('#pfApply');
  if (!b) return;
  const n = MQ.proofPicked();
  b.textContent = `按这 ${n} 条交给 AI 改`;
  b.disabled = !n;
};

/* 勾选后重绘，但别把用户甩回清单顶部 */
MQ.proofRenderKeep = function () {
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  MQ.render();
  window.scrollTo(0, y);
};

MQ.proofEditSheet = function (it) {
  const P = MQ.PROOF;
  const segs = MQ.splitSegments(P.src);
  const seg = segs[it.p - 1];
  const ctx = seg ? seg.text : '';
  MQ.openSheet({
    title: '这一处怎么改',
    body: `<div class="pf-ctx">
        <span class="pf-no">第 ${it.p} 段</span>
        <p>${esc(ctx.length > 260 ? ctx.slice(0, 120) + '……' + ctx.slice(-120) : ctx)}</p>
      </div>
      <p class="field-label">原文（会精确匹配这一段）</p>
      <input class="input" id="peOrig" value="${esc(it.orig)}">
      <p class="field-label" style="margin-top:14px">改成</p>
      <input class="input" id="peFix" value="${esc(it.fix)}">
      <p class="hint">改这里只会替换这一段里的这一处字；「原文」必须与正文一字不差，否则会标成没能自动改。</p>`,
    foot: `<button class="btn btn-ghost" id="peOff">这处不改</button><button class="btn btn-primary grow" id="peOk">保存</button>`,
    onMount(sheet) {
      $('#peOk', sheet).addEventListener('click', () => {
        it.orig = $('#peOrig', sheet).value.trim() || it.orig;
        it.fix = $('#peFix', sheet).value.trim() || it.fix;
        it.on = true;
        MQ.closeSheet(); MQ.render();
      });
      $('#peOff', sheet).addEventListener('click', () => {
        it.on = false;
        MQ.closeSheet(); MQ.render();
      });
      const f = $('#peFix', sheet);
      setTimeout(() => { try { f.focus(); f.select(); } catch (e) {} }, 300);
    }
  });
};

/* ---------- 应用 ---------- */
/* 用户勾选/填写的结果不再直接替换正文：打包成指令交给 AI 落笔，
   落完给你看，你可以继续说，直到点保存。见 13-revise.js。 */
MQ.proofApply = function () {
  const P = MQ.PROOF;
  if (!P.items.length && !P.unify.length && !P.unsure.length) { MQ.toast('清单是空的'); return; }
  if (!MQ.cfg().apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }
  MQ.revOpenProof();
};

/* 降级路径：AI 反复失败时，只按你填的做等位替换（明示风险，二次确认） */
MQ.proofApplyDirect = function () {
  const P = MQ.PROOF;
  if (!P.items.length && !P.unify.length && !P.unsure.length) { MQ.toast('清单是空的'); return; }
  const segs = MQ.splitSegments(P.src);
  const edits = [];
  const warn = [];
  P.mis = [];

  const strip = s => String(s || '').replace(/^[\s"'""'']+|[\s"'""'']+$/g, '');

  P.items.filter(i => i.on).forEach(it => {
    const seg = segs[it.p - 1];
    if (!seg) { warn.push(`第 ${it.p} 段找不到，跳过「${it.orig.slice(0, 10)}」`); P.mis.push(it); return; }
    let idx = seg.text.indexOf(it.orig);
    let len = it.orig.length;
    if (idx < 0) {
      const o2 = strip(it.orig);
      if (o2 && o2 !== it.orig) { idx = seg.text.indexOf(o2); len = o2.length; }
    }
    if (idx < 0) {
      warn.push(`第 ${it.p} 段没有「${it.orig.slice(0, 12)}」，未改`);
      P.mis.push(it);
      return;
    }
    edits.push({ start: seg.start + idx, end: seg.start + idx + len, text: it.fix, src: it });
  });

  P.unify.filter(u => u.on && u.pick).forEach(u => {
    u.variants.filter(v => v && v !== u.pick).forEach(v => {
      let from = 0, guard = 0;
      while (guard++ < 500) {
        const i = P.src.indexOf(v, from);
        if (i < 0) break;
        edits.push({ start: i, end: i + v.length, text: u.pick, src: { p: 0, orig: v, fix: u.pick, kind: 'unify' } });
        from = i + v.length;
      }
    });
  });

  P.unsure.forEach(s => {
    const ans = String(s.answer || '').trim();
    if (!ans) return;
    const seg = segs[s.p - 1];
    if (!seg) { warn.push(`第 ${s.p} 段找不到，跳过存疑项`); return; }
    const idx = seg.text.indexOf(s.orig);
    if (idx < 0) { warn.push(`第 ${s.p} 段没有「${s.orig.slice(0, 12)}」，未改`); return; }
    edits.push({ start: seg.start + idx, end: seg.start + idx + s.orig.length, text: ans, src: { p: s.p, orig: s.orig, fix: ans, kind: 'unsure' } });
  });

  edits.sort((a, b) => a.start - b.start || b.end - a.end);
  const keep = [];
  let lastEnd = -1;
  edits.forEach(e => {
    if (e.start < lastEnd) { warn.push(`「${e.text.slice(0, 10)}」与相邻改动重叠，已跳过`); return; }
    keep.push(e);
    lastEnd = e.end;
  });

  let out = P.src;
  for (let i = keep.length - 1; i >= 0; i--) {
    const e = keep[i];
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }

  P.result = out;
  P.applied = keep;
  P.warns = warn;
  P.stage = 3;
  MQ.render();
  if (!keep.length) MQ.toast('一条都没能应用，看看下面的提示', 3000);
};

/* ---------- 字符级对照：只高亮真正动过的地方 ---------- */
MQ.proofShrink = function (src, e) {
  const o = src.slice(e.start, e.end), f = String(e.text == null ? '' : e.text);
  let p = 0;
  while (p < o.length && p < f.length && o[p] === f[p]) p++;
  let s = 0;
  while (s < o.length - p && s < f.length - p && o[o.length - 1 - s] === f[f.length - 1 - s]) s++;
  return { start: e.start + p, end: e.end - s, text: f.slice(p, f.length - s) };
};

MQ.proofDiffHTML = function (src, edits) {
  const segs = MQ.splitSegments(src);
  if (!segs.length) return '<div class="pf-diff"><p>（空）</p></div>';
  const list = (edits || []).map(e => MQ.proofShrink(src, e))
    .filter(e => e.text || e.end > e.start)
    .sort((a, b) => a.start - b.start);
  const out = [];
  segs.forEach(seg => {
    const hits = list.filter(e => e.start >= seg.start && e.end <= seg.end);
    let cursor = seg.start, html = '';
    hits.forEach(e => {
      if (e.start < cursor) return;
      html += esc(src.slice(cursor, e.start));
      if (e.end > e.start) html += `<del>${esc(src.slice(e.start, e.end))}</del>`;
      html += `<ins>${esc(e.text)}</ins>`;
      cursor = e.end;
    });
    html += esc(src.slice(cursor, seg.end));
    out.push(`<p>${html}</p>`);
  });
  return `<div class="pf-diff">${out.join('')}</div>`;
};

/* ---------- 交互：第三步 ---------- */
function bindProofResult() {
  const P = MQ.PROOF;
  const tg = $('#pfToggle');
  if (tg) tg.addEventListener('click', () => {
    const full = $('#pfFull');
    if (!full) return;
    const open = full.classList.toggle('open');
    tg.textContent = open ? '收起' : '展开全部';
  });
  $('#pfAgain').onclick = () => { P.stage = 2; MQ.render(); };
  $('#pfSave').onclick = () => MQ.proofSaveSheet();
}

MQ.proofSaveSheet = function () {
  const P = MQ.PROOF;
  const exists = P.srcId ? MQ.project(P.srcId) : null;
  const same = exists && exists.text === P.src;
  MQ.openSheet({
    title: '存成作品',
    body: `<p class="hint" style="margin:0 0 10px">${exists && same
      ? `会作为《${esc(exists.title)}》的新版本提交，原来的稿子留在版本树里。`
      : '可以存成一篇新作品，也可以只导出文件。'}</p>
      <div class="set-group card" style="padding:4px 16px">
        ${exists && same ? `<button class="set-row" style="width:100%;text-align:left" data-sv="commit"><div class="lab"><b>更新《${esc(exists.title)}》</b><span>提交一个新版本，可对比可回退</span></div>${MQ.icon('tree')}</button>` : ''}
        <button class="set-row" style="width:100%;text-align:left" data-sv="new"><div class="lab"><b>存成新作品</b><span>${fmtNum(words(P.result))} 字 · 修订后的全文</span></div>${MQ.icon('plus')}</button>
        <button class="set-row" style="width:100%;text-align:left" data-sv="md"><div class="lab"><b>导出 Markdown</b><span>存到「下载 / 墨栖」</span></div>${MQ.icon('download')}</button>
        <button class="set-row" style="width:100%;text-align:left" data-sv="copy"><div class="lab"><b>复制全文</b><span>贴到别处</span></div>${MQ.icon('copy')}</button>
      </div>`,
    onMount(sheet) {
      $$('[data-sv]', sheet).forEach(b => b.addEventListener('click', () => {
        const act = b.dataset.sv;
        if (act === 'copy') { Native.copy(P.result); MQ.toast('已复制'); return; }
        if (act === 'md') {
          const d = new Date();
          const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
          const name = (P.srcTitle || '语音修正') + '-' + stamp + '.md';
          const res = Native.exportFile(name, 'text/markdown', MQ.b64encodeUtf8(P.result));
          MQ.closeSheet();
          MQ.toast(res || '已导出', 2600);
          return;
        }
        let p;
        if (act === 'commit' && exists && same) {
          p = exists;
        } else {
          p = {
            id: uid('p'), title: (P.srcTitle || '语音修正稿') + (P.srcTitle ? '' : ' ' + new Date().getMonth() + 1 + '/' + new Date().getDate()),
            text: P.src, createdAt: nowTs(), updatedAt: nowTs(), annotations: [], commits: [], head: null, chat: []
          };
          MQ.commit(p, '导入语音稿', 'you', p.text);
          MQ.store.projects.unshift(p);
        }
        const cnt = P.appliedCount != null ? P.appliedCount : P.applied.length;
        MQ.commit(p, `语音修正 ${cnt} 段`, 'ai', P.result);
        MQ.save(true);
        MQ.closeSheet();
        MQ.nav('editor', { id: p.id });
        setTimeout(() => MQ.toast(`已存为一版，改订 ${cnt} 段`), 400);
      }));
    }
  });
};
