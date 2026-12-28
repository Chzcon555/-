/* ============ 文风库 ============ */
/* 一份文风 = 名称 + 多个样本文件 + 写作偏好；可建多份，随时切换。 */

MQ.styleList = function () { return (MQ.cfg().styles || []); };
MQ.styleById = function (id) { return MQ.styleList().find(s => s.id === id) || null; };
MQ.activeStyle = function () {
  const cfg = MQ.cfg();
  const list = cfg.styles || [];
  if (!list.length) return null;
  return list.find(s => s.id === cfg.styleId) || list[0];
};
MQ.styleName = function () {
  const s = MQ.activeStyle();
  return s ? (s.name || '未命名文风') : '';
};

/* 单份样本取样：留着开头和结尾，中间省略 */
MQ.styleTake = function (text, n) {
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!t) return '';
  if (t.length <= n) return t;
  const head = Math.floor(n * 0.55);
  const tail = n - head;
  return t.slice(0, head) + '\n……\n' + t.slice(-tail);
};

/* 把当前文风的多个文件压成一段可注入的样本 */
MQ.stylePack = function (budget) {
  const st = MQ.activeStyle();
  const limit = budget || 3000;
  if (!st) {
    const legacy = String(MQ.cfg().styleSample || '').trim();
    return { name: '', text: legacy ? MQ.styleTake(legacy, limit) : '', chars: words(legacy), files: legacy ? 1 : 0 };
  }
  const files = (st.files || []).filter(f => String(f.text || '').trim());
  if (!files.length) return { name: st.name, text: '', chars: 0, files: 0 };
  const each = files.length === 1 ? limit : Math.max(360, Math.floor(limit / files.length));
  const parts = [];
  let total = 0;
  files.forEach(f => {
    const piece = MQ.styleTake(f.text, each);
    if (!piece) return;
    total += words(f.text);
    parts.push(files.length > 1 ? `〈${f.name || '样本'}〉\n${piece}` : piece);
  });
  return { name: st.name, text: parts.join('\n\n'), chars: total, files: files.length };
};

MQ.styleBlock = function () {
  const st = MQ.activeStyle();
  const pack = MQ.stylePack(3000);
  const out = [];
  if (pack.text) {
    out.push(`【作者文风样本${st && pack.files > 1 ? '（' + pack.files + ' 份，节选）' : ''}】\n下面是我自己写的文字。只学它的语感、句子长短、用词密度和标点习惯，不要照抄内容或情节：\n"""\n${pack.text}\n"""`);
  }
  const notes = String((st && st.notes) || MQ.cfg().styleNotes || '').trim();
  if (notes) out.push('【我的写作偏好】\n' + notes);
  return out.join('\n\n');
};
MQ.hasStyle = function () { return !!MQ.stylePack(3000).text; };

/* ---------- 文件读取回调（来自原生） ---------- */
window.__onStyleFiles = function (json) { MQ.onStyleFiles(json); };

MQ.onStyleFiles = function (json) {
  let arr = [];
  try { arr = JSON.parse(json || '[]'); } catch (e) { arr = []; }
  if (!Array.isArray(arr) || !arr.length) { MQ.toast('没有读到文本文件'); return; }
  const st = MQ.styleById(MQ._styleEditId) || MQ.activeStyle();
  if (!st) { MQ.toast('先新建一份文风'); return; }
  st.files = st.files || [];
  let added = 0, skipped = 0;
  arr.forEach(f => {
    const text = String((f && f.text) || '').replace(/\r\n/g, '\n').trim();
    if (!text || text.length < 30) { skipped++; return; }
    if (/[\uFFFD]{3,}/.test(text.slice(0, 400))) { skipped++; return; }
    st.files.push({ name: (f.name || '样本').slice(0, 40), text: text.slice(0, 60000), chars: words(text) });
    added++;
  });
  MQ.save(true);
  const nm = added + ' 个文件';
  if (!added) { MQ.toast('这些文件里没有可用的中文正文（' + skipped + ' 个被跳过）', 3000); return; }
  MQ.toast('已加入 ' + nm + (skipped ? '，跳过 ' + skipped + ' 个' : ''), 2400);
  setTimeout(() => MQ.styleEditorSheet(st), 220);
};

MQ.pickStyleFiles = function (styleId) {
  MQ._styleEditId = styleId || (MQ.activeStyle() || {}).id || '';
  if (window.Native && window.Native.pickStyleFiles) window.Native.pickStyleFiles();
  else MQ.toast('当前环境不支持选文件，用「粘贴文本」');
};

/* ---------- 文风列表 ---------- */
MQ.styleManagerSheet = function () {
  const cfg = MQ.cfg();
  const list = cfg.styles || [];
  MQ.openSheet({
    title: '我的文风',
    tall: true,
    body: `
      <p class="hint" style="margin:0 0 10px">可以给不同题材各存一份：古言用短句，科幻用冷叙述。每次生成只用「使用中」的那一份。</p>
      <div id="stList">${list.length ? list.map(st => {
        const chars = (st.files || []).reduce((n, f) => n + words(f.text), 0);
        const on = st.id === (MQ.activeStyle() || {}).id;
        return `<div class="st-card ${on ? 'on' : ''}" data-st="${st.id}">
          <div class="st-mark">${esc((st.name || '文').slice(0, 1))}</div>
          <div class="grow" style="min-width:0">
            <div class="st-hd"><b class="ellipsis">${esc(st.name || '未命名文风')}</b>${on ? '<span class="badge-ok">使用中</span>' : ''}</div>
            <span class="st-meta">${(st.files || []).length} 份样本 · ${fmtNum(chars)} 字${String(st.notes || '').trim() ? ' · 有偏好' : ''}</span>
          </div>
          <button class="mini" data-edit="${st.id}" aria-label="编辑">${MQ.icon('pen')}</button>
        </div>`;
      }).join('') : '<div class="st-empty">还没有文风样本。<br>上传几篇你满意的旧稿，AI 就会照着你的语感写。</div>'}</div>
      <button class="btn btn-ghost btn-block" id="stAdd" style="margin-top:12px">${MQ.icon('plus')}新建一份文风</button>
      <p class="hint">样本 300–2000 字最有效；多份会按比例各取一段，总长约 3000 字。少于 100 字基本学不到东西。</p>`,
    foot: `<button class="btn btn-primary grow" data-close>完成</button>`,
    onMount(sheet) {
      $$('[data-st]', sheet).forEach(c => c.addEventListener('click', e => {
        if (e.target.closest('[data-edit]')) return;
        cfg.styleId = c.dataset.st;
        MQ.save(true);
        MQ.closeSheet();
        MQ.toast('已切换到「' + MQ.styleName() + '」');
        if (MQ.route.name === 'settings') MQ.render();
      }));
      $$('[data-edit]', sheet).forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const st = MQ.styleById(b.dataset.edit);
        if (st) MQ.styleEditorSheet(st);
      }));
      $('#stAdd', sheet).addEventListener('click', () => MQ.newStyle());
    }
  });
};

MQ.newStyle = function () {
  const cfg = MQ.cfg();
  const st = { id: uid('st'), name: '文风 ' + ((cfg.styles || []).length + 1), notes: '', files: [], ts: nowTs() };
  cfg.styles = cfg.styles || [];
  cfg.styles.unshift(st);
  cfg.styleId = st.id;
  MQ.save(true);
  MQ.styleEditorSheet(st, true);
};

/* ---------- 单份文风编辑 ---------- */
MQ.styleEditorSheet = function (st, isNew) {
  if (!st) return;
  MQ._styleEditId = st.id;
  const total = (st.files || []).reduce((n, f) => n + words(f.text), 0);
  const isActive = (MQ.activeStyle() || {}).id === st.id;
  MQ.openSheet({
    title: isNew ? '新建文风' : '编辑文风',
    tall: true,
    body: `
      <p class="field-label">这份文风叫什么</p>
      <input class="input" id="stName" maxlength="24" value="${esc(st.name || '')}" placeholder="例如：古言 / 冷叙述 / 我的散文腔">

      <div class="row" style="margin-top:16px">
        <p class="field-label" style="margin:0">样本文件 <span class="muted" style="font-weight:400">${(st.files || []).length} 份 · ${fmtNum(total)} 字</span></p>
      </div>
      <div class="st-files" id="stFiles">
        ${(st.files || []).length ? st.files.map((f, i) => `
          <div class="st-file">
            <span class="st-ico">${MQ.icon('file')}</span>
            <div class="grow" style="min-width:0"><b class="ellipsis">${esc(f.name || '样本')}</b><span>${fmtNum(words(f.text))} 字</span></div>
            <button class="icon-btn" data-delfile="${i}" aria-label="移除">${MQ.icon('trash')}</button>
          </div>`).join('') : '<div class="st-empty" style="padding:20px 12px">还没有样本。上传 txt / md，或直接粘贴一段。</div>'}
      </div>
      <div class="row gap8" style="margin-top:10px">
        <button class="btn btn-ghost btn-sm grow" id="stUpload">${MQ.icon('upload')}上传文件</button>
        <button class="btn btn-ghost btn-sm grow" id="stPaste">${MQ.icon('quote')}粘贴文本</button>
      </div>
      <button class="btn btn-ghost btn-sm btn-block" id="stFromDoc" style="margin-top:8px">${MQ.icon('file')}从我的作品里取一篇</button>
      <p class="hint">支持一次选多个 txt / md；文件只存本机。Word 请先另存为 txt。</p>

      <p class="field-label" style="margin-top:16px">这份文风的写作偏好</p>
      <textarea class="input" id="stNotes" rows="4" style="min-height:96px" placeholder="例：短句为主，少用形容词；不写心理独白；对话不加「说道」。">${esc(st.notes || '')}</textarea>
      <p class="hint">偏好会跟着这份文风走，切换文风时一起换。留空则以样本语感为准。</p>
      ${isActive ? '<p class="hint" style="color:#16806C">这份文风正在使用中。</p>' : `<button class="btn btn-ghost btn-block btn-sm" id="stUse" style="margin-top:12px">设为当前使用的文风</button>`}`,
    foot: `<button class="btn btn-danger" id="stDel" style="width:52px;padding:0">${MQ.icon('trash')}</button>
      <button class="btn btn-primary grow" id="stSave">保存</button>`,
    onMount(sheet) {
      $$('[data-delfile]', sheet).forEach(b => b.addEventListener('click', () => {
        st.files.splice(+b.dataset.delfile, 1);
        MQ.save(true);
        MQ.styleEditorSheet(st);
      }));
      const snapshot = () => {
        const nm = $('#stName', sheet), nt = $('#stNotes', sheet);
        if (nm) st.name = nm.value.trim() || st.name;
        if (nt) st.notes = nt.value;
        MQ.save(true);
      };
      $('#stUpload', sheet).addEventListener('click', () => { snapshot(); MQ.pickStyleFiles(st.id); });
      $('#stPaste', sheet).addEventListener('click', () => { snapshot(); MQ.stylePasteSheet(st); });
      $('#stFromDoc', sheet).addEventListener('click', () => { snapshot(); MQ.styleFromProject(st); });
      const save = () => {
        st.name = $('#stName', sheet).value.trim() || '未命名文风';
        st.notes = $('#stNotes', sheet).value;
        st.ts = nowTs();
        MQ.save(true);
        MQ.closeSheet();
        MQ.toast('「' + st.name + '」已保存');
        if (MQ.route.name === 'settings') MQ.render();
      };
      $('#stSave', sheet).addEventListener('click', save);
      if ($('#stUse', sheet)) $('#stUse').addEventListener('click', () => {
        MQ.cfg().styleId = st.id;
        MQ.save(true);
        MQ.closeSheet();
        MQ.toast('已切换使用「' + (st.name || '文风') + '」');
        if (MQ.route.name === 'settings') MQ.render();
      });
      $('#stDel', sheet).addEventListener('click', () => {
        MQ.openSheet({
          title: '删除这份文风',
          body: `<p style="font-size:14px;line-height:1.8;color:var(--ink2)">「${esc(st.name || '未命名文风')}」的 ${(st.files || []).length} 份样本与偏好会一起删除，正文作品不受影响。</p>`,
          foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-danger grow" id="stDelOk">确认删除</button>`,
          onMount(s2) {
            $('#stDelOk', s2).addEventListener('click', () => {
              const cfg = MQ.cfg();
              cfg.styles = cfg.styles.filter(x => x.id !== st.id);
              if (cfg.styleId === st.id) cfg.styleId = (cfg.styles[0] || {}).id || '';
              MQ.save(true); MQ.closeSheet();
              MQ.toast('已删除');
              if (MQ.route.name === 'settings') MQ.render();
            });
          }
        });
      });
      const nm = $('#stName', sheet);
      if (isNew) setTimeout(() => { try { nm.focus(); nm.select(); } catch (e) {} }, 300);
    }
  });
};

MQ.stylePasteSheet = function (st) {
  MQ.openSheet({
    title: '粘贴一段文本',
    body: `<p class="field-label">样本名称</p>
      <input class="input" id="spName" maxlength="30" placeholder="例如：旧稿《长夜》" value="粘贴片段 ${(st.files || []).length + 1}">
      <p class="field-label" style="margin-top:14px">正文</p>
      <textarea class="input" id="spText" rows="8" style="min-height:180px" placeholder="贴 300–2000 字你自己写的文字。"></textarea>
      <p class="hint">只学语感，不抄内容。太少（<100 字）几乎无效。</p>`,
    foot: `<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary grow" id="spOk">加进去</button>`,
    onMount(sheet) {
      $('#spOk', sheet).addEventListener('click', () => {
        const text = $('#spText', sheet).value.trim();
        if (text.length < 20) { MQ.toast('太短了，再贴一点'); return; }
        st.files = st.files || [];
        st.files.push({ name: $('#spName', sheet).value.trim() || '粘贴片段', text, chars: words(text) });
        MQ.save(true);
        MQ.toast('已加入样本');
        setTimeout(() => MQ.styleEditorSheet(st), 200);
      });
    }
  });
};

/* 从已有作品取样 */
MQ.styleFromProject = function (st) {
  const list = (MQ.store.projects || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!list.length) { MQ.toast('还没有作品'); return; }
  MQ.openSheet({
    title: '从作品取样',
    tall: true,
    body: `<p class="hint" style="margin:0 0 10px">取这篇的正文（最多 2000 字）作为一份样本。</p>
      ${list.map(p => `<button class="st-pick" data-pick="${p.id}">
        <div class="grow" style="min-width:0"><b class="ellipsis">${esc(p.title)}</b><span>${fmtNum(words(p.text))} 字 · ${MQ.timeAgo(p.updatedAt)}</span></div>
        ${MQ.icon('chevron')}
      </button>`).join('')}`,
    onMount(sheet) {
      $$('[data-pick]', sheet).forEach(b => b.addEventListener('click', () => {
        const p = MQ.project(b.dataset.pick);
        let text = String((p && p.text) || '').replace(/^#\s+.*\n/, '').trim();
        if (text.length > 2000) text = text.slice(-2000);
        if (!text) { MQ.toast('这篇还没有正文'); return; }
        st.files = st.files || [];
        st.files.push({ name: p.title, text, chars: words(text) });
        MQ.save(true);
        MQ.toast('已从《' + p.title + '》取 ' + text.length + ' 字');
        setTimeout(() => MQ.styleEditorSheet(st), 200);
      }));
    }
  });
};

/* 快速切换（写作面板里用） */
MQ.stylePickerSheet = function () {
  const cfg = MQ.cfg();
  const list = cfg.styles || [];
  const cur = MQ.activeStyle();
  MQ.openSheet({
    title: '用哪份文风',
    body: list.length ? `<div class="st-list">${list.map(st => `
        <button class="st-row ${cur && st.id === cur.id ? 'on' : ''}" data-pick="${st.id}">
          <div class="grow" style="min-width:0"><b class="ellipsis">${esc(st.name || '未命名文风')}</b>
          <span>${(st.files || []).length} 份 · ${fmtNum((st.files || []).reduce((n, f) => n + words(f.text), 0))} 字</span></div>
          ${cur && st.id === cur.id ? '<span class="badge-ok">使用中</span>' : ''}
        </button>`).join('')}</div>
        <button class="btn btn-ghost btn-block btn-sm" id="stManage" style="margin-top:12px">管理文风库</button>
        <p class="hint">切换只影响之后的生成，已经写好的稿子不会变。</p>`
      : `<div class="st-empty">还没有文风样本。<br>上传几篇旧稿，AI 才能学到你的语感。</div>
        <button class="btn btn-primary btn-block" id="stManage" style="margin-top:12px">去建一份</button>`,
    onMount(sheet) {
      $$('[data-pick]', sheet).forEach(b => b.addEventListener('click', () => {
        cfg.styleId = b.dataset.pick;
        MQ.save(true);
        MQ.closeSheet();
        MQ.toast('已切换到「' + MQ.styleName() + '」');
        const lbl = $('#aiStyleName'); if (lbl) lbl.textContent = '文风 · ' + MQ.styleName();
      }));
      if ($('#stManage', sheet)) $('#stManage').addEventListener('click', () => {
        MQ.closeSheet(); setTimeout(() => MQ.styleManagerSheet(), 200);
      });
    }
  });
};
