/* ============ 设置 ============ */
MQ.PRESETS = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'] },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
  moonshot: { name: 'Kimi / 月之暗面', base: 'https://api.moonshot.cn/v1', models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-latest'] },
  zhipu: { name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus', 'glm-4-flash', 'glm-4.5'] },
  ark: { name: '豆包 / 火山方舟', base: 'https://ark.cn-beijing.volces.com/api/v3', models: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k-250115'] },
  silicon: { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'] },
  custom: { name: '自定义 / 中转', base: '', models: [] }
};

MQ.renderSettings = function (v) {
  const cfg = MQ.cfg();
  const info = Native.info();
  const curStyle = MQ.activeStyle();
  const styleFiles = (curStyle && curStyle.files) || [];
  const styleChars = styleFiles.reduce((n, f) => n + words(f.text), 0);
  const styleValid = MQ.stylePack(3000).chars;
  v.innerHTML = `
    <div class="topbar">
      <div class="brand"><div class="brand-mark" style="background:linear-gradient(135deg,#4A476F,#7A72B8)">设</div>
        <div><div class="brand-name">设置</div><div class="brand-sub">接口、模型与数据</div></div></div>
      <div class="grow"></div>
      <button class="btn btn-ghost btn-sm" id="setDone">完成</button>
    </div>

    <div class="set-title">AI 服务</div>
    <div class="set-card card">
      <p class="field-label">服务商</p>
      <select class="input" id="sProvider">
        ${Object.keys(MQ.PRESETS).map(k => `<option value="${k}" ${cfg.provider === k ? 'selected' : ''}>${MQ.PRESETS[k].name}</option>`).join('')}
      </select>

      <p class="field-label">接口地址（可填第三方中转）</p>
      <input class="input" id="sBase" value="${esc(cfg.baseUrl)}" placeholder="https://api.deepseek.com/v1" autocomplete="off" spellcheck="false">
      <p class="hint">填到 /v1 即可，程序会自动补 /chat/completions；已经是完整地址也认。</p>

      <p class="field-label">API Key</p>
      <div class="keyline">
        <input class="input" id="sKey" type="text" value="${esc(cfg.apiKey)}" placeholder="sk-…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        <button class="mini" id="sEye" aria-label="隐藏">${MQ.icon('eye')}</button>
      </div>
      <p class="hint">明文显示，方便长按复制粘贴。只保存在本机应用私有目录，不会上传到任何服务器。</p>

      <p class="field-label" style="margin-top:16px">模型</p>
      <div class="model-list" id="sModels">
        ${cfg.models.map(m => `<button class="model-tag ${m.id === cfg.model ? 'on' : ''}" data-mid="${esc(m.id)}">
          ${esc(m.label || m.id)}<span class="x" data-del="${esc(m.id)}">×</span></button>`).join('') || '<span class="muted" style="font-size:12px">还没有模型，下面加一个</span>'}
      </div>
      <div class="keyline" style="margin-top:10px">
        <input class="input" id="sNewModel" placeholder="模型名，例如 deepseek-chat" autocomplete="off" spellcheck="false">
        <button class="mini" id="sAddModel" aria-label="添加">${MQ.icon('plus')}</button>
      </div>
      <p class="hint">模型名要和接口方的完全一致。点标签切换当前模型，点 × 删除。</p>

      <div class="row gap8" style="margin-top:14px">
        <button class="btn btn-ghost grow" id="testBtn" style="height:44px">测试连接</button>
        <span id="testState" class="badge-warn">未测试</span>
      </div>
    </div>

    <div class="set-title">生成参数</div>
    <div class="set-card card">
      <div class="row"><p class="field-label" style="margin:0">温度 <span id="tempVal" style="color:var(--brand)">${Number(cfg.temp).toFixed(2)}</span></p>
        <div class="grow"></div><span class="hint" style="margin:0">越高越放得开</span></div>
      <input type="range" class="slider" id="sTemp" min="0" max="1.5" step="0.05" value="${cfg.temp}">

      <p class="field-label" style="margin-top:8px">单次最多生成（tokens）</p>
      <input class="input" id="sMax" type="number" inputmode="numeric" min="256" max="32000" step="128" value="${cfg.maxTokens}">
      <p class="hint">长文续写建议 3000 以上；模型上限以服务商为准。</p>

      <p class="field-label" style="margin-top:16px">带上的上下文长度（字）</p>
      <input class="input" id="sCtx" type="number" inputmode="numeric" min="1200" max="60000" step="500" value="${cfg.contextChars}">
      <p class="hint">每次请求会把稿件结尾这么多字一起发过去。</p>

      <p class="field-label" style="margin-top:16px">写作人格（System Prompt）</p>
      <textarea class="input" id="sSys" rows="5" style="min-height:120px">${esc(cfg.system)}</textarea>
      <p class="hint">这是 AI 的底色。想让它更像你的文风，可以把你自己的一段文字贴进来让它模仿。</p>
    </div>

    <div class="set-title">交稿前审校</div>
    <div class="set-card card">
      <div class="set-row" style="padding-top:0">
        <div class="lab"><b>双 AI 研讨后再交稿</b><span>初稿先交给审稿 AI 挑问题，写作 AI 改完才给你</span></div>
        <div class="switch ${cfg.review ? 'on' : ''}" id="swReview"></div>
      </div>
      <p class="field-label">审稿模型（与写作模型同一服务商）</p>
      <select class="input" id="sReviewModel">
        <option value="">与写作模型相同</option>
        ${cfg.models.map(m => `<option value="${esc(m.id)}" ${cfg.reviewModel === m.id ? 'selected' : ''}>${esc(m.label || m.id)}</option>`).join('')}
      </select>
      <p class="field-label">研讨轮次</p>
      <div class="seg" id="sRounds">
        <button data-r="1" class="${(parseInt(cfg.reviewRounds, 10) || 1) === 1 ? 'on' : ''}">1 轮</button>
        <button data-r="2" class="${(parseInt(cfg.reviewRounds, 10) || 1) === 2 ? 'on' : ''}">2 轮</button>
      </div>
      <p class="hint">审稿 AI 只挑问题、不代写；写作 AI 按意见改完才算交稿。两轮更稳，但请求次数翻倍、更慢。</p>
    </div>

    <div class="set-title">我的文风</div>
    <div class="set-card card">
      <div class="row gap8">
        <div class="grow">
          <b style="font-size:14px">${curStyle ? esc(curStyle.name || '未命名文风') : '还没有文风样本'}</b>
          <p class="hint" style="margin:3px 0 0">${curStyle
            ? `${styleFiles.length} 份样本 · ${fmtNum(styleChars)} 字${styleChars > styleValid ? ' · 注入时按比例节选' : ''}`
            : '上传几篇你满意的旧稿，AI 会照着你的语感写，而不是照着通用书面语'}</p>
        </div>
        <button class="btn btn-ghost btn-sm" id="styleManage">${curStyle ? '管理' : '去创建'}</button>
      </div>
      ${(cfg.styles || []).length ? `<div class="pf-choice" style="margin-top:12px">
        ${cfg.styles.map(s => `<button class="${s.id === (curStyle || {}).id ? 'on' : ''}" data-style="${s.id}">${esc(s.name || '未命名')}</button>`).join('')}
        <button data-style="__new">+ 新建</button>
      </div>` : ''}
      <p class="hint">每份文风带自己的写作偏好，可以按题材分开存、随手切换。样本与偏好都只在本机。</p>
    </div>

    <div class="set-title">后台与提醒</div>
    <div class="set-card card" style="padding:0 16px">
      <div class="set-row">
        <div class="lab"><b>离开应用后继续生成</b><span>请求由系统前台服务执行，锁屏也会跑完</span></div>
        <span class="badge-ok">始终开启</span>
      </div>
      <div class="set-row">
        <div class="lab"><b>通知权限</b><span>Android 13 以上需要允许通知</span></div>
        <button class="btn btn-ghost btn-sm" id="notiPerm">去开启</button>
      </div>
    </div>

    <div class="set-title">写作</div>
    <div class="set-card card" style="padding:0 16px">
      <button class="set-row" style="width:100%;text-align:left" id="dMemory">
        <div class="lab"><b>写作记忆</b><span>它记住的偏好与忌讳，可改可删</span></div>${MQ.icon('info')}
      </button>
      <button class="set-row" style="width:100%;text-align:left" id="dSources">
        <div class="lab"><b>素材库</b><span>${(cfg.desk && cfg.desk.sources ? cfg.desk.sources.length : 0)} 份 · 工作台左栏</span></div>${MQ.icon('folder')}
      </button>
    </div>

    <div class="set-title">数据</div>
    <div class="set-card card" style="padding:0 16px">
      <button class="set-row" style="width:100%;text-align:left" id="dExport">
        <div class="lab"><b>导出全部作品</b><span>JSON 备份，含批注与版本树</span></div>${MQ.icon('download')}
      </button>
      <button class="set-row" style="width:100%;text-align:left" id="dImport">
        <div class="lab"><b>从备份导入</b><span>同名作品会作为副本，不覆盖</span></div>${MQ.icon('upload')}
      </button>
      <button class="set-row" style="width:100%;text-align:left" id="dStorage">
        <div class="lab"><b>存储与清理</b><span>已用 ${MQ.fmtSize(MQ.storageTotal())} · ${MQ.store.projects.length} 篇作品，可逐项清理</span></div>${MQ.icon('db')}
      </button>
    </div>

    <div class="set-title">关于</div>
    <div class="set-card card" style="padding:0 16px">
      <div class="set-row"><div class="lab"><b>墨栖 MoQi</b><span>私人 AI 写作台 · 完全本地存储</span></div><span class="badge-ok">v${esc(info.version || '1.0.0')}</span></div>
      <div class="set-row"><div class="lab"><b>数据与隐私</b><span>正文只在本机；请求直接发往你填的接口，不经过任何中间服务器</span></div>${MQ.icon('info')}</div>
      <button class="set-row" style="width:100%;text-align:left" id="dHelp"><div class="lab"><b>使用说明</b><span>四步上手：填 Key、划线、改写、回溯</span></div>${MQ.icon('chevron')}</button>
    </div>
    <p style="text-align:center;font-size:11px;color:var(--ink3);margin:18px 0 4px">墨栖 · 写给愿意改到第七稿的人</p>
  `;

  const saveCfg = () => {
    cfg.provider = $('#sProvider', v).value;
    cfg.baseUrl = $('#sBase', v).value.trim();
    cfg.apiKey = $('#sKey', v).value.trim();
    cfg.temp = parseFloat($('#sTemp', v).value);
    cfg.maxTokens = clamp(parseInt($('#sMax', v).value) || 2600, 256, 32000);
    cfg.contextChars = clamp(parseInt($('#sCtx', v).value) || 6000, 1200, 60000);
    cfg.system = $('#sSys', v).value;
    cfg.reviewModel = $('#sReviewModel', v).value;
    MQ.save(true);
  };

  $('#sProvider', v).addEventListener('change', () => {
    const key = $('#sProvider', v).value;
    const ps = MQ.PRESETS[key];
    if (ps.base) $('#sBase', v).value = ps.base;
    if (ps.models.length) {
      const map = new Map(cfg.models.map(m => [m.id, m]));
      ps.models.forEach(id => { if (!map.has(id)) map.set(id, { id, label: id }); });
      cfg.models = Array.from(map.values());
      cfg.model = ps.models[0];
      MQ.save(true);
      $('#sModels', v).outerHTML = modelListHTML(cfg);
      bindModels();
    }
    saveCfg();
  });

  const modelListHTML = c => `<div class="model-list" id="sModels">${c.models.map(m => `<button class="model-tag ${m.id === c.model ? 'on' : ''}" data-mid="${esc(m.id)}">${esc(m.label || m.id)}<span class="x" data-del="${esc(m.id)}">×</span></button>`).join('') || '<span class="muted" style="font-size:12px">还没有模型，下面加一个</span>'}</div>`;

  const bindModels = () => {
    $$('#sModels [data-mid]', v).forEach(b => b.addEventListener('click', e => {
      if (e.target.dataset.del) {
        e.stopPropagation();
        cfg.models = cfg.models.filter(m => m.id !== e.target.dataset.del);
        if (cfg.model === e.target.dataset.del) cfg.model = (cfg.models[0] || {}).id || '';
        MQ.save(true);
        const el = $('#sModels', v);
        el.outerHTML = modelListHTML(cfg);
        bindModels();
        return;
      }
      cfg.model = b.dataset.mid;
      MQ.save(true);
      $$('#sModels .model-tag', v).forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      MQ.toast('当前模型：' + cfg.model);
    }));
  };
  bindModels();

  $('#sAddModel', v).addEventListener('click', () => {
    const input = $('#sNewModel', v);
    const id = input.value.trim();
    if (!id) return;
    if (cfg.models.some(m => m.id === id)) { MQ.toast('已经有这个模型了'); return; }
    cfg.models.push({ id, label: id });
    if (!cfg.model) cfg.model = id;
    input.value = '';
    MQ.save(true);
    const el = $('#sModels', v);
    el.outerHTML = modelListHTML(cfg);
    bindModels();
    MQ.toast('已添加 ' + id);
  });
  $('#sNewModel', v).addEventListener('keydown', e => { if (e.key === 'Enter') $('#sAddModel', v).click(); });

  $('#sEye', v).addEventListener('click', () => {
    const k = $('#sKey', v);
    const hide = k.type === 'text';
    k.type = hide ? 'password' : 'text';
    $('#sEye', v).innerHTML = MQ.icon(hide ? 'eyeoff' : 'eye');
    $('#sEye', v).setAttribute('aria-label', hide ? '显示' : '隐藏');
  });

  $('#swReview', v).addEventListener('click', e => {
    cfg.review = !cfg.review;
    e.currentTarget.classList.toggle('on', cfg.review);
    MQ.save(true);
    MQ.toast(cfg.review ? '已开启双 AI 研讨' : '已关闭：生成完直接交稿');
  });

  $('#sReviewModel', v).addEventListener('change', saveCfg);

  $$('#sRounds button', v).forEach(b => b.addEventListener('click', () => {
    cfg.reviewRounds = parseInt(b.dataset.r, 10) || 1;
    $$('#sRounds button', v).forEach(x => x.classList.toggle('on', x === b));
    MQ.save(true);
  }));

  $('#styleManage', v).addEventListener('click', () => {    if ((MQ.cfg().styles || []).length) MQ.styleManagerSheet();
    else MQ.newStyle();
  });
  $$('[data-style]', v).forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.style;
    if (id === '__new') { MQ.newStyle(); return; }
    MQ.cfg().styleId = id;
    MQ.save(true);
    MQ.render();
    MQ.toast('已切换使用「' + MQ.styleName() + '」');
  }));

  $('#sTemp', v).addEventListener('input', e => { $('#tempVal', v).textContent = (+e.target.value).toFixed(2); saveCfg(); });
  ['#sBase', '#sKey', '#sMax', '#sCtx', '#sSys'].forEach(sel => { const el = $(sel, v); if (el) el.addEventListener('change', saveCfg); });

  $('#testBtn', v).addEventListener('click', () => { saveCfg(); MQ.aiTest(); });

  $('#notiPerm', v).addEventListener('click', () => {
    if (window.Native && window.Native.requestNoti) window.Native.requestNoti();
    else MQ.toast('当前环境无需设置');
  });

  $('#setDone', v).addEventListener('click', () => {
    saveCfg();
    MQ.nav('home');
    MQ.toast(MQ.cfg().apiKey ? '配置已保存' : '还没填 API Key');
  });
  $('#dMemory', v).addEventListener('click', () => MQ.memPanel && MQ.memPanel());
  $('#dSources', v).addEventListener('click', MQ.deskSourceManager);
  $('#dHelp', v).addEventListener('click', MQ.showHelp);
  $('#dExport', v).addEventListener('click', () => MQ.exportData(null));
  $('#dImport', v).addEventListener('click', MQ.importData);
  $('#dStorage', v).addEventListener('click', () => {
    saveCfg();
    MQ.nav('storage');
  });
};
