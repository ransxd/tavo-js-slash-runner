  // ==================== Variables & Persistence ====================
  const persistTimers = {};
  function schedulePersist(key, fn, delay) {
    if (persistTimers[key]) clearTimeout(persistTimers[key]);
    persistTimers[key] = safeSetTimeout(() => {
      delete persistTimers[key];
      Promise.resolve().then(fn).catch((err) => addLog('warn', 'persist', `Failed saving ${key}:`, err));
    }, delay == null ? 150 : delay);
  }

  function currentCharKey() {
    if (!state.currentCharacter) return '__none__';
    return String(state.currentCharacter.name || state.currentCharacter.id || '__none__');
  }

  function currentPresetKey() {
    if (!state.currentPreset) return '__default__';
    return String(state.currentPreset.name || state.currentPreset.id || '__default__');
  }

  async function loadVarFromTavo(key, scope, fallback) {
    try {
      const v = await tavo.variable.get(key, scope);
      return v === undefined || v === null ? klona(fallback) : klona(v);
    } catch (_) {
      return klona(fallback);
    }
  }

  async function saveVarToTavo(key, val, scope) {
    try {
      await tavo.variable.set(key, val, scope);
    } catch (err) {
      addLog('warn', 'vars', `tavo.variable.set(${key}, ${scope}) failed:`, err && err.message || err);
    }
  }

  async function loadAllStoredVariables() {
    const [
      gVars, cVars, pVars, extSettings,
      sGlobal, sChar, sPreset, sData,
      audioSaved,
    ] = await Promise.all([
      loadVarFromTavo(STORE_KEYS.GLOBAL_VARS, 'global', {}),
      loadVarFromTavo(STORE_KEYS.CHAR_VARS, 'global', {}),
      loadVarFromTavo(STORE_KEYS.PRESET_VARS, 'global', {}),
      loadVarFromTavo(STORE_KEYS.EXT_SETTINGS, 'global', {}),
      loadVarFromTavo(STORE_KEYS.SCRIPTS_GLOBAL, 'global', []),
      loadVarFromTavo(STORE_KEYS.SCRIPTS_CHAR, 'global', {}),
      loadVarFromTavo(STORE_KEYS.SCRIPTS_PRESET, 'global', {}),
      loadVarFromTavo(STORE_KEYS.SCRIPT_DATA, 'global', {}),
      loadVarFromTavo(STORE_KEYS.AUDIO_STATE, 'global', null),
    ]);

    state.vars.global = isPlainObject(gVars) ? gVars : {};
    state.vars.character = isPlainObject(cVars) ? cVars : {};
    state.vars.preset = isPlainObject(pVars) ? pVars : {};
    state.vars.extension = isPlainObject(extSettings) ? extSettings : {};
    if (!isPlainObject(state.vars.extension.variables)) {
      state.vars.extension.variables = { global: state.vars.global };
    } else {
      state.vars.extension.variables.global = state.vars.global;
    }

    state.scriptTrees.global = Array.isArray(sGlobal) ? sGlobal : [];
    state.scriptTrees.character = isPlainObject(sChar) ? sChar : {};
    state.scriptTrees.preset = isPlainObject(sPreset) ? sPreset : {};
    state.vars.script = isPlainObject(sData) ? sData : {};

    if (audioSaved && isPlainObject(audioSaved)) {
      state.audio = mergeReplaceArrays(state.audio, audioSaved);
      state.audio.bgm.playing = false;
      state.audio.ambient.playing = false;
    }

    await loadChatScopedVariables();
  }

  async function loadChatScopedVariables() {
    const [chatVars, msgVars, chatMeta] = await Promise.all([
      loadVarFromTavo(CHAT_STORE_KEYS.VARS, 'chat', {}),
      loadVarFromTavo(CHAT_STORE_KEYS.MSG_VARS, 'chat', {}),
      loadVarFromTavo(CHAT_STORE_KEYS.METADATA, 'chat', {}),
    ]);
    state.vars.chat = isPlainObject(chatVars) ? chatVars : {};
    state.vars.message = isPlainObject(msgVars) ? msgVars : {};
    state.chatMetadata = isPlainObject(chatMeta) ? chatMeta : {};
    state.chatMetadata.variables = state.vars.chat;

    // Also pull any native Tavo chat variables created outside JSR so getVariables({type:'chat'}) sees them
    try {
      const nativeChat = await tavo.variable.list('chat');
      if (isPlainObject(nativeChat)) {
        for (const k of Object.keys(nativeChat)) {
          if (k.startsWith('__tjsr_')) continue;
          if (!Object.prototype.hasOwnProperty.call(state.vars.chat, k)) {
            state.vars.chat[k] = klona(nativeChat[k]);
          }
        }
      }
    } catch (_) {}
  }

  function registerVariableSchema(schema, option) {
    const type = option && option.type;
    if (type && Object.prototype.hasOwnProperty.call(state.varSchemas, type)) {
      state.varSchemas[type] = schema || null;
      addLog('info', 'vars', `Registered variable schema for scope: ${type}`);
    }
  }

  function validateWithSchema(type, value) {
    const schema = state.varSchemas[type];
    if (!schema || typeof schema.safeParse !== 'function') return value;
    const parsed = schema.safeParse(value);
    if (parsed && parsed.success) return parsed.data;
    addLog('warn', 'vars', `Schema validation warning for ${type}:`, parsed && parsed.error);
    return value;
  }

  function resolveMessageForVars(messageId) {
    const len = state.messages.length;
    if (len === 0) return null;
    if (messageId === undefined || messageId === 'latest') {
      for (let i = len - 1; i >= 0; i--) {
        if (!state.messages[i].hidden) return state.messages[i];
      }
      return state.messages[len - 1];
    }
    const idx = messageId < 0 ? len + messageId : messageId;
    if (idx < 0 || idx >= len) {
      // Allow lookup by native Tavo message id as fallback
      return state.messages.find((m) => m.id === messageId) || null;
    }
    return state.messages[idx] || null;
  }

  function getVariablesRaw(option, callerCtx) {
    const opt = option || { type: 'chat' };
    switch (opt.type) {
      case 'global':
        return state.vars.global;
      case 'chat':
        return state.vars.chat;
      case 'character': {
        const ck = currentCharKey();
        if (!isPlainObject(state.vars.character[ck])) state.vars.character[ck] = {};
        return state.vars.character[ck];
      }
      case 'preset': {
        const pk = currentPresetKey();
        if (!isPlainObject(state.vars.preset[pk])) state.vars.preset[pk] = {};
        return state.vars.preset[pk];
      }
      case 'message': {
        const targetId = opt.message_id !== undefined ? opt.message_id : (callerCtx && callerCtx.messageId !== undefined ? callerCtx.messageId : 'latest');
        const msg = resolveMessageForVars(targetId);
        if (!msg) return {};
        const key = String(msg.id != null ? msg.id : msg.index);
        if (!isPlainObject(state.vars.message[key])) state.vars.message[key] = {};
        const sw = String(msg.swipeId || 0);
        if (!isPlainObject(state.vars.message[key][sw])) state.vars.message[key][sw] = {};
        return state.vars.message[key][sw];
      }
      case 'script': {
        const sid = opt.script_id || (callerCtx && callerCtx.scriptId);
        if (!sid) return {};
        if (!isPlainObject(state.vars.script[sid])) state.vars.script[sid] = {};
        return state.vars.script[sid];
      }
      case 'extension': {
        const eid = opt.extension_id;
        if (!eid) return {};
        const cur = deepGet(state.vars.extension, eid, {});
        return isPlainObject(cur) ? cur : {};
      }
      default:
        return state.vars.chat;
    }
  }

  function getVariables(option, callerCtx) {
    return klona(getVariablesRaw(option, callerCtx) || {});
  }

  function getAllVariables(callerCtx) {
    const isMsg = callerCtx && callerCtx.isMessageIframe;
    let out = {};
    out = Object.assign(out, klona(state.vars.global || {}));
    out = Object.assign(out, klona(getVariablesRaw({ type: 'character' }, callerCtx) || {}));
    if (!isMsg && callerCtx && callerCtx.scriptId) {
      out = Object.assign(out, klona(getVariablesRaw({ type: 'script', script_id: callerCtx.scriptId }, callerCtx) || {}));
    }
    out = Object.assign(out, klona(state.vars.chat || {}));
    if (isMsg && typeof callerCtx.messageId === 'number') {
      const len = state.messages.length;
      const limit = clamp(callerCtx.messageId, 0, Math.max(0, len - 1));
      for (let i = 0; i <= limit; i++) {
        const m = state.messages[i];
        if (!m) continue;
        const mv = state.vars.message[String(m.id != null ? m.id : m.index)];
        if (mv && mv[String(m.swipeId || 0)]) {
          out = Object.assign(out, klona(mv[String(m.swipeId || 0)]));
        }
      }
    }
    return out;
  }

  function replaceVariables(variables, option, callerCtx) {
    const opt = option || { type: 'chat' };
    const next = klona(isPlainObject(variables) ? variables : {});
    switch (opt.type) {
      case 'global': {
        state.vars.global = validateWithSchema('global', next);
        state.vars.extension.variables = state.vars.extension.variables || {};
        state.vars.extension.variables.global = state.vars.global;
        schedulePersist('global_vars', () => saveVarToTavo(STORE_KEYS.GLOBAL_VARS, state.vars.global, 'global'));
        break;
      }
      case 'chat': {
        state.vars.chat = validateWithSchema('chat', next);
        state.chatMetadata.variables = state.vars.chat;
        schedulePersist('chat_vars', () => saveVarToTavo(CHAT_STORE_KEYS.VARS, state.vars.chat, 'chat'));
        break;
      }
      case 'character': {
        const ck = currentCharKey();
        state.vars.character[ck] = validateWithSchema('character', next);
        schedulePersist('char_vars', () => saveVarToTavo(STORE_KEYS.CHAR_VARS, state.vars.character, 'global'));
        break;
      }
      case 'preset': {
        const pk = currentPresetKey();
        state.vars.preset[pk] = validateWithSchema('preset', next);
        schedulePersist('preset_vars', () => saveVarToTavo(STORE_KEYS.PRESET_VARS, state.vars.preset, 'global'));
        break;
      }
      case 'message': {
        const targetId = opt.message_id !== undefined ? opt.message_id : (callerCtx && callerCtx.messageId !== undefined ? callerCtx.messageId : 'latest');
        const msg = resolveMessageForVars(targetId);
        if (!msg) return;
        const key = String(msg.id != null ? msg.id : msg.index);
        if (!isPlainObject(state.vars.message[key])) state.vars.message[key] = {};
        state.vars.message[key][String(msg.swipeId || 0)] = validateWithSchema('message', next);
        schedulePersist('msg_vars', () => saveVarToTavo(CHAT_STORE_KEYS.MSG_VARS, state.vars.message, 'chat'));
        break;
      }
      case 'script': {
        const sid = opt.script_id || (callerCtx && callerCtx.scriptId);
        if (!sid) return;
        state.vars.script[sid] = next;
        schedulePersist('script_data', () => saveVarToTavo(STORE_KEYS.SCRIPT_DATA, state.vars.script, 'global'));
        break;
      }
      case 'extension': {
        if (!opt.extension_id) return;
        deepSet(state.vars.extension, opt.extension_id, next);
        schedulePersist('ext_settings', () => saveVarToTavo(STORE_KEYS.EXT_SETTINGS, state.vars.extension, 'global'));
        break;
      }
      default: {
        state.vars.chat = next;
        schedulePersist('chat_vars', () => saveVarToTavo(CHAT_STORE_KEYS.VARS, state.vars.chat, 'chat'));
      }
    }
    emitPluginPanelEvent('jsr-vars-changed', { type: opt.type });
  }

  function updateVariablesWith(updater, option, callerCtx) {
    const cur = getVariables(option, callerCtx);
    const res = updater(cur);
    if (isPromiseLike(res)) {
      return res.then((resolved) => {
        replaceVariables(resolved, option, callerCtx);
        return klona(resolved);
      });
    }
    replaceVariables(res, option, callerCtx);
    return klona(res);
  }

  function insertOrAssignVariables(variables, option, callerCtx) {
    return updateVariablesWith((oldVars) => mergeReplaceArrays(oldVars, variables || {}), option, callerCtx);
  }

  function insertVariables(variables, option, callerCtx) {
    return updateVariablesWith((oldVars) => mergeReplaceArrays(variables || {}, oldVars), option, callerCtx);
  }

  function deleteVariable(variablePath, option, callerCtx) {
    let deleted = false;
    const variables = updateVariablesWith((oldVars) => {
      deleted = deepUnset(oldVars, variablePath);
      return oldVars;
    }, option, callerCtx);
    return { variables, delete_occurred: deleted };
  }

  function persistExtensionSettings() {
    schedulePersist('ext_settings', () => saveVarToTavo(STORE_KEYS.EXT_SETTINGS, state.vars.extension, 'global'));
  }

  function persistChatMetadata() {
    schedulePersist('chat_meta', () => saveVarToTavo(CHAT_STORE_KEYS.METADATA, state.chatMetadata, 'chat'));
  }
