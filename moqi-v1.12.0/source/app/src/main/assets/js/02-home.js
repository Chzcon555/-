/* ============ 首页 ============ */
MQ.greeting = function () {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  if (h < 23) return '晚上好';
  return '夜深了';
};

MQ.renderHome = function (v) {
  const s = MQ.cfg();
  const list = MQ.store.projects.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const total = list.reduce((n, p) => n + words(p.text), 0);
  const commits = list.reduce((n, p) => n + (p.commits || []).length, 0);
  const latest = list[0];
  const results = MQ.pendingResults();

  v.innerHTML = `
    <div class="topbar">
      <div class="brand">
        <div class="brand-mark">墨</div>
        <div>
          <div class="brand-name">墨栖</div>
          <div class="brand-sub">私人 AI 写作台</div>
        </div>
      </div>
      <div class="grow"></div>
      <button class="avatar press" id="toSet" aria-label="设置">${MQ.icon('gear')}</button>
    </div>

    <div class="hello">
      <h1>${MQ.greeting()}，<br><em>${list.length ? '接着上次的思路' : '写下第一句话'}</em></h1>
      <p>${list.length ? `已有 ${list.length} 篇作品 · ${fmtNum(total)} 字 · ${commits} 个版本` : '你的文字只存在这台设备上'}</p>
    </div>

    ${results.length ? `
    <div class="banner press" id="bgResult">
      <div class="ic">${MQ.icon('bell')}</div>
      <div class="grow"><b>${results.length} 个后台任务已完成</b><span>离开应用后写好的内容，已替你收好</span></div>
      ${MQ.icon('chevron')}
    </div>` : ''}

    ${!s.apiKey ? `
    <div class="banner press" id="needKey" style="background:linear-gradient(135deg,rgba(255,186,110,.18),rgba(255,236,200,.28));border-color:rgba(255,255,255,.9)">
      <div class="ic" style="color:#B4700E">${MQ.icon('key')}</div>
      <div class="grow"><b>还差一步：填入 API Key</b><span>支持 OpenAI / DeepSeek / Kimi / 智谱 / 豆包</span></div>
      ${MQ.icon('chevron')}
    </div>` : ''}

    <div class="hero press" id="heroCard">
      <div class="hero-top">
        <div>
          <div class="hero-kicker">${latest ? 'CURRENT · 正在写' : 'WELCOME · 欢迎'}</div>
          <div class="hero-title">${latest ? esc(latest.title) : '把想法，写成作品'}</div>
          <p class="hero-desc">${latest ? esc(MQ.excerpt(latest.text, 42, latest.title)) : '划一段话，写下你的修改建议，剩下的交给 AI'}</p>
        </div>
        <div class="hero-go">${MQ.icon('arrow')}</div>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><b>${latest ? fmtNum(words(latest.text)) : 0}</b><span>字数</span></div>
        <div class="hero-stat"><b>${latest ? MQ.annoCount(latest) : 0}</b><span>待改批注</span></div>
        <div class="hero-stat"><b>${latest ? (latest.commits || []).length : 0}</b><span>版本</span></div>
      </div>
    </div>

    <div class="row gap8" style="margin-top:14px">
      <button class="card press grow" id="qNew" style="height:60px;display:flex;align-items:center;gap:10px;padding:0 14px">
        <span style="width:32px;height:32px;border-radius:11px;background:var(--brand-soft);color:var(--brand);display:grid;place-items:center">${MQ.icon('plus')}</span>
        <span style="font-size:13px;font-weight:600">新建</span>
      </button>
      <button class="card press grow" id="qImport" style="height:60px;display:flex;align-items:center;gap:10px;padding:0 14px">
        <span style="width:32px;height:32px;border-radius:11px;background:#E9F8F4;color:#16806C;display:grid;place-items:center">${MQ.icon('upload')}</span>
        <span style="font-size:13px;font-weight:600">导入</span>
      </button>
      <button class="card press grow" id="qExport" style="height:60px;display:flex;align-items:center;gap:10px;padding:0 14px">
        <span style="width:32px;height:32px;border-radius:11px;background:#FFF1E8;color:#C56A38;display:grid;place-items:center">${MQ.icon('download')}</span>
        <span style="font-size:13px;font-weight:600">导出</span>
      </button>
    </div>

    <button class="dk-entry press" id="qDesk">
      <div class="dk-entry-l">
        <span class="dk-entry-k">WORKBENCH</span>
        <b>工作台</b>
        <span class="dk-entry-d">素材 · 对话 · 正文，三栏一起摆开</span>
      </div>
      <span class="dk-entry-go">${MQ.icon('arrow')}</span>
    </button>

    <div class="tool-grid">
      <button class="tool-card card press" id="qProof">
        <span class="tool-ico" style="background:linear-gradient(135deg,#E9F7F2,#DDF3FF);color:#16806C">${MQ.icon('mic')}</span>
        <b>语音修正</b>
        <span>错字 · 标点 · 名词统一</span>
      </button>
      <button class="tool-card card press" id="qStyle">
        <span class="tool-ico" style="background:linear-gradient(135deg,#F2EEFF,#FFEFF6);color:#6156C9">${MQ.icon('style')}</span>
        <b>我的文风</b>
        <span>${MQ.styleList().length ? `当前 · ${esc(MQ.styleName() || '未命名')}` : '上传旧稿，让它学你的语感'}</span>
      </button>
    </div>

    <div class="section-head">
      <h2>我的作品<span class="count">${list.length}</span></h2>
      <button class="link-btn" id="sortHint">按最近修改</button>
    </div>
    <div id="projList"></div>
  `;

  const wrap = $('#projList', v);
  if (!list.length) {
    wrap.innerHTML = MQ.emptyHTML('pen', '还没有作品', '新建一篇，或从别处导入备份。文字只保存在本机。', '新建第一篇', 'emptyNew');
    $('#emptyNew').addEventListener('click', MQ.newProjectSheet);
  } else {
    wrap.innerHTML = list.map(p => {
      const open = MQ.annoCount(p);
      return `<article class="proj glass press" data-id="${p.id}">
        <div class="proj-cover"><i></i><i></i><i></i><i></i></div>
        <div class="grow" style="min-width:0">
          <div class="proj-hd"><h3 class="ellipsis">${esc(p.title)}</h3>${open ? `<span class="pill anno">${open} 条批注</span>` : ''}</div>
          <p class="excerpt">${esc(MQ.excerpt(p.text, 60, p.title))}</p>
          <div class="proj-meta">
            <span>${fmtNum(words(p.text))} 字</span><i class="dot"></i>
            <span>${(p.commits || []).length} 版本</span><i class="dot"></i>
            <span>${MQ.timeAgo(p.updatedAt)}</span>
          </div>
        </div>
        <button class="icon-btn" data-more="${p.id}" aria-label="更多" style="margin:-6px -6px 0 0">${MQ.icon('more')}</button>
      </article>`;
    }).join('');
    $$('.proj', wrap).forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('[data-more]')) return;
        MQ.nav('editor', { id: card.dataset.id });
      });
    });
    $$('[data-more]', wrap).forEach(b => b.addEventListener('click', () => MQ.projectMenu(b.dataset.more)));
  }

  $('#toSet').addEventListener('click', () => MQ.nav('settings'));
  $('#heroCard').addEventListener('click', () => latest ? MQ.nav('editor', { id: latest.id }) : MQ.newProjectSheet());
  $('#qNew').addEventListener('click', MQ.newProjectSheet);
  $('#qImport').addEventListener('click', MQ.importData);
  $('#qExport').addEventListener('click', () => MQ.exportSheet());
  if ($('#needKey')) $('#needKey').addEventListener('click', () => MQ.nav('settings'));
  $('#qProof').addEventListener('click', () => MQ.nav('proof'));
  $('#qStyle').addEventListener('click', () => MQ.styleManagerSheet());
  $('#qDesk').addEventListener('click', () => MQ.deskOpen());
  if ($('#bgResult')) $('#bgResult').addEventListener('click', MQ.showResults);
  $('#tabCreate').onclick = MQ.newProjectSheet;
};

MQ.excerpt = function (t, n, title) {
  let s = String(t || '').replace(/^#+\s*/gm, '').replace(/^>\s*/gm, '').replace(/\n+/g, ' ').trim();
  if (title && s.indexOf(title) === 0) s = s.slice(title.length).trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
};

MQ.newProjectSheet = function () {
  const tpl = [
    { id: 'blank', name: '空白', text: '' },
    { id: 'essay', name: '随笔', text: '# 标题\n\n从这里开始写。\n' },
    { id: 'story', name: '小说', text: '# 第一章\n\n人物走进来的时候，屋子里还亮着灯。\n' },
    { id: 'outline', name: '大纲', text: '# 故事大纲\n\n## 一句话\n\n## 人物\n\n- \n\n## 三幕\n\n1. \n2. \n3. \n' }
  ];
  let pick = 'blank';
  MQ.openSheet({
    title: '新建作品',
    body: `
      <p class="field-label">作品名</p>
      <input class="input" id="npTitle" placeholder="例如：雨停在第七天" maxlength="40" autocomplete="off">
      <p class="field-label" style="margin-top:16px">从什么开始</p>
      <div class="quick" style="padding-bottom:2px">
        ${tpl.map((t, i) => `<button data-tpl="${t.id}" class="${i === 0 ? 'on' : ''}" style="${i === 0 ? 'background:linear-gradient(135deg,#615DDD,#8B7BF5);color:#fff' : ''}">${t.name}</button>`).join('')}
      </div>
      <p class="hint">新建后会自动记录第一个版本，之后每次修改都能在「版本树」里翻回去。</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="npOk">创建并开始写</button>`,
    onMount(sheet) {
      const input = $('#npTitle', sheet);
      setTimeout(() => input.focus(), 260);
      $$('[data-tpl]', sheet).forEach(b => b.addEventListener('click', () => {
        pick = b.dataset.tpl;
        $$('[data-tpl]', sheet).forEach(x => { x.className = ''; x.style.background = ''; x.style.color = ''; });
        b.className = 'on'; b.style.background = 'linear-gradient(135deg,#615DDD,#8B7BF5)'; b.style.color = '#fff';
      }));
      const create = () => {
        const title = input.value.trim() || '未命名作品';
        const text = tpl.find(t => t.id === pick).text;
        const p = {
          id: uid('p'), title, text, createdAt: nowTs(), updatedAt: nowTs(),
          annotations: [], commits: [], head: null, chat: []
        };
        MQ.commit(p, '新建作品', 'you', text);
        MQ.store.projects.unshift(p);
        MQ.save(true);
        MQ.closeSheet();
        MQ.nav('editor', { id: p.id });
        setTimeout(() => MQ.toast('已创建，划一段话试试批注'), 400);
      };
      $('#npOk', sheet).addEventListener('click', create);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') create(); });
    }
  });
};

MQ.projectMenu = function (id) {
  const p = MQ.project(id); if (!p) return;
  MQ.openSheet({
    title: p.title,
    body: `
      <div class="set-group card" style="padding:4px 16px">
        <button class="set-row" style="width:100%;text-align:left" data-act="rename">
          <div class="lab"><b>重命名</b><span>只改标题，不影响内容与版本</span></div>${MQ.icon('pen')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-act="tree">
          <div class="lab"><b>版本树</b><span>${(p.commits || []).length} 个版本可回溯</span></div>${MQ.icon('tree')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-act="share">
          <div class="lab"><b>分享到微信</b><span>不用先复制，直接发正文</span></div>${MQ.icon('share')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-act="export">
          <div class="lab"><b>导出这一篇</b><span>JSON 备份，含批注与全部版本</span></div>${MQ.icon('download')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-act="del">
          <div class="lab"><b style="color:#C83838">删除作品</b><span>连同版本记录一起删除，不可恢复</span></div>${MQ.icon('trash')}
        </button>
      </div>`,
    onMount(sheet) {
      $$('[data-act]', sheet).forEach(b => b.addEventListener('click', () => {
        const act = b.dataset.act;
        MQ.closeSheet();
        if (act === 'tree') MQ.nav('tree', { id });
        if (act === 'export') MQ.exportData([p]);
        if (act === 'share') setTimeout(() => MQ.shareSheet(p), 220);
        if (act === 'rename') setTimeout(() => MQ.renameSheet(p), 220);
        if (act === 'del') setTimeout(() => MQ.confirmDelete(p), 220);
      }));
    }
  });
};

MQ.renameSheet = function (p) {
  MQ.openSheet({
    title: '重命名',
    body: `<input class="input" id="rnInput" maxlength="40" value="${esc(p.title)}">`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="rnOk">保存</button>`,
    onMount(sheet) {
      const i = $('#rnInput', sheet); i.focus(); i.select();
      $('#rnOk', sheet).addEventListener('click', () => {
        const t = i.value.trim() || p.title;
        const old = p.title;
        p.title = t;
        const first = (p.text || '').split('\n')[0];
        if (/^#\s+/.test(first) && first.replace(/^#\s+/, '').trim() === old.trim()) {
          MQ.commit(p, '重命名作品', 'you', '# ' + t + p.text.slice(first.length));
        } else {
          p.updatedAt = nowTs(); MQ.save(true);
        }
        MQ.closeSheet(); MQ.render(); MQ.toast('已重命名');
      });
    }
  });
};

MQ.confirmDelete = function (p) {
  MQ.openSheet({
    title: '删除作品',
    body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2)">「${esc(p.title)}」的正文、批注和 ${(p.commits || []).length} 个版本都会被删除，无法恢复。</p>
      <p class="hint">如果只是想清理列表，建议先导出备份。</p>`,
    foot: `<button class="btn btn-ghost" data-close>先留着</button><button class="btn btn-danger grow" id="delOk">确认删除</button>`,
    onMount(sheet) {
      $('#delOk', sheet).addEventListener('click', () => {
        MQ.store.projects = MQ.store.projects.filter(x => x.id !== p.id);
        MQ.draftClear(p.id, 'ed'); MQ.draftClear(p.id, 'desk');   // 别让草稿留在存储里没主
        MQ.save(true); MQ.closeSheet(); MQ.render(); MQ.toast('已删除');
      });
    }
  });
};

/* ---------- 导入导出 ---------- */
function b64encodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}
function b64decodeUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
MQ.b64encodeUtf8 = b64encodeUtf8;

MQ.exportData = function (projects) {
  const payload = {
    app: 'moqi', v: 1, exportedAt: nowTs(),
    projects: projects || MQ.store.projects
  };
  const json = JSON.stringify(payload, null, 2);
  const name = `墨栖-${(projects && projects.length === 1) ? projects[0].title : '全部作品'}-${new Date().toISOString().slice(0, 10)}.json`;
  const res = Native.exportFile(name, 'application/json', b64encodeUtf8(json));
  MQ.closeSheet();
  MQ.toast(res || '已导出到「下载/墨栖」', 2600);
};

MQ.exportDoc = function (p, fmt) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const safe = (p.title || '未命名').replace(/[\\/:*?"<>|]/g, '_');
  if (fmt === 'json') { MQ.exportData([p]); return; }
  let text = p.text || '';
  if (fmt === 'md') {
    if (!/^#\s/.test(text.trim())) text = `# ${p.title}\n\n` + text;
    Native.exportFile(`${safe}-${stamp}.md`, 'text/markdown', b64encodeUtf8(text));
  } else {
    text = text.replace(/^#{1,3}\s*/gm, '').replace(/^>\s?/gm, '').replace(/^[-*]\s+/gm, '· ');
    Native.exportFile(`${safe}-${stamp}.txt`, 'text/plain', b64encodeUtf8(text));
  }
  MQ.closeSheet();
  MQ.toast('已导出到「下载/墨栖」', 2600);
};

MQ.exportSheet = function (projects) {
  const one = projects && projects.length === 1 ? projects[0] : null;
  MQ.openSheet({
    title: '导出',
    body: `
      <p class="hint" style="margin:0 0 6px">文字只在本机。备份文件含正文、批注与完整版本树，换设备可原样导入。</p>
      <div class="set-group card" style="padding:4px 16px;margin-top:12px">
        <button class="set-row" style="width:100%;text-align:left" data-ex="json">
          <div class="lab"><b>完整备份（JSON）</b><span>${one ? '这一篇' : '全部 ' + MQ.store.projects.length + ' 篇'} · 含批注和 ${one ? (one.commits || []).length : '全部'} 个版本</span></div>${MQ.icon('download')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-ex="md" ${one ? '' : 'disabled style="opacity:.45"'}>
          <div class="lab"><b>正文（Markdown）</b><span>${one ? '带标题层级，可直接发到公众号/博客' : '先打开某一篇再导出'}</span></div>${MQ.icon('download')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-ex="wx" ${one ? '' : 'disabled style="opacity:.45"'}>
          <div class="lab"><b>分享到微信</b><span>${one ? '直接调起微信，长文自动分段' : '先打开某一篇再分享'}</span></div>${MQ.icon('share')}
        </button>
        <button class="set-row" style="width:100%;text-align:left" data-ex="txt" ${one ? '' : 'disabled style="opacity:.45"'}>
          <div class="lab"><b>纯文本（TXT）</b><span>去掉标记，只有文字</span></div>${MQ.icon('download')}
        </button>
      </div>
      <p class="hint">导出位置：系统「下载 / 墨栖」文件夹，可用任意网盘备份。</p>`,
    onMount(sheet) {
      $$('[data-ex]', sheet).forEach(b => b.addEventListener('click', () => {
        if (b.hasAttribute('disabled')) return;
        const f = b.dataset.ex;
        if (f === 'json') MQ.exportData(one ? [one] : null);
        else if (f === 'wx' && one) { MQ.closeSheet(); setTimeout(() => MQ.shareSheet(one), 200); }
        else if (one) MQ.exportDoc(one, f);
      }));
    }
  });
};

MQ.importData = function () {
  if (window.Native && window.Native.pickFile) Native.pickFile();
  else MQ.toast('当前环境不支持选择文件');
};

MQ.onImportText = function (name, text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { MQ.toast('文件格式不对，不是墨栖的备份'); return; }
  const incoming = Array.isArray(data) ? data : (data.projects || null);
  if (!incoming || !Array.isArray(incoming)) { MQ.toast('没有找到作品数据'); return; }
  const clean = incoming.filter(p => p && typeof p.text === 'string').map(p => ({
    id: p.id || uid('p'),
    title: p.title || '导入的作品',
    text: p.text,
    createdAt: p.createdAt || nowTs(),
    updatedAt: p.updatedAt || nowTs(),
    annotations: (p.annotations || []).filter(a => a && typeof a.start === 'number'),
    commits: p.commits && p.commits.length ? p.commits : [{ id: uid('c'), parent: null, actor: 'you', msg: '导入', text: p.text, ts: nowTs(), add: words(p.text), del: 0 }],
    head: p.head || (p.commits && p.commits[p.commits.length - 1] && p.commits[p.commits.length - 1].id),
    chat: p.chat || []
  }));
  if (!clean.length) { MQ.toast('备份里没有可导入的作品'); return; }
  MQ.openSheet({
    title: '发现 ' + clean.length + ' 篇作品',
    body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2)">来自文件「${esc(name)}」。</p>
      <div class="set-group card" style="padding:4px 16px;margin-top:12px">
        ${clean.slice(0, 6).map(p => `<div class="set-row"><div class="lab"><b>${esc(p.title)}</b><span>${fmtNum(words(p.text))} 字 · ${(p.commits || []).length} 个版本</span></div></div>`).join('')}
      </div>
      <p class="hint">同名作品会作为新的副本导入，不会覆盖现有内容。</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="impOk">导入</button>`,
    onMount(sheet) {
      $('#impOk', sheet).addEventListener('click', () => {
        const exist = new Set(MQ.store.projects.map(p => p.id));
        clean.forEach(p => {
          if (exist.has(p.id)) { p.id = uid('p'); p.title = p.title + '（副本）'; }
          MQ.store.projects.unshift(p);
        });
        MQ.save(true); MQ.closeSheet(); MQ.render(); MQ.toast('已导入 ' + clean.length + ' 篇');
      });
    }
  });
};

/* ---------- 后台任务结果 ---------- */
MQ.pendingResults = function () {
  try { return JSON.parse(Native.listResults() || '[]'); } catch (e) { return []; }
};
MQ.showResults = function () {
  const rs = MQ.pendingResults();
  if (!rs.length) { MQ.toast('没有待处理的后台结果'); return; }
  MQ.openSheet({
    title: '后台完成的写作',
    body: rs.map(r => `
      <div class="card" style="padding:14px;margin-bottom:10px">
        <div class="commit-top"><span class="actor ai">AI</span><span>${esc(MQ.timeFull(r.ts || nowTs()))}</span></div>
        <h4 style="margin:7px 0 8px;font-size:14px">${esc(r.title || '写作任务')}</h4>
        <div style="font-size:13.5px;line-height:1.8;color:var(--ink2);max-height:160px;overflow:hidden">${esc((r.text || '').slice(0, 240))}${(r.text || '').length > 240 ? '…' : ''}</div>
        <div class="row gap8" style="margin-top:12px">
          <button class="btn btn-ghost btn-sm" data-view="${r.id}">查看全文</button>
          <button class="btn btn-ghost btn-sm" data-ack="${r.id}">知道了</button>
        </div>
      </div>`).join(''),
    onMount(sheet) {
      $$('[data-view]', sheet).forEach(b => b.addEventListener('click', () => {
        const r = rs.find(x => x.id === b.dataset.view);
        MQ.closeSheet();
        setTimeout(() => MQ.resultSheet(r), 200);
      }));
      $$('[data-ack]', sheet).forEach(b => b.addEventListener('click', () => {
        Native.ackResult(b.dataset.ack); MQ.closeSheet(); MQ.render();
      }));
    }
  });
};
MQ.resultSheet = function (r) {
  if (!r) return;
  MQ.openSheet({
    title: r.title || '后台结果',
    tall: true,
    body: `<div style="font-size:15.5px;line-height:1.9;white-space:pre-wrap">${esc(r.text || '')}</div>`,
    foot: `<button class="btn btn-ghost" id="rcCopy">复制</button><button class="btn btn-primary grow" id="rcSave">存入新作品</button>`,
    onMount(sheet) {
      $('#rcCopy', sheet).addEventListener('click', () => { Native.copy(r.text || ''); MQ.toast('已复制'); });
      $('#rcSave', sheet).addEventListener('click', () => {
        const p = { id: uid('p'), title: (r.title || '后台写作').replace(/^AI\s*·\s*/, ''), text: r.text || '', createdAt: nowTs(), updatedAt: nowTs(), annotations: [], commits: [], head: null, chat: [] };
        MQ.commit(p, '来自后台任务', 'ai', p.text);
        MQ.store.projects.unshift(p); MQ.save(true);
        Native.ackResult(r.id); MQ.closeSheet(); MQ.nav('editor', { id: p.id });
      });
    }
  });
};
