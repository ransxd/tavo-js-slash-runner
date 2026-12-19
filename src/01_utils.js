  // ==================== Utilities ====================
  function getLodash() {
    return window._ || null;
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]';
  }

  function klona(v, seen) {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof RegExp) return new RegExp(v.source, v.flags);
    if (!seen) seen = new WeakMap();
    if (seen.has(v)) return seen.get(v);
    if (Array.isArray(v)) {
      const out = [];
      seen.set(v, out);
      for (let i = 0; i < v.length; i++) out[i] = klona(v[i], seen);
      return out;
    }
    if (v instanceof Map) {
      const out = new Map();
      seen.set(v, out);
      v.forEach((val, key) => out.set(klona(key, seen), klona(val, seen)));
      return out;
    }
    if (v instanceof Set) {
      const out = new Set();
      seen.set(v, out);
      v.forEach((val) => out.add(klona(val, seen)));
      return out;
    }
    const out = {};
    seen.set(v, out);
    for (const k of Object.keys(v)) {
      out[k] = klona(v[k], seen);
    }
    return out;
  }

  function toPath(path) {
    if (Array.isArray(path)) return path.map(String);
    if (typeof path !== 'string') return [String(path)];
    const out = [];
    path.replace(/\[(\d+|['"][^'"]+['"])\]|([^.\[\]]+)/g, (_, br, dot) => {
      if (dot !== undefined) out.push(dot);
      else if (br !== undefined) out.push(br.replace(/^['"]|['"]$/g, ''));
    });
    return out;
  }

  function deepGet(obj, path, def) {
    if (obj == null) return def;
    const parts = toPath(path);
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return def;
      cur = cur[parts[i]];
    }
    return cur === undefined ? def : cur;
  }

  function deepSet(obj, path, value) {
    if (obj == null || typeof obj !== 'object') return obj;
    const parts = toPath(path);
    if (!parts.length) return obj;
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      const nextIsIdx = /^\d+$/.test(parts[i + 1]);
      if (cur[k] == null || typeof cur[k] !== 'object') {
        cur[k] = nextIsIdx ? [] : {};
      }
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = value;
    return obj;
  }

  function deepUnset(obj, path) {
    if (obj == null || typeof obj !== 'object') return false;
    const parts = toPath(path);
    if (!parts.length) return false;
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = cur[parts[i]];
      if (cur == null || typeof cur !== 'object') return false;
    }
    const last = parts[parts.length - 1];
    if (Array.isArray(cur)) {
      const idx = parseInt(last, 10);
      if (isNaN(idx) || idx < 0 || idx >= cur.length) return false;
      cur.splice(idx, 1);
      return true;
    }
    if (Object.prototype.hasOwnProperty.call(cur, last)) {
      delete cur[last];
      return true;
    }
    return false;
  }

  function mergeReplaceArrays(target, source) {
    if (!isPlainObject(target) || !isPlainObject(source)) return klona(source);
    const out = klona(target);
    for (const k of Object.keys(source)) {
      const sv = source[k];
      const tv = out[k];
      if (Array.isArray(sv)) {
        out[k] = klona(sv);
      } else if (isPlainObject(sv) && isPlainObject(tv)) {
        out[k] = mergeReplaceArrays(tv, sv);
      } else {
        out[k] = klona(sv);
      }
    }
    return out;
  }

  function omitDeepKeysWithDollar(val) {
    if (Array.isArray(val)) return val.map(omitDeepKeysWithDollar);
    if (!isPlainObject(val)) return val;
    const out = {};
    for (const k of Object.keys(val)) {
      if (k.startsWith('$')) continue;
      out[k] = omitDeepKeysWithDollar(val[k]);
    }
    return out;
  }

  function clamp(num, min, max) {
    if (max < min) return min;
    return Math.min(Math.max(num, min), max);
  }

  function isPromiseLike(v) {
    return !!v && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function';
  }

  function uuidv4() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
    } catch (_) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function parseRegexFromString(input) {
    if (input instanceof RegExp) return input;
    if (typeof input !== 'string') return null;
    const s = input.trim();
    if (!s) return null;
    const m = s.match(/^\/([\s\S]*)\/([gimsuyd]*)$/);
    if (m) {
      try { return new RegExp(m[1], m[2]); } catch (_) { return null; }
    }
    try { return new RegExp(s); } catch (_) { return null; }
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function unescapeHtml(s) {
    return String(s || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0*39;|&#x0*27;/gi, "'")
      .replace(/&amp;/g, '&');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isFrontend(content) {
    if (typeof content !== 'string') return false;
    return content.includes('html>') || content.includes('<head>') || content.includes('<body');
  }

  function stripMarkdownFences(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^```(?:html|htm)?\s*\r?\n/i, '');
    s = s.replace(/\r?\n```\s*$/, '');
    return s.trim();
  }

  function replaceVhInContent(content) {
    if (!/min-height\s*:|\.style\.minHeight|setProperty\s*\(\s*['"]min-height['"]/i.test(content)) {
      return content;
    }
    const conv = (val) => val.replace(/(\d+(?:\.\d+)?)vh\b/gi, (m, num) => {
      const p = parseFloat(num);
      if (!isFinite(p)) return m;
      return p === 100 ? 'var(--TH-viewport-height)' : `calc(var(--TH-viewport-height) * ${p / 100})`;
    });
    let out = content.replace(/(min-height\s*:\s*)([^;{}]*?\d+(?:\.\d+)?vh)(?=\s*[;}])/gi, (_, p, v) => p + conv(v));
    out = out.replace(/(style\s*=\s*(["']))([^"'"]*?)(\2)/gi, (m, p, q, sc, sf) => {
      if (!/min-height\s*:\s*[^;]*vh/i.test(sc)) return m;
      return p + sc.replace(/(min-height\s*:\s*)([^;]*?\d+(?:\.\d+)?vh)/gi, (_, p1, p2) => p1 + conv(p2)) + sf;
    });
    out = out.replace(/(\.style\.minHeight\s*=\s*(["']))([\s\S]*?)(\2)/gi, (m, p, q, val, sf) =>
      /\b\d+(?:\.\d+)?vh\b/i.test(val) ? p + conv(val) + sf : m);
    out = out.replace(/(setProperty\s*\(\s*(["'])min-height\2\s*,\s*(["']))([\s\S]*?)(\3\s*\))/gi, (m, p, q1, q2, val, sf) =>
      /\b\d+(?:\.\d+)?vh\b/i.test(val) ? p + conv(val) + sf : m);
    return out;
  }

  function stringToRange(input, min, max) {
    if (max < min) return null;
    const s = String(input == null ? '' : input).trim();
    const cl = (v) => clamp(v < 0 ? max + v + 1 : v, min, max);
    const single = s.match(/^(-?\d+)$/);
    if (single) {
      const n = cl(Number(single[1]));
      return { start: n, end: n };
    }
    const pair = s.match(/^(-?\d+)\s*-\s*(-?\d+)$/);
    if (pair) {
      const a = cl(Number(pair[1]));
      const b = cl(Number(pair[2]));
      return { start: Math.min(a, b), end: Math.max(a, b) };
    }
    return null;
  }

  function renderMarkdown(text) {
    try {
      if (window.tav && window.tav.MarkdownConverter && typeof window.tav.MarkdownConverter.prototype.convert === 'function') {
        if (!renderMarkdown._mc) renderMarkdown._mc = new window.tav.MarkdownConverter();
        return renderMarkdown._mc.convert(String(text || ''));
      }
      if (window.showdown && window.showdown.Converter) {
        if (!renderMarkdown._sd) renderMarkdown._sd = new window.showdown.Converter({ simpleLineBreaks: true, tables: true, strikethrough: true });
        return renderMarkdown._sd.makeHtml(String(text || ''));
      }
    } catch (_) {}
    return escapeHtml(String(text || '')).replace(/\n/g, '<br>');
  }

  function copyText(text) {
    const s = String(text == null ? '' : text);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(s).catch(() => fallbackCopy(s));
      }
    } catch (_) {}
    return fallbackCopy(s);
  }

  function fallbackCopy(s) {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return Promise.resolve(true);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function toast(msg, type) {
    const s = String(msg == null ? '' : msg);
    try {
      if (tavo && tavo.utils && typeof tavo.utils.toast === 'function') {
        tavo.utils.toast(s);
        return;
      }
    } catch (_) {}
    addLog(type === 'error' ? 'error' : 'info', 'toast', s);
  }

  // Lightweight safe YAML stringify/parse helpers for macro formatting & iframes
  function yamlStringify(val, indent) {
    const pad = ' '.repeat(indent || 0);
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'boolean' || typeof val === 'number') return String(val);
    if (typeof val === 'string') {
      if (val.includes('\n')) {
        return '|\n' + val.split('\n').map((l) => pad + '  ' + l).join('\n');
      }
      if (/^$|[:#\[\]{},&*!|>'"%@`]|^\s|\s$/.test(val) || /^(true|false|null|~|\d+(\.\d+)?)$/i.test(val)) {
        return JSON.stringify(val);
      }
      return val;
    }
    if (Array.isArray(val)) {
      if (!val.length) return '[]';
      return val.map((item) => {
        if (isPlainObject(item) || Array.isArray(item)) {
          const inner = yamlStringify(item, (indent || 0) + 2);
          return `${pad}- ${inner.replace(/^\s+/, '')}`;
        }
        return `${pad}- ${yamlStringify(item, (indent || 0) + 2)}`;
      }).join('\n');
    }
    if (isPlainObject(val)) {
      const keys = Object.keys(val);
      if (!keys.length) return '{}';
      return keys.map((k) => {
        const v = val[k];
        if (isPlainObject(v) && Object.keys(v).length) {
          return `${pad}${k}:\n${yamlStringify(v, (indent || 0) + 2)}`;
        }
        if (Array.isArray(v) && v.length) {
          return `${pad}${k}:\n${yamlStringify(v, (indent || 0) + 2)}`;
        }
        return `${pad}${k}: ${yamlStringify(v, (indent || 0) + 2)}`;
      }).join('\n');
    }
    return String(val);
  }
