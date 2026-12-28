/* ============ 用户记忆（工作模式的地基） ============ */
/* 四层：核心（常驻）/ 作品（每篇）/ 检索（按需命中）/ 原始日志（project.chat，不常驻）
   没有向量库：用「字面命中 + 权重 + 时间衰减」打分，够用且离线可跑。 */
MQ.MEM = { coreMax: 620, projMax: 420, hitMax: 300, minConf: 0.6, autoGap: 20 * 60 * 1000 };

const MEM_EMPTY = () => ({ core: [], pending: [], sessions: [], off: [], imported: [] });

MQ.memCfg = function () {
  const c = MQ.cfg();
  if (!c.memory || typeof c.memory !== 'object') c.memory = MEM_EMPTY();
  ['core', 'pending', 'sessions', 'off', 'imported'].forEach(k => {
    if (!Array.isArray(c.memory[k])) c.memory[k] = [];
  });
  return c.memory;
};

/* ---------- 词元：中文 bigram + 英文/数字词 ---------- */
MQ.memGrams = function (q) {
  const s = String(q || '').toLowerCase();
  const out = [];
  s.replace(/[a-z0-9_]{2,}/g, w => { out.push(w); return ' '; });
  const cjk = (s.match(/[\u4e00-\u9fa5]+/g) || []);
  cjk.forEach(run => {
    if (run.length === 1) { out.push(run); return; }
    for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  });
  return Array.from(new Set(out)).slice(0, 80);
};

MQ.memScore = function (it, q) {
  let s = (Number(it.conf) || .6) * (Number(it.weight) || 1);
  if (q) {
    const hay = (it.k || '') + ' ' + (it.v || '');
    MQ.memGrams(q).forEach(g => { if (hay.indexOf(g) >= 0) s += .55; });
  }
  const days = Math.max(0, (nowTs() - (it.upd || it.ts || nowTs())) / 86400000);
  s += Math.max(0, 1 - days / 90) * .5;
  return s;
};

MQ.memList = function (pid, scope) {
  const m = MQ.memCfg();
  const wcfg = MQ.cfg().desk || {};
  const global = scope === 'all' || wcfg.memoryScope === 'global';
  return m.core.filter(it => {
    if (it.stale) return false;
    if (global) return true;
    if (it.pid && pid && it.pid === pid) return true;
    return !it.pid;
  });
};

/* ---------- 增删改 ---------- */
MQ.memAdd = function ({ k, v, conf, src, pid }) {
  k = String(k || '').trim().slice(0, 20);
  v = String(v || '').trim().slice(0, 160);
  if (!k || !v) return null;
  const m = MQ.memCfg();
  if ((m.off || []).some(x => String(x).indexOf(k) >= 0 || k.indexOf(String(x)) >= 0)) return null;
  conf = conf == null ? .75 : Math.max(.1, Math.min(1, Number(conf) || .75));
  const pool = conf < MQ.MEM.minConf ? m.pending : m.core;
  const dup = pool.find(it => it.k === k && it.v === v && (!it.pid || !pid || it.pid === pid));
  if (dup) { dup.conf = Math.max(dup.conf, conf); dup.upd = nowTs(); return dup; }
  if (pool === m.core) {
    m.core.filter(it => it.k === k && !it.stale && (it.pid || '') === (pid || '')).forEach(it => {
      it.stale = true; it.upd = nowTs();
    });
  }
  const item = {
    id: uid('m'), k, v, conf, src: src || '对话',
    pid: pid || '', ts: nowTs(), upd: nowTs(), weight: 1, stale: false
  };
  pool.push(item);
  if (m.core.length > 120) {
    m.core.sort((a, b) => MQ.memScore(b) - MQ.memScore(a));
    m.core.length = 120;
  }
  MQ.save();
  return item;
};

MQ.memUpd = function (id, patch) {
  const m = MQ.memCfg();
  const it = m.core.concat(m.pending).find(x => x.id === id);
  if (!it) return;
  if (patch.k != null) it.k = String(patch.k).trim().slice(0, 20);
  if (patch.v != null) it.v = String(patch.v).trim().slice(0, 160);
  if (patch.weight != null) it.weight = Number(patch.weight) || 1;
  it.upd = nowTs();
  MQ.save();
};

MQ.memDel = function (id) {
  const m = MQ.memCfg();
  m.core = m.core.filter(x => x.id !== id);
  m.pending = m.pending.filter(x => x.id !== id);
  MQ.save();
};

MQ.memOff = function (k) {
  const m = MQ.memCfg();
  const key = String(k || '').trim();
  if (!key) return;
  if (!m.off.includes(key)) m.off.push(key);
  m.core = m.core.filter(x => x.k !== key);
  m.pending = m.pending.filter(x => x.k !== key);
  MQ.save();
  MQ.toast('以后不再记「' + key + '」');
};

MQ.memClear = function () {
  const m = MQ.memCfg();
  m.core = []; m.pending = []; m.sessions = [];
  MQ.save();
};

/* ---------- 拼进 prompt ---------- */
MQ.memCut = function (lines, max) {
  const out = [];
  let n = 0;
  let cut = 0;
  for (const ln of lines) {
    if (n + ln.length > max) { cut++; continue; }
    out.push(ln); n += ln.length + 1;
  }
  return { text: out.join('\n'), n: out.length, chars: n, cut };
};

MQ.memCoreBlock = function (pid, q) {
  const items = MQ.memList(pid).sort((a, b) => MQ.memScore(b, q) - MQ.memScore(a, q));
  const lines = items.map(it => `- ${it.k}｜${it.v}`);
  return MQ.memCut(lines, MQ.MEM.coreMax);
};

MQ.memProjBlock = function (p) {
  const w = p && p.work ? p.work : null;
  if (!w && !p) return { text: '', n: 0, chars: 0, cut: 0 };
  const lines = [];
  if (w) {
    const it = w.intent || {};
    if (it.why) lines.push(`- 为什么写｜${it.why}`);
    if (it.who) lines.push(`- 写给谁｜${it.who}`);
    if (it.effect) lines.push(`- 想让人产生什么反应｜${it.effect}`);
    if (w.question) lines.push(`- 核心问题｜${w.question}`);
    if (w.stance) lines.push(`- 现在的立场｜${w.stance}`);
    (w.threads || []).filter(t => t.status !== 'drop').slice(-4).forEach(t => {
      lines.push(`- 探究线｜${t.q}${t.notes ? '（' + t.notes + '）' : ''}`);
    });
  }
  (p && MQ.memCfg().core || []).filter(it => p && it.pid === p.id && !it.stale).slice(-6).forEach(it => {
    lines.push(`- ${it.k}｜${it.v}`);
  });
  return MQ.memCut(lines, MQ.MEM.projMax);
};

MQ.memHitBlock = function (p, q, pid) {
  if (!q) return { text: '', n: 0, chars: 0, cut: 0 };
  const items = MQ.memList(pid)
    .map(it => ({ it, s: MQ.memScore(it, q) }))
    .filter(x => x.s > 1.05)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map(x => x.it);
  return MQ.memCut(items.map(it => `- ${it.k}｜${it.v}`), MQ.MEM.hitMax);
};

MQ.memPrompt = function (p, q) {
  const pid = p ? p.id : '';
  const core = MQ.memCoreBlock(pid, q);
  const proj = MQ.memProjBlock(p);
  const hit = MQ.memHitBlock(p, q, pid);
  const parts = [];
  if (core.text) parts.push('【关于我】\n' + core.text);
  if (proj.text) parts.push('【这篇在探什么】\n' + proj.text);
  if (hit.text) parts.push('【相关旧事】\n' + hit.text);
  const text = parts.length ? '〔记忆 · 只作判断依据，不要复述，不要提「我记得」〕\n' + parts.join('\n') : '';
  const stats = {
    n: core.n + proj.n + hit.n,
    chars: core.chars + proj.chars + hit.chars,
    cut: core.cut + proj.cut + hit.cut,
    core: core.n, proj: proj.n, hit: hit.n
  };
  return { text, stats };
};

/* ---------- 抽取：让模型只回 JSON ---------- */
MQ.memSysPrompt = function () {
  return [
    '你是「墨栖」的记忆整理员。你的唯一职责：从材料里抽出值得长期记住的关于作者的事实与这篇作品的设定。',
    '只输出 JSON，不要 Markdown 围栏，不要解释。格式：',
    '{"facts":[{"k":"偏好","v":"句子要短，忌长定语","conf":0.8}],"project":{"intent":"","question":"","stance":""},"threads":[{"q":"想探的问题","status":"open"}]}',
    'k 只能用这些词：称呼 / 偏好 / 忌讳 / 长期目标 / 题材 / 人物 / 设定 / 否决方案 / 进度 / 其他。',
    '只写材料里明确支持的，不要推测。没有就返回空数组。facts 最多 6 条，每条 v 不超过 40 字。'
  ].join('\n');
};

MQ.memParseJson = function (raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {}
  try { return JSON.parse(t.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1')); } catch (e) {}
  return null;
};

MQ.memApply = function (p, data, src) {
  if (!data) return 0;
  let n = 0;
  (data.facts || []).forEach(f => {
    if (MQ.memAdd({ k: f.k, v: f.v, conf: f.conf == null ? .7 : f.conf, src, pid: p ? p.id : '' })) n++;
  });
  if (p && data.project) {
    const w = MQ.workOf(p);
    if (data.project.intent && !w.intent.why) w.intent.why = String(data.project.intent).slice(0, 120);
    if (data.project.question && !w.question) w.question = String(data.project.question).slice(0, 120);
    if (data.project.stance) w.stance = String(data.project.stance).slice(0, 120);
  }
  if (p && data.threads) {
    const w = MQ.workOf(p);
    (data.threads || []).forEach(t => {
      const q = String(t.q || '').trim();
      if (!q) return;
      if (w.threads.some(x => x.q === q)) return;
      w.threads.push({ id: uid('q'), q, status: t.status === 'done' ? 'done' : 'open', notes: '' });
    });
  }
  MQ.save();
  return n;
};

MQ.memDigest = async function (p, turns, src) {
  const m = MQ.memCfg();
  const known = m.core.slice(-24).map(it => `${it.k}：${it.v}`).join('\n') || '（空）';
  const body = turns || '';
  const raw = await MQ.aiChat({
    messages: [
      { role: 'system', content: MQ.memSysPrompt() },
      { role: 'user', content: `【已知】\n${known}\n\n【新材料】\n${String(body).slice(0, 3500)}\n\n请抽取需要长期记住的内容，只回 JSON。` }
    ],
    title: '整理记忆',
    temp: 0.2,
    maxTokens: 700
  });
  const data = MQ.memParseJson(raw);
  if (!data) return 0;
  return MQ.memApply(p, data, src || '材料');
};

/* 会话后静默整理：节流，失败不打扰 */
MQ.memAuto = function (p, force) {
  if (!p || !MQ.cfg().memory || MQ.cfg().memory.auto === false) return;
  const w = MQ.workOf(p);
  const now = nowTs();
  if (!force && now - (w.lastMem || 0) < MQ.MEM.autoGap) return;
  const log = (w.log || []).slice(-8);
  if (log.length < 4 && !force) return;
  w.lastMem = now;
  MQ.save();
  const body = log.map(m => (m.role === 'user' ? '作者：' : '伙伴：') + m.content).join('\n');
  MQ.memDigest(p, body, '对话').catch(() => {});
};

/* ---------- 记忆面板 ---------- */
MQ.memPanel = function () {
  const m = MQ.memCfg();
  const core = m.core.slice().sort((a, b) => MQ.memScore(b) - MQ.memScore(a));
  const pend = m.pending.slice().sort((a, b) => b.ts - a.ts);
  const pid = MQ.route.params && MQ.route.params.id;
  const st = MQ.memPrompt(MQ.project(pid), '');
  MQ.openSheet({
    title: '记忆',
    tall: true,
    body: `
      <div class="wk-membar">
        <span>本次会带上 <b>${st.stats.n}</b> 条 · 约 ${st.stats.chars} 字${st.stats.cut ? ` · 压掉 ${st.stats.cut} 条` : ''}</span>
        <button class="link-btn" id="memAddBtn">手动加一条</button>
      </div>
      ${core.length ? `<div class="set-group card" style="padding:4px 16px">${core.map(it => `
        <div class="mem-row" data-id="${it.id}">
          <div class="grow">
            <b>${esc(it.k)}</b><span>${esc(it.v)}</span>
            <em>${esc(it.src || '')} · ${MQ.timeAgo(it.upd || it.ts)}${it.pid ? ' · 仅本篇' : ''}</em>
          </div>
          <button class="icon-btn sm" data-edit="${it.id}" aria-label="改">${MQ.icon('pen')}</button>
        </div>`).join('')}</div>` : `<p class="hint">还没有记忆。和它聊几句，或导入旧稿让它先认识你。</p>`}

      ${pend.length ? `
      <div class="wk-sub">待你确认 <span class="count">${pend.length}</span></div>
      <div class="set-group card" style="padding:4px 16px">${pend.map(it => `
        <div class="mem-row pend">
          <div class="grow"><b>${esc(it.k)}</b><span>${esc(it.v)}</span><em>置信 ${Math.round((it.conf || .5) * 100)}% · 来自${esc(it.src || '材料')}</em></div>
          <button class="btn btn-ghost btn-xs" data-yes="${it.id}">记住</button>
          <button class="icon-btn sm" data-no="${it.id}" aria-label="丢弃">${MQ.icon('close')}</button>
        </div>`).join('')}</div>` : ''}

      <div class="wk-sub">冷启动</div>
      <div class="set-group card" style="padding:4px 16px">
        <button class="set-row" data-imp="proj"><div class="lab"><b>从我的作品导入</b><span>选几篇旧稿，让它先认识你的写法与设定</span></div>${MQ.icon('folder')}</button>
        <button class="set-row" data-imp="file"><div class="lab"><b>从本地文件导入</b><span>txt / md，最多 8 个</span></div>${MQ.icon('upload')}</button>
        <button class="set-row" data-imp="text"><div class="lab"><b>粘贴一段</b><span>人物设定、写作偏好、编辑要求都行</span></div>${MQ.icon('quote')}</button>
      </div>

      <div class="wk-sub">其它</div>
      <div class="set-group card" style="padding:4px 16px">
        <button class="set-row" data-imp="export"><div class="lab"><b>导出记忆</b><span>Markdown，可留档或搬到别处</span></div>${MQ.icon('download')}</button>
        <button class="set-row" data-imp="clear"><div class="lab"><b style="color:#C83838">清空全部记忆</b><span>不可恢复；不影响作品本身</span></div>${MQ.icon('trash')}</button>
      </div>
      <p class="hint" style="margin-top:12px">记忆只存在这台设备上。每条都可以改、可以删；删了它就不再提。</p>`,
    onMount(sheet) {
      $('#memAddBtn', sheet).addEventListener('click', () => MQ.memEditSheet(null));
      $$('[data-edit]', sheet).forEach(b => b.addEventListener('click', () => {
        const it = MQ.memCfg().core.find(x => x.id === b.dataset.edit);
        if (it) MQ.memEditSheet(it);
      }));
      $$('[data-yes]', sheet).forEach(b => b.addEventListener('click', () => {
        const m2 = MQ.memCfg();
        const it = m2.pending.find(x => x.id === b.dataset.yes);
        if (it) { m2.pending = m2.pending.filter(x => x.id !== it.id); it.conf = .8; it.ts = nowTs(); it.upd = nowTs(); m2.core.push(it); }
        MQ.save(); MQ.closeSheet(); setTimeout(MQ.memPanel, 160);
      }));
      $$('[data-no]', sheet).forEach(b => b.addEventListener('click', () => {
        MQ.memDel(b.dataset.no);
        MQ.closeSheet(); setTimeout(MQ.memPanel, 160);
      }));
      $$('[data-imp]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.imp;
        if (a === 'proj') MQ.memFromProjects();
        if (a === 'file') MQ.memFromFiles();
        if (a === 'text') MQ.memFromText();
        if (a === 'export') MQ.memExport();
        if (a === 'clear') {
          MQ.closeSheet();
          setTimeout(() => MQ.confirmSheet('清空全部记忆？', '作品与版本不会动，只是它不再记得你。', '清空', () => { MQ.memClear(); MQ.toast('记忆已清空'); }), 180);
        }
      }));
    }
  });
};

MQ.memEditSheet = function (it) {
  MQ.closeSheet();
  setTimeout(() => {
    MQ.openSheet({
      title: it ? '改这条记忆' : '加一条记忆',
      body: `
        <p class="field-label">类型</p>
        <input class="input" id="memK" value="${it ? esc(it.k) : ''}" placeholder="偏好 / 忌讳 / 人物 / 设定…" />
        <p class="field-label" style="margin-top:12px">内容</p>
        <textarea class="input" id="memV" rows="3" placeholder="例如：句子要短，忌长定语">${it ? esc(it.v) : ''}</textarea>
        <p class="hint" style="margin-top:10px">写得越具体，它用得越准。以后想让它忘掉这类内容，在列表里点“不再提及”。</p>`,
      foot: it
        ? `<button class="btn btn-ghost" id="memDel">删掉</button><button class="btn btn-primary grow" id="memSave">保存</button>`
        : `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="memSave">加上</button>`,
      onMount(sheet) {
        $('#memSave', sheet).addEventListener('click', () => {
          const k = $('#memK', sheet).value.trim();
          const v = $('#memV', sheet).value.trim();
          if (!k || !v) { MQ.toast('类型和内容都要填'); return; }
          if (it) MQ.memUpd(it.id, { k, v });
          else MQ.memAdd({ k, v, conf: 1, src: '手动' });
          MQ.closeSheet();
          MQ.toast('记住了');
          setTimeout(MQ.memPanel, 160);
        });
        const del = $('#memDel', sheet);
        if (del) del.addEventListener('click', () => {
          MQ.memDel(it.id); MQ.closeSheet(); setTimeout(MQ.memPanel, 160);
        });
      }
    });
  }, 180);
};

/* ---------- 冷启动：从作品 / 文件 / 粘贴 ---------- */
MQ.memFromProjects = function () {
  MQ.closeSheet();
  const list = MQ.store.projects.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  setTimeout(() => {
    MQ.openSheet({
      title: '从作品导入',
      body: `
        <p class="hint">选中的作品会被读一遍，抽出你的偏好、人物与设定。原文不会上传，只有节选发给你自己的模型。</p>
        <div class="set-group card" style="padding:4px 16px;margin-top:12px">
          ${list.map(p => `<label class="mem-row pick"><input type="checkbox" value="${p.id}" ${p.id === (MQ.route.params || {}).id ? 'checked' : ''}/><div class="grow"><b>${esc(p.title)}</b><span>${fmtNum(words(p.text))} 字 · ${MQ.timeAgo(p.updatedAt)}</span></div></label>`).join('') || '<p class="hint">还没有作品</p>'}
        </div>`,
      foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="memImpGo">读这几篇</button>`,
      onMount(sheet) {
        $('#memImpGo', sheet).addEventListener('click', () => {
          const ids = $$('input[type=checkbox]', sheet).filter(i => i.checked).map(i => i.value);
          if (!ids.length) { MQ.toast('先勾一篇'); return; }
          MQ.closeSheet();
          MQ.memImportRun(ids.map(id => {
            const p = MQ.project(id);
            return { name: p.title, text: p.text.slice(0, 3000), pid: p.id };
          }));
        });
      }
    });
  }, 180);
};

MQ.memFromFiles = function () {
  MQ.closeSheet();
  MQ.__pickFor = 'memory';
  try {
    if (window.Native && Native.pickStyleFiles) Native.pickStyleFiles();
    else MQ.toast('当前环境不能选文件');
  } catch (e) { MQ.toast('打不开文件选择器'); }
};

MQ.memFromText = function () {
  MQ.closeSheet();
  setTimeout(() => {
    MQ.openSheet({
      title: '粘贴一段',
      body: `<p class="hint">人物小传、世界观、你对自己的写作要求，都可以。一次不要超过 3000 字。</p>
        <textarea class="input" id="memPaste" rows="8" placeholder="例如：主角叫沈砚，说话短促，从不解释自己。我不喜欢形容词堆叠。" style="margin-top:12px"></textarea>`,
      foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="memPasteGo">读进去</button>`,
      onMount(sheet) {
        $('#memPasteGo', sheet).addEventListener('click', () => {
          const t = $('#memPaste', sheet).value.trim();
          if (t.length < 10) { MQ.toast('太短了，再写两句'); return; }
          MQ.closeSheet();
          MQ.memImportRun([{ name: '粘贴的一段', text: t.slice(0, 3000), pid: '' }]);
        });
      }
    });
  }, 180);
};

MQ.memImportRun = function (items) {
  if (!items || !items.length) return;
  if (!MQ.cfg().apiKey) { MQ.toast('先填 API Key'); MQ.nav('settings'); return; }
  MQ.toast(`正在读 ${items.length} 份材料…`, 3000);
  let done = 0, got = 0;
  const next = async () => {
    if (!items.length) {
      MQ.toast(got ? `记住了 ${got} 条` : '没抽到可记的东西', 2600);
      const m = MQ.memCfg();
      if (m.pending.length) MQ.toast(`${m.pending.length} 条置信不足，去记忆面板确认`, 3000);
      return;
    }
    const it = items.shift();
    try {
      const n = await MQ.memDigest(null, `【材料】${it.name}\n${it.text}`, it.name);
      got += n;
    } catch (e) {}
    done++;
    if (done < 8) next();
    else MQ.toast(`记住了 ${got} 条`, 2600);
  };
  next();
};

MQ.memExport = function () {
  const m = MQ.memCfg();
  const lines = ['# 墨栖 · 记忆', ''];
  if (m.core.length) {
    lines.push('## 长期');
    m.core.slice().sort((a, b) => MQ.memScore(b) - MQ.memScore(a)).forEach(it => {
      lines.push(`- ${it.k}｜${it.v}　（${it.src || ''}·${new Date(it.ts).toLocaleDateString()}）`);
    });
  }
  if (m.pending.length) {
    lines.push('', '## 待确认');
    m.pending.forEach(it => lines.push(`- ${it.k}｜${it.v}`));
  }
  if (!m.core.length && !m.pending.length) lines.push('（还没有记忆）');
  const stamp = new Date().toISOString().slice(0, 10);
  try {
    Native.exportFile(`墨栖记忆-${stamp}.md`, 'text/markdown', MQ.b64encodeUtf8(lines.join('\n')));
    MQ.toast('已导出到「下载/墨栖」');
  } catch (e) { MQ.toast('导出失败'); }
};

/* 接管“选文件”回调：文风库用同一个原生方法 */
(function hookPick() {
  const prev = window.__onStyleFiles;
  window.__onStyleFiles = function (json) {
    if (MQ.__pickFor === 'memory') {
      MQ.__pickFor = '';
      let files = [];
      try { files = JSON.parse(json) || []; } catch (e) {}
      if (!files.length) { MQ.toast('没读到文件'); return; }
      MQ.memImportRun(files.map(f => ({ name: f.name, text: String(f.text || '').slice(0, 3000) })));
      return;
    }
    if (typeof prev === 'function') return prev.apply(this, arguments);
  };
})();
