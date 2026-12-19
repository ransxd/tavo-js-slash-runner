  // ==================== Frontend Message Iframe Renderer ====================
  let scanScheduled = false;
  let scanTimer = null;
  let outerObserver = null;
  const docObservers = new WeakMap();
  const observedDocs = new Set();
  const patchedThinkIframes = new Set();

  function syncTopOracleGlobal() {
    try {
      const existing = window.CatGodOracle && typeof window.CatGodOracle === 'object' ? window.CatGodOracle : {};
      existing.theme = state.theme;
      existing.active = true;
      existing.compat = PLUGIN_ID;
      window.CatGodOracle = existing;
    } catch (_) {}
    try {
      const raw = JSON.parse(window.localStorage.getItem('CatGod_Oracle_UI') || '{}');
      raw.theme = state.theme;
      window.localStorage.setItem('CatGod_Oracle_UI', JSON.stringify(raw));
    } catch (_) {}
  }

  function broadcastTheme() {
    state.theme = detectTheme();
    syncTopOracleGlobal();
    const msg = { type: 'catgod-oracle:theme', theme: state.theme };
    for (const [fid, entry] of state.messageFrames.entries()) {
      const iframe = entry.iframe;
      if (!iframe || !iframe.isConnected) {
        state.messageFrames.delete(fid);
        continue;
      }
      try {
        if (iframe.contentDocument && iframe.contentDocument.documentElement) {
          iframe.contentDocument.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
        }
        iframe.contentWindow && iframe.contentWindow.postMessage(msg, '*');
      } catch (_) {}
    }
    for (const iframe of Array.from(patchedThinkIframes)) {
      if (!iframe || !iframe.isConnected) {
        patchedThinkIframes.delete(iframe);
        continue;
      }
      try {
        const doc = iframe.contentDocument;
        if (doc && doc.documentElement && doc.querySelector('.cat-collapsible')) {
          doc.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
        }
        iframe.contentWindow && iframe.contentWindow.postMessage(msg, '*');
      } catch (_) {}
    }
    for (const meta of state.scriptRuntimeMeta.values()) {
      try {
        meta.iframe && meta.iframe.contentWindow && meta.iframe.contentWindow.postMessage(msg, '*');
      } catch (_) {}
    }
    emitPluginPanelEvent('jsr-theme-changed', { theme: state.theme });
  }

  function isCatOracleHtml(text) {
    if (!text || typeof text !== 'string') return false;
    const lower = text.toLowerCase();
    return (lower.includes('<html') || lower.includes('<!doctype html')) &&
      (lower.includes('oracle-panel') || lower.includes('小猫之神 · 神谕面板') || (lower.includes('id="raw-data"') && lower.includes('id="directsendtoggle"')));
  }

  function isEligibleForRender(ownerOuterIframe, preEl) {
    const depth = getRuntimeSettings().renderDepth;
    if (depth <= 0) return true;
    const msgIdx = inferMessageIndex(ownerOuterIframe, preEl);
    if (msgIdx < 0 || state.messages.length === 0) return true;
    return msgIdx >= state.messages.length - depth;
  }

  function inferMessageIndex(ownerOuterIframe, preEl) {
    // 1. Check Tavo outer iframe window.tav.messageId
    try {
      const tavMsgId = ownerOuterIframe && ownerOuterIframe.contentWindow && ownerOuterIframe.contentWindow.tav && ownerOuterIframe.contentWindow.tav.messageId;
      if (typeof tavMsgId === 'number') {
        const idx = state.messages.findIndex((m) => m.id === tavMsgId);
        if (idx >= 0) return idx;
      }
    } catch (_) {}
    // 2. Check enclosing bubble element
    const el = ownerOuterIframe || preEl;
    try {
      const holder = el && el.closest ? el.closest('[data-message-id], [mesid]') : null;
      if (holder) {
        const attr = holder.getAttribute('data-message-id') || holder.getAttribute('mesid');
        const n = parseInt(attr, 10);
        if (!isNaN(n)) {
          const byId = state.messages.findIndex((m) => m.id === n);
          if (byId >= 0) return byId;
          if (n >= 0 && n < state.messages.length) return n;
        }
      }
    } catch (_) {}
    return Math.max(0, state.messages.length - 1);
  }

  function buildMessageSrcdoc(rawHtml, frameId, messageId, indexInMsg) {
    const settings = getRuntimeSettings();
    let html = replaceVhInContent(stripMarkdownFences(rawHtml));
    const iframeName = `TH-message--${messageId}--${indexInMsg}`;
    const bootCtx = JSON.stringify({
      iframeName,
      frameId,
      scriptId: '',
      messageId,
      isMessageIframe: true,
      isScriptIframe: false,
      theme: state.theme,
      charAvatar: getCharAvatarPath('current'),
      userAvatar: getPersonaAvatarPath('current'),
      optionMode: getMeowOptionMode(),
      fixMeowssiahCompat: settings.fixMeowssiahCompat,
    });
    const origin = (window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
    const base = origin ? `${origin}/plugins/${PLUGIN_ID}/lib` : `/plugins/${PLUGIN_ID}/lib`;
    const isMeow = settings.fixMeowssiahCompat && isCatOracleHtml(html);

    const headInject = [
      `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
      origin ? `<base href="${origin}/">` : '',
      `<script>window.__TH_BOOT_CTX = ${bootCtx.replace(/</g, '\\u003c')};</script>`,
      getInlinePredefineTag(),
      settings.useOfflineTailwind && !isMeow ? `<script src="${base}/tailwindcss.min.js"></script>` : '',
      settings.loadExternalCdn && !isMeow ? `<script src="https://testingcf.jsdelivr.net/npm/jquery/dist/jquery.min.js" crossorigin="anonymous"></script>` : '',
      `<style id="tavo-jsr-frame-style">*,*::before,*::after{box-sizing:border-box;}html,body{margin:0!important;padding:0;background:transparent!important;overflow-x:hidden;overflow-y:hidden!important;height:auto!important;max-width:100%!important;}body{padding:4px 0!important;}.option-list{max-height:none!important;overflow-y:visible!important;}.user_avatar,.user-avatar{background-image:url('${escapeHtml(getPersonaAvatarPath('current'))}');}.char_avatar,.char-avatar{background-image:url('${escapeHtml(getCharAvatarPath('current'))}');}</style>`,
    ].filter(Boolean).join('\n');

    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${headInject}`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${headInject}</head>`);
    } else {
      html = `<!DOCTYPE html><html><head><meta charset="utf-8">${headInject}</head><body>${html}</body></html>`;
    }

    if (isMeow) {
      const meowFallback = `<script>document.addEventListener('DOMContentLoaded',function(){var img=document.querySelector('.cat-avatar img');if(!img)return;var mk=function(){var w=img.closest('.cat-avatar');if(!w||w.dataset.meowFallback)return;w.dataset.meowFallback='1';img.style.display='none';w.style.display='grid';w.style.placeItems='center';w.style.fontSize='24px';w.textContent='🐾';};img.addEventListener('error',mk);if(img.complete&&img.naturalWidth===0)mk();});</script>`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${meowFallback}\n</body>`) : (html + meowFallback);
    }
    return html;
  }

  function getMeowOptionMode() {
    const astro = state.vars.extension && state.vars.extension.Astro;
    if (astro && (astro.optionMode === 'send' || astro.optionMode === 'replace' || astro.optionMode === 'append')) {
      return astro.optionMode;
    }
    return 'send';
  }

  function saveMeowOptionMode(mode) {
    if (mode !== 'send' && mode !== 'replace' && mode !== 'append') return;
    state.vars.extension.Astro = state.vars.extension.Astro || {};
    state.vars.extension.Astro.optionMode = mode;
    state.vars.extension.Astro.directSend = mode === 'send';
    persistExtensionSettings();
    broadcastMeowOptionMode(mode);
  }

  function broadcastMeowOptionMode(mode) {
    const msg = { channel: BRIDGE_CHANNEL, type: 'optionMode', optionMode: mode };
    for (const entry of state.messageFrames.values()) {
      if (typeof entry.syncToggle === 'function') {
        try { entry.syncToggle(mode); } catch (_) {}
        continue;
      }
      try {
        entry.iframe && entry.iframe.contentWindow && entry.iframe.contentWindow.postMessage(msg, '*');
      } catch (_) {}
    }
  }

  function measureFrameHeight(iframe) {
    try {
      const innerDoc = iframe.contentDocument;
      if (!innerDoc || !innerDoc.body) return 0;
      const oracle = innerDoc.querySelector('.oracle-panel');
      if (oracle) {
        const r = oracle.getBoundingClientRect();
        if (r.height > 40) return Math.ceil(r.height + 16);
      }
      let maxBottom = 0;
      const bodyRect = innerDoc.body.getBoundingClientRect();
      const ch = innerDoc.body.children;
      for (let i = 0; i < ch.length; i++) {
        const el = ch[i];
        if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0) maxBottom = Math.max(maxBottom, r.bottom - bodyRect.top);
      }
      return Math.ceil(Math.max(maxBottom + 8, innerDoc.body.scrollHeight || 0));
    } catch (_) {
      return 0;
    }
  }

  function resizeOuterIframe(outerIframe) {
    if (!outerIframe || !outerIframe.isConnected) return;
    try {
      const doc = outerIframe.contentDocument;
      if (!doc || !doc.body) return;
      let maxBottom = 0;
      const bodyRect = doc.body.getBoundingClientRect();
      const ch = doc.body.children;
      for (let i = 0; i < ch.length; i++) {
        const el = ch[i];
        if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0) maxBottom = Math.max(maxBottom, r.bottom - bodyRect.top);
      }
      const h = Math.ceil(maxBottom + 6);
      if (h > 40) {
        const cur = parseInt(outerIframe.style.height, 10) || 0;
        if (Math.abs(h - cur) > 2) outerIframe.style.setProperty('height', `${h}px`, 'important');
      }
    } catch (_) {}
  }

  function createTHIframe(rawHtml, ownerOuterIframe, messageId, indexInMsg) {
    frameSeq += 1;
    const frameId = `th-msg-${frameSeq}`;
    const iframe = document.createElement('iframe');
    iframe.className = FRAME_CLASS;
    iframe.name = `TH-message--${messageId}--${indexInMsg}`;
    iframe.setAttribute(TH_ATTR, frameId);
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals allow-popups allow-forms');
    iframe.style.cssText = 'width:100%!important;max-width:100%!important;height:200px!important;min-height:80px!important;border:0;margin:8px 0 2px 0;padding:0;display:block;background:transparent;overflow:hidden;border-radius:14px;';
    iframe.srcdoc = buildMessageSrcdoc(rawHtml, frameId, messageId, indexInMsg);

    const entry = { iframe, ownerOuterIframe: ownerOuterIframe || null, messageId, indexInMsg, lastHeight: 200 };
    state.messageFrames.set(frameId, entry);

    const syncHeight = () => {
      if (disposed || !iframe.isConnected) return;
      const h = measureFrameHeight(iframe);
      if (h > 40 && h < 12000 && Math.abs(h - (entry.lastHeight || 0)) > 1) {
        entry.lastHeight = h;
        iframe.style.setProperty('height', `${h}px`, 'important');
        iframe.style.setProperty('min-height', `${h}px`, 'important');
        if (ownerOuterIframe) resizeOuterIframe(ownerOuterIframe);
      }
    };

    iframe.addEventListener('load', () => {
      try {
        iframe.contentWindow && iframe.contentWindow.postMessage({ type: 'catgod-oracle:theme', theme: state.theme }, '*');
      } catch (_) {}
      try {
        const innerDoc = iframe.contentDocument;
        if (innerDoc) {
          const sd = innerDoc.getElementById('summaryDetails');
          if (sd && !sd.dataset.thToggleBound) {
            sd.dataset.thToggleBound = '1';
            sd.addEventListener('toggle', () => {
              syncHeight();
              safeSetTimeout(syncHeight, 100);
              safeSetTimeout(syncHeight, 300);
            });
          }
          if ('ResizeObserver' in window && innerDoc.body) {
            const ro = new ResizeObserver(syncHeight);
            ro.observe(innerDoc.body);
            const panel = innerDoc.querySelector('.oracle-panel');
            if (panel) ro.observe(panel);
          }
        }
      } catch (_) {}
      syncHeight();
      safeSetTimeout(syncHeight, 150);
      safeSetTimeout(syncHeight, 450);
      safeSetTimeout(syncHeight, 1000);
      emitEvent(iframe_events.MESSAGE_IFRAME_RENDER_ENDED, iframe.name);
    });

    emitEvent(iframe_events.MESSAGE_IFRAME_RENDER_STARTED, iframe.name);
    return iframe;
  }

  function applyCollapseCodeBlock(preEl) {
    const mode = getRuntimeSettings().collapseCodeBlock;
    if (mode === 'none' || !preEl || preEl.dataset.thCollapsed) return;
    const codeText = (preEl.querySelector('code') ? preEl.querySelector('code').textContent : preEl.textContent) || '';
    if (mode === 'frontend_only' && !isFrontend(codeText)) return;
    preEl.dataset.thCollapsed = '1';
    const details = document.createElement('details');
    details.style.cssText = 'margin:4px 0;padding:4px 8px;border-radius:8px;background:rgba(127,127,127,0.12);';
    const summary = document.createElement('summary');
    summary.textContent = '代码已折叠（点击展开）';
    summary.style.cssText = 'cursor:pointer;font-size:12px;opacity:0.8;';
    preEl.parentNode.insertBefore(details, preEl);
    details.appendChild(summary);
    details.appendChild(preEl);
  }

  function replaceCodeblockIfFrontend(preEl, ownerOuterIframe, indexInMsg) {
    if (!preEl || !preEl.parentNode || preEl.hasAttribute(TH_ATTR) || preEl.hasAttribute(MEOW_ATTR)) return false;
    const codeEl = preEl.querySelector('code');
    const rawText = (codeEl ? codeEl.textContent : preEl.textContent) || '';
    if (!isFrontend(rawText)) {
      applyCollapseCodeBlock(preEl);
      return false;
    }
    if (!getRuntimeSettings().enableRender || !isEligibleForRender(ownerOuterIframe, preEl)) {
      applyCollapseCodeBlock(preEl);
      return false;
    }
    const msgIdx = inferMessageIndex(ownerOuterIframe, preEl);
    const thFrame = createTHIframe(rawText, ownerOuterIframe, msgIdx, indexInMsg);
    preEl.setAttribute(TH_ATTR, 'replaced');
    preEl.parentNode.replaceChild(thFrame, preEl);
    if (ownerOuterIframe) resizeOuterIframe(ownerOuterIframe);
    return true;
  }

  // ---- Meowssiah R2 Thinking Card Blank-Gap & $<tag> Helpers ----
  function hasVisibleContent(node) {
    if (!node) return false;
    if (node.nodeType === 3) return node.textContent.trim().length > 0;
    if (node.nodeType !== 1) return false;
    const tag = node.tagName;
    if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TITLE' || tag === 'META' || tag === 'LINK' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'BR') return false;
    if (tag === 'IMG' || tag === 'SVG' || tag === 'IFRAME' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'INPUT' || tag === 'BUTTON' || tag === 'CANVAS') return true;
    for (let i = 0; i < node.childNodes.length; i++) {
      if (hasVisibleContent(node.childNodes[i])) return true;
    }
    return false;
  }

  function removeShowdownBlanks(doc) {
    if (!doc || !doc.body) return;
    const boxes = doc.querySelectorAll('.cat-collapsible');
    if (!boxes.length) return;
    const containers = new Set();
    for (const b of boxes) if (b.parentElement) containers.add(b.parentElement);
    for (const container of containers) {
      const rm = [];
      for (const node of Array.from(container.childNodes)) {
        if (node.nodeType === 1 && node.tagName === 'BR') rm.push(node);
        else if (node.nodeType === 3 && !node.textContent.trim()) rm.push(node);
        else if (node.nodeType === 1 && (node.tagName === 'P' || node.tagName === 'DIV')) {
          if (node.classList && node.classList.contains('cat-collapsible')) continue;
          if (node.querySelector && node.querySelector('.cat-collapsible')) continue;
          if (!hasVisibleContent(node)) {
            if (node.querySelector && node.querySelector('style, script')) {
              node.querySelectorAll('br').forEach((br) => br.remove());
              node.style.setProperty('display', 'none', 'important');
              node.style.setProperty('margin', '0', 'important');
              node.style.setProperty('padding', '0', 'important');
            } else {
              rm.push(node);
            }
          } else if (node.querySelector && node.querySelector('meta, title, style, script, link')) {
            node.querySelectorAll('br').forEach((br) => br.remove());
          }
        }
      }
      rm.forEach((n) => n.remove());
    }
    doc.querySelectorAll('.cat-collapsible > br, .cat-header > br, .cat-content > br').forEach((n) => n.remove());
  }

  function fixThinkFoldInDoc(doc, ownerOuterIframe) {
    if (!doc || !getRuntimeSettings().fixMeowssiahCompat) return;
    for (const inner of doc.querySelectorAll('.cat-content-inner')) {
      if (inner.dataset && inner.dataset.thTagFixed) continue;
      const html = inner.innerHTML;
      if (html && (html.includes('$&gt;') || html.includes('$\u200b') || html.includes('&lt;\u200b$&gt;') || html.includes('<\u200b$>'))) {
        inner.innerHTML = html.replace(/&lt;\u200b\$&gt;/g, '').replace(/<\u200b\$>/g, '').replace(/\u200b/g, '');
      }
      if (inner.dataset) inner.dataset.thTagFixed = '1';
    }
    const collapsibles = doc.querySelectorAll('.cat-collapsible');
    if (!collapsibles.length) return;
    if (ownerOuterIframe && doc.documentElement) {
      doc.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
    }
    if (ownerOuterIframe && !doc.getElementById('tavo-jsr-meow-outer-fix')) {
      const st = doc.createElement('style');
      st.id = 'tavo-jsr-meow-outer-fix';
      st.textContent = `body{display:block!important;height:auto!important;}iframe.${FRAME_CLASS}{max-width:100%!important;width:100%!important;}.cat-collapsible br,.cat-header br,.cat-content br,body>br,body>p:empty{display:none!important;}.cat-collapsible{margin:0 0 8px 0!important;}.cat-content-inner{padding-top:14px!important;}.cat-footer-toggle{padding:10px 0 12px!important;}.cat-collapsible:not(.expanded) .cat-header{border-bottom-color:transparent!important;}.cat-collapsible:not(.expanded) .cat-content{max-height:0!important;}.cat-title-icon[data-meow-broken="1"]{display:none!important;}body>p:has(>br:only-child),body>p:has(>style:only-child),body>p:has(>script:only-child),body>p:has(>meta:only-child),body>p:has(>title:only-child){display:none!important;margin:0!important;}body>p{margin:0 0 8px 0;}body>p:last-child{margin-bottom:0;}`;
      (doc.head || doc.documentElement).appendChild(st);
    } else if (!ownerOuterIframe && !doc.getElementById('tavo-jsr-meow-top-fix')) {
      const st = doc.createElement('style');
      st.id = 'tavo-jsr-meow-top-fix';
      st.textContent = `.cat-collapsible br,.cat-header br,.cat-content br,.tav-bubble-content>br{display:none!important;}.cat-collapsible{margin:0 0 8px 0!important;}.cat-title-icon[data-meow-broken="1"]{display:none!important;}`;
      (doc.head || doc.documentElement).appendChild(st);
    }
    removeShowdownBlanks(doc);
    doc.querySelectorAll('.cat-title-icon').forEach((img) => {
      if (img.dataset.thImgHooked) return;
      img.dataset.thImgHooked = '1';
      const hideBroken = () => {
        img.dataset.meowBroken = '1';
        const title = img.closest('.cat-title');
        if (title && !title.dataset.meowPawAdded) {
          title.dataset.meowPawAdded = '1';
          const paw = doc.createElement('span');
          paw.textContent = '🐾';
          paw.style.fontSize = '18px';
          title.insertBefore(paw, img);
        }
      };
      img.addEventListener('error', hideBroken);
      if (img.complete && img.naturalWidth === 0) hideBroken();
    });
    for (const box of collapsibles) {
      if (box.dataset.thThinkBound) continue;
      box.dataset.thThinkBound = '1';
      const syncH = () => {
        resizeOuterIframe(ownerOuterIframe);
        safeSetTimeout(() => resizeOuterIframe(ownerOuterIframe), 180);
        safeSetTimeout(() => resizeOuterIframe(ownerOuterIframe), 450);
      };
      box.addEventListener('click', syncH);
      const content = box.querySelector('.cat-content');
      if (content) content.addEventListener('transitionend', () => resizeOuterIframe(ownerOuterIframe));
      if (ownerOuterIframe && 'ResizeObserver' in window) {
        try { new ResizeObserver(() => resizeOuterIframe(ownerOuterIframe)).observe(box); } catch (_) {}
      }
    }
  }

  // ---- Direct takeover for Tavo Code Block standalone iframes ----
  function attachDirectCatOracleBridge(doc, ownerOuterIframe) {
    ownerOuterIframe.setAttribute(TH_ATTR, 'direct-bridge');
    const frameId = `th-direct-${++frameSeq}`;
    if (doc.documentElement) doc.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
    if (!doc.getElementById('tavo-jsr-frame-style')) {
      const st = doc.createElement('style');
      st.id = 'tavo-jsr-frame-style';
      st.textContent = 'html,body{margin:0;padding:0;background:transparent!important;height:auto!important;}body{padding:4px 0!important;}.option-list{max-height:none!important;overflow-y:visible!important;}';
      (doc.head || doc.documentElement).appendChild(st);
    }
    const syncToggle = (forcedMode) => {
      const mode = forcedMode || getMeowOptionMode();
      const toggle = doc.getElementById('directSendToggle');
      const modeTitle = doc.getElementById('modeTitle');
      const modeHint = doc.getElementById('modeHint');
      if (!toggle || !modeTitle || !modeHint) return;
      const copy = {
        send: ['直接发送', '点选后立即发出'],
        replace: ['仅填入', '覆盖输入框现有内容'],
        append: ['增量填入', '追加到输入框现有内容'],
      }[mode];
      if (!copy) return;
      toggle.dataset.mode = mode;
      modeTitle.textContent = copy[0];
      modeHint.textContent = copy[1];
    };
    state.messageFrames.set(frameId, { iframe: ownerOuterIframe, ownerOuterIframe: null, lastHeight: 200, directBridge: true, syncToggle });
    const applyAvatarFallback = () => {
      const img = doc.querySelector('.cat-avatar img');
      if (!img || img.dataset.thImgHooked) return;
      img.dataset.thImgHooked = '1';
      const mk = () => {
        const w = img.closest('.cat-avatar');
        if (!w || w.dataset.meowFallback) return;
        w.dataset.meowFallback = '1';
        img.style.display = 'none';
        w.style.display = 'grid';
        w.style.placeItems = 'center';
        w.style.fontSize = '24px';
        w.textContent = '🐾';
      };
      img.addEventListener('error', mk);
      if (img.complete && img.naturalWidth === 0) mk();
    };
    const syncSize = () => {
      if (disposed || !ownerOuterIframe.isConnected) return;
      const h = measureFrameHeight(ownerOuterIframe);
      if (h > 40) {
        const cur = parseInt(ownerOuterIframe.style.height, 10) || 0;
        if (Math.abs(h - cur) > 2) ownerOuterIframe.style.setProperty('height', `${h}px`, 'important');
      }
    };
    const bind = () => {
      applyAvatarFallback();
      syncToggle();
      const toggle = doc.getElementById('directSendToggle');
      if (toggle && !toggle.dataset.thDirectBound) {
        toggle.dataset.thDirectBound = '1';
        toggle.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          const modes = ['send', 'replace', 'append'];
          const next = modes[(modes.indexOf(getMeowOptionMode()) + 1) % 3];
          saveMeowOptionMode(next);
          const st = doc.getElementById('statusText');
          const mt = doc.getElementById('modeTitle');
          if (st && mt) { st.classList.remove('is-error'); st.textContent = `已切换为${mt.textContent}`; }
          syncSize();
        }, true);
      }
      const listRoot = doc.getElementById('listRoot');
      if (listRoot && !listRoot.dataset.thDirectBound) {
        listRoot.dataset.thDirectBound = '1';
        listRoot.addEventListener('click', async (ev) => {
          const btn = ev.target && ev.target.closest ? ev.target.closest('.option-btn') : null;
          if (!btn) return;
          ev.preventDefault();
          ev.stopImmediatePropagation();
          const textEl = btn.querySelector('.option-text');
          const text = textEl ? textEl.textContent : '';
          doc.querySelectorAll('.option-btn.is-selected').forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          const mode = getMeowOptionMode();
          const res = await applyComposerOption(text, mode);
          const st = doc.getElementById('statusText');
          if (st) {
            st.classList.toggle('is-error', !res.ok);
            st.textContent = !res.ok ? '未能应用这条回应' : mode === 'append' ? '已追加到输入框' : mode === 'replace' ? '已填入输入框' : '已发送回应喵';
          }
          if (res.ok && mode === 'send') {
            const hasC = doc.getElementById('commentRegion') && !doc.getElementById('commentRegion').hidden;
            const hasS = doc.getElementById('summaryRegion') && !doc.getElementById('summaryRegion').hidden;
            if (hasC || hasS) {
              const or = doc.getElementById('optionRegion');
              const tg = doc.getElementById('directSendToggle');
              const ot = doc.getElementById('oracle-title');
              if (or) or.hidden = true;
              if (tg) tg.hidden = true;
              if (ot) ot.textContent = '神谕手札喵';
            } else {
              ownerOuterIframe.remove();
              return;
            }
          }
          syncSize();
          safeSetTimeout(syncSize, 120);
        }, true);
      }
      const sd = doc.getElementById('summaryDetails');
      if (sd && !sd.dataset.thDirectBound) {
        sd.dataset.thDirectBound = '1';
        sd.addEventListener('toggle', () => { syncSize(); safeSetTimeout(syncSize, 150); safeSetTimeout(syncSize, 350); });
      }
      if ('ResizeObserver' in window && doc.body && !doc.body.dataset.thDirectRo) {
        doc.body.dataset.thDirectRo = '1';
        try {
          const ro = new ResizeObserver(syncSize);
          ro.observe(doc.body);
          const p = doc.querySelector('.oracle-panel');
          if (p) ro.observe(p);
        } catch (_) {}
      }
      syncSize();
    };
    bind();
    safeSetTimeout(bind, 120);
    safeSetTimeout(bind, 400);
    safeSetTimeout(bind, 900);
  }

  async function applyComposerOption(text, mode) {
    const clean = String(text || '').trim();
    if (!clean) return { ok: false, error: 'empty' };
    try {
      if (mode === 'append') {
        const cur = String((await tavo.input.get()) || '');
        const sep = cur && !/\r?\n$/.test(cur) ? '\n' : '';
        await tavo.input.set(`${cur}${sep}${clean}`);
        toast('已追加到输入框');
        return { ok: true, mode };
      }
      await tavo.input.set(clean);
      if (mode === 'replace') {
        toast('已填入输入框');
        return { ok: true, mode };
      }
      await tavo.input.send();
      return { ok: true, mode };
    } catch (err) {
      addLog('error', 'input', 'applyComposerOption failed:', err);
      toast(`操作失败：${err && err.message || err}`);
      return { ok: false, error: String(err) };
    }
  }

  function scanDocument(doc, ownerOuterIframe) {
    if (!doc || !doc.body || disposed) return;
    const pres = doc.querySelectorAll(`pre:not([${TH_ATTR}]):not([${MEOW_ATTR}])`);
    let idx = 0;
    for (const pre of pres) {
      if (replaceCodeblockIfFrontend(pre, ownerOuterIframe, idx)) idx++;
    }

    // Re-sync existing TH iframes on reload
    for (const f of doc.querySelectorAll(`iframe.${FRAME_CLASS}`)) {
      const fid = f.getAttribute(TH_ATTR);
      const entry = fid ? state.messageFrames.get(fid) : null;
      if (entry && entry.lastHeight > 40) {
        f.style.setProperty('height', `${entry.lastHeight}px`, 'important');
        f.style.setProperty('min-height', `${entry.lastHeight}px`, 'important');
      } else if (!entry) {
        const adoptedId = fid || `th-adopted-${++frameSeq}`;
        f.setAttribute(TH_ATTR, adoptedId);
        state.messageFrames.set(adoptedId, { iframe: f, ownerOuterIframe: ownerOuterIframe || null, lastHeight: parseInt(f.style.height, 10) || 200 });
      }
      try {
        if (f.contentDocument && f.contentDocument.documentElement) {
          f.contentDocument.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
        }
        f.contentWindow && f.contentWindow.postMessage({ type: 'catgod-oracle:theme', theme: state.theme }, '*');
      } catch (_) {}
    }

    // Nested Tavo iframes
    for (const nf of doc.querySelectorAll('.tav-js-executor-iframe')) {
      inspectIframe(nf);
    }

    // Meowssiah R2 thinking card fix
    if (doc.querySelector('.cat-collapsible')) {
      fixThinkFoldInDoc(doc, ownerOuterIframe);
      if (ownerOuterIframe) patchedThinkIframes.add(ownerOuterIframe);
    }

    // Standalone Cat Oracle panel (Code Block mode)
    if (ownerOuterIframe && !ownerOuterIframe.hasAttribute(TH_ATTR) && !ownerOuterIframe.hasAttribute(MEOW_ATTR)) {
      if (doc.querySelector('.oracle-panel') && doc.getElementById('raw-data') && doc.getElementById('directSendToggle')) {
        attachDirectCatOracleBridge(doc, ownerOuterIframe);
      }
    }

    if (ownerOuterIframe) {
      resizeOuterIframe(ownerOuterIframe);
      safeSetTimeout(() => { removeShowdownBlanks(doc); resizeOuterIframe(ownerOuterIframe); }, 150);
      safeSetTimeout(() => { removeShowdownBlanks(doc); resizeOuterIframe(ownerOuterIframe); }, 500);
      safeSetTimeout(() => { removeShowdownBlanks(doc); resizeOuterIframe(ownerOuterIframe); }, 1100);
    }
  }

  function observeIframeDoc(doc, outerIframe) {
    if (!doc || !doc.body || observedDocs.has(doc)) return;
    observedDocs.add(doc);
    try {
      const obs = new MutationObserver(() => {
        if (!disposed) scanDocument(doc, outerIframe);
      });
      obs.observe(doc.body, { childList: true, subtree: true });
      docObservers.set(doc, obs);
    } catch (_) {}
  }

  function inspectIframe(iframe) {
    if (!iframe || disposed || (iframe.classList && iframe.classList.contains(FRAME_CLASS))) return;
    if (iframe.closest && iframe.closest(`#${SCRIPT_HOST_ID}`)) return;
    const run = () => {
      if (disposed || !iframe.isConnected) return;
      try {
        const doc = iframe.contentDocument;
        if (!doc || !doc.body) return;
        scanDocument(doc, iframe);
        observeIframeDoc(doc, iframe);
      } catch (_) {}
    };
    run();
    if (!iframe.dataset.thLoadBound) {
      iframe.dataset.thLoadBound = '1';
      iframe.addEventListener('load', () => {
        safeSetTimeout(run, 0);
        safeSetTimeout(run, 150);
      });
    }
  }

  function scanAll() {
    scanScheduled = false;
    if (disposed) return;
    scanDocument(document, null);
    for (const f of document.querySelectorAll('iframe.tav-js-executor-iframe')) {
      inspectIframe(f);
    }
  }

  function scheduleScan() {
    if (disposed || scanScheduled) return;
    scanScheduled = true;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = safeSetTimeout(() => {
      scanTimer = null;
      if (window.requestAnimationFrame) window.requestAnimationFrame(scanAll);
      else scanAll();
    }, 30);
  }

  function findMessageFrameById(frameId) {
    const sel = `iframe.${FRAME_CLASS}[${TH_ATTR}="${frameId}"]`;
    const topMatch = document.querySelector(sel);
    if (topMatch) return { iframe: topMatch, ownerOuterIframe: null };
    for (const outer of document.querySelectorAll('iframe.tav-js-executor-iframe')) {
      try {
        const inner = outer.contentDocument && outer.contentDocument.querySelector(sel);
        if (inner) return { iframe: inner, ownerOuterIframe: outer };
      } catch (_) {}
    }
    return null;
  }

  function handleBridgeMessage(data) {
    if (disposed || !data || data.channel !== BRIDGE_CHANNEL) return;
    let entry = data.frameId ? state.messageFrames.get(data.frameId) : null;
    if (!entry && data.frameId) {
      const found = findMessageFrameById(data.frameId);
      if (found) {
        entry = { iframe: found.iframe, ownerOuterIframe: found.ownerOuterIframe, lastHeight: parseInt(found.iframe.style.height, 10) || 200 };
        state.messageFrames.set(data.frameId, entry);
      }
    }
    if (data.type === 'resize' && entry && entry.iframe) {
      const h = Math.ceil(Number(data.height) || 0);
      if (h > 40 && h < 12000 && Math.abs(h - (entry.lastHeight || 0)) > 1) {
        entry.lastHeight = h;
        entry.iframe.style.setProperty('height', `${h}px`, 'important');
        entry.iframe.style.setProperty('min-height', `${h}px`, 'important');
        if (entry.ownerOuterIframe) {
          resizeOuterIframe(entry.ownerOuterIframe);
          safeSetTimeout(() => resizeOuterIframe(entry.ownerOuterIframe), 100);
          safeSetTimeout(() => resizeOuterIframe(entry.ownerOuterIframe), 300);
        }
      }
    } else if (data.type === 'applyOption') {
      applyComposerOption(data.text, data.mode);
    } else if (data.type === 'saveMode') {
      saveMeowOptionMode(data.optionMode);
    } else if (data.type === 'removeFrame' && entry && entry.iframe) {
      const outer = entry.ownerOuterIframe;
      state.messageFrames.delete(data.frameId);
      entry.iframe.remove();
      if (outer) safeSetTimeout(() => resizeOuterIframe(outer), 40);
    } else if (data.type === 'log') {
      addLog(data.level || 'log', data.source || 'iframe', ...(Array.isArray(data.args) ? data.args : [data.args]));
    } else if (data.type === 'reloadIframe' && entry && entry.iframe) {
      const src = entry.iframe.srcdoc;
      entry.iframe.srcdoc = '';
      safeSetTimeout(() => { entry.iframe.srcdoc = src; }, 10);
    }
  }
