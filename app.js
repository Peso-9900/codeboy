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

const state = {
  messages: store.get('cb_messages', []),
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
  if (el.editorMeta) el.editorMeta.textContent = shown.length + ' سطر · ' + text.length + ' حرف';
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
    el.poolList.innerHTML = s.pool.map((p) =>
      '<li><span class="pd ' + (p.available ? 'on' : 'off') + '"></span>' + escapeHtml(p.name) +
      '<em>' + (p.available ? (p.paid ? 'مدفوع · متاح' : 'متاح') : 'مفيش مفتاح') + '</em></li>').join('');
    return s;
  } catch (e) {
    el.engineText.textContent = 'مش متصل';
    el.engineChip.classList.add('bad');
    return null;
  }
}

function renderEngineBanner(s) {
  const missing = (s.pool || []).filter((p) => !p.available && p.kind !== 'stub' && p.kind !== 'mock')
    .map((p) => p.name);
  if (s.live) { el.engineBanner.classList.add('hidden'); return; }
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

  const total = c.sitesPerDay + c.editsPerSite;
  const used = Math.min(total, c.sitesUsed + c.editsUsed);
  el.creditNumbers.textContent = arNum(used) + ' / ' + arNum(total);
  el.creditFill.style.width = Math.max(0, Math.min(100, (used / total) * 100)) + '%';
  el.creditReset.textContent = 'موقع ' + arNum(c.sitesPerDay) + ' + تعديل ' + arNum(c.editsPerSite) +
    ' كل يوم · بيتجدد بعد نص الليل UTC';

  el.sendBtn.textContent = c.canBuild ? 'ابنِ الموقع' : 'عدّل الموقع';
  el.sendBtn.disabled = state.live === false;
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
  store.set('cb_messages', state.messages);
  store.set('cb_html', state.html);
  store.set('cb_slug', state.slug);
  store.set('cb_link', state.link);
  store.set('cb_ttl', state.ttlDays);
}

/* ------------------------- preview + link ------------------------- */

function extractHtml(raw) {
  let s = String(raw || '').trim();
  const fence = s.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fence && /<html|<!doctype/i.test(fence[1])) s = fence[1];
  const start = s.search(/<!doctype html|<html[\s>]/i);
  if (start > 0) s = s.slice(start);
  const end = s.toLowerCase().lastIndexOf('</html>');
  if (end > 0) s = s.slice(0, end + 7);
  return s.trim();
}
const looksLikeHtml = (s) => /<html[\s>]/i.test(s) && /<\/html>/i.test(s);

function showPreview(html) {
  el.preview.srcdoc = html;
  el.frameWrap.classList.add('live');
  el.stageEmpty.classList.add('hidden');
  el.downloadBtn.disabled = false;
  el.openBtn.disabled = false;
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
  el.tabs.forEach((t) => t.classList.toggle('active', t.dataset.view === view));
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

/* ------------------------- SSE ------------------------- */

async function* sseBlocks(body) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = 'message';
      let data = '';
      block.split('\n').forEach((line) => {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      });
      if (data) {
        let parsed;
        try { parsed = JSON.parse(data); } catch (e) { parsed = { raw: data }; }
        yield { event, data: parsed };
      }
    }
  }
}

/* ------------------------- generation ------------------------- */



async function runPrompt(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || state.busy) return;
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

  const bubble = addStreamingMessage(mode === 'build' ? 'بيبدأ يبني…' : 'بيعدّل…');
  const startedAt = Date.now();
  let acc = '';
  let notice = '';
  state.controller = new AbortController();

  // the build theatre: code view + overlay, then the reveal
  if (mode === 'build') {
    setView('code');
    el.codeOut.innerHTML = '';
    el.stageBody.classList.add('building');
    el.buildOverlay.classList.remove('hidden');
    setProgress(0);
    el.linkBar.classList.add('hidden');
  }
  updateStatus(mode === 'build' ? 'بيبني…' : 'بيعدّل…', '');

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
    while (true) {
      if (state.controller && state.controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      const stepRes = await api('/api/build/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: state.controller ? state.controller.signal : undefined,
        body: JSON.stringify({ job_id: jobId })
      });
      if (!stepRes.ok) throw new Error('step HTTP ' + stepRes.status);
      const st = await stepRes.json();
      if (st.status === 'done') { done = st; break; }
      if (st.status === 'failed') {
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
      await new Promise((r) => setTimeout(r, st.status === 'waiting' ? Math.min(5000, (st.retryAfter || 3) * 1000) : 2500));
    }

    if (done) {
      const html = done.html;
      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
      state.meta = 'job';
      bubble.bubble.textContent = '';
      state.html = html;
      state.messages.push({ role: 'assistant', content: html });
      persist();
      renderCode(html, false);
      if (mode === 'build') { setProgress(20000); el.buildPct.textContent = '١٠٠%'; }
      setTimeout(() => { showPreview(html); setView('preview'); }, mode === 'build' ? 420 : 0);
      bubble.bubble.textContent = (mode === 'build' ? 'الموقع جاهز.' : 'التعديل تم.') + ' اللينك فوق ↑';
      bubble.meta.textContent = secs + ' ثانية · ' + (done.lines || '') + ' سطر';
      updateStatus('جاهز', done.lines + ' سطر · ' + secs + 'ث');
      if (done.url) showLink(done.url, 7, false);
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

async function publish(html, bubble) {
  try {
    const first = (state.messages.find((m) => m.role === 'user') || {}).content || 'موقع';
    const r = await api('/api/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html, slug: state.slug, title: first.slice(0, 80) })
    });
    if (!r.ok) throw new Error('publish ' + r.status);
    const j = await r.json();
    state.slug = j.slug;
    showLink(j.url, j.ttlDays, j.permanent);
    if (bubble) bubble.bubble.textContent = 'الموقع جاهز ومتنشر. اللينك فوق ↑';
  } catch (e) {
    if (bubble) bubble.bubble.textContent = 'الموقع جاهز في المعاينة. النشر التلقائي مش شغال دلوقتي — التحميل شغال.';
    toast('النشر التلقائي مش شغال دلوقتي.', true);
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
  el.paywall.classList.remove('hidden');
}
const closePaywall = () => el.paywall.classList.add('hidden');

/* ------------------------- events ------------------------- */

el.composer.addEventListener('submit', (e) => { e.preventDefault(); runPrompt(el.prompt.value); });
el.prompt.addEventListener('input', () => {
  el.prompt.style.height = 'auto';
  el.prompt.style.height = Math.min(el.prompt.scrollHeight, 130) + 'px';
});
el.prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runPrompt(el.prompt.value); }
});
el.stopBtn.addEventListener('click', () => { if (state.controller) state.controller.abort(); });

document.querySelectorAll('.chip-btn').forEach((b) => {
  b.addEventListener('click', () => { el.prompt.value = b.dataset.prompt; el.prompt.focus(); });
});
el.tabs.forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));

el.deviceBtn.addEventListener('click', () => {
  const phone = el.frameWrap.classList.toggle('phone');
  el.deviceBtn.textContent = phone ? 'سطح المكتب' : 'موبايل';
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

function openDrawer() {
  el.drawer.classList.remove('hidden');
  el.backdrop.classList.remove('hidden');
  el.poolBox.classList.toggle('hidden', location.hash !== '#admin');
  if (location.hash === '#admin') loadStats();
}
function closeDrawer() {
  el.drawer.classList.add('hidden');
  el.backdrop.classList.add('hidden');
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
refreshSession();
el.prompt.focus();
