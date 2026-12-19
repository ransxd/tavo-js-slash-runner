  // ==================== Messages & Chat Sync ====================
  function normalizeTavoMessage(raw, fallbackIndex) {
    if (!raw || typeof raw !== 'object') return null;
    const roleRaw = String(raw.role || (raw.isUser ? 'user' : 'assistant')).toLowerCase();
    const role = roleRaw === 'user' ? 'user' : roleRaw === 'system' ? 'system' : 'assistant';
    const isUser = role === 'user';
    const content = typeof raw.content === 'string'
      ? raw.content
      : typeof raw.text === 'string'
        ? raw.text
        : typeof raw.mes === 'string'
          ? raw.mes
          : '';
    const swipes = Array.isArray(raw.swipes)
      ? raw.swipes.map((s) => (typeof s === 'string' ? s : (s && (s.content || s.text || s.mes)) || ''))
      : [content];
    const swipeId = typeof raw.swipeId === 'number'
      ? raw.swipeId
      : typeof raw.swipe_id === 'number'
        ? raw.swipe_id
        : 0;
    return {
      id: raw.id != null ? raw.id : null,
      index: typeof raw.index === 'number' ? raw.index : fallbackIndex,
      isUser,
      role,
      name: raw.name || raw.senderName || (isUser ? getCurrentPersonaName() || 'User' : getCurrentCharacterName() || 'Assistant'),
      hidden: !!(raw.hidden || raw.isHidden || raw.is_system),
      content,
      reasoning: typeof raw.reasoning === 'string' ? raw.reasoning : (typeof raw.thought === 'string' ? raw.thought : ''),
      swipes: swipes.length ? swipes : [content],
      swipeId: clamp(swipeId, 0, Math.max(0, swipes.length - 1)),
      extra: isPlainObject(raw.extra) ? klona(raw.extra) : {},
      raw,
    };
  }

  async function syncMessagesFromTavo() {
    try {
      const list = await tavo.message.find([0, -1], {});
      if (Array.isArray(list)) {
        state.messages = list
          .map((m, idx) => normalizeTavoMessage(m, idx))
          .filter(Boolean);
        return state.messages;
      }
    } catch (err) {
      // Fallback: probe count/get
      try {
        const count = await tavo.message.count();
        if (typeof count === 'number' && count >= 0) {
          const out = [];
          for (let i = 0; i < count; i++) {
            const m = await tavo.message.get({ index: i });
            if (m) out.push(normalizeTavoMessage(m, i));
          }
          state.messages = out.filter(Boolean);
          return state.messages;
        }
      } catch (_) {}
      addLog('warn', 'messages', 'syncMessagesFromTavo failed:', err && err.message || err);
    }
    return state.messages;
  }

  function toSTChatMessage(m, includeSwipes) {
    const key = String(m.id != null ? m.id : m.index);
    const msgVarMap = state.vars.message[key] || {};
    const swLen = Math.max(1, m.swipes.length);
    const swipesData = [];
    const swipesInfo = [];
    for (let i = 0; i < swLen; i++) {
      swipesData.push(klona(msgVarMap[String(i)] || {}));
      swipesInfo.push(i === m.swipeId ? klona(m.extra || {}) : {});
    }
    if (includeSwipes) {
      return {
        message_id: m.index,
        name: m.name,
        role: m.role,
        is_hidden: m.hidden,
        swipe_id: m.swipeId,
        swipes: klona(m.swipes),
        swipes_data: swipesData,
        swipes_info: swipesInfo,
      };
    }
    return {
      message_id: m.index,
      name: m.name,
      role: m.role,
      is_hidden: m.hidden,
      message: m.content,
      data: swipesData[m.swipeId] || {},
      extra: swipesInfo[m.swipeId] || {},
      swipe_id: m.swipeId,
      swipes: klona(m.swipes),
      swipes_data: swipesData,
    };
  }

  function getLastMessageId() {
    return state.messages.length - 1;
  }

  function getMessageId(iframeName) {
    if (!iframeName || typeof iframeName !== 'string') return -1;
    const m = iframeName.match(/TH-message--(\d+)/);
    return m ? parseInt(m[1], 10) : -1;
  }

  function getChatMessages(range, option) {
    const opt = option || {};
    const roleFilter = opt.role || 'all';
    const hideFilter = opt.hide_state || 'all';
    const includeSwipes = !!opt.include_swipes;
    if (state.messages.length === 0) return [];
    const demacroed = substitudeMacros(String(range == null ? -1 : range));
    const parsed = stringToRange(demacroed, 0, state.messages.length - 1);
    if (!parsed) return [];
    const out = [];
    for (let i = parsed.start; i <= parsed.end; i++) {
      const m = state.messages[i];
      if (!m) continue;
      if (roleFilter !== 'all' && m.role !== roleFilter) continue;
      if (hideFilter === 'hidden' && !m.hidden) continue;
      if (hideFilter === 'unhidden' && m.hidden) continue;
      out.push(toSTChatMessage(m, includeSwipes));
    }
    return out;
  }

  async function setChatMessages(chatMessages, option) {
    if (!Array.isArray(chatMessages)) return;
    const refresh = (option && option.refresh) || 'affected';
    for (const item of chatMessages) {
      if (!item || typeof item !== 'object') continue;
      const rawId = typeof item.message_id === 'number' ? item.message_id : parseInt(item.message_id, 10);
      if (isNaN(rawId)) continue;
      const idx = rawId < 0 ? state.messages.length + rawId : rawId;
      const m = state.messages[idx];
      if (!m) continue;

      const patch = {};
      if (m.id != null) patch.id = m.id;
      else patch.index = m.index;

      if (item.name !== undefined) { m.name = String(item.name); patch.name = m.name; }
      if (item.role !== undefined) { m.role = item.role; m.isUser = item.role === 'user'; patch.role = item.role; }
      if (item.is_hidden !== undefined) { m.hidden = !!item.is_hidden; patch.hidden = m.hidden; }
      if (item.message !== undefined) {
        m.content = String(item.message);
        m.swipes[m.swipeId] = m.content;
        patch.content = m.content;
      }
      if (Array.isArray(item.swipes)) {
        m.swipes = item.swipes.map(String);
        if (typeof item.swipe_id === 'number') m.swipeId = clamp(item.swipe_id, 0, Math.max(0, m.swipes.length - 1));
        m.content = m.swipes[m.swipeId] || '';
        patch.content = m.content;
      }
      if (item.extra !== undefined) m.extra = klona(item.extra);

      const varKey = String(m.id != null ? m.id : m.index);
      if (item.data !== undefined) {
        if (!isPlainObject(state.vars.message[varKey])) state.vars.message[varKey] = {};
        state.vars.message[varKey][String(m.swipeId || 0)] = klona(item.data);
        schedulePersist('msg_vars', () => saveVarToTavo(CHAT_STORE_KEYS.MSG_VARS, state.vars.message, 'chat'));
      }
      if (Array.isArray(item.swipes_data)) {
        if (!isPlainObject(state.vars.message[varKey])) state.vars.message[varKey] = {};
        item.swipes_data.forEach((d, swi) => {
          state.vars.message[varKey][String(swi)] = klona(d || {});
        });
        schedulePersist('msg_vars', () => saveVarToTavo(CHAT_STORE_KEYS.MSG_VARS, state.vars.message, 'chat'));
      }

      try {
        if (m.id != null) {
          await tavo.message.update(m.id, patch);
        } else {
          await tavo.message.update({ index: m.index }, patch);
        }
      } catch (err) {
        addLog('warn', 'messages', `tavo.message.update(${m.index}) failed:`, err && err.message || err);
      }

      // Handle swipe_id selection through Tavo variant API if available
      if (typeof item.swipe_id === 'number' && m.id != null && tavo.message.variant) {
        try {
          const variants = await tavo.message.variant.list(m.id);
          if (Array.isArray(variants) && variants[item.swipe_id] && variants[item.swipe_id].id != null) {
            await tavo.message.variant.select(m.id, variants[item.swipe_id].id);
          }
        } catch (_) {}
      }
    }

    if (refresh !== 'none') {
      await syncMessagesFromTavo();
      safeSetTimeout(scheduleScan, 40);
    }
    emitPluginPanelEvent('jsr-state-updated', { reason: 'setChatMessages' });
  }

  async function setChatMessage(fieldValues, messageId, option) {
    const fv = typeof fieldValues === 'string' ? { message: fieldValues } : (fieldValues || {});
    const opt = option || {};
    const item = { message_id: messageId };
    if (fv.message !== undefined) item.message = fv.message;
    if (fv.data !== undefined) item.data = fv.data;
    if (typeof opt.swipe_id === 'number') item.swipe_id = opt.swipe_id;
    const refresh = opt.refresh === 'none' ? 'none' : opt.refresh === 'all' ? 'all' : 'affected';
    await setChatMessages([item], { refresh });
  }

  async function createChatMessages(chatMessages, option) {
    if (!Array.isArray(chatMessages) || !chatMessages.length) return;
    const refresh = (option && option.refresh) || 'affected';
    for (const item of chatMessages) {
      if (!item || typeof item !== 'object') continue;
      const role = item.role || 'assistant';
      const content = String(item.message != null ? item.message : '');
      const payload = {
        role: role === 'user' ? 'user' : role === 'system' ? 'system' : 'char',
        content,
        hidden: !!item.is_hidden,
      };
      if (item.name) payload.name = String(item.name);
      try {
        const res = await tavo.message.append(payload);
        const newIdx = state.messages.length;
        const msgId = res && typeof res === 'object' ? (res.id != null ? res.id : null) : null;
        if (item.data) {
          const vk = String(msgId != null ? msgId : newIdx);
          state.vars.message[vk] = { 0: klona(item.data) };
          schedulePersist('msg_vars', () => saveVarToTavo(CHAT_STORE_KEYS.MSG_VARS, state.vars.message, 'chat'));
        }
      } catch (err) {
        addLog('warn', 'messages', 'tavo.message.append failed:', err && err.message || err);
      }
    }
    if (refresh !== 'none') {
      await syncMessagesFromTavo();
      safeSetTimeout(scheduleScan, 50);
    }
    emitPluginPanelEvent('jsr-state-updated', { reason: 'createChatMessages' });
  }

  async function deleteChatMessages(messageIds, option) {
    if (!Array.isArray(messageIds) || !messageIds.length) return;
    const refresh = (option && option.refresh) || 'affected';
    // Delete descending by index to preserve earlier indices
    const resolved = messageIds
      .map((id) => {
        const n = Number(id);
        if (isNaN(n)) return null;
        const idx = n < 0 ? state.messages.length + n : n;
        return state.messages[idx] || null;
      })
      .filter(Boolean)
      .sort((a, b) => b.index - a.index);
    for (const m of resolved) {
      try {
        if (m.id != null) await tavo.message.delete(m.id);
        else await tavo.message.delete({ index: m.index });
      } catch (err) {
        addLog('warn', 'messages', `tavo.message.delete(${m.index}) failed:`, err && err.message || err);
      }
    }
    if (refresh !== 'none') {
      await syncMessagesFromTavo();
      safeSetTimeout(scheduleScan, 50);
    }
    emitPluginPanelEvent('jsr-state-updated', { reason: 'deleteChatMessages' });
  }

  async function rotateChatMessages(begin, middle, end) {
    const len = state.messages.length;
    const b = clamp(begin < 0 ? len + begin : begin, 0, len);
    const e = clamp(end < 0 ? len + end : end, 0, len);
    const mid = clamp(middle < 0 ? len + middle : middle, b, e);
    if (mid <= b || mid >= e) return;
    const slice = state.messages.slice(b, e);
    const rotated = slice.slice(mid - b).concat(slice.slice(0, mid - b));
    const updates = [];
    for (let i = 0; i < rotated.length; i++) {
      updates.push({ message_id: b + i, message: rotated[i].content, name: rotated[i].name, role: rotated[i].role, is_hidden: rotated[i].hidden });
    }
    await setChatMessages(updates, { refresh: 'all' });
  }

  function formatAsDisplayedMessage(text, option) {
    const opt = option || {};
    const msgId = opt.message_id !== undefined ? opt.message_id : 'last';
    let s = String(text == null ? '' : text);
    const depth = typeof msgId === 'number' && state.messages.length > 0
      ? Math.max(0, state.messages.length - 1 - msgId)
      : 0;
    s = formatAsTavernRegexedString(s, 'ai_output', 'display', { depth });
    s = substitudeMacros(s);
    if (getRuntimeSettings().enableMacroLike) {
      s = applyMacroLikes(s, { message_id: typeof msgId === 'number' ? msgId : undefined, role: 'assistant' });
    }
    return renderMarkdown(s);
  }

  function retrieveDisplayedMessage(messageId) {
    const m = resolveMessageForVars(messageId);
    if (!m) return null;
    if (typeof window.$ === 'function') {
      return window.$('<div>').html(formatAsDisplayedMessage(m.content, { message_id: m.index }));
    }
    const div = document.createElement('div');
    div.innerHTML = formatAsDisplayedMessage(m.content, { message_id: m.index });
    return div;
  }

  async function refreshOneMessage(messageId) {
    await syncMessagesFromTavo();
    safeSetTimeout(scheduleScan, 40);
    await emitEvent(tavern_events.MESSAGE_UPDATED, messageId);
  }

  async function getChatHistoryBrief(num) {
    await syncMessagesFromTavo();
    const limit = typeof num === 'number' && num > 0 ? num : state.messages.length;
    return state.messages.slice(-limit).map((m) => ({
      message_id: m.index,
      role: m.role,
      name: m.name,
      preview: m.content.slice(0, 120),
    }));
  }

  async function getChatHistoryDetail(num) {
    await syncMessagesFromTavo();
    const limit = typeof num === 'number' && num > 0 ? num : state.messages.length;
    return state.messages.slice(-limit).map((m) => toSTChatMessage(m, true));
  }
