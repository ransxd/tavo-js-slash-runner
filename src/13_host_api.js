  // ==================== Complete TavernHelper API Factory ====================
  const builtin = {
    addOneMessage: (msg) => createChatMessages([msg]),
    copyText,
    duringGenerating: () => state.generating,
    getImageTokenCost: () => 0,
    getVideoTokenCost: () => 0,
    parseRegexFromString,
    promptManager: { render: () => {}, renderDebounced: () => {} },
    reloadAndRenderChatWithoutEvents: () => syncMessagesFromTavo().then(scheduleScan),
    reloadChatWithoutEvents: () => syncMessagesFromTavo(),
    reloadEditor: () => {},
    reloadEditorDebounced: () => {},
    renderMarkdown,
    renderPromptManager: () => {},
    renderPromptManagerDebounced: () => {},
    saveSettings: persistExtensionSettings,
    uuidv4,
  };

  function createScopedTavernHelper(callerCtx) {
    const ctx = callerCtx || { owner: 'host', iframeName: 'host', messageId: -1, scriptId: '', isMessageIframe: false, isScriptIframe: false };
    const owner = ctx.owner || (ctx.scriptId ? `script:${ctx.scriptId}` : (ctx.iframeName || 'host'));

    return {
      // Events
      tavern_events,
      iframe_events,
      eventOn: (type, fn) => addListener(owner, type, fn),
      eventOnButton: (btnName, fn) => addListener(owner, getButtonEventName(ctx.scriptId, btnName), fn),
      eventMakeLast: (type, fn) => addListener(owner, type, fn, { position: 'last' }),
      eventMakeFirst: (type, fn) => addListener(owner, type, fn, { position: 'first' }),
      eventOnce: (type, fn) => addListener(owner, type, fn, { once: true }),
      eventEmit: (type, ...args) => emitEvent(type, ...args),
      eventEmitAndWait: (type, ...args) => emitEventAndWait(type, ...args),
      eventRemoveListener: (type, fn) => removeListener(owner, type, fn),
      eventClearEvent: (type) => clearOwnerEvent(owner, type),
      eventClearListener: (fn) => clearOwnerListener(owner, fn),
      eventClearAll: () => clearOwnerAll(owner),

      // Audio
      audioEnable,
      audioImport,
      audioMode,
      audioPlay,
      audioSelect,
      playAudio,
      pauseAudio,
      getAudioList,
      replaceAudioList,
      appendAudioList,
      getAudioSettings,
      setAudioSettings,
      getCurrentAudio,

      // Builtin
      builtin,

      // Character
      getCharacterNames,
      getCharacterIds,
      getCurrentCharacterName,
      getCurrentCharacterId,
      createCharacter,
      createOrReplaceCharacter,
      deleteCharacter,
      getCharacter,
      replaceCharacter,
      updateCharacterWith,
      RawCharacter,
      getCharData,
      getCharAvatarPath,
      getChatHistoryBrief,
      getChatHistoryDetail,

      // Persona
      getPersonaNames,
      getPersonaIds,
      getCurrentPersonaName,
      getCurrentPersonaId,
      getPersonaAvatarPath,
      createPersona,
      createOrReplacePersona,
      deletePersona,
      getPersona,
      replacePersona,
      updatePersonaWith,

      // Chat Messages
      getChatMessages,
      setChatMessages,
      setChatMessage,
      createChatMessages,
      deleteChatMessages,
      rotateChatMessages,
      formatAsDisplayedMessage,
      retrieveDisplayedMessage,
      refreshOneMessage,

      // Preset
      isPresetNormalPrompt,
      isPresetSystemPrompt,
      isPresetPlaceholderPrompt,
      default_preset,
      getPresetNames,
      getLoadedPresetName,
      loadPreset,
      createPreset,
      createOrReplacePreset,
      deletePreset,
      renamePreset,
      getPreset,
      replacePreset,
      updatePresetWith,
      setPreset,

      // Worldbook / Lorebook
      getWorldbookNames,
      getGlobalWorldbookNames,
      rebindGlobalWorldbooks,
      getCharWorldbookNames,
      rebindCharWorldbooks,
      getChatWorldbookName,
      rebindChatWorldbook,
      getOrCreateChatWorldbook,
      createWorldbook,
      createOrReplaceWorldbook,
      deleteWorldbook,
      getWorldbook,
      replaceWorldbook,
      updateWorldbookWith,
      createWorldbookEntries,
      deleteWorldbookEntries,
      getLorebookSettings,
      setLorebookSettings,
      getCharLorebooks,
      setCurrentCharLorebooks,
      getLorebooks,
      deleteLorebook,
      createLorebook,
      getCurrentCharPrimaryLorebook,
      getChatLorebook,
      setChatLorebook,
      getOrCreateChatLorebook,
      getLorebookEntries,
      replaceLorebookEntries,
      updateLorebookEntriesWith,
      setLorebookEntries,
      createLorebookEntries,
      createLorebookEntry,
      deleteLorebookEntries,
      deleteLorebookEntry,

      // Regex & Macro
      formatAsTavernRegexedString,
      isCharacterTavernRegexesEnabled,
      getTavernRegexes,
      replaceTavernRegexes,
      updateTavernRegexesWith,
      substitudeMacros,
      registerMacroLike,
      unregisterMacroLike,

      // Inject & Generate
      builtin_prompt_default_order: placeholder_prompt_default_order,
      injectPrompts,
      uninjectPrompts,
      getModelList,
      getProxyPresetNames,
      generate,
      generateRaw,
      stopGenerationById,
      stopAllGeneration,

      // Global Registry
      initializeGlobal,
      waitGlobalInitialized,

      // Scripts
      getAllEnabledScriptButtons,
      getScriptTrees,
      replaceScriptTrees,
      updateScriptTreesWith,
      getButtonEvent: (name) => getButtonEventName(ctx.scriptId, name),
      getScriptButtons: () => getScriptButtons(ctx.scriptId),
      replaceScriptButtons: (p1, p2) => replaceScriptButtons(typeof p1 === 'string' ? p1 : ctx.scriptId, typeof p1 === 'string' ? p2 : p1),
      updateScriptButtonsWith: (updater) => {
        const cur = getScriptButtons(ctx.scriptId);
        const res = updater(cur);
        if (isPromiseLike(res)) return res.then((next) => { replaceScriptButtons(ctx.scriptId, next); return next; });
        replaceScriptButtons(ctx.scriptId, res);
        return res;
      },
      appendInexistentScriptButtons: (p1, p2) => {
        const add = typeof p1 === 'string' ? p2 : p1;
        const cur = getScriptButtons(ctx.scriptId);
        const next = cur.concat((add || []).filter((b) => !cur.some((x) => x.name === b.name)));
        replaceScriptButtons(typeof p1 === 'string' ? p1 : ctx.scriptId, next);
        return next;
      },
      getScriptName: () => {
        const m = state.scriptRuntimeMeta.get(ctx.scriptId);
        return m && m.script ? m.script.name : '';
      },
      getScriptInfo: () => {
        const m = state.scriptRuntimeMeta.get(ctx.scriptId);
        return m && m.script ? m.script.info : '';
      },
      replaceScriptInfo: (info) => {
        const m = state.scriptRuntimeMeta.get(ctx.scriptId);
        if (m && m.script) m.script.info = String(info || '');
      },
      getScriptWorldbookName: () => null,

      // Variables
      registerVariableSchema,
      getVariables: (opt) => getVariables(opt, ctx),
      getAllVariables: () => getAllVariables(ctx),
      replaceVariables: (v, opt) => replaceVariables(v, opt, ctx),
      updateVariablesWith: (u, opt) => updateVariablesWith(u, opt, ctx),
      insertOrAssignVariables: (v, opt) => insertOrAssignVariables(v, opt, ctx),
      insertVariables: (v, opt) => insertVariables(v, opt, ctx),
      deleteVariable: (p, opt) => deleteVariable(p, opt, ctx),

      // Slash
      triggerSlash: (cmd) => triggerSlash(cmd, ctx),
      triggerSlashWithResult: (cmd) => triggerSlash(cmd, ctx),

      // Files & Raw Imports
      getTavernFile,
      uploadTavernFile,
      deleteTavernFile,
      importRawCharacter,
      importRawPreset,
      importRawChat,
      importRawWorldbook,
      importRawTavernRegex,

      // Extensions & Version
      isAdmin,
      getTavernHelperExtensionId,
      getExtensionType,
      getExtensionStatus,
      isInstalledExtension,
      installExtension,
      uninstallExtension,
      reinstallExtension,
      updateExtension,
      getTavernHelperVersion,
      getFrontendVersion: getTavernHelperVersion,
      updateTavernHelper,
      updateFrontendVersion: updateTavernHelper,
      getTavernVersion,

      // Utils
      getLastMessageId,
      getMessageId,
      getCurrentMessageId: () => ctx.messageId,
      getIframeName: () => ctx.iframeName || '',
      getScriptId: () => ctx.scriptId || '',
      reloadIframe: () => handleBridgeMessage({ channel: BRIDGE_CHANNEL, frameId: ctx.frameId, type: 'reloadIframe' }),
      errorCatched: (fn) => (...args) => {
        try {
          const r = fn(...args);
          if (isPromiseLike(r)) return r.catch((err) => { addLog('error', owner, err); toast(String(err.message || err)); });
          return r;
        } catch (err) {
          addLog('error', owner, err);
          toast(String(err.message || err));
        }
      },

      // Private internals referenced by predefine.js
      _th_impl: {
        _init: () => {},
        _log: (level, ...args) => addLog(level, ctx.iframeName || owner, ...args),
        _clearLog: () => { state.logs.length = 0; },
        writeExtensionField,
      },
    };
  }

  function getDiagnostics() {
    const sample = (arr) => (Array.isArray(arr) && arr.length ? Object.keys(arr[0]) : []);
    return {
      pluginId: PLUGIN_ID,
      version: JSR_VERSION,
      upstreamVersion: JSR_UPSTREAM_VERSION,
      appVersion: state.appVersion,
      theme: state.theme,
      tavoApis: {
        chat: !!(tavo.chat && tavo.chat.current),
        message: !!(tavo.message && tavo.message.find),
        messageVariant: !!(tavo.message && tavo.message.variant),
        character: !!(tavo.character && tavo.character.all),
        persona: !!(tavo.persona && tavo.persona.all),
        preset: !!(tavo.preset && tavo.preset.all),
        lorebook: !!(tavo.lorebook && tavo.lorebook.all),
        regex: !!(tavo.regex && tavo.regex.all),
        variable: !!(tavo.variable && tavo.variable.get),
        input: !!(tavo.input && tavo.input.set),
        textGenerate: !!(tavo.text && tavo.text.generate),
        file: !!(tavo.file && tavo.file.save),
        tts: !!(tavo.tts && tavo.tts.play),
        vector: !!tavo.vector,
        mcp: !!tavo.mcp,
      },
      globals: {
        lodash: typeof window._ === 'function',
        showdown: !!window.showdown,
        jquery: typeof window.$ === 'function',
      },
      counts: {
        messages: state.messages.length,
        characters: state.characters.length,
        personas: state.personas.length,
        presets: state.presets.length,
        lorebooks: state.lorebooks.length,
        regexGroups: state.regexes.length,
        messageFrames: state.messageFrames.size,
        scriptFrames: state.scriptRuntimeMeta.size,
        activeInjects: state.injects.size,
        activeMacros: state.macros.length,
        logs: state.logs.length,
      },
      current: {
        chatId: state.chat ? state.chat.id : null,
        chatKeys: state.chat ? Object.keys(state.chat) : [],
        character: getCurrentCharacterName(),
        persona: getCurrentPersonaName(),
        preset: getLoadedPresetName(),
        chatWorldbook: state.chatWorldbook,
        msgSampleKeys: sample(state.messages.map((m) => m.raw)),
        presetSampleKeys: sample(state.presets),
        presetHasExtensions: !!(state.currentPreset && state.currentPreset.extensions),
        charHasExtensions: !!(state.currentCharacter && state.currentCharacter.extensions),
        lorebookSampleKeys: sample(state.lorebooks),
        regexSampleKeys: sample(state.regexes),
      },
    };
  }
