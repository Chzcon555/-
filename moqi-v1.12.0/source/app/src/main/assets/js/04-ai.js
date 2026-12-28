/* ============ AI 层 ============ */
MQ.aiEndpoint = function (cfg) {
  let base = String(cfg.baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('还没有填写接口地址');
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v1$/i.test(base) || /\/api\/v3$/i.test(base) || /\/api\/paas\/v4$/i.test(base) || /\/v1beta$/i.test(base)) return base + '/chat/completions';
  return base + '/v1/chat/completions';
};

MQ.aiChat = function ({ messages, title, onDelta, onStatus, temp, maxTokens }) {
  const cfg = MQ.cfg();
  if (!cfg.apiKey) return Promise.reject(new Error('请先填写 API Key'));
  if (!cfg.model) return Promise.reject(new Error('请先选择模型'));
  let url;
  try { url = MQ.aiEndpoint(cfg); } catch (e) { return Promise.reject(e); }
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.apiKey };
  const body = {
    model: cfg.model,
    messages,
    stream: true,
    temperature: temp == null ? (Number(cfg.temp) || 0.8) : Number(temp),
    max_tokens: Number(maxTokens || cfg.maxTokens) || 2000
  };
  let id;
  try {
    id = Native.startTask(url, JSON.stringify(headers), JSON.stringify(body), title || '墨栖写作', true);
  } catch (e) {
    return Promise.reject(new Error('无法启动请求：' + e.message));
  }
  if (onStatus) onStatus('running', id);
  let last = '';
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const raw = Native.taskState(id);
        let st;
        try { st = JSON.parse(raw); } catch (e) { st = { status: 'error', error: '返回数据异常' }; }
        if (st.text && st.text !== last) { last = st.text; onDelta && onDelta(last); }
        if (st.status === 'done') {
          setTimeout(() => { try { Native.ackResult(id); } catch (e) {} }, 1500);
          return resolve(last);
        }
        if (st.status === 'error') {
          if (Date.now() - started < 2500 && /不存在|已结束/.test(String(st.error || ''))) { setTimeout(tick, 260); return; }
          return reject(new Error(MQ.friendlyError(st.error)));
        }
        if (Date.now() - started > 1000 * 60 * 12) { Native.cancelTask(id); return reject(new Error('等待超时，已停止')); }
        setTimeout(tick, 320);
      } catch (e) {
        setTimeout(tick, 800);
      }
    };
    tick();
  });
};

/* ---------- 文风 ---------- */
/* 样本与偏好的读取在 09-style.js（文风库），这里只负责拼进 system prompt。 */
MQ.sysPrompt = function () {
  const cfg = MQ.cfg();
  const parts = [cfg.system];
  const style = MQ.styleBlock();
  if (style) parts.push(style);
  if (!MQ.hasStyle()) parts.push('【文风基准】\n没有单独给样本文时，以这次发来的稿子本身的语感为准：它怎么说话，你就怎么说话，不要把它改成更「标准」的书面语。');
  parts.push('【底线】\n用中文写。不要用「首先 / 其次 / 总之 / 综上所述」这类套话，不要用感叹号堆情绪，不要解释你在做什么，不要输出 Markdown 符号。宁可留白，也不要把话说满。');
  return parts.join('\n\n');
};

/* ---------- 双 AI 研讨：写 → 审 → 改（可两轮） ---------- */
MQ.buildPipeline = function ({ messages, p, title }) {
  const cfg = MQ.cfg();
  const rounds = clamp(parseInt(cfg.reviewRounds, 10) || 1, 1, 2);
  const url = MQ.aiEndpoint(cfg);
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.apiKey };
  const writer = cfg.model;
  const critic = String(cfg.reviewModel || '').trim() || writer;
  const temp = Number(cfg.temp) || 0.8;
  const maxTok = Number(cfg.maxTokens) || 2000;
  const body = (m, msgs, t, mt) => JSON.stringify({
    model: m, messages: msgs, stream: true, temperature: t, max_tokens: mt
  });

  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  const taskDesc = lastUser ? lastUser.content : '';
  const ctx = p ? String(p.text || '').slice(-1800) : '';

  const stages = [];
  stages.push({ name: '初稿', url: url, headers: headers, body: body(writer, messages, temp, maxTok) });
  let draftIdx = 0;

  for (let r = 1; r <= rounds; r++) {
    const reviewMsgs = [
      { role: 'system', content: '你是一位苛刻、懂行的中文文学审稿编辑。你的任务不是重写，而是挑出这一稿真正的问题：哪里空、哪里假、哪里节奏塌了、哪里用词偷懒、哪里不像作者本人的语气。只说你确定的问题，不客套，不夸奖，不列优点。' },
      { role: 'user', content: `【作品】${title || ''}\n\n【上下文】\n${ctx || '（无）'}\n\n【待审这一稿】\n__OUT${draftIdx}__\n\n请输出 3-6 条具体意见，每条按这个格式：\n- 位置：引用原文半句\n- 问题：一句话说清\n- 改法：给一个可执行的方向，不要代写整段\n最后另起一行写：结论：可用 / 需修改` }
    ];
    const reviewIdx = stages.length;
    stages.push({ name: `审稿 ${r}`, url: url, headers: headers, body: body(critic, reviewMsgs, 0.25, 900) });

    const reviseMsgs = [
      { role: 'system', content: MQ.sysPrompt() },
      { role: 'user', content: `【我原本的要求】\n${taskDesc}\n\n【初稿】\n__OUT${draftIdx}__\n\n【审稿意见】\n__OUT${reviewIdx}__\n\n请按意见修订。正确的意见必须吸收；如果某条意见会破坏我的语感或原意，可以不采纳，但不要解释。只输出修订后的成稿正文，不要输出意见、标题说明或任何前后缀。` }
    ];
    draftIdx = stages.length;
    stages.push({ name: `修订 ${r}`, url: url, headers: headers, body: body(writer, reviseMsgs, temp, maxTok) });
  }
  return { stages: stages, finalIdx: draftIdx };
};

MQ.aiChain = function ({ stages, title, onStage, onDelta, onStatus }) {
  const cfg = MQ.cfg();
  if (!cfg.apiKey) return Promise.reject(new Error('请先填写 API Key'));
  let id;
  try { id = Native.startChain(JSON.stringify(stages), title || '墨栖写作'); }
  catch (e) { return Promise.reject(new Error('无法启动请求：' + e.message)); }
  if (onStatus) onStatus('running', id);

  let lastStage = -1, lastText = '';
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        const raw = Native.taskState(id);
        let st;
        try { st = JSON.parse(raw); } catch (e) { st = { status: 'error', error: '返回数据异常' }; }
        if (st.stage != null && st.stage !== lastStage && st.stage > 0) { lastStage = st.stage; onStage && onStage(st); }
        if (st.text && st.text !== lastText) { lastText = st.text; onDelta && onDelta(st.text, st); }        if (st.status === 'done') {
          setTimeout(() => { try { Native.ackResult(id); } catch (e) {} }, 1500);
          return resolve({ final: st.text || '', draft: st.draft || '', review: st.review || '', stages: stages.length });
        }
        if (st.status === 'error') {
          if (Date.now() - started < 2500 && /不存在|已结束/.test(String(st.error || ''))) { setTimeout(tick, 260); return; }
          return reject(new Error(MQ.friendlyError(st.error)));
        }
        if (Date.now() - started > 1000 * 60 * 15) { Native.cancelTask(id); return reject(new Error('等待超时，已停止')); }
        setTimeout(tick, 300);
      } catch (e) {
        setTimeout(tick, 800);
      }
    };
    tick();
  });
};

MQ.stageLabels = function () {
  const cfg = MQ.cfg();
  const rounds = clamp(parseInt(cfg.reviewRounds, 10) || 1, 1, 2);
  const labels = ['初稿'];
  if (cfg.review) {
    for (let r = 1; r <= rounds; r++) {
      labels.push(rounds > 1 ? '审稿 ' + r : '审稿');
      labels.push(rounds > 1 ? '修订 ' + r : '修订');
    }
  }
  return labels;
};

MQ.generate = function ({ messages, p, title, onStage, onDelta, onStatus }) {
  const cfg = MQ.cfg();
  if (!cfg.review) {
    if (onStage) onStage({ stage: 1, stages: 1, stageName: '初稿' });
    return MQ.aiChat({ messages: messages, title: title, onDelta: onDelta, onStatus: onStatus })
      .then(t => ({ final: t, draft: t, review: '', stages: 1 }));
  }
  const pipe = MQ.buildPipeline({ messages: messages, p: p, title: title });
  return MQ.aiChain({ stages: pipe.stages, title: title, onStage: onStage, onDelta: onDelta, onStatus: onStatus });
};

MQ.looksLikeDraft = function (t) {
  return /(续写|接着写|往下写|写一|写个|开头|结尾|润色|改写|修改|扩写|精简|删|重写|段落|正文|标题|大纲|人物|对话)/.test(String(t || ''));
};

MQ.friendlyError = function (e) {
  const s = String(e || '');
  if (/401|403|Unauthorized|invalid.*key/i.test(s)) return 'API Key 不对，或没有这个模型的权限';
  if (/404/.test(s)) return '接口地址或模型名不对（404）';
  if (/429/.test(s)) return '请求太频繁或额度用完了（429）';
  if (/timeout|timed out/i.test(s)) return '网络超时，换个网络再试';
  if (/ENOTFOUND|UnknownHost|无法解析/.test(s)) return '域名解析失败，检查接口地址';
  if (/400/.test(s)) return '请求被拒绝（400）：' + s.slice(0, 120);
  return s.slice(0, 160) || '请求失败';
};

MQ.docContext = function (p) {
  const cfg = MQ.cfg();
  const max = Math.max(1200, Number(cfg.contextChars) || 6000);
  const t = p.text || '';
  return t.length > max ? '（前文省略）\n' + t.slice(t.length - max) : t;
};

MQ.aiContinue = async function (p) {
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }
  const pn = MQ.openSheet({
    title: 'AI 续写',
    body: `<p class="field-label">接着写下去（可留空，直接续）</p>
      <textarea class="input" id="contHint" placeholder="例如：把视角切到老板，写他为什么把店名叫留白。"></textarea>
      <p class="hint">会把当前稿件的结尾一起发给模型，让它顺着你的语感写。</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="contGo">开始续写</button>`,
    onMount(sh) {
      $('#contGo', sh).addEventListener('click', () => {
        const hint = $('#contHint', sh).value.trim();
        MQ.closeSheet();
        setTimeout(() => MQ.continueRun(p, hint), 180);
      });
    }
  });
};

MQ.continueRun = async function (p, hint) {
  const cfg = MQ.cfg();
  const messages = [
    { role: 'system', content: MQ.sysPrompt() },
    { role: 'user', content: `这是我正在写的稿子：\n\n${MQ.docContext(p)}\n\n${hint ? '续写要求：' + hint + '\n\n' : ''}请从稿件结束的地方继续往下写 300-600 字。只输出续写的正文，不要重复已有内容，不要解释。` }
  ];
  MQ.chatRun(p, messages, 'AI 续写 · ' + p.title, hint ? '续写：' + hint : '接着往下写', { gen: true });
};

/* 聊天面板 ---------- */
MQ.openAiPanel = function (p) {
  const cfg = MQ.cfg();
  const modelLabel = (cfg.models.find(m => m.id === cfg.model) || {}).label || cfg.model || '未选模型';
  const sh = MQ.openSheet({
    title: 'AI 写作助手',
    tall: true,
    body: `<div class="model-pick" style="padding:0 0 6px">
        <span style="width:6px;height:6px;border-radius:50%;background:#2FB6A3"></span>
        <b id="aiModelName">${esc(modelLabel)}</b><span>·</span><span>${esc(cfg.provider)}</span>
        <div class="grow"></div>
        <button id="aiReviewToggle" class="rev-toggle ${cfg.review ? 'on' : ''}" title="生成后先交给审稿 AI">双 AI 审校</button>
        <button id="aiModelPick" style="font-size:11.5px;color:var(--brand);font-weight:600;margin-left:8px">切换</button>
      </div>
      <button class="style-chip" id="aiStylePick">
        ${MQ.icon('style')}<b id="aiStyleName">文风 · ${esc(MQ.styleName() || '未设置')}</b>
        <span>${MQ.hasStyle() ? '按这份样本写' : '还没有样本'}</span><em>换</em>
      </button>
      <div class="chat" id="chatList"></div>`,
    foot: `<div style="flex:1">
        <div class="quick" id="quickRow">
          <button data-q="continue">接着写</button>
          <button data-q="polish">润色这段</button>
          <button data-q="expand">再写细一点</button>
          <button data-q="tighten">删繁就简</button>
          <button data-q="open">起个开头</button>
          <button data-q="ending">换个结尾</button>
        </div>
        <div class="composer" style="border:0;background:transparent;padding:0">
          <textarea id="chatInput" rows="1" placeholder="和 AI 讨论这篇稿子…"></textarea>
          <button class="send" id="chatSend" aria-label="发送">${MQ.icon('send')}</button>
        </div>
      </div>`,
    onMount(sheet) {
      MQ.chatSheet = sheet;
      const list = $('#chatList', sheet);
      const paint = () => {
        list.innerHTML = (p.chat || []).map((m, i) => Object.assign({}, m, { idx: i })).slice(-40).map(m => MQ.msgHTML(m)).join('') ||
          `<div style="padding:10px 0 6px">
             <div style="text-align:center;color:var(--ink3);font-size:12.5px;line-height:1.8;margin-bottom:16px">
               问它怎么改，或让它接着写。<br>对话会留在这篇作品里。</div>
             ${[
               ['接着往下写 300 字', '续写一段，顺着现在的语气，不要总结。'],
               ['这段再具体一点', '把最近这段补上气味、光线和手上的动作。'],
               ['给我三个标题', '根据全文给三个标题，风格克制，不要煽情。']
             ].map((x, i) => `<button class="card press" data-seed="${i}" style="display:block;width:100%;text-align:left;padding:13px 15px;margin-bottom:9px;border-radius:16px">
                 <b style="font-size:13.5px;font-weight:600">${x[0]}</b>
                 <span style="display:block;font-size:11.5px;color:var(--ink3);margin-top:3px">${x[1]}</span></button>`).join('')}
           </div>`;
        bindActs();
        $$('[data-seed]', list).forEach(b => b.addEventListener('click', () => {
          const input = $('#chatInput');
          const map = ['顺着现在的语气接着往下写 300 字，不要总结。', '把最近这段写得更具体，补上气味、光线和手上的动作，别啰嗦。', '根据全文给三个标题，风格克制，不要煽情。'];
          if (input) { input.value = map[+b.dataset.seed] || ''; input.focus(); }
        }));
        list.scrollTop = list.scrollHeight;
      };
      const bindActs = () => {
        $$('[data-insert]', list).forEach(b => b.addEventListener('click', () => {
          const m = p.chat[+b.dataset.insert];
          if (!m) return;
          MQ.appendText(p, m.content);
          MQ.closeSheet();
        }));
        $$('[data-replace]', list).forEach(b => b.addEventListener('click', () => {
          const m = p.chat[+b.dataset.replace];
          if (!m) return;
          MQ.replaceAll(p, m.content);
          MQ.closeSheet();
        }));
        $$('[data-copy2]', list).forEach(b => b.addEventListener('click', () => {
          const m = p.chat[+b.dataset.copy2];
          Native.copy(m.content); MQ.toast('已复制');
        }));
        $$('[data-rev]', list).forEach(b => b.addEventListener('click', () => {
          const m = p.chat[+b.dataset.rev];
          if (!m) return;
          MQ.openSheet({
            title: '审稿意见',
            tall: true,
            body: `<p class="field-label">审稿人挑出的问题</p>
              <div class="rev-box">${esc(m.review || '（这条没有留下意见）')}</div>
              ${m.draft ? `<p class="field-label">初稿（提交审稿前）</p>
              <div class="rev-box" style="color:var(--ink3)">${esc(m.draft)}</div>` : ''}
              <p class="hint">终稿是写作 AI 按这些意见改过之后的版本。</p>`
          });
        }));
      };
      MQ._chatPaint = paint;
      paint();

      $('#aiModelPick', sheet).addEventListener('click', () => MQ.modelPickerSheet(p));
      const styleBtn = $('#aiStylePick', sheet);
      if (styleBtn) styleBtn.addEventListener('click', () => MQ.stylePickerSheet());
      const revBtn = $('#aiReviewToggle', sheet);
      if (revBtn) revBtn.addEventListener('click', () => {
        cfg.review = !cfg.review;
        revBtn.classList.toggle('on', cfg.review);
        MQ.save(true);
        MQ.toast(cfg.review ? '已开启：初稿先过审稿 AI 再给你' : '已关闭：生成完直接给你');
      });

      const input = $('#chatInput', sheet);
      const send = () => {
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        input.style.height = '44px';
        MQ.chatRun(p, null, '对话 · ' + p.title, text);
      };
      $('#chatSend', sheet).addEventListener('click', send);
      input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
      input.addEventListener('input', () => {
        input.style.height = '44px';
        input.style.height = Math.min(120, input.scrollHeight) + 'px';
      });
      $$('#quickRow button', sheet).forEach(b => b.addEventListener('click', () => {
        const q = b.dataset.q;
        if (q === 'continue') { MQ.closeSheet(); setTimeout(() => MQ.aiContinue(p), 180); return; }
        const map = {
          polish: '选一段，让我把它润色得更有画面感，不要改变原意。',
          expand: '把最近这段写得更细，补上动作、气味和光线，但别啰嗦。',
          tighten: '把最近这段删繁就简，砍掉三分之一的字，保留信息。',
          open: '给这篇稿子写三个不同的开头，各 80 字以内。',
          ending: '给这篇稿子写两个不同的结尾，各 120 字以内。'
        };
        input.value = map[q] || '';
        input.focus();
      }));
    }
  });
};

MQ.msgHTML = function (m, idx) {
  const isMe = m.role === 'user';
  const i = m.idx != null ? m.idx : '';
  const typing = !isMe && m.pending && !m.content;
  const stage = !isMe && m.pending ? `<div class="stage-line">${esc(m.stageName ? m.stageName + '…' : '思考中…')}</div>` : '';
  return `<div class="msg ${isMe ? 'me' : 'ai'}">
    <div class="who">${isMe ? '你' : 'AI'}</div>
    <div class="bubble">${typing ? '<span class="typing"><i></i><i></i><i></i></span>' : esc(m.content)}${stage}${!isMe && m.review && m.content && !m.pending ? '<div class="rev-line">双 AI 研讨 · 已过审</div>' : ''}${!isMe && m.content && !m.pending ? `
      <div class="acts">
        ${m.review ? `<button data-rev="${i}">审稿意见</button>` : ''}
        <button data-insert="${i}">追加到正文</button>
        <button data-replace="${i}">替换全文</button>
        <button data-copy2="${i}">复制</button>
      </div>` : ''}</div>
  </div>`;
};

MQ.chatRun = async function (p, messagesIn, title, userText, opts) {
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }
  p.chat = p.chat || [];
  if (userText) {
    p.chat.push({ role: 'user', content: userText, ts: nowTs() });
    MQ._chatPaint && MQ._chatPaint();
  }
  const idx = p.chat.length;
  p.chat.push({ role: 'assistant', content: '', ts: nowTs(), pending: true, stageName: cfg.review ? '初稿' : '' });
  MQ._chatPaint && MQ._chatPaint();
  const list = $('#chatList');
  const paintDraft = txt => {
    if (!list) return;
    const m = p.chat[idx];
    m.content = txt;
    const bubbles = $$('.msg.ai .bubble', list);
    const last = bubbles[bubbles.length - 1];
    if (last) {
      let out = last.querySelector('.ai-live');
      if (!out) {
        last.innerHTML = '<div class="ai-live"></div><div class="stage-line"></div>';
        out = last.querySelector('.ai-live');
      }
      out.textContent = txt;
      list.scrollTop = list.scrollHeight;
    }
  };
  const paintStage = st => {
    const m = p.chat[idx];
    m.stageName = st.stageName || '';
    if (!list) return;
    const lines = $$('.msg.ai .stage-line', list);
    const line = lines[lines.length - 1];
    if (line) line.textContent = st.stageName ? st.stageName + '…' : '思考中…';
    list.scrollTop = list.scrollHeight;
  };

  let messages;
  if (messagesIn) messages = messagesIn;
  else {
    const hist = p.chat.filter(m => m.content && !m.pending).slice(-9).map(m => ({ role: m.role, content: m.content }));
    messages = [
      { role: 'system', content: `${MQ.sysPrompt()}\n\n【当前稿件】\n${MQ.docContext(p)}` },
      ...hist
    ];
  }

  const useGen = !!(opts && opts.gen) || (!!userText && MQ.looksLikeDraft(userText));
  try {
    let res;
    if (useGen) {
      res = await MQ.generate({ messages: messages, p: p, title: title, onStage: paintStage, onDelta: paintDraft });
    } else {
      const t = await MQ.aiChat({ messages: messages, title: title, onDelta: paintDraft });
      res = { final: t, draft: '', review: '', stages: 1 };
    }
    const m = p.chat[idx];
    m.content = MQ.cleanAiText(res.final);
    m.draft = res.draft ? MQ.cleanAiText(res.draft) : '';
    m.review = res.review ? MQ.cleanAiText(res.review) : '';
    m.stageName = '';
    m.pending = false;
    MQ.save();
    if (MQ._chatPaint) MQ._chatPaint();
    if (!document.querySelector('#chatList')) {
      Native.notifyNow('墨栖 · AI 已写好', `${p.title}：${m.content.slice(0, 40)}…`);
    }
    return m.content;
  } catch (err) {
    const m = p.chat[idx];
    m.content = '⚠️ ' + MQ.friendlyError(err.message || err);
    m.pending = false;
    MQ.save();
    if (MQ._chatPaint) MQ._chatPaint();
    MQ.toast(MQ.friendlyError(err.message || err), 3000);
    throw err;
  }
};

MQ.appendText = function (p, text) {
  const t = MQ.cleanAiText(text);
  if (!t) return;
  const sep = p.text.trim() ? '\n\n' : '';
  MQ.commit(p, 'AI 续写', 'ai', p.text + sep + t);
  MQ.paintDoc(p);
  MQ.toast('已追加，可在版本树对比');
};
MQ.replaceAll = function (p, text) {
  const t = MQ.cleanAiText(text);
  if (!t) return;
  MQ.commit(p, 'AI 重写全文', 'ai', t);
  p.annotations = (p.annotations || []).filter(a => a.status !== 'open');
  MQ.paintDoc(p);
  MQ.toast('已替换全文');
};

MQ.modelPickerSheet = function (p) {
  const cfg = MQ.cfg();
  if (!cfg.models.length) { MQ.toast('还没有模型，去设置里加一个'); MQ.nav('settings'); return; }
  MQ.openSheet({
    title: '选择模型',
    body: `<div class="model-list" style="margin-top:4px">
      ${cfg.models.map(m => `<button class="model-tag ${m.id === cfg.model ? 'on' : ''}" data-m="${esc(m.id)}">${esc(m.label)}</button>`).join('')}
      </div>
      <p class="hint">模型和 Key 都在设置里管理。不同模型写出来的语气差别很大，重要稿子可以都试一试。</p>`,
    onMount(sheet) {
      $$('[data-m]', sheet).forEach(b => b.addEventListener('click', () => {
        cfg.model = b.dataset.m;
        MQ.save(true);
        const n = $('#aiModelName'); if (n) n.textContent = (cfg.models.find(m => m.id === cfg.model) || {}).label || cfg.model;
        MQ.closeSheet(); MQ.toast('已切换到 ' + cfg.model);
      }));
    }
  });
};

MQ.aiTest = async function () {
  const cfg = MQ.cfg();
  if (!cfg.apiKey) { MQ.toast('先填 API Key'); return; }
  const btn = $('#testBtn');
  if (btn) { btn.disabled = true; btn.textContent = '测试中…'; }
  try {
    const out = await MQ.aiChat({
      messages: [{ role: 'user', content: '只回复四个字：连接正常' }],
      title: '连接测试'
    });
    MQ.toast('连接成功：' + (out || '').slice(0, 20), 3000);
    const st = $('#testState'); if (st) { st.className = 'badge-ok'; st.textContent = '可用'; }
  } catch (e) {
    MQ.toast(MQ.friendlyError(e.message || e), 4000);
    const st = $('#testState'); if (st) { st.className = 'badge-warn'; st.textContent = '不可用'; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '测试连接'; }
  }
};
