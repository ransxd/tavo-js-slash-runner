  // ==================== STScript / Slash Command Engine ====================
  function splitSlashPipes(script) {
    const out = [];
    let cur = '';
    let inQuotes = null;
    for (let i = 0; i < script.length; i++) {
      const ch = script[i];
      if (ch === '\\' && i + 1 < script.length) {
        cur += ch + script[i + 1];
        i++;
        continue;
      }
      if (inQuotes) {
        cur += ch;
        if (ch === inQuotes) inQuotes = null;
      } else if (ch === '"' || ch === "'") {
        inQuotes = ch;
        cur += ch;
      } else if (ch === '|') {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function parseNamedArgs(raw) {
    const args = {};
    const rest = [];
    const tokens = String(raw || '').match(/"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\S+/g) || [];
    for (const tok of tokens) {
      const m = tok.match(/^([a-zA-Z_][\w-]*)=([\s\S]*)$/);
      if (m) {
        let v = m[2];
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1);
        }
        args[m[1]] = v;
      } else {
        rest.push(tok);
      }
    }
    return { args, text: rest.join(' ').replace(/^["']|["']$/g, (q) => q) };
  }

  async function triggerSlash(command, callerCtx) {
    if (typeof command !== 'string' || !command.trim()) return '';
    const segments = splitSlashPipes(command);
    let pipe = '';

    for (const seg of segments) {
      const substituted = substitudeMacros(seg.replace(/\{\{pipe\}\}/gi, pipe));
      if (!substituted.startsWith('/')) {
        pipe = substituted;
        continue;
      }
      const m = substituted.match(/^\/([a-zA-Z][\w-]*)(?:\s+([\s\S]*))?$/);
      if (!m) continue;
      const cmd = m[1].toLowerCase();
      const rawTail = m[2] || '';
      const { args, text } = parseNamedArgs(rawTail);
      const val = text || pipe;

      switch (cmd) {
        case 'comment':
        case 'noop':
          break;
        case 'echo':
        case 'toast': {
          const msg = rawTail || pipe;
          toast(msg);
          pipe = msg;
          break;
        }
        case 'pass':
          pipe = rawTail || pipe;
          break;
        case 'return':
          return val;
        case 'trim':
          pipe = String(val).trim();
          break;
        case 'len':
        case 'length':
          pipe = String(String(val).length);
          break;
        case 'replace': {
          const mode = args.mode || 'literal';
          const pat = args.pattern || '';
          const rep = args.replacer != null ? args.replacer : '';
          if (mode === 'regex') {
            const re = parseRegexFromString(pat);
            pipe = re ? String(val).replace(re, rep) : String(val);
          } else {
            pipe = String(val).split(pat).join(rep);
          }
          break;
        }
        case 'copy':
          await copyText(val);
          toast('已复制');
          pipe = val;
          break;
        case 'setinput': {
          const msg = rawTail || pipe;
          await tavo.input.set(String(msg));
          pipe = msg;
          break;
        }
        case 'send': {
          const msg = args.compact !== undefined ? (text || pipe) : (rawTail || pipe);
          if (msg) await tavo.input.set(String(msg));
          await tavo.input.send();
          pipe = msg;
          break;
        }
        case 'sendas':
          await createChatMessages([{ role: 'assistant', name: args.name || getCurrentCharacterName() || 'Assistant', message: String(val) }]);
          pipe = val;
          break;
        case 'sys':
        case 'narrator':
          await createChatMessages([{ role: 'system', name: args.name || 'System', message: String(val) }]);
          pipe = val;
          break;
        case 'trigger':
          await tavo.input.send();
          break;
        case 'getvar': {
          const k = (args.key || rawTail || '').trim();
          const v = deepGet(state.vars.chat, k, '');
          pipe = typeof v === 'string' ? v : JSON.stringify(v);
          break;
        }
        case 'setvar': {
          const k = (args.key || '').trim();
          if (k) {
            const v = text || (args.index !== undefined ? args.index : pipe);
            updateVariablesWith((o) => { deepSet(o, k, v); return o; }, { type: 'chat' }, callerCtx);
            pipe = String(v);
          }
          break;
        }
        case 'addvar':
        case 'incvar': {
          const k = (args.key || rawTail || '').trim();
          if (k) {
            const cur = deepGet(state.vars.chat, k, 0);
            const deltaRaw = text ? text : 1;
            const curNum = cur !== '' && !isNaN(Number(cur)) ? Number(cur) : NaN;
            const deltaNum = deltaRaw !== '' && !isNaN(Number(deltaRaw)) ? Number(deltaRaw) : NaN;
            const next = !isNaN(curNum) && !isNaN(deltaNum) ? curNum + deltaNum : String(cur) + String(deltaRaw);
            updateVariablesWith((o) => { deepSet(o, k, next); return o; }, { type: 'chat' }, callerCtx);
            pipe = String(next);
          }
          break;
        }
        case 'decvar': {
          const k = (args.key || rawTail || '').trim();
          if (k) {
            const cur = Number(deepGet(state.vars.chat, k, 0)) || 0;
            const next = cur - (text ? Number(text) || 1 : 1);
            updateVariablesWith((o) => { deepSet(o, k, next); return o; }, { type: 'chat' }, callerCtx);
            pipe = String(next);
          }
          break;
        }
        case 'delvar':
        case 'flushvar': {
          const k = (args.key || rawTail || '').trim();
          if (k) deleteVariable(k, { type: 'chat' }, callerCtx);
          pipe = '';
          break;
        }
        case 'getglobalvar': {
          const k = (args.key || rawTail || '').trim();
          const v = deepGet(state.vars.global, k, '');
          pipe = typeof v === 'string' ? v : JSON.stringify(v);
          break;
        }
        case 'setglobalvar': {
          const k = (args.key || '').trim();
          if (k) {
            updateVariablesWith((o) => { deepSet(o, k, text || pipe); return o; }, { type: 'global' }, callerCtx);
            pipe = String(text || pipe);
          }
          break;
        }
        case 'addglobalvar': {
          const k = (args.key || rawTail || '').trim();
          if (k) {
            const cur = deepGet(state.vars.global, k, 0);
            const deltaRaw = text ? text : 1;
            const curNum = cur !== '' && !isNaN(Number(cur)) ? Number(cur) : NaN;
            const deltaNum = deltaRaw !== '' && !isNaN(Number(deltaRaw)) ? Number(deltaRaw) : NaN;
            const next = !isNaN(curNum) && !isNaN(deltaNum) ? curNum + deltaNum : String(cur) + String(deltaRaw);
            updateVariablesWith((o) => { deepSet(o, k, next); return o; }, { type: 'global' }, callerCtx);
            pipe = String(next);
          }
          break;
        }
        case 'delglobalvar':
        case 'flushglobalvar': {
          const k = (args.key || rawTail || '').trim();
          if (k) deleteVariable(k, { type: 'global' }, callerCtx);
          pipe = '';
          break;
        }
        case 'messages': {
          const msgs = getChatMessages(rawTail || '0--1');
          pipe = args.names === 'off' ? msgs.map((x) => x.message).join('\n\n') : msgs.map((x) => `${x.name}: ${x.message}`).join('\n\n');
          break;
        }
        case 'hide': {
          const range = stringToRange(rawTail || '-1', 0, Math.max(0, state.messages.length - 1));
          if (range) {
            const updates = [];
            for (let i = range.start; i <= range.end; i++) updates.push({ message_id: i, is_hidden: true });
            await setChatMessages(updates);
          }
          break;
        }
        case 'unhide': {
          const range = stringToRange(rawTail || '-1', 0, Math.max(0, state.messages.length - 1));
          if (range) {
            const updates = [];
            for (let i = range.start; i <= range.end; i++) updates.push({ message_id: i, is_hidden: false });
            await setChatMessages(updates);
          }
          break;
        }
        case 'del':
        case 'delete': {
          const n = parseInt(rawTail || '1', 10) || 1;
          const ids = [];
          for (let i = 0; i < n && i < state.messages.length; i++) ids.push(state.messages.length - 1 - i);
          await deleteChatMessages(ids);
          break;
        }
        case 'gen':
        case 'generate':
          pipe = String(await generate({ user_input: val }));
          break;
        case 'genraw':
          pipe = String(await generateRaw({ ordered_prompts: val }));
          break;
        case 'stop':
          stopAllGeneration();
          break;
        case 'preset':
          if (rawTail) {
            await loadPreset(rawTail.trim());
            pipe = rawTail.trim();
          } else {
            pipe = getLoadedPresetName();
          }
          break;
        case 'world':
          if (rawTail) {
            await rebindGlobalWorldbooks(rawTail.split(',').map((s) => s.trim()).filter(Boolean));
          }
          pipe = getGlobalWorldbookNames().join(',');
          break;
        case 'findentry': {
          const file = args.file || getCurrentCharPrimaryLorebook() || getChatWorldbookName();
          if (file && val) {
            const entries = await getWorldbook(file);
            const found = entries.find((e) => e.name.includes(val) || e.strategy.keys.some((k) => String(k).includes(val)));
            pipe = found ? String(found.uid) : '';
          } else {
            pipe = '';
          }
          break;
        }
        case 'getentryfield': {
          const file = args.file || getCurrentCharPrimaryLorebook() || getChatWorldbookName();
          const field = args.field || 'content';
          if (file && val) {
            const entries = await getWorldbook(file);
            const e = entries.find((x) => String(x.uid) === String(val).trim());
            pipe = e ? (typeof e[field] === 'string' ? e[field] : JSON.stringify(e[field] ?? '')) : '';
          }
          break;
        }
        case 'setentryfield': {
          const file = args.file || getCurrentCharPrimaryLorebook() || getChatWorldbookName();
          const field = args.field || 'content';
          const uid = args.uid != null ? Number(args.uid) : Number(val);
          if (file && !isNaN(uid)) {
            await updateWorldbookWith(file, (entries) => entries.map((e) => (e.uid === uid ? { ...e, [field]: text || pipe } : e)));
          }
          break;
        }
        case 'audioplay':
          playAudio(args.type || 'bgm', text ? { url: text, title: text } : undefined);
          break;
        case 'audiopause':
          pauseAudio(args.type || 'bgm');
          break;
        case 'audioenable':
          audioEnable({ type: args.type || 'bgm', state: args.state !== 'false' });
          break;
        case 'audiomode':
          audioMode({ type: args.type || 'bgm', mode: rawTail || 'repeat' });
          break;
        case 'emit':
          await emitEvent(args.event || text || 'custom', pipe);
          break;
        case 'input': {
          const res = window.prompt(val || 'Input:', args.default || '');
          pipe = res == null ? '' : String(res);
          break;
        }
        case 'popup':
          toast(val);
          pipe = val;
          break;
        case 'reload-page':
          scheduleScan();
          break;
        default:
          // Fallback to Tavo's tiny built-in compat slash if unknown
          addLog('warn', 'slash', `Unsupported slash command: /${cmd}`);
          try {
            if (tavo && tavo.compat && tavo.compat.st && tavo.compat.st.triggerSlash) {
              tavo.compat.st.triggerSlash(substituted);
            }
          } catch (_) {}
      }
    }
    return pipe;
  }
