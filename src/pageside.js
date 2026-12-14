// Code that runs inside web pages.
//
//   BADGE_SOURCE   runs in an isolated world (like an extension content script), so the
//                  page's own scripts cannot call the control binding or reach the badge.
//   everything else runs in the page's main world, is serialised and sent to the page,
//                  and so must be self-contained.

export const WORLD = 'tandem';
export const BINDING = '__tandemCtl';

// ------------------------------------------------------------------ badge

function badgeMain(BINDING) {
  if (window.top !== window) return;
  if (window.__tandemBadge) return;
  window.__tandemBadge = true;

  let state = { mode: 'claude', reasons: [], approval: null, activity: null, lastAt: 0, corner: 'left', recent: [] };
  let acked = false;
  let expanded = false;
  let showRecent = false;
  let busyUntil = 0;
  let expandTimer = 0;
  const send = (m) => { try { window[BINDING](JSON.stringify(m)); } catch (e) {} };

  const host = document.createElement('div');
  host.setAttribute('data-tandem-ui', '');
  const root = host.attachShadow({ mode: 'closed' });
  window.__tandemRoot = root; // visible in this isolated world only (the test suite uses it)
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial; position: fixed; bottom: 14px; z-index: 2147483647; }
      :host(.left) { left: 14px; }
      :host(.right) { right: 14px; }
      .pill { box-sizing: border-box; display: flex; align-items: center; gap: 10px;
        max-width: min(520px, calc(100vw - 28px));
        font: 500 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #f4f4f6; background: rgba(22,22,28,.95); border: 1px solid rgba(255,255,255,.18);
        border-radius: 22px; padding: 7px 8px 7px 14px; box-shadow: 0 6px 24px rgba(0,0,0,.3); }
      .pill.compact { padding: 6px 12px 6px 10px; gap: 7px; cursor: pointer; opacity: .85; font-size: 12px; }
      .pill.compact .actions, .pill.compact .recent, .pill.compact .corner { display: none; }
      .pill.user { background: rgba(120,53,15,.97); border-color: rgba(253,186,116,.6); }
      .pill.approval { background: rgba(113,63,18,.98); border-color: #fcd34d; }
      .pill.big { align-items: stretch; flex-direction: column; border-radius: 16px; padding: 12px; gap: 10px; }
      .pill.big .dot { display: none; }
      .dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: #8b9cf9; }
      .busy .dot { animation: pulse 1s ease-in-out infinite; }
      @keyframes pulse { 50% { opacity: .25; } }
      @media (prefers-reduced-motion: reduce) { .busy .dot { animation: none; } }
      .body { min-width: 0; flex: 1; }
      .label { display: block; overflow-wrap: anywhere; }
      .pill:not(.big) .label { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
      .pill.big .label { font-size: 14px; font-weight: 600; }
      .recent { margin: 6px 0 0; padding: 0 0 0 16px; font-weight: 400; font-size: 12px; opacity: .85; }
      .recent[hidden], .note[hidden], button[hidden] { display: none; }
      .note { box-sizing: border-box; width: 100%; font: inherit; color: inherit; margin-top: 8px;
        padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,.35); background: rgba(0,0,0,.28); }
      .note::placeholder { color: rgba(255,255,255,.6); }
      .actions { display: flex; gap: 8px; flex: none; align-items: center; }
      button { font: inherit; font-weight: 600; cursor: pointer; color: #16161c; background: #f4f4f6;
        border: 0; border-radius: 999px; padding: 0 13px; min-height: 30px; }
      button.second { background: transparent; color: #f4f4f6; border: 1px solid rgba(255,255,255,.5); }
      button.corner { background: transparent; color: rgba(255,255,255,.7); padding: 0 6px; min-width: 28px; }
      .pill.big button { min-height: 44px; padding: 0 18px; flex: 1; }
      .pill.big button.corner { flex: none; }
      button:hover { filter: brightness(1.12); }
      button:focus-visible, .note:focus-visible { outline: 2px solid #8b9cf9; outline-offset: 2px; }
    `);
    root.adoptedStyleSheets = [sheet];
  } catch (e) {}

  const mk = (tag, cls) => { const el = document.createElement(tag); if (cls) el.className = cls; return el; };
  const pill = mk('div', 'pill');
  const dot = mk('span', 'dot');
  const body = mk('div', 'body');
  const label = mk('span', 'label');
  label.setAttribute('role', 'status');
  label.setAttribute('aria-live', 'polite');
  const recent = mk('ol', 'recent');
  const note = mk('input', 'note');
  note.type = 'text';
  note.maxLength = 300;
  const actions = mk('div', 'actions');
  const btnA = mk('button', 'first');
  const btnB = mk('button', 'second');
  const btnC = mk('button', 'corner');
  const btnD = mk('button', 'corner');
  btnA.type = btnB.type = btnC.type = btnD.type = 'button';
  btnD.textContent = '☰';
  btnD.setAttribute('aria-label', 'Open or close the Tandem panel');
  btnD.title = 'Open or close the Tandem panel';
  btnC.textContent = '⇄';
  btnC.setAttribute('aria-label', 'Move this badge to the other corner');
  btnC.title = 'Move to the other corner';
  body.append(label, recent, note);
  actions.append(btnA, btnB, btnD, btnC);
  pill.append(dot, body, actions);
  root.append(pill);

  const ago = (t) => {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    return Math.round(s / 3600) + 'h ago';
  };

  function render() {
    const m = state.mode;
    const assistant = state.assistant || 'Claude';
    const ap = m === 'claude' ? state.approval : null;
    const busy = m === 'claude' && !ap && Date.now() < busyUntil && state.activity;
    const compact = m === 'claude' && !ap && !busy && !expanded;
    host.className = state.corner === 'right' ? 'right' : 'left';
    let cls = 'pill';
    if (m === 'user') cls += ' user big';
    else if (m === 'pausing') cls += ' user';
    else if (ap) cls += ' approval big';
    if (busy) cls += ' busy';
    if (compact) cls += ' compact';
    pill.className = cls;
    btnB.hidden = !ap;
    note.hidden = m !== 'user';
    btnA.hidden = m === 'pausing';
    btnC.hidden = m === 'pausing';
    btnD.hidden = m === 'pausing';
    recent.hidden = !(showRecent && m === 'claude' && !ap && !compact && state.recent.length);
    if (m === 'user') {
      const n = state.reasons.length;
      note.placeholder = `Anything ${assistant} should know? (optional)`;
      note.setAttribute('aria-label', `Note for ${assistant}`);
      label.textContent = n
        ? assistant + ' needs you: ' + state.reasons[0].reason + (n > 1 ? ' (+' + (n - 1) + ' more)' : '')
        : `You're in control. ${assistant} is paused.`;
      btnA.textContent = n ? 'Done, hand back' : 'Hand back to ' + assistant;
    } else if (m === 'pausing') {
      label.textContent = 'Finishing the current step…';
    } else if (ap) {
      label.textContent = assistant + (ap.who ? ' (' + ap.who + ')' : '') + ' wants to ' + ap.what + ' on ' + ap.host;
      btnA.textContent = 'Approve';
      btnB.textContent = 'Deny';
    } else if (busy) {
      label.textContent = assistant + (state.activity.who ? ' · ' + state.activity.who : '') + ': ' + state.activity.text;
      btnA.textContent = 'Take over';
    } else if (compact) {
      label.textContent = acked ? assistant + ' idle' : 'Connecting to Tandem…';
    } else {
      label.textContent = state.lastAt ? assistant + ' is idle (last step ' + ago(state.lastAt) + ')' : assistant + ' has not used this browser yet';
      btnA.textContent = 'Take over';
    }
    if (!recent.hidden) {
      recent.replaceChildren(...state.recent.map((r) => { const li = mk('li'); li.textContent = r; return li; }));
    }
  }

  function handBack() {
    send({ type: 'resume', note: note.value.slice(0, 300) });
    note.value = '';
  }

  // Only real clicks count. Page scripts cannot forge isTrusted, and cannot reach these
  // listeners or the binding from the page's own world.
  btnA.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    e.stopPropagation();
    if (state.mode === 'user') handBack();
    else if (state.mode === 'claude' && state.approval) send({ type: 'approve', id: state.approval.id });
    else if (state.mode === 'claude') send({ type: 'pause' });
  });
  btnB.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    e.stopPropagation();
    if (state.mode === 'claude' && state.approval) send({ type: 'deny', id: state.approval.id });
  });
  btnC.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    e.stopPropagation();
    send({ type: 'corner' });
  });
  btnD.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    e.stopPropagation();
    send({ type: 'panel' });
  });
  pill.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    if (pill.classList.contains('compact')) {
      expanded = true;
      clearTimeout(expandTimer);
      expandTimer = setTimeout(() => { expanded = false; showRecent = false; render(); }, 9000);
    } else if (e.target === label || e.target === body) {
      showRecent = !showRecent;
    }
    render();
  });

  // Typing a note must not set off the page's keyboard shortcuts. This listener is
  // registered before any page script, so it sees keys first and stops them there.
  const quiet = (e) => {
    if (e.target !== host || root.activeElement !== note) return;
    e.stopImmediatePropagation();
    if (e.type === 'keydown' && e.key === 'Enter' && e.isTrusted) handBack();
  };
  for (const t of ['keydown', 'keypress', 'keyup']) window.addEventListener(t, quiet, true);

  window.__tandemSet = (s) => {
    acked = true;
    const wasMode = state.mode;
    state = s;
    if (s.activity) busyUntil = Date.now() + 4000;
    if (wasMode !== s.mode) { expanded = false; showRecent = false; }
    render();
  };

  function mount() {
    const parent = document.documentElement;
    if (parent && !host.isConnected) parent.appendChild(host);
  }
  render();
  mount();
  setInterval(() => {
    mount();
    if (!acked) send({ type: 'hello', visible: document.visibilityState === 'visible' });
    if (state.mode === 'claude') render();
  }, 1000);
  // Tells Tandem which tab you have in front of you, so "this page" means something.
  const seen = () => { if (document.visibilityState === 'visible') send({ type: 'seen' }); };
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('focus', seen);
  send({ type: 'hello', visible: document.visibilityState === 'visible' });
}

export const BADGE_SOURCE = `(${badgeMain.toString()})(${JSON.stringify(BINDING)});`;

// ------------------------------------------------------------------ snapshot

// Returns the page as a readable outline, with a stable ref on everything Claude can act
// on. Refs stay the same for as long as the element stays in the page.
export function snapshotPage(opts) {
  const hardCap = opts.hardCap || 400000;
  const includeLinks = opts.includeLinks;
  const viewportOnly = opts.viewportOnly;
  const store = window.__tandemIds || (window.__tandemIds = { map: new WeakMap(), byId: new Map(), n: 0 });
  for (const [id, r] of store.byId) {
    const el = r.deref();
    if (!el || !el.isConnected) store.byId.delete(id);
  }
  let count = 0;
  let out = '';
  let full = false;
  let atLineStart = true;

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO']);
  const BLOCK = new Set(['DIV', 'P', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'NAV', 'MAIN', 'UL', 'OL', 'TABLE', 'FORM', 'BLOCKQUOTE', 'PRE', 'DD', 'DT', 'DL', 'FIELDSET', 'DETAILS', 'ASIDE', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'HR', 'LEGEND', 'DIALOG', 'OPTGROUP', 'THEAD', 'TBODY', 'CAPTION']);
  const ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'switch', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'treeitem']);

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const clip = (s, len) => (s.length > len ? s.slice(0, len - 1) + '…' : s);
  const vh = window.innerHeight;

  function nl() {
    if (!atLineStart) { out += '\n'; atLineStart = true; }
  }
  function emit(s) {
    if (!s) return;
    if (out.length + s.length > hardCap) { full = true; return; }
    if (!atLineStart && !out.endsWith(' ') && !s.startsWith(' ')) out += ' ';
    out += s;
    atLineStart = false;
  }

  function isVisible(el) {
    try {
      if (el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })) return true;
      return getComputedStyle(el).display === 'contents';
    } catch (e) { return true; }
  }
  function offScreen(el) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    return r.bottom < 0 || r.top > vh;
  }

  function isSensitive(el) {
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    if ((el.type || '').toLowerCase() === 'password') return true;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/password|one-time-code|cc-/.test(ac)) return true;
    const hint = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ');
    return /passw|passcode|cvv|cvc|card.?num|ssn|social.?sec|routing|account.?num|iban|\botp\b|security.?code|verification.?code/i.test(hint);
  }

  function nameOf(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(by.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' '));
      if (t) return t;
    }
    if (el.labels && el.labels.length) {
      // The label's own words, without the text of any control nested inside it.
      const own = (node) => {
        let t = '';
        for (const k of node.childNodes) {
          if (k.nodeType === 3) t += k.nodeValue;
          else if (k.nodeType === 1 && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(k.tagName)) t += ' ' + own(k);
        }
        return t;
      };
      const t = clean(own(el.labels[0]));
      if (t) return t;
    }
    const tag = el.tagName;
    if (tag === 'INPUT' && /^(submit|button|reset)$/i.test(el.type || '')) {
      return clean(el.value || el.getAttribute('title') || el.type);
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return clean(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '');
    }
    const text = clean(el.innerText || el.textContent);
    if (text) return text;
    const img = el.querySelector && el.querySelector('img[alt], svg[aria-label]');
    if (img) return clean(img.getAttribute('alt') || img.getAttribute('aria-label'));
    return clean(el.getAttribute('title') || el.getAttribute('value') || '');
  }

  function kindOf(el) {
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (ROLES.has(role)) return role;
    const tag = el.tagName;
    if (tag === 'A') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'SELECT') return 'select';
    if (tag === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      if (t === 'hidden') return null;
      if (t === 'checkbox' || t === 'radio') return t;
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      if (t === 'file') return 'file input';
      return 'textbox';
    }
    if (el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable)) return 'textbox';
    if (el.hasAttribute('onclick') || (el.hasAttribute('tabindex') && el.tabIndex >= 0 && role)) return 'clickable';
    if (el.getAttribute('draggable') === 'true' && tag !== 'IMG') return 'draggable';
    return null;
  }

  function refOf(el) {
    let id = store.map.get(el);
    if (!id) {
      id = (opts.prefix || '') + 'e' + ++store.n;
      store.map.set(el, id);
    }
    if (!store.byId.has(id)) store.byId.set(id, new WeakRef(el));
    return id;
  }

  function describe(el, kind) {
    count++;
    let s = '[' + refOf(el) + ' ' + kind;
    const name = clip(nameOf(el), 100);
    if (name) s += ' "' + name.replace(/"/g, "'") + '"';
    const tag = el.tagName;
    if (kind === 'textbox' || kind === 'searchbox' || kind === 'combobox') {
      const t = (el.type || '').toLowerCase();
      if (tag === 'INPUT' && t && t !== 'text') s += ' type=' + t;
      if (isSensitive(el)) s += ' value=(hidden; the user must fill this)';
      else {
        const v = clean(tag === 'INPUT' || tag === 'TEXTAREA' ? el.value : el.innerText);
        if (v) s += ' value="' + clip(v, 80).replace(/"/g, "'") + '"';
      }
    } else if (kind === 'select') {
      const o = el.selectedOptions && el.selectedOptions[0];
      if (o) s += ' selected="' + clip(clean(o.textContent), 60) + '"';
      const names = Array.from(el.options || []).slice(0, 12).map((x) => clip(clean(x.textContent), 30));
      if (names.length) s += ' options=' + JSON.stringify(names) + ((el.options || []).length > 12 ? '…' : '');
    } else if (kind === 'checkbox' || kind === 'radio' || kind === 'switch') {
      const c = tag === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true';
      s += c ? ' checked' : ' unchecked';
    } else if (kind === 'link' && includeLinks && el.href) {
      s += ' -> ' + clip(el.href, 200);
    }
    if (el.getAttribute('aria-expanded')) s += ' expanded=' + el.getAttribute('aria-expanded');
    if (el.getAttribute('aria-selected') === 'true') s += ' selected';
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') s += ' disabled';
    return s + ']';
  }

  function walk(node) {
    if (full) return;
    if (node.nodeType === 3) {
      const t = clean(node.nodeValue);
      if (t) emit(t);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node;
    const tag = el.tagName;
    if (SKIP.has(tag) || el.hasAttribute('data-tandem-ui')) return;
    if (!isVisible(el)) return;
    if (tag === 'BR') { nl(); return; }
    if (tag === 'IMG') {
      const alt = clean(el.getAttribute('alt'));
      if (alt && !(viewportOnly && offScreen(el))) emit('[image "' + clip(alt, 80) + '"]');
      return;
    }
    if (tag === 'svg' || tag === 'SVG') {
      const lab = clean(el.getAttribute('aria-label'));
      if (lab) emit('[image "' + clip(lab, 80) + '"]');
      return;
    }

    const block = BLOCK.has(tag);
    const kind = kindOf(el);
    // In viewport mode, drop leaf blocks and controls that are wholly off screen.
    if (viewportOnly && (kind || (block && !el.querySelector('div,section,article,ul,ol,table,main,form'))) && offScreen(el)) return;

    if (block) nl();
    if (/^H[1-6]$/.test(tag)) emit('#'.repeat(Number(tag[1])));
    if (tag === 'LI') emit('-');

    let descend = true;
    if (kind) {
      emit(describe(el, kind));
      // A big clickable container (a card, a row) still has content worth reading.
      descend = (kind === 'clickable' || kind === 'draggable') && clean(el.innerText || '').length > 150;
    }
    if (descend) {
      const kids = el.shadowRoot ? el.shadowRoot.childNodes : el.childNodes;
      for (const k of kids) walk(k);
    }
    if (tag === 'TD' || tag === 'TH') emit('|');
    if (block) nl();
  }

  if (document.body) walk(document.body);
  return { text: out.trim(), count, full };
}

export function elementByRef(id) {
  const s = window.__tandemIds;
  const r = s && s.byId.get(id);
  const el = r && r.deref();
  return el && el.isConnected ? el : null;
}

// Says whether an element must be left for the user to fill.
export function isSensitiveElement(el) {
  if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return false;
  if ((el.type || '').toLowerCase() === 'password') return true;
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  if (/password|one-time-code|cc-/.test(ac)) return true;
  const hint = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ');
  return /passw|passcode|cvv|cvc|card.?num|ssn|social.?sec|routing|account.?num|iban|\botp\b|security.?code|verification.?code/i.test(hint);
}

// True when the page shows a filled-in secret that is not masked (a typed one-time code or
// card number), so no picture of it should be kept.
export function hasVisibleSecret() {
  for (const el of document.querySelectorAll('input, textarea')) {
    if ((el.type || '').toLowerCase() === 'password' || !el.value) continue;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const hint = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ');
    if (/one-time-code|cc-/.test(ac) || /cvv|cvc|card.?num|ssn|social.?sec|routing|account.?num|iban|\botp\b|security.?code|verification.?code/i.test(hint)) return true;
  }
  return false;
}

// What a click on this element would be: used to decide whether to ask the user first.
export function clickInfo(el) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const target = el.closest('a[href], button, input, summary, [role=button], [role=link], [role=menuitem], [role=option], [role=tab]') || el;
  const tag = target.tagName;
  const type = (target.getAttribute('type') || '').toLowerCase();
  let label = clean(target.getAttribute('aria-label'));
  if (!label && tag === 'INPUT') label = clean(/^(submit|button|reset)$/.test(type) ? target.value : target.getAttribute('placeholder') || target.name);
  if (!label) label = clean(target.innerText || target.textContent);
  if (!label) {
    const img = target.querySelector && target.querySelector('img[alt], svg[aria-label]');
    label = clean((img && (img.getAttribute('alt') || img.getAttribute('aria-label'))) || target.getAttribute('title') || target.getAttribute('value'));
  }
  const form = target.closest('form');
  const href = tag === 'A' ? target.getAttribute('href') || '' : '';
  return {
    label: label.slice(0, 80),
    tag,
    isAnchor: tag === 'A' && !!href && !/^(#|javascript:)/i.test(href),
    isSubmit: !!form && ((tag === 'BUTTON' && (type === 'submit' || !type)) || (tag === 'INPUT' && (type === 'submit' || type === 'image'))),
    formMethod: form ? (form.getAttribute('method') || 'get').toLowerCase() : '',
    formIsSearch: !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]') || /search/i.test([form.getAttribute('action'), form.id, form.className, form.getAttribute('name')].join(' '))),
    isFile: tag === 'INPUT' && type === 'file',
  };
}

// What pressing Enter would do right now.
// What typing into (or choosing in) this control amounts to: 'search' and 'filter' only look
// things up, 'form' fills something in. Read-only sites allow the first two.
export function fieldPurpose(el) {
  const tag = el.tagName;
  const type = (el.getAttribute('type') || '').toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  const form = el.closest && el.closest('form');
  const method = form ? (form.getAttribute('method') || 'get').toLowerCase() : '';
  const formIsSearch = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]') || /search|filter/i.test([form.getAttribute('action'), form.id, form.className, form.getAttribute('name')].join(' ')));
  const labels = el.labels ? [...el.labels].map((l) => l.innerText).join(' ') : '';
  const words = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'), el.id, el.getAttribute('title'), labels].join(' ');
  const chooser = tag === 'SELECT' || role === 'combobox' || role === 'listbox' || type === 'checkbox' || type === 'radio';
  if (tag === 'TEXTAREA' || el.isContentEditable) return 'form';
  if (type === 'search' || role === 'searchbox' || formIsSearch) return chooser ? 'filter' : 'search';
  if (method === 'post') return 'form';
  if (chooser) return 'filter';
  if (/\b(search|find|filter|look ?up|query|keyword|go to)\b/i.test(words)) return 'search';
  return 'form';
}

export function enterInfo() {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body) return null;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || el.isContentEditable) return null;
  if (tag === 'BUTTON' || tag === 'A' || el.getAttribute('role') === 'button') return { onButton: true };
  const form = el.closest && el.closest('form');
  if (!form) return null;
  const btn = form.querySelector('button[type=submit], button:not([type]), input[type=submit]');
  const label = btn ? clean(btn.getAttribute('aria-label') || btn.innerText || btn.value) : '';
  return {
    label: (label || 'this form').slice(0, 80),
    isSubmit: true,
    isAnchor: false,
    formMethod: (form.getAttribute('method') || 'get').toLowerCase(),
    formIsSearch: form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]') || /search/i.test([form.getAttribute('action'), form.id, form.className, form.getAttribute('name')].join(' ')),
  };
}

// Is the page asking for a sign-in or a "are you human" check?
export function detectWall() {
  const vis = (el) => { try { return el.checkVisibility({ checkVisibilityCSS: true }); } catch (e) { return true; } };
  for (const el of document.querySelectorAll('input[type=password]')) if (vis(el)) return 'sign-in';
  for (const f of document.querySelectorAll('iframe[src]')) {
    if (/recaptcha\/api2\/bframe|hcaptcha\.com\/captcha|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i.test(f.src) && vis(f)) {
      const r = f.getBoundingClientRect();
      if (r.width > 100 && r.height > 60) return 'human-check';
    }
  }
  const text = (document.body && document.body.innerText) || '';
  if (text.length < 2500 && /verify (that )?you('| a)re (a )?human|are you a robot|unusual traffic|complete the captcha|checking your browser|press and hold/i.test(text)) return 'human-check';
  return null;
}

// Sign-in probe for `tandem check`.
export function signInProbe(marker) {
  const vis = (el) => { try { return el.checkVisibility({ checkVisibilityCSS: true }); } catch (e) { return true; } };
  const pw = Array.from(document.querySelectorAll('input[type=password]')).some(vis);
  const text = (document.body && document.body.innerText) || '';
  return { password: pw, marker: marker ? text.toLowerCase().includes(String(marker).toLowerCase()) : null, title: document.title };
}

// Full text or value of one element.
export function readElement(el) {
  const sens = (e) => {
    if (e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA') return false;
    if ((e.type || '').toLowerCase() === 'password') return true;
    const ac = (e.getAttribute('autocomplete') || '').toLowerCase();
    const hint = [e.name, e.id, e.getAttribute('aria-label'), e.getAttribute('placeholder')].join(' ');
    return /password|one-time-code|cc-/.test(ac) || /passw|passcode|cvv|cvc|card.?num|ssn|social.?sec|routing|account.?num|iban|\botp\b|security.?code|verification.?code/i.test(hint);
  };
  if (sens(el)) return { secret: true };
  if (el.querySelector && Array.from(el.querySelectorAll('input, textarea')).some((e) => sens(e) && e.value)) return { secret: true };
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return { text: el.value };
  if (tag === 'SELECT') return { text: Array.from(el.selectedOptions).map((o) => o.textContent.trim()).join(', ') };
  return { text: el.innerText || el.textContent || '' };
}

// Description of an element for writing CSS selectors against it (see the inspect tool).
export function inspectElement(el) {
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
  const step = (e) => {
    let s = e.tagName.toLowerCase();
    if (e.id && !/\d{4,}/.test(e.id)) return s + '#' + esc(e.id);
    const cls = Array.from(e.classList).filter((c) => !/\d{3,}|^(is|has)-|active|hover|focus|selected/.test(c)).slice(0, 2);
    if (cls.length) s += '.' + cls.map(esc).join('.');
    return s;
  };
  const path = [];
  for (let e = el; e && e.nodeType === 1 && e !== document.documentElement && path.length < 6; e = e.parentElement) {
    path.unshift(step(e));
    if (e.id && !/\d{4,}/.test(e.id)) break;
  }
  const own = step(el);
  let siblings = 0;
  try { siblings = document.querySelectorAll(own).length; } catch (e) {}
  const attrs = {};
  for (const a of el.attributes) {
    if (a.name === 'value' || a.name === 'style' || a.value.length > 120) continue;
    attrs[a.name] = a.value;
  }
  const clone = el.cloneNode(true);
  for (const s of clone.querySelectorAll('script, style, svg, input[type=password]')) s.remove();
  for (const i of clone.querySelectorAll('input, textarea')) { i.removeAttribute('value'); i.textContent = ''; }
  let html = clone.outerHTML.replace(/\s+/g, ' ');
  if (html.length > 2500) html = html.slice(0, 2500) + '…';
  const parent = el.parentElement;
  return {
    selector: path.join(' > '),
    short: own,
    matchesOnPage: siblings,
    parent: parent ? step(parent) : '',
    childTags: Array.from(new Set(Array.from(el.children).map((c) => step(c)))).slice(0, 12),
    attrs,
    html,
  };
}

// Find a visible control by its exact text (for "Load more" buttons and custom dropdowns).
export function findByText(arg) {
  const want = String(arg.text).replace(/\s+/g, ' ').trim().toLowerCase();
  const sel = arg.selector || 'button, a[href], [role=button], [role=option], [role=menuitem], [role=menuitemradio], [role=link], li, summary, input[type=button], input[type=submit]';
  const vis = (el) => { try { return el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true }); } catch (e) { return true; } };
  let best = null;
  const seen = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!vis(el) || el.closest('[data-tandem-ui]')) continue;
    const t = String(el.getAttribute('aria-label') || el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (seen.length < 25 && t.length < 60) seen.push(t);
    const low = t.toLowerCase();
    if (low === want) { best = el; break; }
    if (!best && arg.loose && low.includes(want) && low.length < want.length + 20) best = el;
  }
  if (!best) return { found: false, seen: Array.from(new Set(seen)) };
  const disabled = best.disabled || best.getAttribute('aria-disabled') === 'true' || /\bdisabled\b/.test(best.className || '');
  const s = window.__tandemIds || (window.__tandemIds = { map: new WeakMap(), byId: new Map(), n: 0 });
  let id = s.map.get(best);
  if (!id) { id = (arg.prefix || '') + 'e' + ++s.n; s.map.set(best, id); }
  if (!s.byId.has(id)) s.byId.set(id, new WeakRef(best));
  return { found: true, ref: id, disabled };
}

// ------------------------------------------------------------------ extraction

// Pulls structured data out of the page. spec.kind is one of:
//   table | links | records | text | article | metadata
export function extractPage(spec) {
  const clean = (s) => String(s == null ? '' : s).replace(/[ \t\r\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const one = (s) => clean(s).replace(/\n/g, ' ');
  // The words as written, not as styled: a heading shown in capitals by the page's styling
  // is saved the way it was typed.
  const said = (el) => {
    const shown = el.innerText || el.textContent || '';
    const raw = el.textContent || '';
    return raw && shown && raw.replace(/\s+/g, ' ').trim().toLowerCase() === shown.replace(/\s+/g, ' ').trim().toLowerCase() ? raw : shown;
  };
  const vis = (el) => { try { return el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true }); } catch (e) { return true; } };
  const limit = Math.max(1, Math.min(spec.limit || 5000, 20000));
  let scope = document;
  if (spec.ref) {
    const s = window.__tandemIds;
    const r = s && s.byId.get(spec.ref);
    scope = (r && r.deref()) || null;
    if (!scope || !scope.isConnected) return { error: 'stale-ref' };
  } else if (spec.within) {
    try { scope = document.querySelector(spec.within); } catch (e) { return { error: 'bad-selector', detail: spec.within }; }
    if (!scope) return { error: 'no-match', detail: spec.within };
  }
  const all = (root, sel) => {
    try { return Array.from(root.querySelectorAll(sel)); } catch (e) { throw new Error('bad-selector:' + sel); }
  };
  const fieldOf = (item, expr) => {
    let sel = String(expr || '.');
    let attr = '';
    const at = sel.lastIndexOf('@');
    if (at >= 0) { attr = sel.slice(at + 1).trim(); sel = sel.slice(0, at).trim(); }
    const el = !sel || sel === '.' ? item : item.querySelector(sel);
    if (!el) return '';
    if (!attr) return one(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? ((el.type || '').toLowerCase() === 'password' ? '' : el.value) : said(el));
    if (attr === 'href' || attr === 'src') return el[attr] || el.getAttribute(attr) || '';
    if (attr === 'html') return el.innerHTML.replace(/\s+/g, ' ').slice(0, 5000);
    return el.getAttribute(attr) || '';
  };

  try {
    if (spec.kind === 'table') {
      let table = null;
      const cands = scope.nodeType === 1 && /^(TABLE)$/.test(scope.tagName) ? [scope] : [];
      if (scope.nodeType === 1 && scope.closest) { const up = scope.closest('table, [role=table], [role=grid], [role=treegrid]'); if (up) cands.push(up); }
      if (!cands.length) cands.push(...all(scope, 'table, [role=table], [role=grid], [role=treegrid]').filter(vis));
      let bestCells = -1;
      for (const t of cands) {
        const n = t.querySelectorAll('td, th, [role=cell], [role=gridcell]').length;
        if (n > bestCells) { bestCells = n; table = t; }
      }
      if (!table) return { error: 'no-table' };
      const native = table.tagName === 'TABLE';
      const rowEls = native ? Array.from(table.rows) : all(table, '[role=row]');
      const cellText = (c) => {
        let t = one(said(c));
        if (spec.with_links) {
          const a = c.querySelector('a[href]');
          if (a) t += (t ? ' ' : '') + '<' + a.href + '>';
        }
        return t;
      };
      let headers = [];
      const rows = [];
      for (const r of rowEls) {
        if (!native && !vis(r)) continue;
        const cells = native ? Array.from(r.cells) : all(r, '[role=columnheader], [role=rowheader], [role=cell], [role=gridcell]');
        if (!cells.length) continue;
        const isHead = native
          ? cells.every((c) => c.tagName === 'TH') || (r.parentElement && r.parentElement.tagName === 'THEAD')
          : cells.every((c) => c.getAttribute('role') === 'columnheader');
        const vals = cells.map(cellText);
        if (isHead && !headers.length && !rows.length) headers = vals;
        else if (vals.some(Boolean)) rows.push(vals);
        if (rows.length >= limit) break;
      }
      return { kind: 'table', headers, rows, caption: one((table.caption && table.caption.innerText) || table.getAttribute('aria-label') || '') };
    }

    if (spec.kind === 'links') {
      let re = null;
      if (spec.match) { try { re = new RegExp(spec.match, 'i'); } catch (e) { return { error: 'bad-regex', detail: spec.match }; } }
      const seen = new Set();
      const rows = [];
      for (const a of all(scope, 'a[href]')) {
        const href = a.href;
        if (!/^https?:/i.test(href) || seen.has(href)) continue;
        if (!spec.include_hidden && !vis(a)) continue;
        const text = one(a.innerText || a.getAttribute('aria-label') || a.title || '');
        if (re && !re.test(href) && !re.test(text)) continue;
        seen.add(href);
        rows.push([text, href]);
        if (rows.length >= limit) break;
      }
      return { kind: 'links', headers: ['text', 'url'], rows };
    }

    if (spec.kind === 'records') {
      if (!spec.selector) return { error: 'need-selector' };
      const items = all(scope, spec.selector).filter((el) => spec.include_hidden || vis(el));
      const fields = spec.fields && Object.keys(spec.fields).length ? spec.fields : { text: '.', link: 'a@href' };
      const headers = Object.keys(fields);
      const rows = [];
      for (const it of items) {
        const row = headers.map((h) => fieldOf(it, fields[h]));
        if (row.some(Boolean)) rows.push(row);
        if (rows.length >= limit) break;
      }
      return { kind: 'records', headers, rows, matched: items.length };
    }

    if (spec.kind === 'text') {
      if (!spec.selector) return { error: 'need-selector' };
      const rows = all(scope, spec.selector).filter((el) => spec.include_hidden || vis(el)).slice(0, limit).map((el) => [clean(el.innerText || el.textContent)]).filter((r) => r[0]);
      return { kind: 'text', headers: ['text'], rows };
    }

    if (spec.kind === 'metadata') {
      const meta = {};
      for (const m of document.querySelectorAll('meta[name], meta[property]')) {
        const k = m.getAttribute('name') || m.getAttribute('property');
        const v = m.getAttribute('content');
        if (k && v && /^(description|author|keywords|og:|twitter:|article:|citation_|dc\.)/i.test(k)) meta[k] = v.slice(0, 600);
      }
      const ld = [];
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try { ld.push(JSON.parse(s.textContent)); } catch (e) {}
        if (ld.length >= 10) break;
      }
      const canon = document.querySelector('link[rel=canonical]');
      const h1 = document.querySelector('h1');
      return {
        kind: 'metadata',
        data: { title: document.title, url: location.href, canonical: canon ? canon.href : '', h1: h1 ? one(h1.innerText) : '', lang: document.documentElement.lang || '', meta, jsonLd: ld },
      };
    }

    if (spec.kind === 'article') {
      let rootEl = scope !== document ? scope : null;
      if (!rootEl) {
        const cands = all(document, 'article, main, [role=main], [itemprop=articleBody], .post, .article, .entry-content, .post-content, #content, #main');
        let best = null;
        let bestLen = 0;
        const score = (el) => Array.from(el.querySelectorAll('p')).reduce((n, p) => n + (p.innerText || '').length, 0);
        for (const c of cands) { const n = score(c); if (n > bestLen) { best = c; bestLen = n; } }
        if (!best || bestLen < 400) {
          for (const c of document.querySelectorAll('div, section')) {
            const ps = Array.from(c.children).filter((k) => k.tagName === 'P');
            if (ps.length < 3) continue;
            const n = ps.reduce((m, p) => m + (p.innerText || '').length, 0);
            if (n > bestLen) { best = c; bestLen = n; }
          }
        }
        rootEl = best || document.body;
      }
      const SKIPT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'ASIDE', 'FORM', 'BUTTON', 'SVG', 'svg', 'IFRAME', 'FOOTER', 'FIGCAPTION']);
      let out = '';
      const push = (s) => { if (out.length < 300000) out += s; };
      const inline = (el) => {
        let t = '';
        for (const k of el.childNodes) {
          if (k.nodeType === 3) t += k.nodeValue;
          else if (k.nodeType === 1 && !SKIPT.has(k.tagName) && vis(k)) {
            if (k.tagName === 'BR') t += '\n';
            else if (k.tagName === 'A' && spec.with_links && k.href && /^https?:/.test(k.href)) t += '[' + inline(k) + '](' + k.href + ')';
            else t += inline(k);
          }
        }
        return t;
      };
      const BLOCKT = /^(P|H[1-6]|LI|BLOCKQUOTE|PRE|TD|TH|DT|DD|FIGCAPTION)$/;
      const walk = (el) => {
        for (const k of el.children) {
          if (SKIPT.has(k.tagName) || k.hasAttribute('data-tandem-ui') || !vis(k)) continue;
          if (BLOCKT.test(k.tagName)) {
            const t = clean(inline(k));
            if (!t) continue;
            if (/^H[1-6]$/.test(k.tagName)) push('\n' + '#'.repeat(Number(k.tagName[1])) + ' ' + t.replace(/\n/g, ' ') + '\n\n');
            else if (k.tagName === 'LI') push('- ' + t.replace(/\n/g, ' ') + '\n');
            else if (k.tagName === 'BLOCKQUOTE') push('> ' + t.replace(/\n/g, '\n> ') + '\n\n');
            else push(t + '\n\n');
          } else if (k.children.length) walk(k);
          else {
            const t = clean(k.innerText || '');
            if (t.length > 40) push(t + '\n\n');
          }
        }
      };
      walk(rootEl);
      const h1 = document.querySelector('h1');
      return { kind: 'article', data: { title: h1 ? one(h1.innerText) : document.title, url: location.href, text: out.replace(/\n{3,}/g, '\n\n').trim() } };
    }
    return { error: 'bad-kind', detail: spec.kind };
  } catch (e) {
    const m = String(e && e.message);
    if (m.startsWith('bad-selector:')) return { error: 'bad-selector', detail: m.slice(13) };
    return { error: 'failed', detail: m.slice(0, 200) };
  }
}
