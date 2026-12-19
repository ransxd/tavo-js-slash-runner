  // ==================== Panel Bridge & Lifecycle Boot ====================
  function getPanelSnapshot() {
    return {
      version: JSR_VERSION,
      upstreamVersion: JSR_UPSTREAM_VERSION,
      theme: state.theme,
      settings: getRuntimeSettings(),
      diagnostics: getDiagnostics(),
      scripts: {
        global: klona(state.scriptTrees.global),
        character: klona(state.scriptTrees.character[currentCharKey()] || []),
        preset: klona(state.scriptTrees.preset[currentPresetKey()] || []),
        charKey: currentCharKey(),
        presetKey: currentPresetKey(),
        buttons: getAllEnabledScriptButtons(),
      },
      vars: {
        chat: klona(state.vars.chat),
        global: klona(state.vars.global),
        character: klona(getVariablesRaw({ type: 'character' })),
        preset: klona(getVariablesRaw({ type: 'preset' })),
        message: klona(state.vars.message),
        script: klona(state.vars.script),
      },
      audio: klona(state.audio),
      logs: state.logs.slice(-150),
    };
  }

  function registerPanelAndActionHandlers() {
    const openPanel = () => emitPluginPanelEvent('jsr-open-panel', { snapshot: getPanelSnapshot() });

    try { tavo.plugin.onSidebarAction('open-panel', openPanel); } catch (_) {}
    try { tavo.plugin.onSidebarAction('reload-scripts', () => { reloadScripts(); toast('已重载全部 JSR 脚本'); }); } catch (_) {}
    try { tavo.plugin.onInputAction('open-panel', openPanel); } catch (_) {}

    const sub = (evt, fn) => {
      try {
        const u = tavo.plugin.on(evt, fn);
        if (typeof u === 'function') unsubs.push(u);
      } catch (_) {}
    };

    sub('jsr-request-state', () => {
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-run-slash', async (data) => {
      try {
        const res = await triggerSlash(String((data && data.command) || ''));
        addLog('info', 'terminal', `> ${(data && data.command) || ''}\n${res}`);
        emitPluginPanelEvent('jsr-slash-result', { ok: true, result: String(res == null ? '' : res) });
      } catch (err) {
        addLog('error', 'terminal', err);
        emitPluginPanelEvent('jsr-slash-result', { ok: false, error: String(err && err.message || err) });
      }
    });
    sub('jsr-import-scripts', async (data) => {
      try {
        const count = importScriptsFromJson(data.json, data.scope || 'global');
        toast(`已导入 ${count} 个脚本`);
        emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
      } catch (err) {
        toast(`导入失败：${err.message || err}`);
      }
    });
    sub('jsr-save-script', (data) => {
      try {
        const scope = (data && data.scope) || 'global';
        const item = normalizeScriptTree(data.script);
        const trees = getScriptTrees({ type: scope });
        const idx = trees.findIndex((n) => n.type === 'script' && n.value.id === item.value.id);
        if (idx >= 0) trees[idx] = item;
        else trees.push(item);
        replaceScriptTrees(trees, { type: scope });
        reloadScripts();
        toast('已保存脚本');
        emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
      } catch (err) {
        toast(`保存失败：${err.message || err}`);
      }
    });
    sub('jsr-delete-script', (data) => {
      const scope = (data && data.scope) || 'global';
      const id = data && data.id;
      const removeRec = (arr) => arr.filter((n) => {
        if (n.type === 'folder') { n.value = removeRec(n.value); return true; }
        return n.value && n.value.id !== id;
      });
      replaceScriptTrees(removeRec(getScriptTrees({ type: scope })), { type: scope });
      reloadScripts();
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-toggle-script', (data) => {
      const scope = (data && data.scope) || 'global';
      const id = data && data.id;
      const enabled = !!(data && data.enabled);
      const toggleRec = (arr) => arr.forEach((n) => {
        if (n.type === 'folder') {
          if (n.id === id) n.enabled = enabled;
          else toggleRec(n.value);
        } else if (n.value && n.value.id === id) {
          n.value.enabled = enabled;
        }
      });
      const trees = getScriptTrees({ type: scope });
      toggleRec(trees);
      replaceScriptTrees(trees, { type: scope });
      reloadScripts();
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-reload-scripts', () => {
      reloadScripts();
      toast('已重载全部脚本');
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-click-button', (data) => {
      if (data && data.buttonId) emitEvent(data.buttonId);
    });
    sub('jsr-save-var', (data) => {
      try {
        const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
        replaceVariables(parsed, { type: data.scope || 'chat', message_id: data.messageId });
        toast('变量已保存');
        emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
      } catch (err) {
        toast(`JSON 错误：${err.message || err}`);
      }
    });
    sub('jsr-audio-cmd', (data) => {
      const cmd = data && data.cmd;
      if (cmd === 'play') playAudio(data.type, data.audio);
      else if (cmd === 'pause') pauseAudio(data.type);
      else if (cmd === 'add') appendAudioList(data.type, [data.audio]);
      else if (cmd === 'replace') replaceAudioList(data.type, data.list);
      else if (cmd === 'settings') setAudioSettings(data.type, data.settings);
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-clear-logs', () => {
      state.logs.length = 0;
      emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
    });
    sub('jsr-update-override', (data) => {
      if (data && isPlainObject(data.patch)) {
        state.runtimeOverrides = Object.assign({}, state.runtimeOverrides, data.patch);
        broadcastTheme();
        scheduleScan();
        emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
      }
    });
  }

  let onWindowMessage = null;
  let onConfigChanged = null;
  let themeMedia = null;
  let themeMediaListener = null;

  async function boot() {
    if (booted || disposed) return;
    booted = true;
    initDefaultMacroLikes();
    state.theme = detectTheme();
    syncTopOracleGlobal();

    registerTavoLifecycleHooks();
    registerPanelAndActionHandlers();

    onWindowMessage = (ev) => handleBridgeMessage(ev && ev.data);
    window.addEventListener('message', onWindowMessage);

    onConfigChanged = () => { broadcastTheme(); scheduleScan(); };
    window.addEventListener('configChanged', onConfigChanged);

    if (window.matchMedia) {
      try {
        themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
        themeMediaListener = () => broadcastTheme();
        if (themeMedia.addEventListener) themeMedia.addEventListener('change', themeMediaListener);
        else if (themeMedia.addListener) themeMedia.addListener(themeMediaListener);
      } catch (_) {}
    }

    if (document.body && typeof MutationObserver === 'function') {
      outerObserver = new MutationObserver(() => scheduleScan());
      outerObserver.observe(document.body, { childList: true, subtree: true });
    }

    addLog('info', 'boot', `JS-Slash-Runner (Tavo) v${JSR_VERSION} starting...`);
    await loadAllStoredVariables();
    await syncAllFromTavo(false);
    if (disposed) return;

    broadcastTheme();
    scheduleScan();
    ensureScriptsBooted();
    safeSetTimeout(() => { broadcastTheme(); scheduleScan(); }, 350);
    safeSetTimeout(() => { broadcastTheme(); scheduleScan(); }, 1000);
    addLog('info', 'boot', `Ready. msgs=${state.messages.length}, chars=${state.characters.length}, presets=${state.presets.length}, lorebooks=${state.lorebooks.length}`);
    emitPluginPanelEvent('jsr-state-snapshot', getPanelSnapshot());
  }

  function dispose() {
    disposed = true;
    clearAllTimers();
    if (onWindowMessage) window.removeEventListener('message', onWindowMessage);
    if (onConfigChanged) window.removeEventListener('configChanged', onConfigChanged);
    if (outerObserver) { try { outerObserver.disconnect(); } catch (_) {} outerObserver = null; }
    for (const doc of observedDocs) {
      const obs = docObservers.get(doc);
      if (obs) try { obs.disconnect(); } catch (_) {}
    }
    observedDocs.clear();
    if (themeMedia && themeMediaListener) {
      try {
        if (themeMedia.removeEventListener) themeMedia.removeEventListener('change', themeMediaListener);
        else if (themeMedia.removeListener) themeMedia.removeListener(themeMediaListener);
      } catch (_) {}
    }
    while (unsubs.length) {
      try { unsubs.pop()(); } catch (_) {}
    }
    disposeScriptFrames();
    try { if (audioElements.bgm) audioElements.bgm.pause(); } catch (_) {}
    try { if (audioElements.ambient) audioElements.ambient.pause(); } catch (_) {}
    state.messageFrames.clear();
    patchedThinkIframes.clear();
    eventListeners.clear();
  }

  const hostAPI = {
    version: JSR_VERSION,
    upstreamVersion: JSR_UPSTREAM_VERSION,
    pluginId: PLUGIN_ID,
    channel: BRIDGE_CHANNEL,
    dispose,
    rescan: scheduleScan,
    setTheme: broadcastTheme,
    dispatch: handleBridgeMessage,
    createTavernHelper: createScopedTavernHelper,
    getSillyTavern: () => SillyTavernShim,
    getSillyTavernContext,
    getDiagnostics,
    getPanelSnapshot,
    getGlobal: (name) => state.globals.get(name),
    applyComposerOption,
    saveMeowOptionMode,
    getMeowOptionMode,
    yamlStringify,
    renderMarkdown,
    copyText,
    toast,
    addLog,
    getShowdown: () => window.showdown || null,
    getLodash: () => getLodash(),
    getCurrentTheme: () => state.theme,
  };

  window[INSTANCE_KEY] = hostAPI;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
