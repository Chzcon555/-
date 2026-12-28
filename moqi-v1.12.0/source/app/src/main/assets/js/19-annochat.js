/* ============ 单处标注的 AI 对话（v1.11.0） ============
   点开一处标注，不用把整篇重发一遍：这里只谈这一段。
   模型被要求用 <改>…</改> 包住可直接替换的成稿，标签外的字算解释。
   点「替换这一处」就换掉这段引文，换完这条标注收工（与「插入到光标处」同一套规矩）。 */

MQ.ANC = null;

MQ.ancParse = function (raw) {
  const t = String(raw || '');
  const i = t.indexOf('<改>');
  if (i >= 0) {
    const j = t.indexOf('</改>', i);
    const body = j < 0 ? t.slice(i + 3) : t.slice(i + 3, j);
    const say = (t.slice(0, i) + (j < 0 ? '' : t.slice(j + 4))).replace(/^\s+|\s+$/g, '');
    return { say: say, rep: body.replace(/^\s+|\s+$/g, '') };
  }
  /* 模型没按格式来时的兜底：认「改：/ 替换为：」这种前缀 */
  const m = t.match(/^(?:改后|改写后|替换为|改成|改)\s*[：:]\s*([\s\S]+)$/);
  if (m) return { say: '', rep: m[1].replace(/^\s+|\s+$/g, '') };
  return { say: '', rep: t.replace(/^\s+|\s+$/g, '') };
};

MQ.ancCtx = function (p, a) {
  const t = String(p.text || '');
  const s = Math.max(0, a.start - 420), e = Math.min(t.length, a.end + 420);
  const head = t.slice(s, a.start).replace(/\s+$/, '');
  const tail = t.slice(a.end, e).replace(/^\s+/, '');
  return { head: head.slice(-260), tail: tail.slice(0, 260) };
};

MQ.ancSys = function () {
  return [
    '你在一篇中文作品里改一处被作者标出来的文字。',
    '需要给出替换文本时，必须用 <改> 和 </改> 包住，标签里只放能直接替换原文的成稿，不要引号、不要序号、不要 Markdown。',
    '标签外面可以写一到两句解释，但不能超过两行；不想解释就只给标签。',
    '默认保持原句的长度与语气；作者要求扩写、压缩、换语气时按作者说的做。',
    '只改这一处，别顺带改别的句子。',
    '示例：<改>巷子里的水退了，石缝还湿着。</改>'
  ].join('\n');
};

MQ.ancMessages = function (p, a) {
  const c = MQ.ancCtx(p, a);
  const intro = [
    '【作品】' + (p.title || '未命名'),
    '【这一处原文】\n' + a.quote,
    '',
    '【前后文】\n…' + c.head + '【这里】' + c.tail + '…'
  ];
  if (a.suggestion) intro.push('', '【作者对这一处的说明】' + a.suggestion);
  const msgs = [{ role: 'system', content: MQ.ancSys() }];
  msgs.push({ role: 'user', content: intro.join('\n') });
  (a.chat || []).forEach(m => {
    if (m.pending || !m.content) return;
    msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
  });
  return msgs;
};

/* ---------- 界面 ---------- */
MQ.ancMsgHTML = function (m, i) {
  const isMe = m.role === 'user';
  const v = isMe ? { say: m.content, rep: '' } : MQ.ancParse(m.content);
  const typing = !isMe && m.pending && !m.content;
  const rep = (!isMe && !m.pending && v.rep)
    ? `<div class="anc-rep">${esc(v.rep)}</div>
       <div class="anc-acts"><button class="btn-mini" data-use="${i}">替换这一处</button>
       <button class="btn-mini ghost" data-cp="${i}">复制</button></div>`
    : '';
  const say = v.say ? `<div class="anc-say">${esc(v.say)}</div>` : '';
  return `<div class="anc-m ${isMe ? 'me' : 'ai'}">
    <div class="anc-who">${isMe ? '你' : 'AI'}</div>
    <div class="anc-bub">${typing ? '<span class="typing"><i></i><i></i><i></i></span>' : say + rep}</div>
  </div>`;
};

MQ.ancPaint = function () {
  const box = $('#ancList'); const S = MQ.ANC;
  if (!box || !S) return;
  const a = S.a;
  box.innerHTML = (a.chat || []).map((m, i) => MQ.ancMsgHTML(m, i)).join('') ||
    `<div class="anc-empty">这一处 ${a.end - a.start} 字。<br>下面说怎么改，AI 只动这一段。</div>`;
  box.scrollTop = box.scrollHeight;
};

MQ.ancLive = function (idx, txt) {
  const box = $('#ancList'); if (!box) return;
  const nodes = $$('.anc-m.ai', box);
  const node = nodes[nodes.length - 1];
  if (!node) return;
  const v = MQ.ancParse(txt);
  let bub = node.querySelector('.anc-bub');
  if (!bub) return;
  bub.innerHTML = (v.say ? `<div class="anc-say">${esc(v.say)}</div>` : '') +
    (v.rep ? `<div class="anc-rep">${esc(v.rep)}</div>` : '') ||
    '<span class="typing"><i></i><i></i><i></i></span>';
  box.scrollTop = box.scrollHeight;
};

MQ.ancBusy = function (on) {
  const btn = $('#ancSend'), inp = $('#ancIn');
  if (btn) {
    btn.textContent = on ? '停' : '发送';
    btn.classList.toggle('stop', !!on);
  }
  if (inp) inp.disabled = !!on;
};

MQ.annoChatOpen = function (p, a) {
  if (!p || !a) return;
  const list = (MQ.route.name === 'desk' ? MQ.DESK_COLORS : null) || ANNO_COLORS;
  const col = list[a.color % list.length];
  const para = MQ.deskParaNo(p.text || '', a.start);
  a.chat = a.chat || [];
  MQ.ANC = { p: p, a: a, busy: false };

  MQ.openSheet({
    title: '和 AI 改这一处',
    tall: true,
    body: `
      <div class="anc-q" style="--c:${col.c}">
        <div class="anc-q-hd"><i style="background:${col.c}"></i><b>第 ${a.seq} 处 · ${col.name}</b>
          <span>正文第 ${para} 段 · ${a.end - a.start} 字</span></div>
        <div class="anc-q-t">${esc(a.quote)}</div>
        ${a.suggestion ? `<div class="anc-q-n">${esc(a.suggestion)}</div>` : ''}
      </div>
      <div class="anc-list" id="ancList"></div>`,
    foot: `<div class="anc-in">
        <input class="input" id="ancIn" placeholder="这一处怎么改？" enterkeyhint="send">
        <button class="btn btn-primary" id="ancSend">发送</button>
      </div>`,
    onMount(sheet) {
      MQ.ancPaint();
      const send = () => MQ.ancSend();
      $('#ancSend', sheet).addEventListener('click', () => {
        if (MQ.ANC && MQ.ANC.busy) { MQ.ancCancel(); return; }
        send();
      });
      const inp = $('#ancIn', sheet);
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!MQ.ANC.busy) send(); }
      });
      $('#ancList', sheet).addEventListener('click', e => {
        const u = e.target.closest('[data-use]');
        if (u) { MQ.ancUse(+u.dataset.use); return; }
        const c = e.target.closest('[data-cp]');
        if (c) {
          const m = MQ.ANC.a.chat[+c.dataset.cp];
          const v = MQ.ancParse(m.content);
          Native.copy(v.rep || v.say || '');
          MQ.toast('已复制');
        }
      });
      setTimeout(() => { try { inp.focus(); } catch (e) {} }, 320);
    }
  });
};

MQ.ancSend = async function () {
  const S = MQ.ANC;
  if (!S || S.busy) return;
  const p = S.p, a = S.a;
  const inp = $('#ancIn');
  const text = inp ? inp.value.trim() : '';
  if (!text && !(a.chat || []).length) { MQ.toast('先说一句想怎么改'); return; }
  if (!MQ.cfg().apiKey) { MQ.closeSheet(); MQ.toast('先去设置里填 API Key'); MQ.nav('settings'); return; }

  a.chat = a.chat || [];
  if (text) a.chat.push({ role: 'user', content: text, ts: nowTs() });
  const idx = a.chat.length;
  a.chat.push({ role: 'assistant', content: '', pending: true, ts: nowTs() });
  if (inp) inp.value = '';
  MQ.ancPaint();
  S.busy = true; MQ.ancBusy(true);
  MQ.ancTask = null;

  try {
    const out = await MQ.aiChat({
      messages: MQ.ancMessages(p, a),
      title: '改这一处',
      temp: 0.75,
      maxTokens: 900,
      onStatus: (st, id) => { MQ.ancTask = id; },
      onDelta: txt => {
        a.chat[idx].content = txt;
        MQ.ancLive(idx, txt);
      }
    });
    a.chat[idx].content = (out || '').trim() || '这次没写出来，换个说法再试一次。';
    a.chat[idx].pending = false;
    MQ.save();
  } catch (e) {
    a.chat[idx].content = '出错了：' + (e && e.message ? e.message : '请求失败');
    a.chat[idx].pending = false;
    a.chat[idx].error = true;
  }
  S.busy = false;
  MQ.ancTask = null;
  MQ.ancBusy(false);
  if (MQ.ANC === S) MQ.ancPaint();
};

MQ.ancCancel = function () {
  if (MQ.ancTask) { try { Native.cancelTask(MQ.ancTask); } catch (e) {} }
  MQ.ancTask = null;
};

MQ.ancUse = function (i) {
  const S = MQ.ANC; if (!S) return;
  const m = (S.a.chat || [])[i];
  if (!m) return;
  const v = MQ.ancParse(m.content);
  const body = v.rep || v.say;
  if (!body) return;
  const p = S.p, a = S.a;
  const okDone = MQ.annoApply(p, a, body);
  if (!okDone) { MQ.toast('这一处已经变了，刷新一下再试'); return; }
  MQ.closeSheet();
  MQ.annoRepaint(p);
  MQ.toast('已替换这一处 · 这条标注收工');
};

/* 把 AI 写好的文字换到标注盖住的那一段；换完这条标注就清掉，别的标注按长度顺移 */
MQ.annoApply = function (p, a, text) {
  if (!p || !a) return false;
  const body = String(text || '');
  if (!body.trim()) return false;
  const s = a.start, e = a.end;
  if (typeof s !== 'number' || typeof e !== 'number' || s < 0 || e > p.text.length || e <= s) return false;
  const next = p.text.slice(0, s) + body + p.text.slice(e);
  if (next === p.text) return false;
  const delta = body.length - (e - s);
  (p.annotations || []).forEach(x => {
    if (x.id === a.id) return;
    if (x.start >= e) { x.start += delta; x.end += delta; }
    else if (x.end > s) { x.end = Math.max(x.start + 1, x.end + delta); }
  });
  p.annotations = (p.annotations || []).filter(x => x.id !== a.id);
  if (MQ.deskState && MQ.deskState.annoAt === a.id) MQ.deskState.annoAt = '';
  MQ.commit(p, 'AI 改这一处', 'ai', next);
  return true;
};

MQ.annoRepaint = function (p) {
  if (!p) return;
  if (MQ.route.name === 'desk' && MQ.deskState && MQ.deskState.pid === p.id) MQ.deskDoc();
  else if (MQ.route.name === 'editor' && MQ.route.params && MQ.route.params.id === p.id) MQ.paintDoc(p);
};

/* 两个标注面板共用的一行入口 */
MQ.annoChatEntry = function (p, a) {
  return `<button class="anc-open" data-anc="${a.id}">${MQ.icon('spark')}<b>和 AI 单独改这一处</b><span>只改这一段，聊到满意再替换</span></button>`;
};
