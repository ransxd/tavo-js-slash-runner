(function () {
  'use strict';
  if (window.__TH_PREDEFINE_LOADED_V1) return;
  window.__TH_PREDEFINE_LOADED_V1 = true;

  var ctx = window.__TH_BOOT_CTX || {
    iframeName: window.name || 'TH-unknown',
    frameId: '',
    scriptId: '',
    messageId: -1,
    isMessageIframe: true,
    isScriptIframe: false,
    theme: 'light',
    optionMode: 'send',
    fixMeowssiahCompat: true,
  };
  var REAL_PARENT = window.parent;
  var REAL_TOP = window.top;
  var HOST = null;
  try { HOST = REAL_TOP && REAL_TOP.__tavoJSR_v1; } catch (_) {}
  if (!HOST) {
    try { HOST = REAL_PARENT && REAL_PARENT.__tavoJSR_v1; } catch (_) {}
  }

  var CHANNEL = (HOST && HOST.channel) || 'tavo-jsr-bridge-v1';

  function sendToHost(payload) {
    var msg = Object.assign({ channel: CHANNEL, frameId: ctx.frameId || '' }, payload);
    try {
      if (HOST && typeof HOST.dispatch === 'function') {
        HOST.dispatch(msg);
        return;
      }
    } catch (_) {}
    try {
      if (REAL_TOP && REAL_TOP !== window) REAL_TOP.postMessage(msg, '*');
      else if (REAL_PARENT && REAL_PARENT !== window) REAL_PARENT.postMessage(msg, '*');
    } catch (_) {}
  }

  // Forward iframe console & uncaught errors to JSR Log Viewer
  var origConsole = window.console || {};
  function hookLog(level) {
    var orig = typeof origConsole[level] === 'function' ? origConsole[level].bind(origConsole) : function () {};
    return function () {
      var args = Array.prototype.slice.call(arguments);
      try {
        if (HOST && typeof HOST.addLog === 'function') {
          HOST.addLog(level, ctx.scriptName || ctx.iframeName || 'iframe', ...args);
        }
      } catch (_) {}
      return orig.apply(origConsole, args);
    };
  }
  try {
    window.console = Object.assign({}, origConsole, {
      log: hookLog('log'),
      info: hookLog('info'),
      warn: hookLog('warn'),
      error: hookLog('error'),
      debug: hookLog('debug'),
    });
  } catch (_) {}
  window.addEventListener('error', function (ev) {
    sendToHost({ type: 'log', level: 'error', source: ctx.scriptName || ctx.iframeName, args: [ev.message || String(ev.error || 'Error')] });
  });
  window.addEventListener('unhandledrejection', function (ev) {
    sendToHost({ type: 'log', level: 'error', source: ctx.scriptName || ctx.iframeName, args: ['Unhandled promise rejection:', String(ev.reason || '')] });
  });

  // Set iframe name so upstream scripts checking window.name / frameElement.id work
  try {
    if (ctx.iframeName) {
      window.__TH_IFRAME_ID = ctx.iframeName;
      if (!window.name) window.name = ctx.iframeName;
    }
  } catch (_) {}

  // Reuse Tavo host globals (lodash, showdown)
  try {
    var realLodash = HOST && HOST.getLodash && HOST.getLodash();
    if (realLodash) window._ = realLodash;
  } catch (_) {}
  try {
    var realShowdown = HOST && HOST.getShowdown && HOST.getShowdown();
    if (realShowdown) window.showdown = realShowdown;
  } catch (_) {}

  // Lightweight YAML helper
  window.YAML = window.YAML || {
    stringify: function (v) {
      return HOST && HOST.yamlStringify ? HOST.yamlStringify(v) : JSON.stringify(v, null, 2);
    },
    parse: function (str) {
      try { return JSON.parse(str); } catch (_) {}
      var obj = {};
      String(str || '').split(/\r?\n/).forEach(function (line) {
        var m = line.match(/^([^:#]+):\s*(.*)$/);
        if (!m) return;
        var k = m[1].trim();
        var v = m[2].trim();
        if (v === 'true') v = true;
        else if (v === 'false') v = false;
        else if (v === 'null' || v === '~') v = null;
        else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
        else if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        obj[k] = v;
      });
      return obj;
    },
  };

  // Lightweight toastr shim routed through Tavo native toast
  window.toastr = window.toastr || (function () {
    function show(level, msg, title) {
      var full = title ? title + ': ' + msg : msg;
      if (HOST && HOST.toast) HOST.toast(full, level);
      else if (HOST && HOST.addLog) HOST.addLog(level, 'toastr', full);
    }
    return {
      options: {},
      info: function (m, t) { show('info', m, t); },
      success: function (m, t) { show('info', m, t); },
      warning: function (m, t) { show('warn', m, t); },
      error: function (m, t) { show('error', m, t); },
      clear: function () {},
      remove: function () {},
    };
  })();

  // Lightweight Zod-compatible validator subset for MVU/TavernHelper schemas
  if (!window.z) {
    function makeType(check, extra) {
      var t = Object.assign({
        _def: {},
        optional: function () { return makeType(function (v) { return v === undefined ? { ok: true, v: v } : check(v); }); },
        nullable: function () { return makeType(function (v) { return v === null ? { ok: true, v: v } : check(v); }); },
        nullish: function () { return makeType(function (v) { return v == null ? { ok: true, v: v } : check(v); }); },
        default: function (d) { return makeType(function (v) { return v === undefined ? { ok: true, v: typeof d === 'function' ? d() : d } : check(v); }); },
        describe: function () { return t; },
        refine: function (fn, msg) { return makeType(function (v) { var r = check(v); if (!r.ok) return r; return fn(r.v) ? r : { ok: false, error: msg || 'refine failed' }; }); },
        transform: function (fn) { return makeType(function (v) { var r = check(v); return r.ok ? { ok: true, v: fn(r.v) } : r; }); },
        passthrough: function () { return t; },
        strict: function () { return t; },
        catchall: function () { return t; },
        safeParse: function (v) { var r = check(v); return r.ok ? { success: true, data: r.v } : { success: false, error: new Error(r.error || 'Validation failed') }; },
        parse: function (v) { var r = check(v); if (!r.ok) throw new Error(r.error || 'Validation failed'); return r.v; },
      }, extra || {});
      return t;
    }
    var zAny = function () { return makeType(function (v) { return { ok: true, v: v }; }); };
    window.z = {
      any: zAny,
      unknown: zAny,
      string: function () { return makeType(function (v) { return typeof v === 'string' ? { ok: true, v: v } : { ok: false, error: 'Expected string' }; }); },
      number: function () { return makeType(function (v) { return typeof v === 'number' && !isNaN(v) ? { ok: true, v: v } : { ok: false, error: 'Expected number' }; }); },
      boolean: function () { return makeType(function (v) { return typeof v === 'boolean' ? { ok: true, v: v } : { ok: false, error: 'Expected boolean' }; }); },
      literal: function (lit) { return makeType(function (v) { return v === lit ? { ok: true, v: v } : { ok: false, error: 'Expected literal ' + lit }; }); },
      enum: function (vals) { return makeType(function (v) { return vals.indexOf(v) >= 0 ? { ok: true, v: v } : { ok: false, error: 'Invalid enum value' }; }); },
      array: function (inner) { return makeType(function (v) { if (!Array.isArray(v)) return { ok: false, error: 'Expected array' }; return { ok: true, v: v.map(function (item) { return inner ? inner.parse(item) : item; }) }; }); },
      record: function () { return makeType(function (v) { return v && typeof v === 'object' && !Array.isArray(v) ? { ok: true, v: v } : { ok: false, error: 'Expected record' }; }); },
      object: function (shape) {
        return makeType(function (v) {
          if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Expected object' };
          var out = Object.assign({}, v);
          if (shape) {
            for (var k in shape) {
              var res = shape[k].safeParse(v[k]);
              if (!res.success) return { ok: false, error: k + ': ' + res.error.message };
              if (res.data !== undefined) out[k] = res.data;
            }
          }
          return { ok: true, v: out };
        }, { shape: shape || {}, extend: function (ex) { return window.z.object(Object.assign({}, shape, ex)); } });
      },
      union: function (arr) {
        return makeType(function (v) {
          for (var i = 0; i < arr.length; i++) {
            var r = arr[i].safeParse(v);
            if (r.success) return { ok: true, v: r.data };
          }
          return { ok: false, error: 'No union variant matched' };
        });
      },
      coerce: {
        number: function () { return makeType(function (v) { var n = Number(v); return isNaN(n) ? { ok: false } : { ok: true, v: n }; }); },
        string: function () { return makeType(function (v) { return { ok: true, v: String(v) }; }); },
        boolean: function () { return makeType(function (v) { return { ok: true, v: Boolean(v) }; }); },
      },
    };
  }

  // Lightweight EjsTemplate compat subset
  window.EjsTemplate = window.EjsTemplate || {
    evalTemplate: function (tpl, data) {
      var code = 'var __out="";with(__d||{}){__out+=' + JSON.stringify(String(tpl || '')).replace(/<%-([\s\S]*?)%>/g, function (_, e) { return '"+(' + e + ')+"'; }).replace(/<%=([\s\S]*?)%>/g, function (_, e) { return '"+(' + e + ')+"'; }).replace(/<%([\s\S]*?)%>/g, function (_, e) { return '";' + e + ';__out+="'; }) + ';}return __out;';
      try { return new Function('__d', code)(data || {}); } catch (err) { return String(tpl || ''); }
    },
  };

  // Offline minimal jQuery fallback if CDN didn't load
  if (!window.$ && !window.jQuery) {
    var MiniJQ = function (sel, root) {
      if (typeof sel === 'function') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sel, { once: true });
        else setTimeout(sel, 0);
        return this;
      }
      var els = [];
      if (!sel) els = [];
      else if (typeof sel === 'string') {
        var s = sel.trim();
        if (s.charAt(0) === '<') {
          var tmp = document.createElement('div');
          tmp.innerHTML = s;
          els = Array.prototype.slice.call(tmp.childNodes);
        } else {
          try { els = Array.prototype.slice.call((root || document).querySelectorAll(s)); } catch (_) {}
        }
      } else if (sel.nodeType || sel === window || sel === document) {
        els = [sel];
      } else if (sel.length !== undefined) {
        els = Array.prototype.slice.call(sel);
      }
      var api = {
        length: els.length,
        get: function (i) { return i === undefined ? els : els[i]; },
        each: function (fn) { els.forEach(function (el, i) { fn.call(el, i, el); }); return api; },
        on: function (ev, handler) {
          String(ev).split(/\s+/).forEach(function (e) {
            if (!e) return;
            els.forEach(function (el) { el.addEventListener(e, handler); });
          });
          return api;
        },
        off: function (ev, handler) {
          els.forEach(function (el) { el.removeEventListener(ev, handler); });
          return api;
        },
        click: function (fn) { return fn ? api.on('click', fn) : (els.forEach(function (el) { el.click && el.click(); }), api); },
        val: function (v) { if (v === undefined) return els[0] ? els[0].value : ''; els.forEach(function (el) { el.value = v; }); return api; },
        text: function (v) { if (v === undefined) return els[0] ? els[0].textContent : ''; els.forEach(function (el) { el.textContent = v; }); return api; },
        html: function (v) { if (v === undefined) return els[0] ? els[0].innerHTML : ''; els.forEach(function (el) { el.innerHTML = v; }); return api; },
        attr: function (k, v) { if (v === undefined) return els[0] && els[0].getAttribute ? els[0].getAttribute(k) : undefined; els.forEach(function (el) { el.setAttribute && el.setAttribute(k, v); }); return api; },
        css: function (k, v) { els.forEach(function (el) { if (!el.style) return; if (typeof k === 'object') Object.assign(el.style, k); else el.style[k] = v; }); return api; },
        addClass: function (c) { els.forEach(function (el) { el.classList && String(c).split(/\s+/).forEach(function (x) { x && el.classList.add(x); }); }); return api; },
        removeClass: function (c) { els.forEach(function (el) { el.classList && String(c).split(/\s+/).forEach(function (x) { x && el.classList.remove(x); }); }); return api; },
        toggleClass: function (c) { els.forEach(function (el) { el.classList && el.classList.toggle(c); }); return api; },
        hasClass: function (c) { return !!(els[0] && els[0].classList && els[0].classList.contains(c)); },
        find: function (s) { var r = []; els.forEach(function (el) { if (el.querySelectorAll) r.push.apply(r, el.querySelectorAll(s)); }); return MiniJQ(r); },
        append: function (x) { els.forEach(function (el) { if (typeof x === 'string') el.insertAdjacentHTML('beforeend', x); else if (x && x.nodeType) el.appendChild(x); else if (x && x[0]) el.appendChild(x[0]); }); return api; },
        empty: function () { els.forEach(function (el) { el.innerHTML = ''; }); return api; },
        remove: function () { els.forEach(function (el) { el.parentNode && el.parentNode.removeChild(el); }); return api; },
        show: function () { els.forEach(function (el) { if (el.style) el.style.display = ''; }); return api; },
        hide: function () { els.forEach(function (el) { if (el.style) el.style.display = 'none'; }); return api; },
      };
      for (var i = 0; i < els.length; i++) api[i] = els[i];
      return api;
    };
    window.$ = window.jQuery = MiniJQ;
  }

  // Create scoped TavernHelper API bound to this iframe context & spread onto window!
  if (HOST && typeof HOST.createTavernHelper === 'function') {
    var TH = HOST.createTavernHelper({
      owner: ctx.scriptId ? 'script:' + ctx.scriptId : (ctx.frameId || ctx.iframeName),
      frameId: ctx.frameId || '',
      iframeName: ctx.iframeName || '',
      scriptId: ctx.scriptId || '',
      messageId: typeof ctx.messageId === 'number' ? ctx.messageId : -1,
      isMessageIframe: !!ctx.isMessageIframe,
      isScriptIframe: !!ctx.isScriptIframe,
    });
    window.TavernHelper = TH;
    for (var k in TH) {
      if (Object.prototype.hasOwnProperty.call(TH, k) && k !== '_th_impl') {
        try { window[k] = TH[k]; } catch (_) {}
      }
    }
  }

  // Expose live Mvu getter/setter proxy if a script registers Mvu
  try {
    Object.defineProperty(window, 'Mvu', {
      get: function () { return HOST && HOST.getGlobal ? HOST.getGlobal('Mvu') : undefined; },
      set: function (v) { if (HOST && HOST.createTavernHelper) window.initializeGlobal && window.initializeGlobal('Mvu', v); },
      configurable: true,
    });
  } catch (_) {}

  // Theme state & CatGodOracle compatibility
  var panelState = {
    theme: (HOST && HOST.getCurrentTheme && HOST.getCurrentTheme()) || ctx.theme || 'light',
    optionMode: (HOST && HOST.getMeowOptionMode && HOST.getMeowOptionMode()) || ctx.optionMode || 'send',
    pendingText: '',
    suppressSave: false,
  };
  function applyTheme(t) {
    panelState.theme = t === 'dark' ? 'dark' : 'light';
    try { document.documentElement.dataset.theme = panelState.theme; } catch (_) {}
  }
  applyTheme(panelState.theme);
  window.CatGodOracle = { theme: panelState.theme, active: true };

  // Safe parent DOM shim (#send_textarea / #send_but / SillyTavern / HTMLTextAreaElement)
  var _innerVal = '';
  var fakeTextarea = {
    focus: function () {},
    setSelectionRange: function () {},
    dispatchEvent: function (ev) {
      if (ev && ev.type === 'change') {
        panelState.pendingText = String(_innerVal || '');
        if (panelState.optionMode !== 'send') {
          sendToHost({ type: 'applyOption', mode: panelState.optionMode, text: panelState.pendingText });
          _innerVal = '';
        }
      }
      return true;
    },
  };
  Object.defineProperty(fakeTextarea, 'value', {
    get: function () { return _innerVal; },
    set: function (v) { _innerVal = String(v == null ? '' : v); },
    configurable: true,
  });
  var fakeSendBtn = {
    click: function () {
      var text = String(panelState.pendingText || _innerVal || '');
      panelState.pendingText = '';
      _innerVal = '';
      sendToHost({ type: 'applyOption', mode: 'send', text: text });
    },
  };
  function FakeHTMLTextAreaElement() {}
  Object.defineProperty(FakeHTMLTextAreaElement.prototype, 'value', {
    get: function () { return _innerVal; },
    set: function (v) { _innerVal = String(v == null ? '' : v); },
    configurable: true,
  });

  var baseST = HOST && HOST.getSillyTavern ? HOST.getSillyTavern() : null;
  var wrappedST = {
    getContext: function () {
      var c = baseST && baseST.getContext ? baseST.getContext() : { extensionSettings: {} };
      c.writeExtensionField = window.TavernHelper && window.TavernHelper._th_impl ? window.TavernHelper._th_impl.writeExtensionField : c.writeExtensionField;
      c.extensionSettings = c.extensionSettings || {};
      if (!c.extensionSettings.Astro || typeof c.extensionSettings.Astro !== 'object') {
        c.extensionSettings.Astro = {};
      }
      Object.defineProperty(c.extensionSettings.Astro, 'optionMode', {
        get: function () { return panelState.optionMode; },
        set: function (v) {
          if (v === 'send' || v === 'replace' || v === 'append') {
            panelState.optionMode = v;
            if (!panelState.suppressSave) sendToHost({ type: 'saveMode', optionMode: v });
          }
        },
        configurable: true,
        enumerable: true,
      });
      Object.defineProperty(c.extensionSettings.Astro, 'directSend', {
        get: function () { return panelState.optionMode === 'send'; },
        set: function (v) {
          panelState.optionMode = v ? 'send' : (panelState.optionMode === 'send' ? 'append' : panelState.optionMode);
        },
        configurable: true,
        enumerable: true,
      });
      c.saveSettingsDebounced = function () {
        if (baseST && baseST.saveSettingsDebounced) baseST.saveSettingsDebounced();
        if (!panelState.suppressSave) sendToHost({ type: 'saveMode', optionMode: panelState.optionMode });
      };
      c.generate = function () {
        var text = String(panelState.pendingText || _innerVal || '');
        if (text) {
          panelState.pendingText = '';
          _innerVal = '';
          sendToHost({ type: 'applyOption', mode: 'send', text: text });
        } else if (window.TavernHelper) {
          return window.TavernHelper.generate({});
        }
      };
      return c;
    },
    saveSettingsDebounced: function () {
      if (baseST && baseST.saveSettingsDebounced) baseST.saveSettingsDebounced();
      if (!panelState.suppressSave) sendToHost({ type: 'saveMode', optionMode: panelState.optionMode });
    },
  };

  Object.defineProperty(window, 'SillyTavern', {
    get: function () {
      var ctxObj = wrappedST.getContext();
      return Object.assign({}, ctxObj, { getContext: wrappedST.getContext });
    },
    configurable: true,
  });

  var mockParentDoc = {
    getElementById: function (id) {
      if (id === 'send_textarea') return fakeTextarea;
      if (id === 'send_but') return fakeSendBtn;
      try { return REAL_TOP && REAL_TOP.document ? REAL_TOP.document.getElementById(id) : null; } catch (_) { return null; }
    },
    querySelectorAll: function (sel) {
      if (sel === 'iframe') {
        return [{
          contentWindow: window,
          remove: function () { sendToHost({ type: 'removeFrame' }); },
        }];
      }
      return [];
    },
  };

  var mockParentWin = {
    document: mockParentDoc,
    SillyTavern: wrappedST,
    TavernHelper: window.TavernHelper,
    CatGodOracle: window.CatGodOracle,
    _: window._,
    showdown: window.showdown,
    YAML: window.YAML,
    toastr: window.toastr,
    z: window.z,
    EjsTemplate: window.EjsTemplate,
    HTMLTextAreaElement: FakeHTMLTextAreaElement,
    Event: window.Event,
    localStorage: {
      getItem: function (k) {
        if (k === 'CatGod_Oracle_UI') return JSON.stringify({ theme: panelState.theme });
        try { return REAL_TOP.localStorage.getItem(k); } catch (_) { return null; }
      },
      setItem: function (k, v) {
        try { REAL_TOP.localStorage.setItem(k, v); } catch (_) {}
      },
    },
    postMessage: function (msg, targetOrigin) {
      if (msg && msg.type === 'resizeIframe') {
        sendToHost({ type: 'resize', height: Number(msg.height) || measureHeight() });
        return;
      }
      try { REAL_PARENT && REAL_PARENT !== window && REAL_PARENT.postMessage(msg, targetOrigin || '*'); } catch (_) {}
    },
  };

  try { Object.defineProperty(window, 'parent', { get: function () { return mockParentWin; }, configurable: true }); } catch (_) {}
  try { Object.defineProperty(window, 'top', { get: function () { return mockParentWin; }, configurable: true }); } catch (_) {}

  // Theme & optionMode message sync from host
  function syncToggleDom(mode) {
    try {
      var toggle = document.getElementById('directSendToggle');
      if (!toggle || toggle.dataset.mode === mode) return;
      var prev = panelState.suppressSave;
      panelState.suppressSave = true;
      var tries = 0;
      while (toggle.dataset.mode !== mode && tries < 4) { toggle.click(); tries++; }
      panelState.suppressSave = prev;
    } catch (_) {}
  }

  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d) return;
    if (d.type === 'catgod-oracle:theme') applyTheme(d.theme);
    if (d.channel === CHANNEL && d.type === 'optionMode') {
      if (d.optionMode === 'send' || d.optionMode === 'replace' || d.optionMode === 'append') {
        panelState.optionMode = d.optionMode;
        syncToggleDom(d.optionMode);
      }
    }
  });

  function measureHeight() {
    var panel = document.querySelector('.oracle-panel');
    if (panel) {
      var r = panel.getBoundingClientRect();
      if (r.height > 40) return Math.ceil(r.height + 16);
    }
    return document.body ? Math.ceil(document.body.scrollHeight || 0) : 0;
  }

  function notifyResize() {
    if (!ctx.isMessageIframe) return;
    var h = measureHeight();
    if (h > 40) sendToHost({ type: 'resize', height: h });
  }

  // Expose viewport height CSS variable just like upstream JS-Slash-Runner
  function updateViewportVar() {
    try {
      var vh = (REAL_TOP && REAL_TOP.innerHeight) || window.innerHeight || 720;
      document.documentElement.style.setProperty('--TH-viewport-height', vh + 'px');
    } catch (_) {}
  }
  updateViewportVar();

  if (ctx.isMessageIframe) {
    document.addEventListener('DOMContentLoaded', function () {
      applyTheme(panelState.theme);
      notifyResize();
      setTimeout(notifyResize, 120);
      setTimeout(notifyResize, 450);
      setTimeout(notifyResize, 1200);
      var sd = document.getElementById('summaryDetails');
      if (sd) sd.addEventListener('toggle', function () { notifyResize(); setTimeout(notifyResize, 150); setTimeout(notifyResize, 350); });
      if ('ResizeObserver' in window && document.body) {
        try {
          var ro = new ResizeObserver(notifyResize);
          ro.observe(document.body);
          var p = document.querySelector('.oracle-panel');
          if (p) ro.observe(p);
        } catch (_) {}
      }
      setTimeout(function () { if (panelState.optionMode) syncToggleDom(panelState.optionMode); }, 40);
      setInterval(notifyResize, 1500);
    });
  }

  window.addEventListener('pagehide', function () {
    try { window.eventClearAll && window.eventClearAll(); } catch (_) {}
  });
})();
