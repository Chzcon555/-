/* ============ 版本树 ============ */
MQ.renderTree = function (v, id) {
  const p = MQ.project(id);
  if (!p) { MQ.nav('home', {}, true); return; }
  const commits = (p.commits || []).map((c, i) => Object.assign({}, c, { _i: i }))
    .sort((a, b) => (b.ts - a.ts) || (b._i - a._i));
  const totalAdd = (p.commits || []).reduce((n, c) => n + (c.add || 0), 0);
  const totalDel = (p.commits || []).reduce((n, c) => n + (c.del || 0), 0);

  v.innerHTML = `
    <div class="ed-bar" style="padding-left:12px;padding-right:12px">
      <button class="icon-btn" id="trBack">${MQ.icon('back')}</button>
      <div class="ed-title"><b>版本树</b><span>${esc(p.title)}</span></div>
      <button class="icon-btn" id="trExport">${MQ.icon('download')}</button>
    </div>
    <div style="padding:0 18px">
      <div class="hero" style="padding:18px;border-radius:22px">
        <div class="hero-top">
          <div>
            <div class="hero-kicker">HISTORY · 全部修改</div>
            <div class="hero-title" style="font-size:19px">${commits.length} 个版本，一条线走下来</div>
            <p class="hero-desc">每次 AI 改写、每回手动保存都会留痕</p>
          </div>
          <div class="hero-go" style="width:38px;height:38px">${MQ.icon('tree')}</div>
        </div>
        <div class="hero-stats" style="margin-top:16px;gap:22px">
          <div class="hero-stat"><b style="font-size:17px">${commits.length}</b><span>版本</span></div>
          <div class="hero-stat"><b style="font-size:17px">+${totalAdd}</b><span>累计新增行</span></div>
          <div class="hero-stat"><b style="font-size:17px">${totalDel ? '-' + totalDel : '0'}</b><span>累计删改行</span></div>
        </div>
      </div>

      <div class="branchbar" style="margin-top:18px">
        <span class="branch on"><i></i>main</span>
        <span class="branch">${commits.length} commits</span>
        <div class="grow"></div>
        <button class="branch" id="trNow">回到当前</button>
      </div>

      <div class="tree">
        ${commits.map((c, i) => {
          const isHead = c.id === p.head;
          return `<div class="commit ${isHead ? 'head' : ''} ${c.actor === 'ai' ? 'ai' : ''}" data-c="${c.id}">
            <span class="node"></span>
            <div class="commit-card glass press">
              <div class="commit-top">
                <span class="actor ${c.actor}">${c.actor === 'ai' ? 'AI' : '你'}</span>
                <span>${MQ.timeAgo(c.ts)}</span>
                <div class="grow"></div>
                ${isHead ? '<span class="version-tag">当前</span>' : `<span>v${commits.length - i}</span>`}
              </div>
              <h4>${esc(c.msg || '修改')}</h4>
              <div class="row gap8">
                <span class="commit-stat"><span class="add">+${c.add || 0}</span>${c.del ? `<span class="del">-${c.del}</span>` : ''}</span>
                <div class="grow"></div>
                <span style="font-size:10.5px;color:var(--ink3);font-family:ui-monospace,monospace">${c.id.slice(-7)}</span>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>
      <p style="text-align:center;font-size:11px;color:var(--ink3);margin:6px 0 0">点任意版本：看全文、对比上一版、或恢复</p>
    </div>`;

  $('#trBack', v).addEventListener('click', () => MQ.nav('editor', { id }, true));
  $('#trExport', v).addEventListener('click', () => MQ.exportData([p]));
  $('#trNow', v).addEventListener('click', () => MQ.nav('editor', { id }, true));
  $$('[data-c]', v).forEach(el => el.addEventListener('click', () => {
    const c = MQ.commitOf(p, el.dataset.c);
    if (c) MQ.commitSheet(p, c);
  }));
};

MQ.commitSheet = function (p, c) {
  const idx = (p.commits || []).findIndex(x => x.id === c.id);
  const ver = idx + 1;
  const parent = MQ.commitOf(p, c.parent);
  MQ.openSheet({
    title: `版本 v${ver}`,
    tall: true,
    body: `
      <div class="card" style="padding:15px;margin-bottom:12px">
        <div class="commit-top"><span class="actor ${c.actor}">${c.actor === 'ai' ? 'AI' : '你'}</span>
          <span>${MQ.timeFull(c.ts)}</span><div class="grow"></div>
          <span style="font-family:ui-monospace,monospace">${c.id.slice(-7)}</span></div>
        <h4 style="margin:8px 0 6px;font-size:15px">${esc(c.msg || '修改')}</h4>
        <div class="commit-stat"><span class="add">+${c.add || 0} 行</span>${c.del ? `<span class="del">-${c.del} 行</span>` : ''}
          <span class="muted">· ${words(c.text)} 字</span></div>
        ${parent ? `<div style="font-size:10.5px;color:var(--ink3);margin-top:8px;font-family:ui-monospace,monospace">parent ${parent.id.slice(-7)}</div>` : '<div style="font-size:10.5px;color:var(--ink3);margin-top:8px">初始版本 · root</div>'}
      </div>
      <p class="field-label">与上一版的差异</p>
      ${parent ? MQ.diffHTML(parent.text, c.text) : '<p class="hint">这是第一个版本，没有可对比的内容。</p>'}
      <p class="field-label" style="margin-top:18px">这个版本的全文</p>
      <div style="font-size:14.5px;line-height:1.9;white-space:pre-wrap;background:#fff;border-radius:14px;padding:14px;border:1px solid var(--line);max-height:320px;overflow:auto">${esc(c.text)}</div>`,
    foot: `${c.id === p.head ? '<button class="btn btn-ghost" data-close>关闭</button>' : `<button class="btn btn-ghost" id="cRestore">${MQ.icon('restore')}恢复这一版</button>`}
      <button class="btn btn-primary grow" id="cUse">以此版继续写</button>`,
    onMount(sheet) {
      $('#cUse', sheet).addEventListener('click', () => {
        if (c.id !== p.head) MQ.commit(p, `从 v${ver} 续写`, 'you', c.text);
        MQ.closeSheet();
        MQ.nav('editor', { id: p.id }, true);
      });
      if ($('#cRestore', sheet)) $('#cRestore', sheet).addEventListener('click', () => {
        MQ.commit(p, `恢复到 v${ver}`, 'you', c.text);
        p.annotations.forEach(a => a.status = 'lost');
        p.annotations = [];
        MQ.save(true); MQ.closeSheet();
        MQ.toast('已恢复为 v' + ver + '，原版本仍保留');
        MQ.render();
      });
    }
  });
};
