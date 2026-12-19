  // ==================== TavernHelper Script Runner ====================
  function normalizeScriptTree(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'folder' && Array.isArray(node.value)) {
      return {
        type: 'folder',
        id: String(node.id || uuidv4()),
        name: String(node.name || 'Folder'),
        enabled: node.enabled !== false,
        icon: node.icon || '',
        color: node.color || '',
        value: node.value.map(normalizeScriptTree).filter(Boolean),
      };
    }
    const val = node.type === 'script' && node.value ? node.value : node;
    const buttons = val.button && Array.isArray(val.button.buttons)
      ? val.button.buttons.map((b) => ({ name: String(b.name || ''), visible: b.visible !== false })).filter((b) => b.name)
      : [];
    return {
      type: 'script',
      value: {
        id: String(val.id || uuidv4()),
        name: String(val.name || 'Unnamed Script'),
        content: String(val.content || ''),
        info: String(val.info || ''),
        enabled: val.enabled !== false,
        button: {
          enabled: !(val.button && val.button.enabled === false),
          buttons,
        },
        data: isPlainObject(val.data) ? klona(val.data) : {},
      },
    };
  }

  function flattenEnabledScripts(trees, source, out) {
    const res = out || [];
    for (const node of trees || []) {
      if (!node) continue;
      if (node.type === 'folder') {
        if (node.enabled !== false) flattenEnabledScripts(node.value, source, res);
      } else if (node.type === 'script' && node.value && node.value.enabled !== false) {
        res.push({ script: node.value, source });
      }
    }
    return res;
  }

  function getScriptTrees(option) {
    const type = (option && option.type) || 'global';
    if (type === 'global') return klona(state.scriptTrees.global);
    if (type === 'character') return klona(state.scriptTrees.character[currentCharKey()] || []);
    if (type === 'preset') return klona(state.scriptTrees.preset[currentPresetKey()] || []);
    return [];
  }

  function replaceScriptTrees(trees, option) {
    const type = (option && option.type) || 'global';
    const norm = (Array.isArray(trees) ? trees : []).map(normalizeScriptTree).filter(Boolean);
    if (type === 'global') {
      state.scriptTrees.global = norm;
      schedulePersist('scripts_global', () => saveVarToTavo(STORE_KEYS.SCRIPTS_GLOBAL, state.scriptTrees.global, 'global'));
    } else if (type === 'character') {
      state.scriptTrees.character[currentCharKey()] = norm;
      schedulePersist('scripts_char', () => saveVarToTavo(STORE_KEYS.SCRIPTS_CHAR, state.scriptTrees.character, 'global'));
    } else if (type === 'preset') {
      state.scriptTrees.preset[currentPresetKey()] = norm;
      schedulePersist('scripts_preset', () => saveVarToTavo(STORE_KEYS.SCRIPTS_PRESET, state.scriptTrees.preset, 'global'));
    }
    emitPluginPanelEvent('jsr-scripts-updated', { type });
  }

  function updateScriptTreesWith(updater, option) {
    const cur = getScriptTrees(option);
    const res = updater(cur);
    if (isPromiseLike(res)) {
      return res.then((next) => {
        replaceScriptTrees(next, option);
        return getScriptTrees(option);
      });
    }
    replaceScriptTrees(res, option);
    return getScriptTrees(option);
  }

  function findScriptNode(scriptId) {
    const search = (arr, scope, key) => {
      for (const n of arr || []) {
        if (!n) continue;
        if (n.type === 'folder') {
          const hit = search(n.value, scope, key);
          if (hit) return hit;
        } else if (n.type === 'script' && n.value && n.value.id === scriptId) {
          return { node: n, scope, key };
        }
      }
      return null;
    };
    return search(state.scriptTrees.global, 'global', null)
      || search(state.scriptTrees.character[currentCharKey()] || [], 'character', currentCharKey())
      || search(state.scriptTrees.preset[currentPresetKey()] || [], 'preset', currentPresetKey());
  }

  function getAllEnabledScriptButtons() {
    const map = {};
    for (const [sid, meta] of state.scriptRuntimeMeta.entries()) {
      if (!meta || !meta.script || !meta.script.button || meta.script.button.enabled === false) continue;
      const btns = (meta.script.button.buttons || []).filter((b) => b && b.visible !== false);
      if (btns.length) {
        map[sid] = btns.map((b) => ({
          button_id: getButtonEventName(sid, b.name),
          button_name: b.name,
        }));
      }
    }
    return map;
  }

  function getScriptButtons(scriptId) {
    const meta = state.scriptRuntimeMeta.get(scriptId);
    if (!meta || !meta.script || !meta.script.button) return [];
    return klona(meta.script.button.buttons || []);
  }

  function replaceScriptButtons(scriptId, buttons) {
    const meta = state.scriptRuntimeMeta.get(scriptId);
    if (!meta || !meta.script) return;
    meta.script.button = meta.script.button || { enabled: true, buttons: [] };
    meta.script.button.buttons = (Array.isArray(buttons) ? buttons : []).map((b) => ({
      name: String(b.name || ''),
      visible: b.visible !== false,
    })).filter((b) => b.name);
    const hit = findScriptNode(scriptId);
    if (hit) {
      hit.node.value.button.buttons = klona(meta.script.button.buttons);
      if (hit.scope === 'global') schedulePersist('scripts_global', () => saveVarToTavo(STORE_KEYS.SCRIPTS_GLOBAL, state.scriptTrees.global, 'global'));
      else if (hit.scope === 'character') schedulePersist('scripts_char', () => saveVarToTavo(STORE_KEYS.SCRIPTS_CHAR, state.scriptTrees.character, 'global'));
      else if (hit.scope === 'preset') schedulePersist('scripts_preset', () => saveVarToTavo(STORE_KEYS.SCRIPTS_PRESET, state.scriptTrees.preset, 'global'));
    }
    emitPluginPanelEvent('jsr-scripts-updated', { reason: 'buttons' });
  }

  function getScriptHost() {
    let host = document.getElementById(SCRIPT_HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = SCRIPT_HOST_ID;
      host.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;left:-9999px;top:-9999px;';
      (document.body || document.documentElement).appendChild(host);
    }
    return host;
  }

  function disposeScriptFrames() {
    for (const [sid, meta] of state.scriptRuntimeMeta.entries()) {
      clearOwnerAll(`script:${sid}`);
      if (meta && meta.iframe && meta.iframe.parentNode) {
        meta.iframe.remove();
      }
    }
    state.scriptRuntimeMeta.clear();
  }

  function getInlinePredefineTag() {
    try {
      if (typeof __INLINE_PREDEFINE_JS === 'string' && __INLINE_PREDEFINE_JS.length > 0) {
        return `<script>${__INLINE_PREDEFINE_JS.replace(/<\/script>/gi, '<\\/script>')}</script>`;
      }
    } catch (_) {}
    return `<script src="/plugins/${PLUGIN_ID}/lib/predefine.js"></script>`;
  }

  function buildScriptSrcdoc(script, source) {
    const safeName = `TH-script--${script.name.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}--${script.id}`;
    const ctxJson = JSON.stringify({
      iframeName: safeName,
      scriptId: script.id,
      scriptName: script.name,
      isMessageIframe: false,
      isScriptIframe: true,
      messageId: -1,
      source,
    }).replace(/</g, '\\u003c');
    const origin = (window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
    const baseTag = origin ? `<base href="${origin}/">` : '';
    const cdnBlock = getRuntimeSettings().loadExternalCdn
      ? `<script src="https://testingcf.jsdelivr.net/npm/jquery/dist/jquery.min.js" crossorigin="anonymous"></script>`
      : '';
    const safeContent = String(script.content || '').replace(/<\/script>/gi, '<\\/script>');
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
${baseTag}
<script>window.__TH_BOOT_CTX = ${ctxJson};</script>
${getInlinePredefineTag()}
${cdnBlock}
</head>
<body>
<script>
try {
${safeContent}
} catch (err) {
  console.error('[TH-script:${escapeHtml(script.name)}]', err);
}
</script>
</body>
</html>`;
  }

  function mountScript(script, source) {
    if (!script || !script.id) return;
    if (isPlainObject(script.data) && !isPlainObject(state.vars.script[script.id])) {
      state.vars.script[script.id] = klona(script.data);
    }
    const iframe = document.createElement('iframe');
    const safeName = `TH-script--${script.name.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}--${script.id}`;
    iframe.id = safeName;
    iframe.name = safeName;
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals allow-popups allow-forms');
    iframe.setAttribute('data-th-script-id', script.id);
    iframe.srcdoc = buildScriptSrcdoc(script, source);
    state.scriptRuntimeMeta.set(script.id, {
      script,
      source,
      iframe,
      ownerKey: `script:${script.id}`,
    });
    getScriptHost().appendChild(iframe);
    addLog('info', 'scripts', `Mounted ${source} script: ${script.name}`);
  }

  let scriptsBootedKey = '';
  function ensureScriptsBooted() {
    if (!getRuntimeSettings().enableScripts) {
      disposeScriptFrames();
      scriptsBootedKey = '';
      return;
    }
    const key = `${currentCharKey()}|${currentPresetKey()}`;
    if (scriptsBootedKey === key && state.scriptRuntimeMeta.size > 0) return;
    reloadScripts();
  }

  function reloadScriptsIfNeeded() {
    if (!getRuntimeSettings().enableScripts) return;
    const key = `${currentCharKey()}|${currentPresetKey()}`;
    if (scriptsBootedKey !== key) reloadScripts();
  }

  function reloadScripts() {
    disposeScriptFrames();
    if (!getRuntimeSettings().enableScripts) {
      scriptsBootedKey = '';
      emitPluginPanelEvent('jsr-scripts-updated', { reason: 'disabled' });
      return;
    }
    scriptsBootedKey = `${currentCharKey()}|${currentPresetKey()}`;
    const list = [
      ...flattenEnabledScripts(state.scriptTrees.global, 'global'),
      ...flattenEnabledScripts(state.scriptTrees.character[currentCharKey()] || [], 'character'),
      ...flattenEnabledScripts(state.scriptTrees.preset[currentPresetKey()] || [], 'preset'),
    ];
    for (const item of list) {
      try { mountScript(item.script, item.source); } catch (err) { addLog('error', 'scripts', `Failed mounting ${item.script.name}:`, err); }
    }
    emitPluginPanelEvent('jsr-scripts-updated', { reason: 'reload', count: list.length });
  }

  function importScriptsFromJson(raw, scope) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    let items = [];
    if (Array.isArray(data)) items = data;
    else if (data && data.extensions && data.extensions.tavern_helper && Array.isArray(data.extensions.tavern_helper.scripts)) {
      items = data.extensions.tavern_helper.scripts;
    } else if (data && data.data && data.data.extensions && data.data.extensions.tavern_helper && Array.isArray(data.data.extensions.tavern_helper.scripts)) {
      items = data.data.extensions.tavern_helper.scripts;
    } else if (data && (data.content !== undefined || data.type === 'script' || data.type === 'folder')) {
      items = [data];
    } else if (data && Array.isArray(data.scripts)) {
      items = data.scripts;
    }
    const normalized = items.map(normalizeScriptTree).filter(Boolean);
    if (!normalized.length) throw new Error('JSON 中未找到有效的 TavernHelper 脚本');
    const targetScope = scope || 'global';
    const cur = getScriptTrees({ type: targetScope });
    replaceScriptTrees(cur.concat(normalized), { type: targetScope });
    reloadScripts();
    return normalized.length;
  }
