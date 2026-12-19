  // ==================== Characters, Personas, Presets, Worldbooks ====================
  const default_preset = {
    settings: {
      max_context: 2000000,
      max_completion_tokens: 300,
      reply_count: 1,
      should_stream: true,
      temperature: 1,
      frequency_penalty: 0,
      presence_penalty: 0,
      repetition_penalty: 1,
      top_p: 1,
      min_p: 0,
      top_k: 0,
      top_a: 0,
      seed: -1,
      squash_system_messages: false,
      reasoning_effort: 'auto',
      request_thoughts: false,
      request_images: false,
      enable_function_calling: false,
      enable_web_search: false,
      allow_sending_images: 'disabled',
      allow_sending_videos: false,
      character_name_prefix: 'none',
      wrap_user_messages_in_quotes: false,
    },
    prompts: [],
    prompts_unused: [],
    extensions: {
      regex_scripts: [],
      tavern_helper: { scripts: [], variables: {} },
    },
  };

  const SYSTEM_PROMPT_IDS = new Set(['main', 'nsfw', 'jailbreak', 'enhanceDefinitions']);
  const PLACEHOLDER_PROMPT_IDS = new Set([
    'worldInfoBefore', 'personaDescription', 'charDescription', 'charPersonality',
    'scenario', 'worldInfoAfter', 'dialogueExamples', 'chatHistory',
  ]);
  const isPresetSystemPrompt = (p) => !!(p && SYSTEM_PROMPT_IDS.has(p.id));
  const isPresetPlaceholderPrompt = (p) => !!(p && PLACEHOLDER_PROMPT_IDS.has(p.id));
  const isPresetNormalPrompt = (p) => !!(p && !isPresetSystemPrompt(p) && !isPresetPlaceholderPrompt(p));

  async function syncAllFromTavo(reloadChatVars) {
    if (state.syncPromise) return state.syncPromise;
    state.syncPromise = (async () => {
      try {
        if (tavo.chat && tavo.chat.current) {
          state.chat = await tavo.chat.current();
        }
      } catch (err) { addLog('warn', 'sync', 'chat.current failed:', err && err.message || err); }

      if (reloadChatVars) {
        await loadChatScopedVariables();
      }

      await Promise.all([
        syncMessagesFromTavo(),
        (async () => {
          try {
            const list = await tavo.character.all();
            state.characters = Array.isArray(list) ? list : [];
            const curCharId = state.chat && (Array.isArray(state.chat.characters) && state.chat.characters[0]);
            state.currentCharacter = curCharId != null
              ? state.characters.find((c) => c.id === curCharId || c.id === (curCharId && curCharId.id)) || state.characters[0] || null
              : state.characters[0] || null;
          } catch (err) { addLog('warn', 'sync', 'character.all failed:', err && err.message || err); }
        })(),
        (async () => {
          try {
            const list = await tavo.persona.all();
            state.personas = Array.isArray(list) ? list : [];
            const pid = state.chat && (state.chat.persona && (state.chat.persona.id != null ? state.chat.persona.id : state.chat.persona));
            state.currentPersona = pid != null
              ? state.personas.find((p) => p.id === pid) || state.personas[0] || null
              : state.personas[0] || null;
          } catch (err) { addLog('warn', 'sync', 'persona.all failed:', err && err.message || err); }
        })(),
        (async () => {
          try {
            const list = await tavo.preset.all();
            state.presets = Array.isArray(list) ? list : [];
            const presetId = state.chat && (state.chat.preset && (state.chat.preset.id != null ? state.chat.preset.id : state.chat.preset));
            state.currentPreset = presetId != null
              ? state.presets.find((p) => p.id === presetId) || null
              : state.presets.find((p) => p.isDefault || p.default) || state.presets[0] || null;
          } catch (err) { addLog('warn', 'sync', 'preset.all failed:', err && err.message || err); }
        })(),
        (async () => {
          try {
            const list = await tavo.lorebook.all();
            state.lorebooks = Array.isArray(list) ? list : [];
            const lbIds = state.chat && Array.isArray(state.chat.lorebooks) ? state.chat.lorebooks : [];
            state.chatWorldbook = lbIds.length > 0
              ? (state.lorebooks.find((l) => l.id === lbIds[0] || l.id === (lbIds[0] && lbIds[0].id)) || {}).name || null
              : null;
          } catch (err) { addLog('warn', 'sync', 'lorebook.all failed:', err && err.message || err); }
        })(),
        (async () => {
          try {
            const list = await tavo.regex.all();
            state.regexes = Array.isArray(list) ? list : [];
          } catch (err) { addLog('warn', 'sync', 'regex.all failed:', err && err.message || err); }
        })(),
        (async () => {
          try {
            if (tavo.app && tavo.app.version) state.appVersion = await tavo.app.version();
          } catch (_) {}
        })(),
      ]);

      // Extract embedded tavern_helper scripts if preset or character exposes them
      if (getRuntimeSettings().autoLoadCardScripts) {
        adoptEmbeddedScriptsFromEntities();
      }
    })().finally(() => {
      state.syncPromise = null;
    });
    return state.syncPromise;
  }

  function adoptEmbeddedScriptsFromEntities() {
    const check = (scope, key, entity) => {
      const ext = entity && (entity.extensions || (entity.data && entity.data.extensions));
      const scripts = ext && ext.tavern_helper && Array.isArray(ext.tavern_helper.scripts)
        ? ext.tavern_helper.scripts
        : null;
      if (!scripts || !scripts.length) return;
      const existing = state.scriptTrees[scope][key];
      if (!existing || existing.length === 0) {
        state.scriptTrees[scope][key] = scripts.map((s) => normalizeScriptTree(s));
        addLog('info', 'scripts', `Detected ${scripts.length} embedded tavern_helper script(s) on ${scope} "${key}"`);
      }
    };
    if (state.currentPreset) check('preset', currentPresetKey(), state.currentPreset);
    if (state.currentCharacter) check('character', currentCharKey(), state.currentCharacter);
  }

  // ---- Characters ----
  const getCharacterNames = () => state.characters.map((c) => c.name);
  const getCharacterIds = () => state.characters.map((c) => String(c.id));
  const getCurrentCharacterName = () => (state.currentCharacter ? state.currentCharacter.name : null);
  const getCurrentCharacterId = () => (state.currentCharacter ? String(state.currentCharacter.id) : null);

  function findTavoCharacter(nameOrId) {
    if (!nameOrId || nameOrId === 'current') return state.currentCharacter;
    const key = String(nameOrId).replace(/\.png$/i, '');
    return state.characters.find((c) => c.name === nameOrId || c.name === key || String(c.id) === String(nameOrId)) || null;
  }

  function toSTCharacter(c) {
    if (!c) return null;
    return {
      name: c.name || '',
      avatar: c.avatar || c.avatarUrl || '',
      description: c.description || '',
      personality: c.personality || '',
      scenario: c.scenario || '',
      first_message: c.first_mes || c.firstMessage || '',
      alternate_greetings: Array.isArray(c.alternate_greetings) ? klona(c.alternate_greetings) : [],
      example_dialogue: c.mes_example || c.exampleDialogue || '',
      creator_notes: c.creator_notes || c.creatorNotes || '',
      system_prompt: c.system_prompt || c.systemPrompt || '',
      post_history_instructions: c.post_history_instructions || '',
      tags: Array.isArray(c.tags) ? klona(c.tags) : [],
      creator: c.creator || '',
      character_version: c.character_version || '',
      extensions: isPlainObject(c.extensions) ? klona(c.extensions) : {},
      raw: c,
    };
  }

  function getCharacter(nameOrId) {
    return toSTCharacter(findTavoCharacter(nameOrId || 'current'));
  }

  async function createCharacter(name, data) {
    const d = data || {};
    const payload = {
      name: String(name || d.name || 'New Character'),
      first_mes: d.first_message || d.first_mes || 'Hello!',
      description: d.description || '',
      personality: d.personality || '',
      scenario: d.scenario || '',
      mes_example: d.example_dialogue || d.mes_example || '',
      creator_notes: d.creator_notes || '',
      system_prompt: d.system_prompt || '',
      post_history_instructions: d.post_history_instructions || '',
      alternate_greetings: Array.isArray(d.alternate_greetings) ? d.alternate_greetings : [],
    };
    const res = await tavo.character.create(payload);
    await syncAllFromTavo(false);
    return res;
  }

  async function replaceCharacter(nameOrId, data) {
    const c = findTavoCharacter(nameOrId);
    if (!c) throw new Error(`Character not found: ${nameOrId}`);
    const d = data || {};
    const payload = {
      id: c.id,
      name: d.name || c.name,
      first_mes: d.first_message != null ? d.first_message : (c.first_mes || c.firstMessage || 'Hello!'),
      description: d.description != null ? d.description : (c.description || ''),
      personality: d.personality != null ? d.personality : (c.personality || ''),
      scenario: d.scenario != null ? d.scenario : (c.scenario || ''),
      mes_example: d.example_dialogue != null ? d.example_dialogue : (c.mes_example || ''),
      creator_notes: d.creator_notes != null ? d.creator_notes : (c.creator_notes || ''),
      system_prompt: d.system_prompt != null ? d.system_prompt : (c.system_prompt || ''),
      post_history_instructions: d.post_history_instructions != null ? d.post_history_instructions : (c.post_history_instructions || ''),
    };
    const res = await tavo.character.update(payload);
    await syncAllFromTavo(false);
    return res;
  }

  async function createOrReplaceCharacter(name, data) {
    return findTavoCharacter(name) ? replaceCharacter(name, data) : createCharacter(name, data);
  }

  async function updateCharacterWith(nameOrId, updater) {
    const cur = getCharacter(nameOrId);
    if (!cur) throw new Error(`Character not found: ${nameOrId}`);
    const next = await updater(cur);
    if (next) await replaceCharacter(nameOrId, next);
    return getCharacter(nameOrId);
  }

  async function deleteCharacter(nameOrId) {
    const c = findTavoCharacter(nameOrId);
    if (!c) return false;
    await tavo.character.delete(c.id);
    await syncAllFromTavo(false);
    return true;
  }

  function getCharData(name) {
    const c = findTavoCharacter(name || 'current');
    if (!c) return null;
    const st = toSTCharacter(c);
    return {
      name: st.name,
      avatar: st.avatar,
      description: st.description,
      personality: st.personality,
      scenario: st.scenario,
      first_mes: st.first_message,
      mes_example: st.example_dialogue,
      creatorcomment: st.creator_notes,
      tags: st.tags,
      data: st,
    };
  }

  const getCharAvatarPath = (name) => {
    const c = findTavoCharacter(name || 'current');
    return (c && (c.avatar || c.avatarUrl || c.image)) || '';
  };

  // ---- Personas ----
  const getPersonaNames = () => state.personas.map((p) => p.name);
  const getPersonaIds = () => state.personas.map((p) => String(p.id));
  const getCurrentPersonaName = () => (state.currentPersona ? state.currentPersona.name : 'User');
  const getCurrentPersonaId = () => (state.currentPersona ? String(state.currentPersona.id) : null);

  function findTavoPersona(nameOrId) {
    if (!nameOrId || nameOrId === 'current') return state.currentPersona;
    return state.personas.find((p) => p.name === nameOrId || String(p.id) === String(nameOrId)) || null;
  }

  function getPersona(nameOrId) {
    const p = findTavoPersona(nameOrId || 'current');
    if (!p) return null;
    return { name: p.name || '', description: p.description || '', avatar: p.avatar || '', id: p.id };
  }

  const getPersonaAvatarPath = (name) => (getPersona(name) || {}).avatar || '';

  async function createPersona(name, data) {
    const d = data || {};
    const res = await tavo.persona.create({ name: String(name || d.name || 'User'), description: String(d.description || '') });
    await syncAllFromTavo(false);
    return res;
  }

  async function replacePersona(nameOrId, data) {
    const p = findTavoPersona(nameOrId);
    if (!p) throw new Error(`Persona not found: ${nameOrId}`);
    const d = data || {};
    const res = await tavo.persona.update({ id: p.id, name: d.name || p.name, description: d.description != null ? d.description : (p.description || '') });
    await syncAllFromTavo(false);
    return res;
  }

  async function createOrReplacePersona(name, data) {
    return findTavoPersona(name) ? replacePersona(name, data) : createPersona(name, data);
  }

  async function updatePersonaWith(nameOrId, updater) {
    const cur = getPersona(nameOrId);
    if (!cur) throw new Error(`Persona not found: ${nameOrId}`);
    const next = await updater(cur);
    if (next) await replacePersona(nameOrId, next);
    return getPersona(nameOrId);
  }

  async function deletePersona(nameOrId) {
    const p = findTavoPersona(nameOrId);
    if (!p) return false;
    await tavo.persona.delete(p.id);
    await syncAllFromTavo(false);
    return true;
  }

  // ---- Presets ----
  const getPresetNames = () => state.presets.map((p) => p.name);
  const getLoadedPresetName = () => (state.currentPreset ? state.currentPreset.name : '');

  function findTavoPreset(name) {
    if (!name || name === 'in_use') return state.currentPreset;
    return state.presets.find((p) => p.name === name || String(p.id) === String(name)) || null;
  }

  function toSTPreset(p) {
    if (!p) return klona(default_preset);
    const out = klona(default_preset);
    if (isPlainObject(p.settings)) out.settings = mergeReplaceArrays(out.settings, p.settings);
    if (Array.isArray(p.prompts)) out.prompts = klona(p.prompts);
    if (Array.isArray(p.prompts_unused)) out.prompts_unused = klona(p.prompts_unused);
    if (isPlainObject(p.extensions)) out.extensions = mergeReplaceArrays(out.extensions, p.extensions);
    // Tavo native preset fields fallback mapping
    if (typeof p.temperature === 'number') out.settings.temperature = p.temperature;
    if (typeof p.top_p === 'number') out.settings.top_p = p.top_p;
    if (typeof p.max_tokens === 'number') out.settings.max_completion_tokens = p.max_tokens;
    if (typeof p.stream === 'boolean') out.settings.should_stream = p.stream;
    // Attach current preset's TH scripts mirror
    const pk = String(p.name || p.id || '__default__');
    if (Array.isArray(state.scriptTrees.preset[pk])) {
      out.extensions.tavern_helper.scripts = klona(state.scriptTrees.preset[pk]);
    }
    return out;
  }

  function getPreset(name) {
    return toSTPreset(findTavoPreset(name || 'in_use'));
  }

  async function loadPreset(name) {
    const p = findTavoPreset(name);
    if (!p) return false;
    state.currentPreset = p;
    try {
      await tavo.chat.update({ preset: p.id });
    } catch (err) {
      addLog('warn', 'preset', 'tavo.chat.update preset failed:', err && err.message || err);
    }
    await emitEvent(tavern_events.PRESET_CHANGED, { apiId: 'openai', name: p.name });
    await emitEvent(tavern_events.OAI_PRESET_CHANGED_AFTER);
    reloadScriptsIfNeeded();
    return true;
  }

  async function createPreset(name, preset) {
    const data = mergeReplaceArrays(default_preset, preset || {});
    const res = await tavo.preset.create({ name: String(name), ...data });
    await syncAllFromTavo(false);
    return res;
  }

  async function replacePreset(name, preset) {
    const p = findTavoPreset(name || 'in_use');
    if (!p) throw new Error(`Preset not found: ${name}`);
    const merged = mergeReplaceArrays(default_preset, preset || {});
    const res = await tavo.preset.update({ id: p.id, name: p.name, ...merged });
    // Mirror any tavern_helper scripts update
    const thScripts = merged.extensions && merged.extensions.tavern_helper && merged.extensions.tavern_helper.scripts;
    if (Array.isArray(thScripts)) {
      state.scriptTrees.preset[String(p.name || p.id)] = thScripts.map(normalizeScriptTree);
      schedulePersist('scripts_preset', () => saveVarToTavo(STORE_KEYS.SCRIPTS_PRESET, state.scriptTrees.preset, 'global'));
    }
    await syncAllFromTavo(false);
    return res;
  }

  async function setPreset(name, preset) {
    return replacePreset(name || 'in_use', preset);
  }

  async function createOrReplacePreset(name, preset) {
    return findTavoPreset(name) ? replacePreset(name, preset) : createPreset(name, preset);
  }

  async function updatePresetWith(name, updater) {
    const cur = getPreset(name || 'in_use');
    const next = await updater(cur);
    if (next) await replacePreset(name || 'in_use', next);
    return getPreset(name || 'in_use');
  }

  async function renamePreset(oldName, newName) {
    const p = findTavoPreset(oldName);
    if (!p) throw new Error(`Preset not found: ${oldName}`);
    await tavo.preset.update({ id: p.id, name: String(newName) });
    await syncAllFromTavo(false);
    await emitEvent(tavern_events.PRESET_RENAMED, { apiId: 'openai', oldName, newName });
    return true;
  }

  async function deletePreset(name) {
    const p = findTavoPreset(name);
    if (!p) return false;
    await tavo.preset.delete(p.id);
    await syncAllFromTavo(false);
    await emitEvent(tavern_events.PRESET_DELETED, { apiId: 'openai', name });
    return true;
  }

  // ---- Worldbook / Lorebook ----
  const getWorldbookNames = () => state.lorebooks.map((l) => l.name);
  const getLorebooks = getWorldbookNames;
  const getGlobalWorldbookNames = () => klona(state.globalWorldbooks);
  const getChatWorldbookName = () => state.chatWorldbook;
  const getChatLorebook = getChatWorldbookName;

  function findTavoLorebook(name) {
    return state.lorebooks.find((l) => l.name === name || String(l.id) === String(name)) || null;
  }

  async function rebindGlobalWorldbooks(names) {
    state.globalWorldbooks = Array.isArray(names) ? names.slice() : [];
    emitEvent(tavern_events.WORLDINFO_SETTINGS_UPDATED);
  }

  function getCharWorldbookNames() {
    const lbIds = (state.currentCharacter && (state.currentCharacter.lorebooks || state.currentCharacter.worldbooks)) || [];
    const names = Array.isArray(lbIds)
      ? lbIds.map((id) => {
          const found = state.lorebooks.find((l) => l.id === id || l.name === id);
          return found ? found.name : String(id);
        })
      : [];
    return { primary: names[0] || null, additional: names.slice(1) };
  }

  const getCharLorebooks = () => getCharWorldbookNames();
  const getCurrentCharPrimaryLorebook = () => getCharWorldbookNames().primary;

  async function rebindCharWorldbooks(_char, charWbs) {
    if (!state.currentCharacter) return;
    const allNames = [];
    if (charWbs && charWbs.primary) allNames.push(charWbs.primary);
    if (charWbs && Array.isArray(charWbs.additional)) allNames.push(...charWbs.additional);
    const ids = allNames.map((n) => (findTavoLorebook(n) || {}).id).filter((x) => x != null);
    await tavo.character.update({ id: state.currentCharacter.id, name: state.currentCharacter.name, lorebooks: ids });
    await syncAllFromTavo(false);
  }

  const setCurrentCharLorebooks = (wbs) => rebindCharWorldbooks('current', wbs);

  async function rebindChatWorldbook(_chat, wbName) {
    const lb = findTavoLorebook(wbName);
    if (!lb) throw new Error(`Worldbook not found: ${wbName}`);
    await tavo.chat.update({ lorebooks: [lb.id] });
    state.chatWorldbook = lb.name;
    await syncAllFromTavo(false);
  }

  const setChatLorebook = (name) => rebindChatWorldbook('current', name);

  async function createWorldbook(name, entries) {
    const res = await tavo.lorebook.create({ name: String(name), entries: Array.isArray(entries) ? entries.map(toTavoLoreEntry) : [] });
    await syncAllFromTavo(false);
    return res;
  }

  const createLorebook = createWorldbook;

  async function getOrCreateChatWorldbook(_chat, wbName) {
    if (state.chatWorldbook) return state.chatWorldbook;
    const name = wbName || `chat_${(state.chat && state.chat.id) || uuidv4().slice(0, 8)}`;
    if (!findTavoLorebook(name)) await createWorldbook(name, []);
    await rebindChatWorldbook('current', name);
    return name;
  }

  const getOrCreateChatLorebook = getOrCreateChatWorldbook;

  async function deleteWorldbook(name) {
    const lb = findTavoLorebook(name);
    if (!lb) return false;
    await tavo.lorebook.delete(lb.id);
    await syncAllFromTavo(false);
    return true;
  }

  const deleteLorebook = deleteWorldbook;

  function toSTWorldbookEntry(e, idx) {
    const strat = e.strategy === 'constant' ? 'constant' : e.strategy === 'vectorized' ? 'vectorized' : 'selective';
    return {
      uid: e.uid != null ? e.uid : (e.id != null ? e.id : idx),
      name: e.name || e.comment || '',
      enabled: e.enabled !== undefined ? !!e.enabled : !e.disabled,
      strategy: {
        type: strat,
        keys: Array.isArray(e.keywords) ? klona(e.keywords) : (Array.isArray(e.keys) ? klona(e.keys) : []),
        keys_secondary: {
          logic: e.secondaryKeywordStrategy || 'and_any',
          keys: Array.isArray(e.secondaryKeywords) ? klona(e.secondaryKeywords) : [],
        },
        scan_depth: typeof e.scanDepth === 'number' ? e.scanDepth : 'same_as_global',
      },
      position: {
        type: e.injectionPosition === 'lorebookAfter' ? 'after_character_definition' : (e.injectionPosition === 'inChat' ? 'at_depth' : 'before_character_definition'),
        role: e.injectionRole || 'system',
        depth: typeof e.injectionDepth === 'number' ? e.injectionDepth : 4,
        order: typeof e.order === 'number' ? e.order : 100,
      },
      content: e.content || '',
      probability: typeof e.probability === 'number' ? e.probability : 100,
      recursion: {
        prevent_incoming: !!e.excludeRecursion,
        prevent_outgoing: !!e.preventRecursion,
        delay_until: e.delayUntilRecursion != null ? e.delayUntilRecursion : null,
      },
      effect: {
        sticky: e.sticky != null ? e.sticky : null,
        cooldown: e.cooldown != null ? e.cooldown : null,
        delay: e.delay != null ? e.delay : null,
      },
      extra: klona(e.extensions || {}),
    };
  }

  function toTavoLoreEntry(e) {
    const strat = e.strategy && e.strategy.type === 'constant'
      ? 'constant'
      : e.strategy && e.strategy.type === 'vectorized'
        ? 'vectorized'
        : 'keyword';
    return {
      uid: e.uid,
      name: e.name || e.comment || '',
      enabled: e.enabled !== undefined ? !!e.enabled : true,
      strategy: strat,
      keywords: e.strategy && Array.isArray(e.strategy.keys) ? e.strategy.keys.map((k) => (k instanceof RegExp ? k.toString() : String(k))) : (Array.isArray(e.keywords) ? e.keywords : []),
      secondaryKeywords: e.strategy && e.strategy.keys_secondary && Array.isArray(e.strategy.keys_secondary.keys) ? e.strategy.keys_secondary.keys.map(String) : [],
      secondaryKeywordStrategy: (e.strategy && e.strategy.keys_secondary && e.strategy.keys_secondary.logic) || 'andAny',
      scanDepth: e.strategy && typeof e.strategy.scan_depth === 'number' ? e.strategy.scan_depth : undefined,
      injectionPosition: e.position && e.position.type === 'after_character_definition' ? 'lorebookAfter' : (e.position && e.position.type === 'at_depth' ? 'inChat' : 'lorebookBefore'),
      injectionRole: (e.position && e.position.role) || 'system',
      injectionDepth: (e.position && typeof e.position.depth === 'number') ? e.position.depth : 4,
      order: (e.position && typeof e.position.order === 'number') ? e.position.order : 100,
      content: String(e.content || ''),
      probability: typeof e.probability === 'number' ? e.probability : 100,
    };
  }

  async function getWorldbook(name) {
    const lb = findTavoLorebook(name);
    if (!lb) return [];
    let full = lb;
    try {
      const fetched = await tavo.lorebook.get(lb.id);
      if (fetched) full = fetched;
    } catch (_) {}
    const entries = Array.isArray(full.entries) ? full.entries : [];
    return entries.map(toSTWorldbookEntry);
  }

  const getLorebookEntries = getWorldbook;

  async function replaceWorldbook(name, entries) {
    const lb = findTavoLorebook(name);
    if (!lb) throw new Error(`Worldbook not found: ${name}`);
    const mapped = (Array.isArray(entries) ? entries : []).map(toTavoLoreEntry);
    await tavo.lorebook.update({ id: lb.id, name: lb.name, entries: mapped });
    await syncAllFromTavo(false);
    await emitEvent(tavern_events.WORLDINFO_UPDATED, name, { entries: mapped });
    return mapped;
  }

  const replaceLorebookEntries = replaceWorldbook;

  async function createOrReplaceWorldbook(name, entries) {
    return findTavoLorebook(name) ? replaceWorldbook(name, entries) : createWorldbook(name, entries);
  }

  async function updateWorldbookWith(name, updater) {
    const cur = await getWorldbook(name);
    const next = await updater(cur);
    if (Array.isArray(next)) await replaceWorldbook(name, next);
    return getWorldbook(name);
  }

  const updateLorebookEntriesWith = updateWorldbookWith;

  async function setLorebookEntries(name, partialEntries) {
    return updateWorldbookWith(name, (entries) => {
      const map = new Map(entries.map((e) => [e.uid, e]));
      for (const p of partialEntries || []) {
        if (map.has(p.uid)) map.set(p.uid, mergeReplaceArrays(map.get(p.uid), p));
      }
      return Array.from(map.values());
    });
  }

  async function createWorldbookEntries(name, newEntries) {
    const created = [];
    await updateWorldbookWith(name, (entries) => {
      let nextUid = entries.reduce((m, e) => Math.max(m, Number(e.uid) || 0), 0) + 1;
      for (const e of newEntries || []) {
        const entry = { uid: nextUid++, enabled: true, name: '', content: '', strategy: { type: 'selective', keys: [], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' }, position: { type: 'before_character_definition', role: 'system', depth: 4, order: 100 }, probability: 100, recursion: { prevent_incoming: false, prevent_outgoing: false, delay_until: null }, effect: { sticky: null, cooldown: null, delay: null }, ...e };
        entries.push(entry);
        created.push(entry);
      }
      return entries;
    });
    return { worldbook: name, new_entries: created };
  }

  const createLorebookEntries = createWorldbookEntries;
  const createLorebookEntry = (name, entry) => createWorldbookEntries(name, [entry]).then((r) => r.new_entries[0]);

  async function deleteWorldbookEntries(name, predicate) {
    const deleted = [];
    await updateWorldbookWith(name, (entries) => {
      const keep = [];
      for (const e of entries) {
        const match = typeof predicate === 'function' ? predicate(e) : (Array.isArray(predicate) ? predicate.includes(e.uid) : e.uid === predicate);
        if (match) deleted.push(e);
        else keep.push(e);
      }
      return keep;
    });
    return { worldbook: name, deleted_entries: deleted };
  }

  const deleteLorebookEntries = deleteWorldbookEntries;
  const deleteLorebookEntry = (name, uid) => deleteWorldbookEntries(name, [uid]);

  function getLorebookSettings() {
    return {
      selected_global_lorebooks: klona(state.globalWorldbooks),
      scan_depth: 4,
      context_percentage: 25,
      budget_cap: 0,
      min_activations: 0,
      max_depth: 0,
      max_recursion_steps: 2,
      include_names: true,
      recursive: true,
      case_sensitive: false,
      match_whole_words: false,
      use_group_scoring: false,
      overflow_alert: false,
      insertion_strategy: 'evenly',
    };
  }

  function setLorebookSettings(patch) {
    if (patch && Array.isArray(patch.selected_global_lorebooks)) {
      rebindGlobalWorldbooks(patch.selected_global_lorebooks);
    }
  }

  const RawCharacter = {
    find: ({ name }) => findTavoCharacter(name),
    findIndex: (name) => state.characters.findIndex((c) => c === findTavoCharacter(name)),
    all: () => klona(state.characters),
  };
