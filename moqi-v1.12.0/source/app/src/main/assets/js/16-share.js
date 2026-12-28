/* ============ 分享 ============ */
/* 微信没有开放公开的 Intent 接口，但系统分享（ACTION_SEND + text/plain）它能接：
 * 指定包名 com.tencent.mm 就直接进「发送给」面板，不再过一层系统选择器。
 * 一条文本微信大约收 2400 字，超过就分段，一段一段发，别硬塞后被截断。 */

MQ.SHARE_SEG = 2400;
MQ.SHARE_WX = 'com.tencent.mm';

/* 按段落切，尽量不在句子中间断开 */
MQ.shareParts = function (text, seg) {
  const S = Math.max(400, parseInt(seg, 10) || MQ.SHARE_SEG);
  const src = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
  if (!src) return [];
  if (src.length <= S) return [src];

  /* 单行特别长时也别从句子中间劈开：优先落在句末标点上 */
  const cutAt = (line, S) => {
    const head = line.slice(0, S);
    const m = head.match(/[。！？…；」』）】\n][^。！？…；」』）】\n]*$/);
    if (m && m.index > S * 0.6) return m.index + 1;
    return S;
  };

  const out = [];
  let buf = '';
  const flush = () => {
    const t = buf.replace(/^\n+|\n+$/g, '').trim();
    if (t) out.push(t);
    buf = '';
  };

  src.split('\n').forEach(raw => {
    let line = raw;
    while (line.length > S) {
      const room = S - buf.length - (buf ? 1 : 0);
      if (room > 120) {
        buf += (buf ? '\n' : '') + line.slice(0, room);
        line = line.slice(room);
      }
      flush();
      if (line.length > S) {
        const cut = cutAt(line, S);
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (!line.trim()) { buf += '\n'; return; }
    if (buf.length + 1 + line.length > S) flush();
    buf += (buf ? '\n' : '') + line;
  });
  flush();
  return out;
};

/* 低层：真正把文本交出去。pkg 为空就走系统选择器 */
MQ.shareText = function (text, title, pkg) {
  const t = String(text == null ? '' : text);
  if (!t.trim()) { MQ.toast('没有可分享的正文'); return 'empty'; }
  try {
    if (window.Native && window.Native.shareText) {
      window.Native.shareText(t, title || '', pkg || '');
      return 'native';
    }
  } catch (e) {}
  if (navigator.share) {
    try { navigator.share({ title: title || '', text: t }).catch(() => {}); return 'web'; } catch (e) {}
  }
  try { navigator.clipboard.writeText(t); } catch (e) {}
  MQ.toast('当前环境不能直接调起应用，已复制全文', 2600);
  return 'copy';
};

MQ.shareToWeChat = function (text, title) {
  return MQ.shareText(text, title, MQ.SHARE_WX);
};

/* 分享面板 */
MQ.shareSheet = function (p) {
  if (!p) return;
  const text = p.text || '';
  const parts = MQ.shareParts(text);
  const long = parts.length > 1;

  MQ.openSheet({
    title: '分享',
    body: `
      <div class="sh-hd">
        <b>${esc(p.title || '未命名')}</b>
        <span>${fmtNum(words(text))} 字${long ? ` · 微信分 ${parts.length} 段发` : ''}</span>
      </div>
      <div class="set-group card" style="padding:4px 16px;margin-top:14px">
        <button class="set-row" style="width:100%;text-align:left" data-sh="wx">
          <div class="lab"><b>微信好友</b><span>${long ? `太长，拆成 ${parts.length} 段，一段一段发` : '直接调起微信的「发送给」面板'}</span></div>
          <span class="sh-ic wx">${MQ.icon('wechat')}</span>
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-sh="more">
          <div class="lab"><b>更多应用</b><span>QQ、邮件、备忘录……交给系统选择</span></div>
          <span class="sh-ic">${MQ.icon('share')}</span>
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-sh="copy">
          <div class="lab"><b>复制全文</b><span>粘到哪儿都由你</span></div>
          <span class="sh-ic">${MQ.icon('copy')}</span>
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-sh="file">
          <div class="lab"><b>存成 TXT</b><span>落到「下载 / 墨栖」，适合整篇发</span></div>
          <span class="sh-ic">${MQ.icon('download')}</span>
        </button>
      </div>
      <p class="hint" style="line-height:1.75">微信只收纯文字，排版（标题、引号里的空行）会被抹平。${long ? '分段发送时，每段都是独立的文字消息。' : ''}</p>`,
    onMount(sheet) {
      $$('[data-sh]', sheet).forEach(b => b.addEventListener('click', () => {
        const a = b.dataset.sh;
        if (a === 'wx') {
          if (long) { MQ.closeSheet(); setTimeout(() => MQ.sharePartsSheet(p), 200); return; }
          MQ.closeSheet();
          MQ.shareToWeChat(text, p.title);
          return;
        }
        if (a === 'more') { MQ.closeSheet(); MQ.shareText(text, p.title, ''); return; }
        if (a === 'copy') { MQ.closeSheet(); Native.copy(text); MQ.toast('全文已复制'); return; }
        if (a === 'file') { MQ.closeSheet(); MQ.exportDoc(p, 'txt'); return; }
      }));
    }
  });
};

/* 长文分段发：发一段、回墨栖、再发下一段。已发过的打勾，关掉面板也会记得 */
MQ.sharePartsSheet = function (p) {
  const parts = MQ.shareParts(p.text || '');
  if (parts.length <= 1) { MQ.shareToWeChat(parts[0] || '', p.title); return; }
  const sent = MQ._shSent || (MQ._shSent = {});
  const key = p.id || 'x';
  const mark = sent[key] || (sent[key] = {});
  const n = parts.length;

  MQ.openSheet({
    title: `分段发到微信（${n} 段）`,
    body: `
      <p class="hint" style="margin:0 0 4px;line-height:1.75">一条微信大约收 2400 字，这篇拆成 ${n} 段。发完一段从微信退回墨栖，再点下一段。</p>
      <div class="card st-list" style="margin-top:12px;padding:0 16px">
        ${parts.map((t, i) => `
          <button class="st-row sh-part" data-part="${i}">
            <span class="st-ck sh-no ${mark[i] ? 'on' : ''}">${mark[i] ? MQ.icon('check') : (i + 1)}</span>
            <div class="lab"><b>第 ${i + 1} 段</b><span>${fmtNum(words(t))} 字 · ${esc(MQ.excerpt(t, 18))}</span></div>
            <span class="st-size">${mark[i] ? '已发' : '发送'}</span>
          </button>`).join('')}
      </div>
      <p class="hint" style="margin-top:12px">全部发完，记得回到对话里检查一下顺序。整篇一次性发也可以用「存成 TXT」。</p>`,
    foot: `<button class="btn btn-ghost" data-close>关闭</button><button class="btn btn-primary grow" id="shRestart">从头开始</button>`,
    onMount(sheet) {
      $$('.sh-part', sheet).forEach(row => row.addEventListener('click', () => {
        const i = +row.dataset.part;
        const title = `${p.title || '未命名'}（${i + 1}/${n}）`;
        MQ.shareToWeChat(parts[i], title);
        mark[i] = true;
        const ck = row.querySelector('.st-ck');
        ck.classList.add('on');
        ck.innerHTML = MQ.icon('check');
        const sz = row.querySelector('.st-size');
        if (sz) sz.textContent = '已发';
      }));
      const rs = $('#shRestart', sheet);
      if (rs) rs.addEventListener('click', () => {
        Object.keys(mark).forEach(k => delete mark[k]);
        $$('.sh-part', sheet).forEach((row, i) => {
          const ck = row.querySelector('.st-ck');
          ck.classList.remove('on');
          ck.textContent = String(i + 1);
          const sz = row.querySelector('.st-size');
          if (sz) sz.textContent = '发送';
        });
        MQ.toast('进度已重置');
      });
    }
  });
};
