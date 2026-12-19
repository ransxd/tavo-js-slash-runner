  // ==================== Regex & Macro Engine ====================
  function toTavernRegex(r) {
    if (!r) return null;
    const placements = Array.isArray(r.placements) ? r.placements : (Array.isArray(r.placement) ? r.placement : []);
    const has = (name, num) => placements.includes(name) || placements.includes(num);
    const timing = r.timing || 'display';
    return {
      id: String(r.id || uuidv4()),
      script_name: r.name || r.scriptName || '',
      enabled: r.enabled !== undefined ? !!r.enabled : !r.disabled,
      find_regex: r.findRegex || r.find_regex || '',
      trim_strings: Array.isArray(r.trimStrings) ? klona(r.trimStrings) : (Array.isArray(r.trim_strings) ? klona(r.trim_strings) : []),
      replace_string: r.replaceString != null ? r.replaceString : (r.replace_string || ''),
      source: r.source ? klona(r.source) : {
        user_input: has('user', 1),
        ai_output: has('char', 2),
        slash_command: has('slash', 3),
        world_info: has('lorebook', 5),
        reasoning: has('reasoning', 6),
      },
      destination: r.destination ? klona(r.destination) : {
        display: r.markdownOnly !== undefined ? !!r.markdownOnly : (timing === 'display' || timing === 'sendAndDisplay'),
        prompt: r.promptOnly !== undefined ? !!r.promptOnly : (timing === 'send' || timing === 'sendAndDisplay'),
      },
      run_on_edit: r.runOnEdit !== undefined ? !!r.runOnEdit : timing === 'editAndReceive',
      min_depth: typeof r.minDepth === 'number' ? r.minDepth : (typeof r.min_depth === 'number' ? r.min_depth : null),
      max_depth: typeof r.maxDepth === 'number' ? r.maxDepth : (typeof r.max_depth === 'number' ? r.max_depth : null),
    };
  }

  function getTavernRegexes(option) {
    const opt = option || { type: 'global' };
    if (opt.type === 'preset') {
      const p = findTavoPreset(opt.name || 'in_use');
      const list = p && p.extensions && Array.isArray(p.extensions.regex_scripts) ? p.extensions.regex_scripts : [];
      return list.map(toTavernRegex).filter(Boolean);
    }
    if (opt.type === 'character') {
      const c = findTavoCharacter(opt.name || 'current');
      const list = c && c.extensions && Array.isArray(c.extensions.regex_scripts) ? c.extensions.regex_scripts : [];
      return list.map(toTavernRegex).filter(Boolean);
    }
    // Global: flatten Tavo regex groups' entries
    const out = [];
    for (const grp of state.regexes) {
      if (Array.isArray(grp.entries)) {
        for (const e of grp.entries) out.push(toTavernRegex(e));
      } else {
        out.push(toTavernRegex(grp));
      }
    }
    return out.filter(Boolean);
  }

  async function replaceTavernRegexes(regexes, option) {
    const opt = option || { type: 'global' };
    const entries = (Array.isArray(regexes) ? regexes : []).map((r) => ({
      id: r.id || uuidv4(),
      name: r.script_name || '',
      enabled: r.enabled !== false,
      findRegex: r.find_regex || '',
      trimStrings: Array.isArray(r.trim_strings) ? r.trim_strings : [],
      replaceString: r.replace_string || '',
      placements: [
        r.source && r.source.user_input ? 'user' : null,
        r.source && r.source.ai_output ? 'char' : null,
        r.source && r.source.world_info ? 'lorebook' : null,
        r.source && r.source.reasoning ? 'reasoning' : null,
      ].filter(Boolean),
      timing: r.destination && r.destination.display && r.destination.prompt
        ? 'sendAndDisplay'
        : r.destination && r.destination.prompt
          ? 'send'
          : 'display',
      minDepth: typeof r.min_depth === 'number' ? r.min_depth : null,
      maxDepth: typeof r.max_depth === 'number' ? r.max_depth : null,
    }));
    if (opt.type === 'global' && state.regexes[0]) {
      await tavo.regex.update({ id: state.regexes[0].id, name: state.regexes[0].name, entries });
      await syncAllFromTavo(false);
    } else if (opt.type === 'preset') {
      await updatePresetWith(opt.name || 'in_use', (p) => {
        p.extensions = p.extensions || {};
        p.extensions.regex_scripts = entries;
        return p;
      });
    }
    return regexes;
  }

  async function updateTavernRegexesWith(updater, option) {
    const cur = getTavernRegexes(option);
    const next = await updater(cur);
    if (Array.isArray(next)) await replaceTavernRegexes(next, option);
    return getTavernRegexes(option);
  }

  const isCharacterTavernRegexesEnabled = () => true;

  function applySingleTavernRegex(text, r, source, destination, depth) {
    if (!r || !r.enabled) return text;
    if (r.source && r.source[source] === false) return text;
    if (r.destination && r.destination[destination] === false) return text;
    if (typeof depth === 'number') {
      if (typeof r.min_depth === 'number' && depth < r.min_depth) return text;
      if (typeof r.max_depth === 'number' && depth > r.max_depth) return text;
    }
    const re = parseRegexFromString(r.find_regex);
    if (!re) return text;
    const rep = String(r.replace_string || '');
    const trims = Array.isArray(r.trim_strings) ? r.trim_strings.filter(Boolean) : [];
    return text.replace(re, (...args) => {
      // JS replace callback handles BOTH numbered ($1) AND named ($<group>) captures cleanly!
      const lastArg = args[args.length - 1];
      const named = isPlainObject(lastArg) ? lastArg : null;
      const groups = named ? args.slice(1, args.length - 3) : args.slice(1, args.length - 2);
      const matchStr = args[0];
      const clean = (s) => {
        let v = String(s == null ? '' : s);
        for (const t of trims) v = v.split(t).join('');
        return v;
      };
      return rep
        .replace(/\{\{match\}\}/gi, clean(matchStr))
        .replace(/\$<([^>]+)>/g, (_, name) => (named && named[name] !== undefined ? clean(named[name]) : ''))
        .replace(/\$&/g, clean(matchStr))
        .replace(/\$(\d+)/g, (_, d) => {
          const idx = parseInt(d, 10) - 1;
          return idx >= 0 && idx < groups.length ? clean(groups[idx]) : '';
        });
    });
  }

  function formatAsTavernRegexedString(text, source, destination, option) {
    const opt = option || {};
    let s = String(text == null ? '' : text);
    const rules = [
      ...getTavernRegexes({ type: 'global' }),
      ...getTavernRegexes({ type: 'preset', name: 'in_use' }),
      ...getTavernRegexes({ type: 'character', name: opt.character_name || 'current' }),
    ];
    for (const r of rules) {
      try {
        s = applySingleTavernRegex(s, r, source || 'ai_output', destination || 'display', opt.depth);
      } catch (_) {}
    }
    s = substitudeMacros(s);
    if (getRuntimeSettings().enableMacroLike) {
      s = applyMacroLikes(s, {
        role: source === 'user_input' ? 'user' : source === 'ai_output' ? 'assistant' : 'system',
        message_id: typeof opt.depth === 'number' ? Math.max(0, state.messages.length - opt.depth - 1) : undefined,
      });
    }
    return s;
  }

  // ---- Built-in Macro-Like Engine ----
  function initDefaultMacroLikes() {
    state.macros = [
      {
        regex: /\{\{get_(message|chat|character|preset|global)_variable::(.*?)\}\}/gi,
        replace: (ctx, _sub, type, path) => {
          const vars = getVariablesRaw({ type, message_id: ctx && ctx.message_id }, ctx);
          const val = omitDeepKeysWithDollar(deepGet(vars, unescapeHtml(path), null));
          return typeof val === 'string' ? val : JSON.stringify(val);
        },
      },
      {
        regex: /^(.*)\{\{format_(message|chat|character|preset|global)_variable_quoted::(.*?)\}\}/gim,
        replace: (ctx, _sub, prefix, type, path) => {
          const vars = getVariablesRaw({ type, message_id: ctx && ctx.message_id }, ctx);
          const val = omitDeepKeysWithDollar(deepGet(vars, unescapeHtml(path), null));
          const formatted = typeof val === 'string' ? val : yamlStringify(val).trimEnd();
          return prefix + formatted.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
        },
      },
      {
        regex: /^(.*)\{\{format_(message|chat|character|preset|global)_variable::(.*?)\}\}/gim,
        replace: (ctx, _sub, prefix, type, path) => {
          const vars = getVariablesRaw({ type, message_id: ctx && ctx.message_id }, ctx);
          const val = omitDeepKeysWithDollar(deepGet(vars, unescapeHtml(path), null));
          const formatted = typeof val === 'string' ? val : yamlStringify(val).trimEnd();
          return prefix + formatted.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
        },
      },
    ];
  }

  function applyMacroLikes(text, ctx) {
    let s = String(text == null ? '' : text);
    for (const m of state.macros) {
      if (!m || !m.regex || typeof m.replace !== 'function') continue;
      try {
        s = s.replace(m.regex, (sub, ...args) => {
          try {
            return String(m.replace(ctx || {}, sub, ...args));
          } catch (_) {
            return sub;
          }
        });
      } catch (_) {}
    }
    return s;
  }

  function registerMacroLike(regex, replace) {
    const re = regex instanceof RegExp ? regex : parseRegexFromString(regex);
    if (!re || typeof replace !== 'function') return { unregister: () => {} };
    if (!state.macros.some((m) => m.regex.source === re.source)) {
      state.macros.push({ regex: re, replace });
    }
    return { unregister: () => unregisterMacroLike(re) };
  }

  function unregisterMacroLike(regex) {
    const src = regex instanceof RegExp ? regex.source : String(regex || '');
    const idx = state.macros.findIndex((m) => m.regex.source === src);
    if (idx !== -1) state.macros.splice(idx, 1);
  }

  function substitudeMacros(input, userName, charName) {
    if (typeof input !== 'string' || !input.includes('{{')) return String(input == null ? '' : input);
    const u = userName || getCurrentPersonaName() || 'User';
    const c = charName || getCurrentCharacterName() || 'Assistant';
    const now = new Date();
    const lastMsg = state.messages.length ? state.messages[state.messages.length - 1] : null;
    const lastUser = [...state.messages].reverse().find((m) => m.isUser);
    const lastChar = [...state.messages].reverse().find((m) => m.role === 'assistant');

    let out = input
      .replace(/\{\{user\}\}/gi, u)
      .replace(/\{\{char\}\}/gi, c)
      .replace(/\{\{charIfNotGroup\}\}/gi, c)
      .replace(/\{\{persona\}\}/gi, (state.currentPersona && state.currentPersona.description) || '')
      .replace(/\{\{lastMessageId\}\}/gi, String(Math.max(0, state.messages.length - 1)))
      .replace(/\{\{lastMessage\}\}/gi, lastMsg ? lastMsg.content : '')
      .replace(/\{\{lastUserMessage\}\}/gi, lastUser ? lastUser.content : '')
      .replace(/\{\{lastCharMessage\}\}/gi, lastChar ? lastChar.content : '')
      .replace(/\{\{time\}\}/gi, now.toTimeString().slice(0, 5))
      .replace(/\{\{date\}\}/gi, now.toISOString().slice(0, 10))
      .replace(/\{\{weekday\}\}/gi, ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()])
      .replace(/\{\{random::([^}]+)\}\}/gi, (_, list) => {
        const items = list.split(',').map((x) => x.trim()).filter(Boolean);
        return items.length ? items[Math.floor(Math.random() * items.length)] : '';
      })
      .replace(/\{\{roll::?([^}]+)\}\}/gi, (_, expr) => {
        const m = String(expr).trim().match(/^(\d*)d(\d+)([+-]\d+)?$/i);
        if (!m) return String(expr);
        const count = Math.min(100, parseInt(m[1] || '1', 10) || 1);
        const sides = Math.max(1, parseInt(m[2], 10) || 6);
        const mod = m[3] ? parseInt(m[3], 10) : 0;
        let sum = mod;
        for (let i = 0; i < count; i++) sum += 1 + Math.floor(Math.random() * sides);
        return String(sum);
      })
      .replace(/\{\{getvar::([^}]+)\}\}/gi, (_, k) => {
        const v = deepGet(state.vars.chat, k.trim(), '');
        return typeof v === 'string' ? v : JSON.stringify(v);
      })
      .replace(/\{\{getglobalvar::([^}]+)\}\}/gi, (_, k) => {
        const v = deepGet(state.vars.global, k.trim(), '');
        return typeof v === 'string' ? v : JSON.stringify(v);
      })
      .replace(/\{\{setvar::([^:}]+)::([^}]*)\}\}/gi, (_, k, v) => {
        deepSet(state.vars.chat, k.trim(), v);
        schedulePersist('chat_vars', () => saveVarToTavo(CHAT_STORE_KEYS.VARS, state.vars.chat, 'chat'));
        return '';
      })
      .replace(/\{\{setglobalvar::([^:}]+)::([^}]*)\}\}/gi, (_, k, v) => {
        deepSet(state.vars.global, k.trim(), v);
        schedulePersist('global_vars', () => saveVarToTavo(STORE_KEYS.GLOBAL_VARS, state.vars.global, 'global'));
        return '';
      });
    return out;
  }
