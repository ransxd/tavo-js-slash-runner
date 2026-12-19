(function () {
  'use strict';

  const PLUGIN_ID = 'io.github.tavo-jsr.runner';
  const JSR_VERSION = '4.13.1-tavo.1.0.0';
  const JSR_UPSTREAM_VERSION = '4.13.1';
  const INSTANCE_KEY = '__tavoJSR_v1';
  const BRIDGE_CHANNEL = 'tavo-jsr-bridge-v1';
  const TH_ATTR = 'data-th-handled';
  const MEOW_ATTR = 'data-meowssiah-compat-handled';
  const FRAME_CLASS = 'TH-tavo-iframe';
  const SCRIPT_HOST_ID = 'tavo-jsr-script-host';

  // Global variable storage keys inside Tavo's global variable store
  const STORE_KEYS = {
    SETTINGS: '__tjsr_settings_v1',
    GLOBAL_VARS: '__tjsr_global_vars_v1',
    CHAR_VARS: '__tjsr_char_vars_v1',
    PRESET_VARS: '__tjsr_preset_vars_v1',
    EXT_SETTINGS: '__tjsr_ext_settings_v1',
    SCRIPTS_GLOBAL: '__tjsr_scripts_global_v1',
    SCRIPTS_CHAR: '__tjsr_scripts_char_v1',
    SCRIPTS_PRESET: '__tjsr_scripts_preset_v1',
    SCRIPT_DATA: '__tjsr_script_data_v1',
    AUDIO_STATE: '__tjsr_audio_state_v1',
  };
  const CHAT_STORE_KEYS = {
    VARS: '__tjsr_chat_vars_v1',
    MSG_VARS: '__tjsr_msg_vars_v1',
    METADATA: '__tjsr_chat_meta_v1',
  };

  // Dispose any prior hot-reloaded instance cleanly
  try {
    if (window[INSTANCE_KEY] && typeof window[INSTANCE_KEY].dispose === 'function') {
      window[INSTANCE_KEY].dispose();
    }
  } catch (err) {
    try { console.warn('[Tavo JSR] dispose error:', err); } catch (_) {}
  }

  let disposed = false;
  let booted = false;
  let frameSeq = 0;
  const unsubs = [];
  const timers = new Set();

  function safeSetTimeout(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function clearAllTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function readPluginConfig(key, fallback) {
    try {
      const val = tavo && tavo.plugin && tavo.plugin.config ? tavo.plugin.config.get(key) : null;
      return val === null || val === undefined ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function getRuntimeSettings() {
    return {
      enableRender: !!readPluginConfig('enableRender', true),
      renderDepth: Math.max(0, parseInt(readPluginConfig('renderDepth', 0), 10) || 0),
      collapseCodeBlock: String(readPluginConfig('collapseCodeBlock', 'none') || 'none'),
      enableMacroLike: !!readPluginConfig('enableMacroLike', true),
      enableScripts: !!readPluginConfig('enableScripts', true),
      enablePromptInject: !!readPluginConfig('enablePromptInject', true),
      showFloatingOrb: !!readPluginConfig('showFloatingOrb', true),
      themeMode: String(readPluginConfig('themeMode', 'auto') || 'auto'),
      fixMeowssiahCompat: !!readPluginConfig('fixMeowssiahCompat', true),
      autoLoadCardScripts: !!readPluginConfig('autoLoadCardScripts', true),
      useOfflineTailwind: !!readPluginConfig('useOfflineTailwind', true),
      loadExternalCdn: !!readPluginConfig('loadExternalCdn', true),
      ...(state.runtimeOverrides || {}),
    };
  }

  const MAX_LOGS = 250;
  const state = {
    version: JSR_VERSION,
    upstreamVersion: JSR_UPSTREAM_VERSION,
    pluginId: PLUGIN_ID,
    theme: 'light',
    appVersion: '1.17',
    runtimeOverrides: {},
    logs: [],
    // Mirrors kept synchronously up to date with Tavo async APIs
    chat: null,
    messages: [], // normalized array of { id, index, isUser, role, name, hidden, content, reasoning, swipes, swipeId, raw }
    characters: [],
    currentCharacter: null,
    personas: [],
    currentPersona: null,
    presets: [],
    currentPreset: null,
    lorebooks: [],
    regexes: [],
    globalWorldbooks: [],
    chatWorldbook: null,
    // Variable scopes
    vars: {
      global: {},
      chat: {},
      character: {}, // map[charKey] -> object
      preset: {},    // map[presetKey] -> object
      message: {},   // map[msgId] -> { [swipeId]: object }
      script: {},    // map[scriptId] -> object
      extension: {}, // extension_settings mirror (Astro, regexBinding_scriptId, variables, etc.)
    },
    varSchemas: {
      global: null,
      preset: null,
      character: null,
      chat: null,
      message: null,
    },
    chatMetadata: {},
    // Scripts & runtime registries
    scriptTrees: {
      global: [],
      character: {}, // map[charKey] -> ScriptTree[]
      preset: {},    // map[presetKey] -> ScriptTree[]
    },
    scriptRuntimeMeta: new Map(), // scriptId -> { script, source, iframe, buttons, info, name, worldbook }
    messageFrames: new Map(),     // frameId -> { iframe, ownerOuterIframe, messageId, index, lastHeight, directBridge, syncToggle }
    globals: new Map(),           // initializeGlobal / waitGlobalInitialized
    globalWaiters: new Map(),     // name -> Array<{resolve, reject}>
    injects: new Map(),           // id -> InjectionPrompt
    macros: [],                   // MacroLike[]
    activeGenerations: new Map(), // genId -> { abortController, ... }
    generating: false,
    // Audio state
    audio: {
      enabled: true,
      mode: 'repeat',
      muted: false,
      volume: 100,
      bgm: { list: [], current: null, playing: false, mode: 'repeat' },
      ambient: { list: [], current: null, playing: false, mode: 'repeat' },
    },
    // Cached slash / popup / UI callbacks
    panelOpen: false,
    syncPromise: null,
  };

  function addLog(level, source, ...args) {
    const text = args.map((a) => {
      if (a instanceof Error) return a.stack || a.message || String(a);
      if (typeof a === 'string') return a;
      try { return JSON.stringify(a); } catch (_) { return String(a); }
    }).join(' ');
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ts: new Date().toISOString(),
      level: level || 'log',
      source: source || 'runtime',
      text: text.length > 4000 ? text.slice(0, 4000) + '…' : text,
    };
    state.logs.push(entry);
    if (state.logs.length > MAX_LOGS) {
      state.logs.splice(0, state.logs.length - MAX_LOGS);
    }
    try {
      const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      fn.call(console, `[Tavo JSR][${entry.source}]`, text);
    } catch (_) {}
    emitPluginPanelEvent('jsr-log', entry);
  }

  function emitPluginPanelEvent(type, payload) {
    try {
      if (tavo && tavo.plugin && typeof tavo.plugin.emit === 'function') {
        tavo.plugin.emit(type, payload);
      }
    } catch (_) {}
  }

  function parseColorRgb(str) {
    if (!str || typeof str !== 'string') return null;
    const s = str.trim();
    const mHex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
    if (mHex) {
      let h = mHex[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      const off = h.length === 8 ? 2 : 0;
      const a = h.length === 8 ? parseInt(h.slice(0, 2), 16) / 255 : 1;
      return [
        parseInt(h.slice(off, off + 2), 16),
        parseInt(h.slice(off + 2, off + 4), 16),
        parseInt(h.slice(off + 4, off + 6), 16),
        a,
      ];
    }
    const mRgb = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (mRgb) {
      return [Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3]), mRgb[4] === undefined ? 1 : Number(mRgb[4])];
    }
    return null;
  }

  function detectTheme() {
    const mode = getRuntimeSettings().themeMode;
    if (mode === 'dark' || mode === 'light') return mode;
    try {
      const cs = window.tav && window.tav.config && window.tav.config.theme && window.tav.config.theme.colorScheme;
      if (cs && typeof cs.onSurface === 'string') {
        const rgb = parseColorRgb(cs.onSurface);
        if (rgb) {
          const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
          return lum > 0.55 ? 'dark' : 'light';
        }
      }
    } catch (_) {}
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (_) {}
    try {
      const rgb = parseColorRgb(getComputedStyle(document.body).backgroundColor);
      if (rgb && rgb[3] > 0.3) {
        const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
        return lum < 0.45 ? 'dark' : 'light';
      }
    } catch (_) {}
    return 'light';
  }
