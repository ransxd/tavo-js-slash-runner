  // ==================== SillyTavern Compatibility Shim ====================
  const POPUP_TYPE = Object.freeze({ TEXT: 1, CONFIRM: 2, INPUT: 3, DISPLAY: 4, CROP: 5 });
  const POPUP_RESULT = Object.freeze({ AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null });

  function buildSTChatArray() {
    return state.messages.map((m) => {
      const key = String(m.id != null ? m.id : m.index);
      const mv = state.vars.message[key] || {};
      return {
        name: m.name,
        is_user: m.isUser,
        is_system: m.hidden,
        mes: m.content,
        swipe_id: m.swipeId,
        swipes: klona(m.swipes),
        variables: m.swipes.map((_, i) => klona(mv[String(i)] || {})),
        extra: klona(m.extra || {}),
        send_date: (m.raw && m.raw.createdAt) || '',
      };
    });
  }

  async function writeExtensionField(charId, key, value) {
    const c = state.characters.find((x, idx) => String(x.id) === String(charId) || idx === Number(charId)) || state.currentCharacter;
    if (!c) return;
    if (!isPlainObject(state.vars.extension.__charExt)) state.vars.extension.__charExt = {};
    const ck = String(c.id || c.name);
    if (!isPlainObject(state.vars.extension.__charExt[ck])) state.vars.extension.__charExt[ck] = {};
    state.vars.extension.__charExt[ck][key] = klona(value);
    persistExtensionSettings();
  }

  function callGenericPopup(content, type, inputValue) {
    const text = String(content == null ? '' : content).replace(/<[^>]+>/g, '');
    if (type === POPUP_TYPE.CONFIRM) {
      return Promise.resolve(window.confirm(text) ? POPUP_RESULT.AFFIRMATIVE : POPUP_RESULT.NEGATIVE);
    }
    if (type === POPUP_TYPE.INPUT) {
      const val = window.prompt(text, inputValue || '');
      return Promise.resolve(val === null ? POPUP_RESULT.CANCELLED : val);
    }
    toast(text);
    return Promise.resolve(POPUP_RESULT.AFFIRMATIVE);
  }

  function estimateTokenCount(text) {
    const s = String(text == null ? '' : text);
    let cjk = 0;
    for (let i = 0; i < s.length; i++) {
      if (s.charCodeAt(i) > 0x7f) cjk++;
    }
    return Math.ceil(cjk * 1.2 + (s.length - cjk) * 0.28);
  }

  function getPresetManagerShim() {
    return {
      getSelectedPresetName: () => getLoadedPresetName(),
      getCompletionPresetByName: (name) => getPreset(name),
      savePreset: (name, data) => replacePreset(name, data),
      selectPreset: (name) => loadPreset(name),
      getAllPresets: () => getPresetNames(),
    };
  }

  function getSillyTavernContext() {
    const thisChid = state.currentCharacter
      ? state.characters.findIndex((c) => c.id === state.currentCharacter.id)
      : -1;
    const chatArr = buildSTChatArray();
    return {
      chat: chatArr,
      characters: state.characters.map(toSTCharacter),
      this_chid: thisChid >= 0 ? thisChid : 0,
      characterId: thisChid >= 0 ? thisChid : 0,
      name1: getCurrentPersonaName() || 'User',
      name2: getCurrentCharacterName() || 'Assistant',
      groupId: null,
      chatId: state.chat ? String(state.chat.id) : '',
      getCurrentChatId: () => (state.chat ? String(state.chat.id) : ''),
      extensionSettings: state.vars.extension,
      chatMetadata: state.chatMetadata,
      eventSource,
      event_types: tavern_events,
      eventTypes: tavern_events,
      saveSettingsDebounced: persistExtensionSettings,
      saveSettings: persistExtensionSettings,
      saveChat: () => Promise.resolve(),
      saveMetadata: persistChatMetadata,
      saveMetadataDebounced: persistChatMetadata,
      substituteParams: (text) => substitudeMacros(text),
      generate: (opts) => generate(opts),
      generateQuietPrompt: (quietPrompt) => generateRaw({ ordered_prompts: quietPrompt }),
      generateRaw: (opts) => generateRaw(typeof opts === 'string' ? { ordered_prompts: opts } : opts),
      stopGeneration: () => stopAllGeneration(),
      executeSlashCommands: (cmd) => triggerSlash(cmd),
      executeSlashCommandsWithOptions: (cmd) => triggerSlash(cmd).then((pipe) => ({ pipe })),
      getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
      getPresetManager: getPresetManagerShim,
      getTokenCountAsync: async (text) => estimateTokenCount(text),
      getTokenizerModel: () => 'cl100k_base',
      writeExtensionField,
      callGenericPopup,
      callPopup: callGenericPopup,
      POPUP_TYPE,
      POPUP_RESULT,
      maxContext: 200000,
      onlineStatus: navigator.onLine ? 'connected' : 'no_connection',
      mainApi: 'openai',
      chatCompletionSettings: getPreset('in_use').settings,
    };
  }

  const SillyTavernShim = {
    getContext: getSillyTavernContext,
    saveSettingsDebounced: persistExtensionSettings,
    saveSettings: persistExtensionSettings,
    extensionSettings: state.vars.extension,
  };
