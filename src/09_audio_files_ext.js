  // ==================== Audio, Files, Raw Imports & Extension Stubs ====================
  const audioElements = { bgm: null, ambient: null };

  function ensureAudioEl(type) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    if (!audioElements[key]) {
      const el = new Audio();
      el.loop = state.audio[key].mode === 'single';
      el.volume = clamp((state.audio.volume || 100) / 100, 0, 1);
      el.muted = !!state.audio.muted;
      el.addEventListener('ended', () => {
        const ch = state.audio[key];
        if (!ch.list.length) { ch.playing = false; return; }
        if (ch.mode === 'single') { el.currentTime = 0; el.play().catch(() => {}); return; }
        if (ch.mode === 'stop') { ch.playing = false; return; }
        const curIdx = ch.list.findIndex((x) => x.url === (ch.current && ch.current.url));
        const nextIdx = ch.mode === 'random'
          ? Math.floor(Math.random() * ch.list.length)
          : (curIdx + 1) % ch.list.length;
        playAudio(key, ch.list[nextIdx]);
      });
      audioElements[key] = el;
    }
    return audioElements[key];
  }

  function saveAudioState() {
    schedulePersist('audio', () => saveVarToTavo(STORE_KEYS.AUDIO_STATE, state.audio, 'global'));
  }

  function playAudio(type, audio) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    const ch = state.audio[key];
    const target = typeof audio === 'string' ? { url: audio, title: audio.split('/').pop() } : (audio || ch.current || ch.list[0]);
    if (!target || !target.url) return;
    ch.current = { url: String(target.url), title: String(target.title || target.url) };
    ch.playing = true;
    if (!state.audio.enabled) return;
    const el = ensureAudioEl(key);
    if (el.src !== ch.current.url) el.src = ch.current.url;
    el.play().catch((err) => addLog('warn', 'audio', 'Audio play blocked/failed:', err && err.message || err));
    saveAudioState();
    emitPluginPanelEvent('jsr-audio-updated', state.audio);
  }

  function pauseAudio(type) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    state.audio[key].playing = false;
    const el = audioElements[key];
    if (el) el.pause();
    emitPluginPanelEvent('jsr-audio-updated', state.audio);
  }

  function getAudioList(type) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    return klona(state.audio[key].list);
  }

  function replaceAudioList(type, list) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    state.audio[key].list = Array.isArray(list) ? list.map((x) => (typeof x === 'string' ? { url: x, title: x.split('/').pop() } : { url: String(x.url || ''), title: String(x.title || x.url || '') })).filter((x) => x.url) : [];
    saveAudioState();
    emitPluginPanelEvent('jsr-audio-updated', state.audio);
  }

  function appendAudioList(type, list) {
    const cur = getAudioList(type);
    replaceAudioList(type, cur.concat(Array.isArray(list) ? list : []));
  }

  function getAudioSettings(type) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    return {
      enabled: !!state.audio.enabled,
      mode: state.audio[key].mode || 'repeat',
      muted: !!state.audio.muted,
      volume: state.audio.volume,
    };
  }

  function setAudioSettings(type, patch) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    const p = patch || {};
    if (typeof p.enabled === 'boolean') state.audio.enabled = p.enabled;
    if (typeof p.muted === 'boolean') {
      state.audio.muted = p.muted;
      if (audioElements.bgm) audioElements.bgm.muted = p.muted;
      if (audioElements.ambient) audioElements.ambient.muted = p.muted;
    }
    if (typeof p.volume === 'number') {
      state.audio.volume = clamp(p.volume, 0, 100);
      if (audioElements.bgm) audioElements.bgm.volume = state.audio.volume / 100;
      if (audioElements.ambient) audioElements.ambient.volume = state.audio.volume / 100;
    }
    if (p.mode) {
      state.audio[key].mode = p.mode;
      if (audioElements[key]) audioElements[key].loop = p.mode === 'single';
    }
    if (!state.audio.enabled) {
      pauseAudio('bgm');
      pauseAudio('ambient');
    }
    saveAudioState();
    emitPluginPanelEvent('jsr-audio-updated', state.audio);
  }

  function getCurrentAudio(type) {
    const key = type === 'ambient' ? 'ambient' : 'bgm';
    const ch = state.audio[key];
    const el = audioElements[key];
    return {
      title: ch.current ? ch.current.title : '',
      url: ch.current ? ch.current.url : '',
      is_playing: !!(el && !el.paused),
      current_time: el ? el.currentTime : 0,
      duration: el && isFinite(el.duration) ? el.duration : 0,
    };
  }

  const audioEnable = ({ type = 'bgm', state: enabled = true } = {}) => setAudioSettings(type, { enabled: !!enabled });
  const audioImport = ({ type = 'bgm', url = '' } = {}) => { if (url) appendAudioList(type, [{ url, title: url.split('/').pop() }]); };
  const audioMode = ({ type = 'bgm', mode = 'repeat' } = {}) => setAudioSettings(type, { mode });
  const audioPlay = ({ type = 'bgm', url = '' } = {}) => playAudio(type, url ? { url, title: url.split('/').pop() } : undefined);
  const audioSelect = ({ type = 'bgm', url = '' } = {}) => playAudio(type, url ? { url, title: url.split('/').pop() } : undefined);

  // ---- Files ----
  async function getTavernFile(name) {
    try { return await tavo.file.load(String(name), { encoding: 'utf8' }); } catch (_) { return null; }
  }
  async function uploadTavernFile(name, content) {
    return tavo.file.save(String(name), typeof content === 'string' ? content : JSON.stringify(content), { scope: 'global', encoding: 'utf8' });
  }
  async function deleteTavernFile(name) {
    return tavo.file.delete(String(name));
  }

  // ---- Raw Imports ----
  async function importRawCharacter(_filename, content) {
    const data = typeof content === 'string' ? JSON.parse(content) : content;
    const res = await tavo.character.import(data);
    await syncAllFromTavo(false);
    return res;
  }
  async function importRawPreset(name, content) {
    const data = typeof content === 'string' ? JSON.parse(content) : content;
    // Also immediately extract any tavern_helper scripts embedded inside the preset
    const thScripts = data && data.extensions && data.extensions.tavern_helper && data.extensions.tavern_helper.scripts;
    if (Array.isArray(thScripts) && thScripts.length) {
      state.scriptTrees.preset[String(name)] = thScripts.map(normalizeScriptTree);
      schedulePersist('scripts_preset', () => saveVarToTavo(STORE_KEYS.SCRIPTS_PRESET, state.scriptTrees.preset, 'global'));
    }
    const res = await tavo.preset.import(data);
    await syncAllFromTavo(false);
    return res;
  }
  async function importRawChat(_name, content) {
    const data = typeof content === 'string' ? JSON.parse(content) : content;
    return tavo.chat.import(data);
  }
  async function importRawWorldbook(name, content) {
    const data = typeof content === 'string' ? JSON.parse(content) : content;
    if (Array.isArray(data && data.entries)) {
      return createOrReplaceWorldbook(name, data.entries);
    }
    return tavo.lorebook.import(data);
  }
  async function importRawTavernRegex(_name, content) {
    const data = typeof content === 'string' ? JSON.parse(content) : content;
    const res = await tavo.regex.import(data);
    await syncAllFromTavo(false);
    return res;
  }

  // ---- Extensions & Version Compat ----
  const isAdmin = () => true;
  const getTavernHelperExtensionId = () => PLUGIN_ID;
  const getTavernHelperVersion = () => JSR_UPSTREAM_VERSION;
  const getTavernVersion = () => state.appVersion || '1.17';
  const getExtensionType = (id) => (id === PLUGIN_ID || id === 'JS-Slash-Runner' ? 'global' : null);
  const isInstalledExtension = (id) => {
    const k = String(id || '').toLowerCase();
    return k === 'js-slash-runner' || k === 'tavern-helper' || k === PLUGIN_ID.toLowerCase();
  };
  const getExtensionStatus = (id) => ({
    installed: isInstalledExtension(id),
    enabled: isInstalledExtension(id),
    version: isInstalledExtension(id) ? JSR_UPSTREAM_VERSION : null,
    platform: 'tavo',
  });
  const installExtension = async () => { throw new Error('Tavo plugin sandbox cannot install SillyTavern extensions dynamically.'); };
  const uninstallExtension = async () => { throw new Error('Tavo plugin sandbox cannot uninstall SillyTavern extensions dynamically.'); };
  const reinstallExtension = async () => { throw new Error('Tavo plugin sandbox cannot reinstall SillyTavern extensions dynamically.'); };
  const updateExtension = async () => { throw new Error('Tavo plugin sandbox cannot update SillyTavern extensions dynamically.'); };
  const updateTavernHelper = async () => { toast('请在 Tavo 插件页面更新 JS-Slash-Runner (Tavo版)'); return false; };
