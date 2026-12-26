'use strict';

/* =========================================================
   Code Boy Builder — front end
   Talks only to /api/* on the same origin. No keys here, ever.
   ========================================================= */

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

function visitorId() {
  let id = store.get('cb_visitor', null);
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : 'v-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
    store.set('cb_visitor', id);
  }
  return id;
}
const VID = visitorId();

const savedMessages = store.get('cb_messages', []);
const state = {
  // Never keep full generated HTML inside the chat history: it blows the
  // localStorage quota and the current HTML is stored separately below.
  messages: (Array.isArray(savedMessages) ? savedMessages : []).map((m) =>
    m && m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().startsWith('<')
      ? { role: 'assistant', content: 'الموقع اتحدّث ✓' } : m),
  html: store.get('cb_html', ''),
  slug: store.get('cb_slug', null),
  link: store.get('cb_link', null),
  ttlDays: store.get('cb_ttl', null),
  credits: null,
  busy: false,
  controller: null,
  meta: ''
};

const $ = (id) => document.getElementById(id);
const el = {
  messages: $('messages'), empty: $('emptyState'), composer: $('composer'), prompt: $('prompt'),
  sendBtn: $('sendBtn'), stopBtn: $('stopBtn'), resetBtn: $('resetBtn'), composerNote: $('composerNote'),
  preview: $('preview'), frameWrap: $('frameWrap'), stageEmpty: $('stageEmpty'), stage: $('stage'), stageBody: $('stageBody'),
  codeOut: $('codeOut'), codePane: $('codePane'), previewPane: $('previewPane'), editorMeta: $('editorMeta'),
  statusText: $('statusText'), statusMeta: $('statusMeta'),
  deviceBtn: $('deviceBtn'), downloadBtn: $('downloadBtn'), openBtn: $('openBtn'),
  refreshBtn: $('refreshBtn'), copyCodeBtn: $('copyCodeBtn'), shareLinkBtn: $('shareLinkBtn'),
  promptCount: $('promptCount'), retrySessionBtn: $('retrySessionBtn'),
  engineChip: $('engineChip'), engineText: $('engineText'), creditsChip: $('creditsChip'), creditsText: $('creditsText'),
  engineBanner: $('engineBanner'), engineBannerTitle: $('engineBannerTitle'), engineBannerText: $('engineBannerText'),
  infoBtn: $('infoBtn'), drawer: $('drawer'), backdrop: $('drawerBackdrop'), drawerClose: $('drawerClose'),
  creditNumbers: $('creditNumbers'), creditFill: $('creditFill'), creditReset: $('creditReset'),
  poolBox: $('poolBox'), poolList: $('poolList'), statsList: $('statsList'),
  paywall: $('paywall'), paywallClose: $('paywallClose'), paywallText: $('paywallText'), paywallTitle: $('paywallTitle'),
  linkBar: $('linkBar'), siteLink: $('siteLink'), linkTtl: $('linkTtl'), copyLinkBtn: $('copyLinkBtn'),
  buildOverlay: $('buildOverlay'), buildTitle: $('buildTitle'), buildFill: $('buildFill'), buildPct: $('buildPct'), buildChars: $('buildChars'),
  toast: $('toast'), tabs: document.querySelectorAll('.tab')
};

const arNum = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

let toastTimer = null;
function toast(msg, bad) {
  el.toast.textContent = msg;
  el.toast.classList.toggle('bad', !!bad);
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 5200);
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const API_BASE = window.CB_API_BASE || '';
const api = (p, opts = {}) => fetch(API_BASE + p, Object.assign({}, opts, {
  headers: Object.assign({ 'x-cb-visitor': VID }, opts.headers || {})
}));

/* ------------------------- code view ------------------------- */

function highlightLine(line) {
  const esc = escapeHtml(line);
  return esc.replace(/&lt;(\/?)([a-zA-Z0-9-]+)([\s\S]*?)&gt;/g, (m, close, tag, rest) => {
    const attrs = rest.replace(/([a-zA-Z-]+)=(&quot;[\s\S]*?&quot;)/g,
      '<span class="c-attr">$1</span>=<span class="c-str">$2</span>');
    return '&lt;' + close + '<span class="c-tag">' + tag + '</span>' + attrs + '&gt;';
  });
}

let lastPaint = 0;
function renderCode(text, streaming) {
  const lines = text.split('\n');
  const shown = lines.length > 900 ? lines.slice(0, 900) : lines;
  let html = '';
  for (let i = 0; i < shown.length; i++) {
    const isLast = i === shown.length - 1;
    html += '<div class="cl"><span class="ln">' + (i + 1) + '</span><span class="lc">' +
      highlightLine(shown[i]) + (streaming && isLast ? '<span class="caret"></span>' : '') + '</span></div>';
  }
  el.codeOut.innerHTML = html;
  el.codeOut.scrollTop = el.codeOut.scrollHeight;
  if (el.editorMeta) el.editorMeta.textContent = shown.length + ' سطر · ' + text.length + ' حرف' +
    (lines.length > shown.length ? ' · بيعرض أول ' + shown.length + ' سطر بس، التحميل فيه الكل' : '');
}

/* ------------------------- session / credits ------------------------- */

async function refreshSession() {
  try {
    const r = await api('/api/session');
    if (!r.ok) throw new Error('session ' + r.status);
    const s = await r.json();
    state.credits = s.credits;
    renderCredits();
    state.live = !!s.live;
    el.engineText.textContent = s.live ? 'المحرك شغال' : 'مفيش محرك';
    el.engineChip.classList.toggle('warn', !s.live);
    renderEngineBanner(s);
    el.engineChip.classList.remove('bad');
    el.poolList.innerHTML = (s.pool || []).map((p) =>
      '<li><span class="pd ' + (p.available ? 'on' : 'off') + '"></span>' + escapeHtml(p.name) +
      '<em>' + (p.available ? (p.paid ? 'مدفوع · متاح' : 'متاح') : 'مفيش مفتاح') + '</em></li>').join('');
    return s;
  } catch (e) {
    state.live = false;
    el.engineText.textContent = 'مش متصل';
    el.engineChip.classList.add('bad');
    el.creditsText.textContent = 'مش متصل';
    el.engineBanner.classList.remove('hidden');
    el.engineBannerTitle.textContent = 'مش قادر أوصل للسيرفر';
    el.engineBannerText.textContent = 'اتأكد من النت واضغط «حاول تاني». مشروعك المحفوظ زي ما هو.';
    el.sendBtn.disabled = true;
    return null;
  }
}

function renderEngineBanner(s) {
  const missing = (s.pool || []).filter((p) => !p.available && p.kind !== 'stub' && p.kind !== 'mock')
    .map((p) => p.name);
  if (s.live) { el.engineBanner.classList.add('hidden'); if (!state.busy) el.sendBtn.disabled = false; return; }
  el.engineBanner.classList.remove('hidden');
  el.engineBannerTitle.textContent = 'البناء مقفول دلوقتي — مفيش محرك موديلات موصول';
  el.engineBannerText.textContent =
    'مفيش مفتاح لمزوّد شغال، والموقع مش هيبني صفحة من عند نفسه. اللي ناقص: ' +
    (missing.length ? missing.slice(0, 4).join(' · ') : 'أي مزود') +
    '. أول ما مفتاح يتضاف، الزرار يشتغل لوحده.';
  el.sendBtn.disabled = true;
}

function renderCredits() {
  const c = state.credits;
  if (!c) { el.creditsText.textContent = '—'; return; }
  if (c.canBuild) el.creditsText.textContent = 'موقع النهاردة متاح';
  else if (c.canEdit) el.creditsText.textContent = 'موقع ✓ · تعديل متاح';
  else el.creditsText.textContent = 'خلص رصيد النهاردة';
  el.creditsChip.classList.toggle('low', !c.canBuild && !c.canEdit);

  const total = Math.max(1, (c.sitesPerDay || 0) + (c.editsPerSite || 0));
  const used = Math.min(total, c.sitesUsed + c.editsUsed);
  el.creditNumbers.textContent = arNum(used) + ' / ' + arNum(total);
  el.creditFill.style.width = Math.max(0, Math.min(100, (used / total) * 100)) + '%';
  el.creditReset.textContent = 'موقع ' + arNum(c.sitesPerDay) + ' + تعديل ' + arNum(c.editsPerSite) +
    ' كل يوم · بيتجدد بعد نص الليل UTC';

  el.sendBtn.textContent = state.html ? 'عدّل الموقع' : 'ابنِ الموقع';
  el.sendBtn.disabled = state.live === false || state.busy;
  el.resetBtn.classList.toggle('hidden', !(state.html || state.messages.length));
  if (c.canBuild) el.composerNote.textContent = 'موقع واحد في اليوم، وتعديل واحد عليه.';
  else if (c.canEdit) el.composerNote.textContent = 'عندك تعديل واحد على الموقع ده — استخدمه في اللي محتاجه بالظبط.';
  else el.composerNote.textContent = 'خلص رصيد النهاردة. بيتجدد بعد نص الليل (UTC).';
}

/* ------------------------- chat ------------------------- */

function addMessage(role, text) {
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + role;
  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = role === 'user' ? 'إنت' : role === 'error' ? 'خطأ' : 'كود بوي';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  wrap.appendChild(who);
  wrap.appendChild(bubble);
  el.messages.appendChild(wrap);
  el.messages.scrollTop = el.messages.scrollHeight;
  return { wrap, bubble };
}

function addStreamingMessage(label) {
  const wrap = document.createElement('div');
  wrap.className = 'msg agent';
  wrap.innerHTML = '<div class="who">كود بوي</div>' +
    '<div class="bubble"><span class="typing"><i></i><i></i><i></i></span> <span class="live">' + escapeHtml(label) + '</span></div>' +
    '<div class="meta"></div>';
  el.messages.appendChild(wrap);
  el.messages.scrollTop = el.messages.scrollHeight;
  return { wrap, bubble: wrap.querySelector('.bubble'), live: wrap.querySelector('.live'), meta: wrap.querySelector('.meta') };
}

function renderHistory() {
  el.messages.querySelectorAll('.msg').forEach((n) => n.remove());
  state.messages.forEach((m) => {
    if (m.role === 'user') addMessage('user', m.content);
    else if (m.role === 'assistant' && m.content.trim().startsWith('<')) addMessage('agent', 'الموقع اتحدّث ✓');
    else if (m.role === 'assistant') addMessage('agent', m.content);
  });
  el.empty.classList.toggle('hidden', state.messages.length > 0);
}

function persist() {
  store.set('cb_messages', state.messages.map((m) =>
    m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().startsWith('<')
      ? { role: 'assistant', content: 'الموقع اتحدّث ✓' } : m));
  store.set('cb_html', state.html);
  store.set('cb_slug', state.slug);
  store.set('cb_link', state.link);
  store.set('cb_ttl', state.ttlDays);
}

/* ------------------------- preview + link ------------------------- */


function showPreview(html) {
  el.preview.srcdoc = html;
  el.frameWrap.classList.add('live');
  el.stageEmpty.classList.add('hidden');
  el.downloadBtn.disabled = false;
  el.openBtn.disabled = false;
  el.refreshBtn.disabled = false;
  el.copyCodeBtn.disabled = false;
  el.resetBtn.classList.remove('hidden');
  el.stageBody.classList.remove('building');
  el.buildOverlay.classList.add('hidden');
  el.frameWrap.classList.remove('reveal');
  void el.frameWrap.offsetWidth;
  el.frameWrap.classList.add('reveal');
}

function showLink(url, ttlDays, permanent) {
  state.link = url;
  state.ttlDays = ttlDays;
  el.linkBar.classList.remove('hidden');
  el.siteLink.href = url;
  el.siteLink.textContent = url.replace(/^https?:\/\//, '');
  el.linkTtl.textContent = permanent ? 'لينك دايم' : ('شغال ' + arNum(ttlDays) + ' أيام');
  persist();
}

function setView(view) {
  el.tabs.forEach((t) => {
    const on = t.dataset.view === view;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  el.previewPane.classList.toggle('hidden', view !== 'preview');
  el.codePane.classList.toggle('hidden', view !== 'code');
}

const updateStatus = (t, m) => { el.statusText.textContent = t; el.statusMeta.textContent = m || ''; };

function setProgress(chars) {
  const target = 14000;
  const idle = chars === 0;
  const pct = idle ? 100 : Math.min(96, Math.round((chars / target) * 100));
  el.buildFill.style.width = pct + '%';
  el.buildFill.classList.toggle('indet', idle);
  el.buildPct.textContent = arNum(idle ? 0 : pct) + '%';
  el.buildChars.textContent = arNum(chars);
  if (el.buildTitle) el.buildTitle.textContent = idle ? 'بندور على موديل فاضي…' : 'بني الموقع…';
}


/* ------------------------- generation ------------------------- */



async function runPrompt(text) {
  const trimmed = String(text || '').trim();
  if (state.busy) return;
  if (trimmed.length < 8) { toast('اوصف الموقع بجملة أوضح شوية — نوعه، لمين، وإيه أهم أقسامه.', true); el.prompt.focus(); return; }
  const c = state.credits;
  const mode = state.html ? 'edit' : 'build';
  if (c) {
    if (mode === 'build' && !c.canBuild) return openPaywall('sites');
    if (mode === 'edit' && !c.canEdit) return openPaywall('edits');
  }

  state.busy = true;
  document.body.dataset.busy = '1';
  el.sendBtn.classList.add('hidden');
  el.stopBtn.classList.remove('hidden');
  el.empty.classList.add('hidden');
  addMessage('user', trimmed);
  state.messages.push({ role: 'user', content: trimmed });
  el.prompt.value = '';
  el.prompt.style.height = 'auto';
  updatePromptCount();

  const bubble = addStreamingMessage(mode === 'build' ? 'بيبدأ يبني…' : 'بيعدّل…');
  const startedAt = Date.now();
  let acc = '';
  let notice = '';
  state.controller = new AbortController();

  // the build theatre: code view + overlay, then the reveal
  if (mode === 'build') {
    setView('code');
    el.codeOut.innerHTML = '';
    el.linkBar.classList.add('hidden');
  }
  el.stageBody.classList.add('building');
  el.buildOverlay.classList.remove('hidden');
  setProgress(0);
  if (mode === 'edit') el.buildTitle.textContent = 'بنعدّل الموقع…';
  updateStatus(mode === 'build' ? 'بيبني…' : 'بيعدّل…', '');
  if (window.innerWidth <= 920) el.stage.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const paint = (force) => {
    const now = Date.now();
    if (!force && now - lastPaint < 90) return;
    lastPaint = now;
    renderCode(acc, true);
    if (mode === 'build') setProgress(acc.length);
    bubble.live.textContent = (notice ? notice + ' · ' : '') + arNum(Math.round(acc.length / 4)) + ' توكن';
    el.statusMeta.textContent = (state.meta ? state.meta + ' · ' : '') + arNum(acc.length) + ' حرف';
  };

  try {
    const startRes = await api('/api/build', {
      method: 'POST',
      signal: state.controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode, messages: state.messages, previousHtml: mode === 'edit' ? state.html : '' })
    });

    if (startRes.status === 402) {
      const j = await startRes.json().catch(() => ({}));
      bubble.wrap.remove();
      state.messages.pop();
      renderHistory();
      el.stageBody.classList.remove('building');
      el.buildOverlay.classList.add('hidden');
      await refreshSession();
      return openPaywall(j.reason === 'no_edits_left' ? 'edits' : 'sites');
    }
    if (startRes.status === 503) {
      bubble.wrap.remove();
      state.messages.pop();
      renderHistory();
      el.stageBody.classList.remove('building');
      el.buildOverlay.classList.add('hidden');
      const s2 = await refreshSession();
      if (s2) renderEngineBanner(s2);
      toast('مفيش محرك موصول — البناء مقفول.', true);
      return;
    }
    if (startRes.status === 429) {
      const j = await startRes.json().catch(() => ({}));
      state.messages.pop();
      el.prompt.value = trimmed;
      updatePromptCount();
      persist();
      bubble.wrap.classList.add('error');
      bubble.bubble.textContent = j.message || 'الحد اليومي خلص. رجّع بكرة.';
      el.stageBody.classList.remove('building');
      el.buildOverlay.classList.add('hidden');
      updateStatus('الحد اليومي خلص');
      return;
    }
    if (!startRes.ok) throw new Error('HTTP ' + startRes.status);
    const started = await startRes.json();
    const jobId = started.job_id;
    const total = started.total || 9;

    const names = { plan: 'الخطة', head: 'الأساسيات', 'header-hero': 'الهيدر والهيرو', 'proof-features': 'الأرقام والمميزات', steps: 'خطوات الشغل', pricing: 'الأسعار', 'testimonials-faq': 'الآراء والأسئلة', 'cta-footer': 'الختام والفوتر', script: 'الحركة', assemble: 'التجميع' };

    let done = null;
    let stepFailures = 0;
    const deadline = Date.now() + 12 * 60 * 1000;
    const sleep = (ms) => new Promise((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      if (state.controller) state.controller.signal.addEventListener('abort', () => {
        clearTimeout(t);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      }, { once: true });
    });
    while (true) {
      if (Date.now() > deadline) throw new Error('build timeout');
      if (state.controller && state.controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      let st;
      try {
        const stepRes = await api('/api/build/step', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: state.controller ? state.controller.signal : undefined,
          body: JSON.stringify({ job_id: jobId })
        });
        if (!stepRes.ok) throw new Error('step HTTP ' + stepRes.status);
        st = await stepRes.json();
        stepFailures = 0;
      } catch (e) {
        if ((e && e.name === 'AbortError') || ++stepFailures > 3) throw e;
        notice = 'الاتصال اتقطع لحظة، بنكمّل…';
        paint(true);
        await sleep(3000);
        continue;
      }
      if (st.status === 'done') { done = st; break; }
      if (st.status === 'failed') {
        state.messages.pop();
        el.prompt.value = trimmed;
        updatePromptCount();
        persist();
        bubble.wrap.classList.add('error');
        bubble.bubble.textContent = st.message || 'البناء وقف. مش هيتحسب عليك حاجة.';
        bubble.meta.textContent = st.detail ? 'تفاصيل: ' + st.detail : '';
        el.stageBody.classList.remove('building');
        el.buildOverlay.classList.add('hidden');
        updateStatus('البناء وقف');
        return;
      }
      if (st.part && st.part.html) {
        acc += (acc ? '\n\n' : '') + st.part.html;
        paint(true);
      }
      const nm = names[st.current] || st.current || '';
      const mins = Math.max(1, Math.round((st.eta || 0) / 60));
      notice = 'بكتب: ' + nm + ' (' + (st.partsDone + 1) + '/' + total + ') · باقي حوالي ' + mins + ' دقيقة';
      paint(true);
      if (mode === 'build') setProgress(Math.min(19000, Math.round((st.partsDone / total) * 20000)));
      await sleep(st.status === 'waiting' ? Math.min(5000, (st.retryAfter || 3) * 1000) : 2500);
    }

    if (done) {
      const html = done.html;
      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
      state.meta = 'job';
      bubble.bubble.textContent = '';
      state.html = html;
      if (done.slug) state.slug = done.slug;
      state.messages.push({ role: 'assistant', content: 'الموقع اتحدّث ✓' });
      persist();
      renderCode(html, false);
      if (mode === 'build') { setProgress(20000); el.buildPct.textContent = '١٠٠%'; }
      setTimeout(() => { showPreview(html); setView('preview'); }, mode === 'build' ? 420 : 0);
      bubble.bubble.textContent = (mode === 'build' ? 'الموقع جاهز.' : 'التعديل تم.') + ' اللينك فوق ↑';
      bubble.meta.textContent = secs + ' ثانية · ' + (done.lines || '') + ' سطر';
      updateStatus('جاهز', done.lines + ' سطر · ' + secs + 'ث');
      if (done.url) showLink(done.url, done.ttlDays || 7, !!done.permanent);
      await refreshSession();
    }
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    bubble.wrap.classList.add('error');
    bubble.bubble.textContent = aborted ? 'وقفت التوليد.' : 'مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.';
    el.stageBody.classList.remove('building');
    el.buildOverlay.classList.add('hidden');
    setView(state.html ? 'preview' : 'code');
    updateStatus(aborted ? 'اتوقف' : 'خطأ');
  } finally {
    state.busy = false;
    document.body.dataset.busy = '0';
    state.controller = null;
    el.stopBtn.classList.add('hidden');
    el.sendBtn.classList.remove('hidden');
    el.messages.scrollTop = el.messages.scrollHeight;
    el.empty.classList.toggle('hidden', state.messages.length > 0);
    refreshSession();
  }
}

/* ------------------------- paywall ------------------------- */

function openPaywall(reason) {
  if (reason === 'edits') {
    el.paywallTitle.textContent = 'التعديل خلص';
    el.paywallText.textContent = 'كل موقع بياخد تعديل واحد في اليوم. لو محتاج تعديلات أكتر، ده اللي هيبقى في الاشتراك. الموقع بتاعك محفوظ واللينك شغال.';
  } else {
    el.paywallTitle.textContent = 'موقع النهاردة خلص';
    el.paywallText.textContent = 'كل زائر له موقع واحد في اليوم. بيتجدد بعد نص الليل (UTC)، ومشروعك محفوظ في المتصفح فترجع تكمل من نفس المكان.';
  }
  lastFocus = document.activeElement;
  el.paywall.classList.remove('hidden');
  el.paywallClose.focus();
}
const closePaywall = () => {
  const wasOpen = !el.paywall.classList.contains('hidden');
  el.paywall.classList.add('hidden');
  if (wasOpen && lastFocus && lastFocus.focus) lastFocus.focus();
};

/* ------------------------- events ------------------------- */

function updatePromptCount() {
  if (el.promptCount) el.promptCount.textContent = el.prompt.value.length + ' / 2000';
}
function autosizePrompt() {
  el.prompt.style.height = 'auto';
  el.prompt.style.height = Math.min(el.prompt.scrollHeight, 150) + 'px';
  updatePromptCount();
}
el.composer.addEventListener('submit', (e) => { e.preventDefault(); runPrompt(el.prompt.value); });
el.prompt.addEventListener('input', autosizePrompt);
el.prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runPrompt(el.prompt.value); }
});
el.stopBtn.addEventListener('click', () => { if (state.controller) state.controller.abort(); });

document.querySelectorAll('.chip-btn').forEach((b) => {
  b.addEventListener('click', () => { el.prompt.value = b.dataset.prompt; autosizePrompt(); el.prompt.focus(); });
});
el.tabs.forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));

el.deviceBtn.addEventListener('click', () => {
  const phone = el.frameWrap.classList.toggle('phone');
  el.deviceBtn.textContent = phone ? 'سطح المكتب' : 'موبايل';
  el.deviceBtn.setAttribute('aria-pressed', phone ? 'true' : 'false');
});

el.refreshBtn.addEventListener('click', () => {
  if (!state.html) return;
  el.preview.srcdoc = state.html;
  toast('المعاينة اتحدّثت.');
});

el.copyCodeBtn.addEventListener('click', async () => {
  if (!state.html) return;
  try { await navigator.clipboard.writeText(state.html); toast('الكود اتنسخ كله.'); }
  catch (e) { toast('النسخ مش متاح هنا — استخدم تحميل HTML.', true); }
});

el.shareLinkBtn.addEventListener('click', async () => {
  if (!state.link) return;
  const text = 'شوف الموقع اللي عملته على كود بوي: ' + state.link;
  if (navigator.share) {
    try { await navigator.share({ title: 'موقعي على كود بوي', text, url: state.link }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
});

el.retrySessionBtn.addEventListener('click', () => refreshSession());

el.resetBtn.addEventListener('click', () => {
  if (state.busy) return;
  if (!window.confirm('تبدأ مشروع جديد؟ الموقع الحالي هيتشال من الشاشة والمتصفح، واللينك المنشور هيفضل شغال لحد ما صلاحيته تخلص.')) return;
  state.messages = [];
  state.html = '';
  state.slug = null;
  state.link = null;
  state.ttlDays = null;
  persist();
  renderHistory();
  el.preview.srcdoc = '';
  el.frameWrap.classList.remove('live', 'phone');
  el.deviceBtn.textContent = 'موبايل';
  el.stageEmpty.classList.remove('hidden');
  el.linkBar.classList.add('hidden');
  el.codeOut.innerHTML = '';
  el.editorMeta.textContent = '';
  el.downloadBtn.disabled = true;
  el.openBtn.disabled = true;
  el.refreshBtn.disabled = true;
  el.copyCodeBtn.disabled = true;
  el.resetBtn.classList.add('hidden');
  setView('preview');
  updateStatus('جاهز', '');
  renderCredits();
  el.prompt.focus();
  toast('مشروع جديد جاهز. اكتب عايز موقع إيه.');
});

el.copyLinkBtn.addEventListener('click', async () => {
  if (!state.link) return;
  try {
    await navigator.clipboard.writeText(state.link);
    toast('اللينك اتنسخ.');
  } catch (e) {
    window.prompt('انسخ اللينك:', state.link);
  }
});

el.downloadBtn.addEventListener('click', () => {
  if (!state.html) return;
  const first = (state.messages.find((m) => m.role === 'user') || {}).content || 'codeboy-site';
  const slug = first.trim().slice(0, 40).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'codeboy-site';
  const blob = new Blob([state.html], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = slug + '.html';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast('الملف نزل على جهازك.');
});

el.openBtn.addEventListener('click', () => {
  if (state.link) return window.open(state.link, '_blank', 'noopener');
  if (!state.html) return;
  const blob = new Blob([state.html], { type: 'text/html;charset=utf-8' });
  window.open(URL.createObjectURL(blob), '_blank', 'noopener');
});

let lastFocus = null;
function openDrawer() {
  lastFocus = document.activeElement;
  el.drawer.classList.remove('hidden');
  el.drawerClose.focus();
  el.backdrop.classList.remove('hidden');
  el.poolBox.classList.toggle('hidden', location.hash !== '#admin');
  if (location.hash === '#admin') loadStats();
}
function closeDrawer() {
  const wasOpen = !el.drawer.classList.contains('hidden');
  el.drawer.classList.add('hidden');
  el.backdrop.classList.add('hidden');
  if (wasOpen && lastFocus && lastFocus.focus) lastFocus.focus();
}
el.infoBtn.addEventListener('click', openDrawer);
el.creditsChip.addEventListener('click', openDrawer);
el.drawerClose.addEventListener('click', closeDrawer);
el.backdrop.addEventListener('click', closeDrawer);
el.paywallClose.addEventListener('click', closePaywall);
el.paywall.addEventListener('click', (e) => { if (e.target === el.paywall) closePaywall(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); closePaywall(); } });

async function loadStats() {
  try {
    const r = await api('/api/stats');
    const j = await r.json();
    el.statsList.innerHTML = (j.events || []).slice(0, 12).map((e) =>
      '<li><b>' + (e.ok ? '✓' : '✕') + '</b> ' + escapeHtml(e.provider || '') + '/' + escapeHtml(e.model || '') +
      ' <em>' + escapeHtml(e.reason || 'ok') + '</em></li>').join('') || '<li>مفيش سجل لسه</li>';
  } catch (e) {}
}

/* ------------------------- boot ------------------------- */

renderHistory();
if (state.html) {
  showPreview(state.html);
  renderCode(state.html, false);
  setView('preview');
  if (state.link) showLink(state.link, state.ttlDays || 7, false);
}
updatePromptCount();
refreshSession();
el.prompt.focus();
