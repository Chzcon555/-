/* ============ 启动 ============ */
(function init() {
  MQ.load();
  if (!MQ.store.projects.length) MQ.seedProject();

  // 从原生回来的回调
  window.__onImport = function (name, text) { MQ.onImportText(name, text || ''); };
  window.__onToast = function (msg) { MQ.toast(msg); };
  window.__onExport = function (path) { MQ.toast(path || '已导出', 2600); };
  window.__onPerm = function (granted) { MQ.toast(granted ? '通知已开启' : '通知被拒绝，后台完成时不会提醒'); };
  window.__onVoice = function (text) { if (MQ.proofAppend) MQ.proofAppend(text); };
  window.__onVoiceFail = function (why) {
    const map = {
      denied: '没有拿到麦克风权限：系统设置 → 应用 → 墨栖 → 权限 → 麦克风，打开后再点语音输入',
      unavailable: '这台设备没有可用的语音识别服务，请用输入法键盘上的麦克风键',
      empty: '没听清，再说一次（说完停顿一秒）',
      canceled: '语音输入已取消'
    };
    let msg = map[why];
    if (!msg && String(why).indexOf('error:') === 0) {
      msg = '语音识别失败（' + String(why).slice(6) + '），可以再试一次，或改用键盘上的麦克风键';
    }
    MQ.toast(msg || '语音输入不可用，改用键盘上的麦克风键', 2600);
  };

  // tab
  $$('.tab').forEach(t => t.addEventListener('click', () => {
    if (t.dataset.tab === 'home') MQ.nav('home');
    if (t.dataset.tab === 'settings') MQ.nav('settings');
  }));
  const tc = $('#tabCreate');
  if (tc) tc.addEventListener('click', MQ.newProjectSheet);

  try { history.replaceState({ name: 'home', params: {} }, '', '#home'); } catch (e) {}
  MQ.route = { name: 'home', params: {} };
  MQ.render();

  setTimeout(() => {
    const sp = $('#splash');
    if (sp) sp.classList.add('gone');
    setTimeout(() => sp && sp.remove(), 500);
  }, 420);

  setTimeout(() => {
    if (!MQ.store.settings.onboarded) showWelcome();
    else if (!MQ.cfg().apiKey && MQ.store.projects.length) MQ.toast('还没填 API Key，点右上角钥匙');
  }, 900);

  // 回到前台：检查后台结果
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const rs = MQ.pendingResults();
    if (rs.length) {
      if (MQ.route.name === 'home') MQ.render();
      MQ.toast(`${rs.length} 个后台任务已完成`, 2600);
    }
  });
})();

function showWelcome() {
  MQ.openSheet({
    title: '欢迎',
    tall: true,
    body: `
      <div class="welcome">
        <div class="mark">墨</div>
        <h2>把「改」这件事，<br>做得比写还轻。</h2>
        <p class="lede">墨栖是一个只属于你的写作台：用你选的模型，按你划的范围改，每一版都留得住。</p>
        <div class="step"><span class="n">1</span><div><b>填 Key，选模型</b><span>六家服务商或任意兼容接口，Key 只存本机，明文显示方便粘贴。</span></div></div>
        <div class="step"><span class="n">2</span><div><b>建一份自己的文风</b><span>设置 → 我的文风 → 新建，上传两三篇你写过的旧稿，再写一句偏好。可以按题材存好几份，写的时候随手切换。</span></div></div>
        <div class="step"><span class="n">3</span><div><b>划线，写修改建议</b><span>五种颜色笔，第一条浅绿、第二条浅蓝……点高亮处随时补写意见。</span></div></div>
        <div class="step"><span class="n">4</span><div><b>初稿先过审，再交给你</b><span>写作 AI 出初稿，审稿 AI 挑问题，写作 AI 改完才给你看。每版都是一次提交，可对比、回退、接着写。</span></div></div>
        <div class="step"><span class="n">5</span><div><b>语音听写的稿子，先校对</b><span>首页「语音修正」：贴进去，只查错字和标点，先出一张改动清单给你勾，勾完才生成全文。</span></div></div>
      </div>`,
    foot: `<button class="btn btn-ghost" id="wlSkip">先随便看看</button><button class="btn btn-primary grow" id="wlGo">填 Key，开始写</button>`,
    onMount(sheet) {
      const done = go => {
        MQ.store.settings.onboarded = true;
        MQ.save(true);
        MQ.closeSheet();
        if (go) MQ.nav('settings');
      };
      $('#wlSkip', sheet).addEventListener('click', () => done(false));
      $('#wlGo', sheet).addEventListener('click', () => done(true));
    },
    onClose() {
      if (!MQ.store.settings.onboarded) { MQ.store.settings.onboarded = true; MQ.save(true); }
    }
  });
}

/* 点击遮罩关闭时的兜底：确保首次引导不会被反复弹 */
document.addEventListener('click', e => {
  if (e.target.classList && e.target.classList.contains('scrim')) {
    if (MQ.store && MQ.store.settings && !MQ.store.settings.onboarded) {
      MQ.store.settings.onboarded = true; MQ.save(true);
    }
  }
}, true);

MQ.showHelp = function () {
  MQ.openSheet({
    title: '使用说明',
    body: `
      <div class="step"><span class="n">1</span><div><b>填 Key，选模型</b><span>设置 → 服务商 → 粘贴 API Key（明文，方便复制）。模型名要与接口方完全一致。</span></div></div>
      <div class="step"><span class="n">2</span><div><b>建文风，可以建好几份</b><span>设置 → 我的文风 → 新建，一次可上传多个 txt / md，也可以粘贴或从作品里取。按题材分开存（古言、科幻、散文），写的时候在助手面板顶部一键切换。</span></div></div>
      <div class="step"><span class="n">3</span><div><b>长按选中文字，点「批注」</b><span>颜色会按 浅绿 → 浅蓝 → 浅黄 → 浅粉 → 浅紫 自动轮换；也可以点色块自己挑。写下你想怎么改。</span></div></div>
      <div class="step"><span class="n">4</span><div><b>初稿 → 审稿 → 终稿</b><span>写作 AI 先出初稿，审稿 AI 逐条挑问题，写作 AI 改完才交给你。审稿意见单独放，不会混进正文。</span></div></div>
      <div class="step"><span class="n">5</span><div><b>语音稿先过「校对」</b><span>首页「语音修正」把听写稿贴进去，只查错别字、标点、专有名词统一。先给一张改动清单，你逐条勾选、改「改成什么」，通过后才生成全文；没勾的一个字都不动。存成作品后可对比版本。</span></div></div>
      <div class="step"><span class="n">6</span><div><b>在版本树里对比、回退</b><span>每次改写、每回手动保存都会留一版。点任意版本可以看差异、恢复、或以它为起点继续写。</span></div></div>
      <p class="hint" style="margin-top:16px">离开应用也可以：写、审、改整条链都在系统前台服务里跑，写完会发通知。校对是逐块请求，中途别强制关掉应用。</p>
      <p class="hint">导出在「设置 → 数据」：完整备份是 JSON，也可以导出 Markdown 或纯文本。</p>`
  });
};
