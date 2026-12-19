  // ==================== Events System ====================
  const iframe_events = Object.freeze({
    MESSAGE_IFRAME_RENDER_STARTED: 'message_iframe_render_started',
    MESSAGE_IFRAME_RENDER_ENDED: 'message_iframe_render_ended',
    GENERATION_REQUESTED: 'js_generation_requested',
    GENERATION_STARTED: 'js_generation_started',
    STREAM_TOKEN_RECEIVED_FULLY: 'js_stream_token_received_fully',
    STREAM_TOKEN_RECEIVED_INCREMENTALLY: 'js_stream_token_received_incrementally',
    REASONING_TOKEN_RECEIVED_FULLY: 'js_reasoning_token_received_fully',
    REASONING_TOKEN_RECEIVED_INCREMENTALLY: 'js_reasoning_token_received_incrementally',
    GENERATION_ENDED: 'js_generation_ended',
  });

  const tavern_events = Object.freeze({
    APP_READY: 'app_ready',
    EXTRAS_CONNECTED: 'extras_connected',
    MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_DELETED: 'message_deleted',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_FILE_EMBEDDED: 'message_file_embedded',
    MESSAGE_REASONING_EDITED: 'message_reasoning_edited',
    MESSAGE_REASONING_DELETED: 'message_reasoning_deleted',
    MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
    MORE_MESSAGES_LOADED: 'more_messages_loaded',
    IMPERSONATE_READY: 'impersonate_ready',
    CHAT_CHANGED: 'chat_id_changed',
    GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    GENERATION_STARTED: 'generation_started',
    GENERATION_STOPPED: 'generation_stopped',
    GENERATION_ENDED: 'generation_ended',
    SD_PROMPT_PROCESSING: 'sd_prompt_processing',
    EXTENSIONS_FIRST_LOAD: 'extensions_first_load',
    EXTENSION_SETTINGS_LOADED: 'extension_settings_loaded',
    SETTINGS_LOADED: 'settings_loaded',
    SETTINGS_UPDATED: 'settings_updated',
    MOVABLE_PANELS_RESET: 'movable_panels_reset',
    SETTINGS_LOADED_BEFORE: 'settings_loaded_before',
    SETTINGS_LOADED_AFTER: 'settings_loaded_after',
    CHATCOMPLETION_SOURCE_CHANGED: 'chatcompletion_source_changed',
    CHATCOMPLETION_MODEL_CHANGED: 'chatcompletion_model_changed',
    OAI_PRESET_CHANGED_BEFORE: 'oai_preset_changed_before',
    OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after',
    OAI_PRESET_EXPORT_READY: 'oai_preset_export_ready',
    OAI_PRESET_IMPORT_READY: 'oai_preset_import_ready',
    WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
    WORLDINFO_UPDATED: 'worldinfo_updated',
    CHARACTER_EDITOR_OPENED: 'character_editor_opened',
    CHARACTER_EDITED: 'character_edited',
    CHARACTER_PAGE_LOADED: 'character_page_loaded',
    USER_MESSAGE_RENDERED: 'user_message_rendered',
    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    FORCE_SET_BACKGROUND: 'force_set_background',
    CHAT_DELETED: 'chat_deleted',
    CHAT_CREATED: 'chat_created',
    GENERATE_BEFORE_COMBINE_PROMPTS: 'generate_before_combine_prompts',
    GENERATE_AFTER_COMBINE_PROMPTS: 'generate_after_combine_prompts',
    GENERATE_AFTER_DATA: 'generate_after_data',
    WORLD_INFO_ACTIVATED: 'world_info_activated',
    TEXT_COMPLETION_SETTINGS_READY: 'text_completion_settings_ready',
    CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
    CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
    CHARACTER_FIRST_MESSAGE_SELECTED: 'character_first_message_selected',
    CHARACTER_DELETED: 'characterDeleted',
    CHARACTER_DUPLICATED: 'character_duplicated',
    CHARACTER_RENAMED: 'character_renamed',
    CHARACTER_RENAMED_IN_PAST_CHAT: 'character_renamed_in_past_chat',
    SMOOTH_STREAM_TOKEN_RECEIVED: 'stream_token_received',
    STREAM_TOKEN_RECEIVED: 'stream_token_received',
    STREAM_REASONING_DONE: 'stream_reasoning_done',
    FILE_ATTACHMENT_DELETED: 'file_attachment_deleted',
    WORLDINFO_FORCE_ACTIVATE: 'worldinfo_force_activate',
    OPEN_CHARACTER_LIBRARY: 'open_character_library',
    ONLINE_STATUS_CHANGED: 'online_status_changed',
    IMAGE_SWIPED: 'image_swiped',
    CONNECTION_PROFILE_LOADED: 'connection_profile_loaded',
    CONNECTION_PROFILE_CREATED: 'connection_profile_created',
    CONNECTION_PROFILE_DELETED: 'connection_profile_deleted',
    CONNECTION_PROFILE_UPDATED: 'connection_profile_updated',
    TOOL_CALLS_PERFORMED: 'tool_calls_performed',
    TOOL_CALLS_RENDERED: 'tool_calls_rendered',
    CHARACTER_MANAGEMENT_DROPDOWN: 'charManagementDropdown',
    SECRET_WRITTEN: 'secret_written',
    SECRET_DELETED: 'secret_deleted',
    SECRET_ROTATED: 'secret_rotated',
    SECRET_EDITED: 'secret_edited',
    PRESET_CHANGED: 'preset_changed',
    PRESET_DELETED: 'preset_deleted',
    PRESET_RENAMED: 'preset_renamed',
    PRESET_RENAMED_BEFORE: 'preset_renamed_before',
    MAIN_API_CHANGED: 'main_api_changed',
    WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
    WORLDINFO_SCAN_DONE: 'worldinfo_scan_done',
    MEDIA_ATTACHMENT_DELETED: 'media_attachment_deleted',
  });

  const NUMERIC_MSG_EVENTS = new Set([
    tavern_events.MESSAGE_SWIPED,
    tavern_events.MESSAGE_SENT,
    tavern_events.MESSAGE_RECEIVED,
    tavern_events.MESSAGE_EDITED,
    tavern_events.MESSAGE_UPDATED,
    tavern_events.MESSAGE_DELETED,
    tavern_events.USER_MESSAGE_RENDERED,
    tavern_events.CHARACTER_MESSAGE_RENDERED,
  ]);

  // Event bus keyed by event_type -> Array<{ owner, raw, wrapped, once }>
  const eventListeners = new Map();

  function getEventBucket(type) {
    if (!eventListeners.has(type)) eventListeners.set(type, []);
    return eventListeners.get(type);
  }

  function addListener(owner, type, listener, opts) {
    if (typeof listener !== 'function') return { stop: () => {} };
    const options = opts || {};
    const bucket = getEventBucket(type);
    const existingIdx = bucket.findIndex((x) => x.owner === owner && x.raw === listener);
    if (existingIdx !== -1) {
      if (options.position === 'first') {
        const [item] = bucket.splice(existingIdx, 1);
        bucket.unshift(item);
      } else if (options.position === 'last') {
        const [item] = bucket.splice(existingIdx, 1);
        bucket.push(item);
      }
      return { stop: () => removeListener(owner, type, listener) };
    }

    const item = { owner: owner || 'host', raw: listener, once: !!options.once };
    if (options.position === 'first') bucket.unshift(item);
    else bucket.push(item);
    return { stop: () => removeListener(owner, type, listener) };
  }

  function removeListener(owner, type, listener) {
    const bucket = eventListeners.get(type);
    if (!bucket) return;
    for (let i = bucket.length - 1; i >= 0; i--) {
      if ((owner === null || bucket[i].owner === owner) && bucket[i].raw === listener) {
        bucket.splice(i, 1);
      }
    }
  }

  function clearOwnerEvent(owner, type) {
    const bucket = eventListeners.get(type);
    if (!bucket) return;
    for (let i = bucket.length - 1; i >= 0; i--) {
      if (bucket[i].owner === owner) bucket.splice(i, 1);
    }
  }

  function clearOwnerListener(owner, listener) {
    for (const bucket of eventListeners.values()) {
      for (let i = bucket.length - 1; i >= 0; i--) {
        if (bucket[i].owner === owner && bucket[i].raw === listener) bucket.splice(i, 1);
      }
    }
  }

  function clearOwnerAll(owner) {
    for (const bucket of eventListeners.values()) {
      for (let i = bucket.length - 1; i >= 0; i--) {
        if (bucket[i].owner === owner) bucket.splice(i, 1);
      }
    }
  }

  async function emitEvent(type, ...args) {
    const bucket = eventListeners.get(type);
    if (!bucket || !bucket.length) return;
    if (NUMERIC_MSG_EVENTS.has(type) && args.length > 0 && args[0] !== undefined) {
      const n = parseInt(args[0], 10);
      if (!isNaN(n)) args[0] = n;
    }
    const snapshot = bucket.slice();
    for (const item of snapshot) {
      if (item.once) {
        removeListener(item.owner, type, item.raw);
      }
      try {
        await item.raw(...args);
      } catch (err) {
        addLog('error', 'event', `Listener for "${type}" (${item.owner}) threw:`, err);
      }
    }
  }

  function emitEventAndWait(type, ...args) {
    return emitEvent(type, ...args);
  }

  const eventSource = {
    on: (type, fn) => addListener('st-shim', type, fn),
    once: (type, fn) => addListener('st-shim', type, fn, { once: true }),
    makeFirst: (type, fn) => addListener('st-shim', type, fn, { position: 'first' }),
    makeLast: (type, fn) => addListener('st-shim', type, fn, { position: 'last' }),
    removeListener: (type, fn) => removeListener('st-shim', type, fn),
    emit: (type, ...args) => emitEvent(type, ...args),
    emitAndWait: (type, ...args) => emitEventAndWait(type, ...args),
  };

  function getButtonEventName(scriptId, buttonName) {
    return `TH-button:${String(scriptId || '')}:${String(buttonName || '')}`;
  }

  function registerTavoLifecycleHooks() {
    const bind = (evtName, handler) => {
      try {
        const unsub = tavo.plugin.on(evtName, handler);
        if (typeof unsub === 'function') unsubs.push(unsub);
      } catch (err) {
        addLog('warn', 'hooks', `Unable to subscribe ${evtName}:`, err && err.message || err);
      }
    };

    bind('chat:opened', async (ev) => {
      await syncAllFromTavo(true);
      await emitEvent(tavern_events.CHAT_CHANGED, String((ev && ev.chatId) || (state.chat && state.chat.id) || ''));
      await emitEvent(tavern_events.APP_READY);
      await emitEvent(tavern_events.EXTENSIONS_FIRST_LOAD);
      scheduleScan();
      ensureScriptsBooted();
      emitPluginPanelEvent('jsr-state-updated', { reason: 'chat:opened' });
    });

    bind('chat:closed', async () => {
      disposeScriptFrames();
    });

    bind('chat:updated', async (ev) => {
      const prevPreset = currentPresetKey();
      const prevChar = currentCharKey();
      await syncAllFromTavo(false);
      if (currentPresetKey() !== prevPreset) {
        await emitEvent(tavern_events.PRESET_CHANGED, { apiId: 'openai', name: currentPresetKey() });
        await emitEvent(tavern_events.OAI_PRESET_CHANGED_AFTER);
        reloadScriptsIfNeeded();
      }
      if (currentCharKey() !== prevChar) {
        await emitEvent(tavern_events.CHARACTER_EDITED, { detail: { id: currentCharKey(), character: state.currentCharacter || {} } });
        reloadScriptsIfNeeded();
      }
      emitPluginPanelEvent('jsr-state-updated', { reason: 'chat:updated', ev });
    });

    bind('message:added', async (ev) => {
      await syncMessagesFromTavo();
      const idx = ev && ev.message && typeof ev.message.index === 'number'
        ? ev.message.index
        : Math.max(0, state.messages.length - 1);
      const isUser = !!(ev && ev.message && ev.message.isUser);
      await emitEvent(isUser ? tavern_events.MESSAGE_SENT : tavern_events.MESSAGE_RECEIVED, idx, 'normal');
      await emitEvent(isUser ? tavern_events.USER_MESSAGE_RENDERED : tavern_events.CHARACTER_MESSAGE_RENDERED, idx, 'normal');
      safeSetTimeout(scheduleScan, 40);
      safeSetTimeout(scheduleScan, 250);
      safeSetTimeout(scheduleScan, 700);
      emitPluginPanelEvent('jsr-state-updated', { reason: 'message:added', idx });
    });

    bind('message:updated', async (ev) => {
      await syncMessagesFromTavo();
      const idx = ev && ev.message && typeof ev.message.index === 'number'
        ? ev.message.index
        : Math.max(0, state.messages.length - 1);
      await emitEvent(tavern_events.MESSAGE_UPDATED, idx);
      await emitEvent(tavern_events.MESSAGE_EDITED, idx);
      safeSetTimeout(scheduleScan, 40);
      safeSetTimeout(scheduleScan, 250);
      emitPluginPanelEvent('jsr-state-updated', { reason: 'message:updated', idx });
    });

    bind('message:deleted', async (ev) => {
      await syncMessagesFromTavo();
      const idx = ev && ev.message && typeof ev.message.index === 'number' ? ev.message.index : -1;
      await emitEvent(tavern_events.MESSAGE_DELETED, idx);
      emitPluginPanelEvent('jsr-state-updated', { reason: 'message:deleted', idx });
    });

    bind('generation:prepare', async (ev) => {
      await emitEvent(tavern_events.GENERATION_STARTED, (ev && ev.source) || 'reply', {}, false);
      await emitEvent(tavern_events.GENERATION_AFTER_COMMANDS, (ev && ev.source) || 'reply', {}, false);
      if (getRuntimeSettings().enablePromptInject && state.injects.size > 0 && ev && typeof ev.addContext === 'function') {
        const blocks = [];
        for (const p of state.injects.values()) {
          if (!p || !p.content) continue;
          if (typeof p.filter === 'function') {
            try {
              const ok = await p.filter();
              if (!ok) continue;
            } catch (_) { continue; }
          }
          blocks.push(substitudeMacros(String(p.content)));
        }
        if (blocks.length > 0) {
          ev.addContext({ text: blocks.join('\n\n') });
        }
      }
      if (getRuntimeSettings().enableMacroLike && ev && typeof ev.text === 'string' && ev.text) {
        const replaced = applyMacroLikes(ev.text, { role: 'user', message_id: state.messages.length });
        if (replaced !== ev.text) ev.text = replaced;
      }
    });

    bind('generation:success', async (ev) => {
      if (ev && typeof ev.text === 'string') {
        if (getRuntimeSettings().enableMacroLike) {
          const next = applyMacroLikes(ev.text, { role: 'assistant', message_id: state.messages.length });
          if (next && next.trim()) ev.text = next;
        }
      }
      const lastIdx = Math.max(0, state.messages.length);
      await emitEvent(tavern_events.GENERATION_ENDED, lastIdx);
      safeSetTimeout(scheduleScan, 60);
      safeSetTimeout(scheduleScan, 350);
    });

    bind('generation:cancelled', async () => {
      await emitEvent(tavern_events.GENERATION_STOPPED);
      safeSetTimeout(scheduleScan, 80);
    });

    bind('generation:error', async (ev) => {
      addLog('error', 'generate', 'Tavo generation error:', ev && ev.error);
      await emitEvent(tavern_events.GENERATION_STOPPED);
    });
  }
