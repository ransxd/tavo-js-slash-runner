  // ==================== Prompt Injection, Generation & Globals ====================
  const placeholder_prompt_default_order = [
    { role: 'system', identifier: 'main', enabled: true },
    { role: 'system', identifier: 'worldInfoBefore', enabled: true },
    { role: 'system', identifier: 'personaDescription', enabled: true },
    { role: 'system', identifier: 'charDescription', enabled: true },
    { role: 'system', identifier: 'charPersonality', enabled: true },
    { role: 'system', identifier: 'scenario', enabled: true },
    { role: 'system', identifier: 'worldInfoAfter', enabled: true },
    { role: 'system', identifier: 'dialogueExamples', enabled: true },
    { role: 'system', identifier: 'chatHistory', enabled: true },
    { role: 'system', identifier: 'jailbreak', enabled: true },
  ];

  function injectPrompts(prompts, options) {
    const arr = Array.isArray(prompts) ? prompts : [];
    const ids = [];
    for (const p of arr) {
      if (!p || typeof p !== 'object') continue;
      const id = String(p.id || uuidv4());
      ids.push(id);
      state.injects.set(id, { ...p, id });
    }
    let removed = false;
    const uninject = () => {
      if (removed) return;
      removed = true;
      uninjectPrompts(ids);
    };
    if (options && options.once) {
      const handler = () => uninject();
      addListener('inject-once', tavern_events.GENERATION_ENDED, handler, { once: true });
      addListener('inject-once', tavern_events.GENERATION_STOPPED, handler, { once: true });
      addListener('inject-once', iframe_events.GENERATION_ENDED, handler, { once: true });
    }
    emitPluginPanelEvent('jsr-state-updated', { reason: 'injectPrompts' });
    return { uninject };
  }

  function uninjectPrompts(ids) {
    if (!Array.isArray(ids)) return;
    for (const id of ids) state.injects.delete(String(id));
    emitPluginPanelEvent('jsr-state-updated', { reason: 'uninjectPrompts' });
  }

  function buildPromptStringFromConfig(cfg) {
    const parts = [];
    if (Array.isArray(cfg.ordered_prompts)) {
      for (const item of cfg.ordered_prompts) {
        if (typeof item === 'string') {
          if (item === 'char_description' && state.currentCharacter) parts.push(state.currentCharacter.description || '');
          else if (item === 'char_personality' && state.currentCharacter) parts.push(state.currentCharacter.personality || '');
          else if (item === 'scenario' && state.currentCharacter) parts.push(state.currentCharacter.scenario || '');
          else if (item === 'persona_description' && state.currentPersona) parts.push(state.currentPersona.description || '');
          else if (item === 'chat_history') {
            parts.push(state.messages.slice(-16).map((m) => `${m.name}: ${m.content}`).join('\n'));
          } else if (item === 'user_input' && cfg.user_input) {
            parts.push(String(cfg.user_input));
          }
        } else if (item && typeof item === 'object' && item.content) {
          parts.push(`[${item.role || 'system'}] ${substitudeMacros(String(item.content))}`);
        }
      }
    } else {
      if (state.currentCharacter && state.currentCharacter.description) {
        parts.push(`[Character: ${state.currentCharacter.name}]\n${state.currentCharacter.description}`);
      }
      if (cfg.injects && Array.isArray(cfg.injects)) {
        for (const inj of cfg.injects) {
          if (inj && inj.content) parts.push(substitudeMacros(String(inj.content)));
        }
      }
      if (state.messages.length) {
        parts.push(state.messages.slice(-16).map((m) => `${m.name}: ${m.content}`).join('\n'));
      }
      if (cfg.user_input) parts.push(`User: ${substitudeMacros(String(cfg.user_input))}`);
    }
    return parts.filter(Boolean).join('\n\n');
  }

  async function runGenerateInternal(config, isRaw) {
    const cfg = config || {};
    const genId = String(cfg.generation_id || uuidv4());
    state.generating = true;
    state.activeGenerations.set(genId, { id: genId, cancelled: false, startedAt: Date.now() });

    await emitEvent(iframe_events.GENERATION_REQUESTED, genId, isRaw ? 'generateRaw' : 'generate', cfg);
    await emitEvent(iframe_events.GENERATION_STARTED, genId);

    try {
      // If caller asks for normal chat send with user_input and no overrides, optionally trigger Tavo composer send
      if (!isRaw && !cfg.ordered_prompts && !cfg.should_return_reasoning && !cfg.custom_api && cfg.user_input && !cfg.should_stream && cfg.should_send_to_chat) {
        await tavo.input.set(String(cfg.user_input));
        await tavo.input.send();
        await emitEvent(iframe_events.GENERATION_ENDED, '', genId);
        return '';
      }

      const promptText = isRaw && typeof cfg.ordered_prompts === 'string'
        ? substitudeMacros(cfg.ordered_prompts)
        : buildPromptStringFromConfig(cfg);

      // Direct custom OpenAI-compatible API if caller supplied custom_api.apiurl + key
      let resultText = '';
      let reasoning = '';
      if (cfg.custom_api && cfg.custom_api.apiurl) {
        const url = cfg.custom_api.apiurl.replace(/\/+$/, '') + '/chat/completions';
        const headers = { 'Content-Type': 'application/json' };
        if (cfg.custom_api.key) headers.Authorization = `Bearer ${cfg.custom_api.key}`;
        const body = {
          model: cfg.custom_api.model || 'gpt-4o-mini',
          messages: Array.isArray(cfg.ordered_prompts) && cfg.ordered_prompts.some((x) => x && x.role)
            ? cfg.ordered_prompts.filter((x) => x && x.role && x.content).map((x) => ({ role: x.role, content: substitudeMacros(String(x.content)) }))
            : [{ role: 'user', content: promptText }],
          stream: false,
        };
        if (typeof cfg.custom_api.temperature === 'number') body.temperature = cfg.custom_api.temperature;
        const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
        const data = await resp.json();
        const choice = data && data.choices && data.choices[0];
        resultText = (choice && choice.message && choice.message.content) || '';
        reasoning = (choice && choice.message && choice.message.reasoning_content) || '';
      } else {
        const genOpts = {};
        if (typeof cfg.max_tokens === 'number') genOpts.maxTokens = cfg.max_tokens;
        if (typeof cfg.temperature === 'number') genOpts.temperature = cfg.temperature;
        resultText = String((await tavo.text.generate(promptText, Object.keys(genOpts).length ? genOpts : undefined)) || '');
      }

      if (cfg.should_stream) {
        await emitEvent(iframe_events.STREAM_TOKEN_RECEIVED_FULLY, resultText, genId);
        await emitEvent(iframe_events.STREAM_TOKEN_RECEIVED_INCREMENTALLY, resultText, genId);
      }
      await emitEvent(iframe_events.GENERATION_ENDED, resultText, genId, reasoning);
      if (cfg.should_return_reasoning) return { content: resultText, reasoning };
      return resultText;
    } catch (err) {
      addLog('error', 'generate', `Generation ${genId} failed:`, err);
      throw err;
    } finally {
      state.activeGenerations.delete(genId);
      state.generating = state.activeGenerations.size > 0;
    }
  }

  const generate = (config) => runGenerateInternal(config, false);
  const generateRaw = (config) => runGenerateInternal(config, true);

  function stopGenerationById(genId) {
    const entry = state.activeGenerations.get(String(genId));
    if (!entry) return false;
    entry.cancelled = true;
    state.activeGenerations.delete(String(genId));
    state.generating = state.activeGenerations.size > 0;
    emitEvent(tavern_events.GENERATION_STOPPED);
    return true;
  }

  function stopAllGeneration() {
    const had = state.activeGenerations.size > 0;
    state.activeGenerations.clear();
    state.generating = false;
    if (had) emitEvent(tavern_events.GENERATION_STOPPED);
    return had;
  }

  async function getModelList(apiUrl, apiKey) {
    const url = String(apiUrl || '').replace(/\/+$/, '') + '/models';
    if (!apiUrl) return [];
    const headers = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const resp = await fetch(url, { headers });
    const data = await resp.json();
    return Array.isArray(data && data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
  }

  const getProxyPresetNames = () => [];

  // ---- Global Initialization Registry ----
  function initializeGlobal(name, value) {
    state.globals.set(name, value);
    try { window[name] = value; } catch (_) {}
    const waiters = state.globalWaiters.get(name);
    if (waiters) {
      state.globalWaiters.delete(name);
      waiters.forEach((w) => w.resolve(value));
    }
    return value;
  }

  function waitGlobalInitialized(name, timeoutMs) {
    if (state.globals.has(name)) return Promise.resolve(state.globals.get(name));
    if (window[name] !== undefined) return Promise.resolve(window[name]);
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject };
      if (!state.globalWaiters.has(name)) state.globalWaiters.set(name, []);
      state.globalWaiters.get(name).push(entry);
      if (timeoutMs && timeoutMs > 0) {
        safeSetTimeout(() => {
          const list = state.globalWaiters.get(name);
          if (list) {
            const idx = list.indexOf(entry);
            if (idx !== -1) list.splice(idx, 1);
            resolve(undefined);
          }
        }, timeoutMs);
      }
    });
  }
