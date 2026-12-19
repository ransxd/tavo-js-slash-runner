(function () {
  'use strict';
  var root = document.getElementById('tjsrRoot');
  if (!root || root.dataset.tjsrBound === '1') return;
  root.dataset.tjsrBound = '1';

  var orb = document.getElementById('tjsrOrb');
  var backdrop = document.getElementById('tjsrBackdrop');
  var closeBtn = document.getElementById('tjsrCloseBtn');
  var snap = null;

  function emit(type, data) {
    try { tavo.plugin.emit(type, data || {}); } catch (_) {}
  }

  function applyTheme(theme) {
    root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  }

  function openPanel() {
    backdrop.classList.add('open');
    emit('jsr-request-state');
  }
  function closePanel() {
    backdrop.classList.remove('open');
  }

  // Draggable Orb
  var dragging = false;
  var moved = false;
  var startX = 0, startY = 0, origRight = 12, origBottom = 98;
  orb.addEventListener('pointerdown', function (ev) {
    dragging = true;
    moved = false;
    startX = ev.clientX;
    startY = ev.clientY;
    var r = orb.getBoundingClientRect();
    origRight = Math.max(6, window.innerWidth - r.right);
    origBottom = Math.max(6, window.innerHeight - r.bottom);
    try { orb.setPointerCapture(ev.pointerId); } catch (_) {}
  });
  orb.addEventListener('pointermove', function (ev) {
    if (!dragging) return;
    var dx = ev.clientX - startX;
    var dy = ev.clientY - startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
    if (moved) {
      var nr = Math.min(Math.max(6, origRight - dx), window.innerWidth - 50);
      var nb = Math.min(Math.max(20, origBottom - dy), window.innerHeight - 100);
      orb.style.right = nr + 'px';
      orb.style.bottom = nb + 'px';
    }
  });
  orb.addEventListener('pointerup', function () {
    if (dragging && !moved) openPanel();
    dragging = false;
  });

  closeBtn.addEventListener('click', closePanel);
  backdrop.addEventListener('click', function (ev) {
    if (ev.target === backdrop) closePanel();
  });

  // Tabs
  document.getElementById('tjsrTabs').addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('.tjsr-tab') : null;
    if (!btn) return;
    var target = btn.dataset.tab;
    root.querySelectorAll('.tjsr-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === target); });
    root.querySelectorAll('.tjsr-pane').forEach(function (p) { p.classList.toggle('active', p.dataset.pane === target); });
    emit('jsr-request-state');
  });

  // ---- Render Snapshot ----
  function renderSnapshot(s) {
    if (!s) return;
    snap = s;
    applyTheme(s.theme);
    orb.classList.toggle('hidden', !!(s.settings && s.settings.showFloatingOrb === false));
    renderButtons(s);
    renderScripts(s);
    renderVars(s);
    renderLogs(s);
    renderAudio(s);
    renderProbe(s);
    renderSettings(s);
  }

  function renderButtons(s) {
    var box = document.getElementById('tjsrQuickButtons');
    box.innerHTML = '';
    var map = (s.scripts && s.scripts.buttons) || {};
    var count = 0;
    Object.keys(map).forEach(function (sid) {
      (map[sid] || []).forEach(function (b) {
        count++;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tjsr-btn primary sm';
        btn.textContent = b.button_name;
        btn.addEventListener('click', function () { emit('jsr-click-button', { buttonId: b.button_id }); });
        box.appendChild(btn);
      });
    });
    if (!count) box.innerHTML = '<span class="tjsr-muted">暂无已注册的脚本按钮</span>';
  }

  function flattenNodes(arr, out) {
    (arr || []).forEach(function (n) {
      if (!n) return;
      if (n.type === 'folder') flattenNodes(n.value, out);
      else if (n.type === 'script' && n.value) out.push(n.value);
    });
  }

  function renderScripts(s) {
    var scope = document.getElementById('tjsrScriptScope').value || 'global';
    var listEl = document.getElementById('tjsrScriptList');
    listEl.innerHTML = '';
    var items = [];
    flattenNodes(s.scripts && s.scripts[scope], items);
    if (!items.length) {
      listEl.innerHTML = '<div class="tjsr-muted">当前作用域暂无脚本，点击「新建」或「导入 JSON」添加。</div>';
      return;
    }
    items.forEach(function (sc) {
      var div = document.createElement('div');
      div.className = 'tjsr-script-item';
      var top = document.createElement('div');
      top.className = 'tjsr-row-between';
      var label = document.createElement('strong');
      label.textContent = sc.name;
      var actions = document.createElement('div');
      actions.className = 'tjsr-row';
      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = sc.enabled !== false;
      chk.addEventListener('change', function () {
        emit('jsr-toggle-script', { scope: scope, id: sc.id, enabled: chk.checked });
      });
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'tjsr-btn sm';
      editBtn.textContent = '编辑';
      editBtn.addEventListener('click', function () {
        document.getElementById('tjsrEditId').value = sc.id;
        document.getElementById('tjsrEditName').value = sc.name;
        document.getElementById('tjsrEditContent').value = sc.content || '';
        document.getElementById('tjsrEditorBox').style.display = 'block';
      });
      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'tjsr-btn sm danger';
      delBtn.textContent = '删除';
      delBtn.addEventListener('click', function () {
        emit('jsr-delete-script', { scope: scope, id: sc.id });
      });
      actions.appendChild(chk);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      top.appendChild(label);
      top.appendChild(actions);
      var meta = document.createElement('div');
      meta.className = 'tjsr-muted';
      meta.style.marginTop = '4px';
      meta.textContent = (sc.content || '').length + ' 字符 · ID: ' + sc.id.slice(0, 10);
      div.appendChild(top);
      div.appendChild(meta);
      listEl.appendChild(div);
    });
  }

  function renderVars(s) {
    var scope = document.getElementById('tjsrVarScope').value || 'chat';
    var ta = document.getElementById('tjsrVarJson');
    if (document.activeElement === ta) return;
    var val = s.vars && s.vars[scope];
    ta.value = JSON.stringify(val || {}, null, 2);
  }

  function renderLogs(s) {
    var list = document.getElementById('tjsrLogList');
    list.innerHTML = '';
    var logs = (s.logs || []).slice().reverse();
    if (!logs.length) {
      list.innerHTML = '<div class="tjsr-muted">暂无日志</div>';
      return;
    }
    logs.forEach(function (l) {
      var el = document.createElement('div');
      el.className = 'tjsr-log-item ' + (l.level || 'info');
      el.textContent = '[' + (l.ts || '').slice(11, 19) + '][' + l.source + '] ' + l.text;
      list.appendChild(el);
    });
  }

  function renderAudio(s) {
    var type = document.getElementById('tjsrAudioType').value || 'bgm';
    var ch = (s.audio && s.audio[type]) || { list: [], current: null, playing: false };
    document.getElementById('tjsrAudioNow').textContent = ch.current ? (ch.playing ? '播放中：' : '已暂停：') + ch.current.title : '未播放';
    document.getElementById('tjsrAudioList').textContent = ch.list.length ? '列表：' + ch.list.map(function (x) { return x.title; }).join(' / ') : '播放列表为空';
  }

  function renderProbe(s) {
    var d = s.diagnostics;
    if (!d) return;
    var box = document.getElementById('tjsrProbeBox');
    var apiBadges = Object.keys(d.tavoApis || {}).map(function (k) {
      var ok = d.tavoApis[k];
      return '<span class="tjsr-pill ' + (ok ? 'ok' : 'no') + '" style="margin:2px;">' + (ok ? '✓ ' : '✗ ') + k + '</span>';
    }).join('');
    var gBadges = Object.keys(d.globals || {}).map(function (k) {
      var ok = d.globals[k];
      return '<span class="tjsr-pill ' + (ok ? 'ok' : 'no') + '" style="margin:2px;">' + (ok ? '✓ ' : '✗ ') + k + '</span>';
    }).join('');
    box.innerHTML = ''
      + '<div style="margin-bottom:6px;"><strong>版本：</strong>' + d.version + '（Tavo ' + d.appVersion + '）</div>'
      + '<div style="margin-bottom:6px;"><strong>Tavo JSAPI：</strong><br>' + apiBadges + '</div>'
      + '<div style="margin-bottom:6px;"><strong>宿主全局库：</strong><br>' + gBadges + '</div>'
      + '<div class="tjsr-kv">'
      + '<span>消息/角色/预设/世界书/正则：</span><span>' + d.counts.messages + ' / ' + d.counts.characters + ' / ' + d.counts.presets + ' / ' + d.counts.lorebooks + ' / ' + d.counts.regexGroups + '</span>'
      + '<span>活跃 iframe（消息/脚本）：</span><span>' + d.counts.messageFrames + ' / ' + d.counts.scriptFrames + '</span>'
      + '<span>当前角色/预设/世界书：</span><span>' + (d.current.character || '-') + ' / ' + (d.current.preset || '-') + ' / ' + (d.current.chatWorldbook || '-') + '</span>'
      + '<span>预设含 extensions：</span><span>' + d.current.presetHasExtensions + ' · 角色含 extensions：' + d.current.charHasExtensions + '</span>'
      + '</div>';
  }

  function renderSettings(s) {
    var st = s.settings || {};
    document.getElementById('tjsrOptRender').checked = !!st.enableRender;
    document.getElementById('tjsrOptMacro').checked = !!st.enableMacroLike;
    document.getElementById('tjsrOptScripts').checked = !!st.enableScripts;
    document.getElementById('tjsrOptInject').checked = !!st.enablePromptInject;
    document.getElementById('tjsrOptMeow').checked = !!st.fixMeowssiahCompat;
    document.getElementById('tjsrOptOrb').checked = !!st.showFloatingOrb;
  }

  // ---- UI Bindings ----
  document.getElementById('tjsrScriptScope').addEventListener('change', function () { snap && renderScripts(snap); });
  document.getElementById('tjsrReloadScriptsBtn').addEventListener('click', function () { emit('jsr-reload-scripts'); });
  document.getElementById('tjsrNewScriptBtn').addEventListener('click', function () {
    document.getElementById('tjsrEditId').value = '';
    document.getElementById('tjsrEditName').value = '';
    document.getElementById('tjsrEditContent').value = '';
    document.getElementById('tjsrEditorBox').style.display = 'block';
  });
  document.getElementById('tjsrCancelEditBtn').addEventListener('click', function () {
    document.getElementById('tjsrEditorBox').style.display = 'none';
  });
  document.getElementById('tjsrSaveScriptBtn').addEventListener('click', function () {
    var scope = document.getElementById('tjsrScriptScope').value || 'global';
    var name = document.getElementById('tjsrEditName').value.trim() || '新脚本';
    var content = document.getElementById('tjsrEditContent').value;
    var id = document.getElementById('tjsrEditId').value.trim() || ('scr_' + Date.now());
    emit('jsr-save-script', { scope: scope, script: { id: id, name: name, content: content, enabled: true } });
    document.getElementById('tjsrEditorBox').style.display = 'none';
  });
  document.getElementById('tjsrImportToggleBtn').addEventListener('click', function () {
    var box = document.getElementById('tjsrImportBox');
    box.style.display = box.style.display === 'none' ? 'block' : 'none';
  });
  document.getElementById('tjsrImportCancelBtn').addEventListener('click', function () {
    document.getElementById('tjsrImportBox').style.display = 'none';
  });
  document.getElementById('tjsrImportConfirmBtn').addEventListener('click', function () {
    var json = document.getElementById('tjsrImportText').value.trim();
    var scope = document.getElementById('tjsrScriptScope').value || 'global';
    if (!json) return;
    emit('jsr-import-scripts', { scope: scope, json: json });
    document.getElementById('tjsrImportText').value = '';
    document.getElementById('tjsrImportBox').style.display = 'none';
  });

  document.getElementById('tjsrVarScope').addEventListener('change', function () { snap && renderVars(snap); });
  document.getElementById('tjsrSaveVarBtn').addEventListener('click', function () {
    emit('jsr-save-var', { scope: document.getElementById('tjsrVarScope').value, value: document.getElementById('tjsrVarJson').value });
  });
  document.getElementById('tjsrRefreshVarBtn').addEventListener('click', function () { emit('jsr-request-state'); });

  document.getElementById('tjsrRunSlashBtn').addEventListener('click', function () {
    var cmd = document.getElementById('tjsrSlashInput').value.trim();
    if (!cmd) return;
    emit('jsr-run-slash', { command: cmd });
  });
  document.getElementById('tjsrRefreshLogsBtn').addEventListener('click', function () { emit('jsr-request-state'); });
  document.getElementById('tjsrClearLogsBtn').addEventListener('click', function () { emit('jsr-clear-logs'); });

  document.getElementById('tjsrAudioType').addEventListener('change', function () { snap && renderAudio(snap); });
  document.getElementById('tjsrAudioAddBtn').addEventListener('click', function () {
    var url = document.getElementById('tjsrAudioUrl').value.trim();
    if (!url) return;
    emit('jsr-audio-cmd', { cmd: 'add', type: document.getElementById('tjsrAudioType').value, audio: { url: url, title: url.split('/').pop() } });
    document.getElementById('tjsrAudioUrl').value = '';
  });
  document.getElementById('tjsrAudioPlayBtn').addEventListener('click', function () {
    emit('jsr-audio-cmd', { cmd: 'play', type: document.getElementById('tjsrAudioType').value });
  });
  document.getElementById('tjsrAudioPauseBtn').addEventListener('click', function () {
    emit('jsr-audio-cmd', { cmd: 'pause', type: document.getElementById('tjsrAudioType').value });
  });
  document.getElementById('tjsrRefreshProbeBtn').addEventListener('click', function () { emit('jsr-request-state'); });

  var optMap = [
    ['tjsrOptRender', 'enableRender'],
    ['tjsrOptMacro', 'enableMacroLike'],
    ['tjsrOptScripts', 'enableScripts'],
    ['tjsrOptInject', 'enablePromptInject'],
    ['tjsrOptMeow', 'fixMeowssiahCompat'],
    ['tjsrOptOrb', 'showFloatingOrb'],
  ];
  optMap.forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener('change', function (ev) {
      var patch = {};
      patch[pair[1]] = !!ev.target.checked;
      emit('jsr-update-override', { patch: patch });
    });
  });
  document.getElementById('tjsrRescanBtn').addEventListener('click', function () {
    try { window.__tavoJSR_v1 && window.__tavoJSR_v1.rescan(); } catch (_) {}
    emit('jsr-request-state');
  });

  // Plugin custom events from entry.js
  try {
    tavo.plugin.on('jsr-open-panel', function (data) {
      if (data && data.snapshot) renderSnapshot(data.snapshot);
      openPanel();
    });
    tavo.plugin.on('jsr-state-snapshot', function (s) { renderSnapshot(s); });
    tavo.plugin.on('jsr-theme-changed', function (d) { if (d && d.theme) applyTheme(d.theme); });
    tavo.plugin.on('jsr-slash-result', function (res) {
      document.getElementById('tjsrSlashResult').textContent = res && res.ok ? ('返回：' + res.result) : ('错误：' + (res && res.error || 'unknown'));
      emit('jsr-request-state');
    });
    tavo.plugin.on('jsr-scripts-updated', function () { emit('jsr-request-state'); });
    tavo.plugin.on('jsr-vars-changed', function () { if (backdrop.classList.contains('open')) emit('jsr-request-state'); });
    tavo.plugin.on('jsr-audio-updated', function () { emit('jsr-request-state'); });
  } catch (_) {}

  // Fast initial sync (direct same-origin if available, then event round-trip)
  try {
    if (window.__tavoJSR_v1 && window.__tavoJSR_v1.getPanelSnapshot) {
      renderSnapshot(window.__tavoJSR_v1.getPanelSnapshot());
    }
  } catch (_) {}
  emit('jsr-request-state');
})();
