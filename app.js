const $ = s => document.querySelector(s);
let RAW = null, DOC = null, NAME = '', SIZE = 0, HASH = null, KEY = '';
let PLAN = null, HDRS = [], ANCHOR = 0, RESULT = [], FIELDS = [], FPL = null, CHECKS = [], FUEL = [], T0 = null;
const ACT = {}, TXT = {}, ALT = {};

/* fixed print palette */
const C = { eto:'#0033cc', ato:'#00762e', fuel:'#000000', pos:'#00762e', neg:'#cc0000', doc:'#0033cc' };
const BOLD = 'FB';                                   // Courier-Bold resource name
// digits-only fields carry inputMode "none", which keeps Safari's own keyboard
// off — the on-screen numpad wired in below stands in for it, which is what the
// numkey class on each of these fields asks for — and a [0-9]* pattern, which
// keeps a pasted or dictated non-digit out. cellInput() sets both.

const msg = (sel, t, k) => { const e = $(sel); e.className = 'msg show ' + (k || 'ok'); e.textContent = t; };
const hide = sel => { $(sel).className = 'msg'; };

/* ================= DOM helpers =================
   Everything this app displays that came out of a PDF is written as text, never
   as markup: a waypoint name, an aerodrome name, a NOTAM or a document field is
   attacker-controlled the moment a crafted package is opened, and innerHTML
   would hand it the page. These two are the only way nodes are made below. */
function mk(tag, cls, text){
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
function clear(n){ while (n.firstChild) n.removeChild(n.firstChild); }

/* ================= numeric keypad =================
   iOS's own numeric keyboard, deliberately not raised (see above): this bar
   stands in for it on every field marked .numkey, docked to the bottom the same
   way and sliding the same way, so swapping it in reads as the system's own
   behaviour rather than a page doing something unusual. */
let NP_TARGET = null;
const numpad = $('#numpad');
// A field gaining focus opens the keypad by default — a tap, Tab, a hardware
// keyboard's own Up/Down between fields, even Safari's own native field-
// navigation chevrons in a text field's accessory bar, none of which raise an
// event this page can see happening first. The one call that must NOT open it
// is the app's own: focusing the takeoff time right after a plan loads, so
// typing can start at once without the keypad shouldering the drop zone out of
// the way. That single call marks this one-shot flag immediately before it;
// nothing else ever needs to.
let NP_SUPPRESS_NEXT = false;
function npSuppressNext(){ NP_SUPPRESS_NEXT = true; }
// The keypad's own reveal walks every scrollable ancestor, the page included —
// fine when a tap is what asked for it, since nothing else is positioning the
// page at that point. But applyDirect() focuses a field of its own accord to
// land the crew on the abeam waypoint, and has already scrolled the table
// itself to the right row; the keypad coming up must not then drag the page
// out from under that. Set immediately before such a focus, consumed once.
let NP_SUPPRESS_SCROLL_NEXT = false;
function npSuppressScrollNext(){ NP_SUPPRESS_SCROLL_NEXT = true; }
// Setting .value from script, unlike real typing, never sets a field's own
// dirty flag — so blurring it afterwards raises no native change event, only
// the input events dispatched below. Journey Log's HH:MM formatting (and
// anything else keyed off change rather than input) would otherwise never run
// for a box filled from this keypad. NP_DIRTY tracks that a flush is owed, and
// npFlushChange fires the change event by hand at the moment the field
// actually stops being edited — see its callers in npShow/npHide.
let NP_DIRTY = false;
function npFlushChange(){
  if (NP_TARGET && NP_DIRTY) NP_TARGET.dispatchEvent(new Event('change', { bubbles: true }));
  NP_DIRTY = false;
}
function npInsert(ch){
  const el = NP_TARGET;
  if (!el) return;
  const start = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? el.value.length;
  el.value = el.value.slice(0, start) + ch + el.value.slice(end);
  el.setSelectionRange(start + ch.length, start + ch.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  NP_DIRTY = true;
}
function npDelete(){
  const el = NP_TARGET;
  if (!el) return;
  const start = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? el.value.length;
  const from = start === end ? Math.max(0, start - 1) : start;
  el.value = el.value.slice(0, from) + el.value.slice(end);
  el.setSelectionRange(from, from);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  NP_DIRTY = true;
}
// The action key's own label follows enterkeyhint, the same way the system
// keyboard's would have: Next on a field that has one to jump to, Go on the
// takeoff time, Done everywhere else.
const NP_LABEL = { next: 'Next', go: 'Go', done: 'Done', previous: 'Previous', search: 'Search', send: 'Send' };
// Whether Shift+Enter on this field actually goes anywhere: the table walks its
// own flat list of inputs, the document fields their own run of fd-numbered ids,
// neither the takeoff time nor an altimeter row (which has no Enter handling of
// its own at all, forward or back) ever has a field before it worth returning to.
function npHasPrev(el){
  if (el.matches('#tbl input')){
    const all = tableInputs();
    return all.indexOf(el) > 0;
  }
  if (el.matches('#altrows input')){
    const all = [...document.querySelectorAll('#altrows input')];
    return all.indexOf(el) > 0;
  }
  const m = el.id.match(/^fd(\d+)$/);
  return m ? +m[1] > 0 : false;
}
function npShow(el){
  npFlushChange();
  NP_TARGET = el;
  $('#numpadDoneLabel').textContent = NP_LABEL[el.enterKeyHint] || 'Done';
  $('#numpadPrev').disabled = !npHasPrev(el);
  $('#numpadSign').classList.toggle('on', el.classList.contains('temp'));
  numpad.classList.add('show');
  // Whatever the finger did on the way to this box belongs to the tap that
  // opened it, not to a drag of the page. A tap rarely lands perfectly still —
  // a pixel of roll, turbulence — and the scroll that follows (this box brought
  // up above the keypad, below, or WebKit's own) came while that movement was
  // still counted, and was taken for the crew scrolling the page away: the
  // keypad closed as they went to type. Only a drag made with it open counts.
  NP_GESTURE = false; clearTimeout(npGestureT);
  document.body.style.setProperty('--numpad-h', numpad.offsetHeight + 'px');
  document.body.classList.add('numpad-open');
  const suppressScroll = NP_SUPPRESS_SCROLL_NEXT; NP_SUPPRESS_SCROLL_NEXT = false;
  if (!suppressScroll)
    requestAnimationFrame(() => { if (NP_TARGET === el) el.scrollIntoView({ block: 'center', behavior: 'auto' }); });
}
function npHide({ revealActuals = false } = {}){
  const el = NP_TARGET;
  npFlushChange();
  NP_TARGET = null;
  numpad.classList.remove('show');
  document.body.classList.remove('numpad-open');
  if (revealActuals) revealActualsAfterNumpad(el);
}
// A synthesized tock rather than a fetched sound file, so the page stays
// self-contained. There is no Web API to read the ring/silent switch or the
// system's own "Keyboard Clicks" setting, so this leans on iOS Safari's own
// behaviour of muting exactly this kind of ambient Web Audio output when the
// switch is set to silent — the same way the system keyboard's own clicks go
// quiet, without this code ever having to know the switch's state itself.
// The system's key sound is percussive, not musical: a broadband transient
// that is over almost before it starts. So it is carved out of noise rather
// than played on an oscillator — a tone at any pitch reads as a beep, which
// is the one thing a keyboard never sounds like. The band-pass sets how
// wooden it is, the low-pass takes the hiss off the top, and the whole thing
// decays inside 25ms.
let NP_ACTX = null, NP_NOISE = null;
// Closed whenever the app goes into the background (lightenForBackground) and
// made again at the next key press.
function npRelease(){
  if (NP_ACTX){ try { NP_ACTX.close().catch(() => {}); } catch(e){} }
  NP_ACTX = null; NP_NOISE = null;
}
function npClick(){
  try{
    NP_ACTX = NP_ACTX || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = NP_ACTX;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});   // closed meanwhile: the click is simply lost
    // Built once and replayed: the buffer is the same every press, only the
    // envelope is redrawn, which is cheaper than regenerating noise per key.
    if (!NP_NOISE){
      const n = Math.ceil(ctx.sampleRate * .03);
      NP_NOISE = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = NP_NOISE.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = NP_NOISE;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = .7;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 4200;
    const gain = ctx.createGain();
    // exponential ramps cannot touch zero, hence the floor at both ends.
    // .45 at the gain stage, not at the ear: the two filters take roughly 8dB
    // back out of it, landing the sound near .18 peak — present, but well
    // under the alert tones this app already makes.
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(.45, t + .001);
    gain.gain.exponentialRampToValueAtTime(.0001, t + .032);
    src.connect(bp).connect(lp).connect(gain).connect(ctx.destination);
    src.start(t); src.stop(t + .03);
  }catch(e){}
}
// pointerdown, not click: click fires after the field below has already blurred
// from the tap landing outside it, by which point NP_TARGET is already gone.
numpad.querySelectorAll('[data-k]').forEach(b => b.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (b.dataset.k === 'sign' && !b.classList.contains('on')) return;
  npClick();
  b.dataset.k === 'del' ? npDelete() : b.dataset.k === 'sign' ? npSign() : npInsert(b.dataset.k);
}));
// A temperature is below zero unless the crew says otherwise: the sign key turns
// it to plus and back. The box's own input handler writes the sign it shows.
function npSign(){
  const el = NP_TARGET;
  if (!el || !el.classList.contains('temp')) return;
  el.dataset.plus = el.dataset.plus ? '' : '1';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  NP_DIRTY = true;
}
// The action key plays the field's own Enter handler — the table's "next field",
// the document fields', the takeoff time's calculate-and-blur — exactly as the
// system keyboard's own Next/Go/Done key would have. A field with no handler of
// its own (nothing moves focus away) just closes, which is what Done means there.
$('#numpadDone').addEventListener('pointerdown', e => {
  e.preventDefault();
  const el = NP_TARGET;
  if (!el) return;
  npClick();
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  if (document.activeElement === el) el.blur();
});
// Previous plays the same field's own handler backwards — Shift+Enter, exactly
// as it would from a keyboard with a Shift key. Disabled rather than wired to
// close anything when there is nowhere to go, so a stray tap on it never does.
$('#numpadPrev').addEventListener('pointerdown', e => {
  e.preventDefault();
  const el = NP_TARGET;
  if (!el || e.currentTarget.disabled) return;
  npClick();
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
});
document.addEventListener('focusin', e => {
  const suppress = NP_SUPPRESS_NEXT; NP_SUPPRESS_NEXT = false;
  if (e.target.matches && e.target.matches('.numkey')){
    if (!suppress) npShow(e.target);
  }
  else if (NP_TARGET) npHide();
});
// Blurring to nothing at all — a field's own handler calling only .blur(), the
// way the takeoff time's does — raises no focusin for the empty focusin listener
// above to catch, so it is caught here instead once the blur has settled.
document.addEventListener('focusout', e => {
  if (e.target !== NP_TARGET) return;
  setTimeout(() => {
    const a = document.activeElement;
    if (!a || !a.matches || !a.matches('.numkey')) npHide({ revealActuals: true });
  }, 0);
});
// Closes on its own, unconditionally — unlike the action key, which plays
// whatever the field's own Enter handler does and may only move on to the next
// box. inputmode="none" keeps Safari's keyboard from ever appearing, so none of
// its own dismiss gestures come with it; both this key and the two listeners
// below stand in for those.
function revealActualsAfterNumpad(el){
  if (!el || !el.matches('#tbl input')) return;
  // Wait until the panel and the input focus are both gone. Scrolling any sooner
  // competes with WebKit's focus restoration and can leave the section half-hidden.
  requestAnimationFrame(() => requestAnimationFrame(fitStep3));
}
function npHideForce(){
  const el = NP_TARGET;
  npHide({ revealActuals: true });
  if (el) el.blur();
}
addEventListener('orientationchange', () => setTimeout(() => {
  if (!matchMedia('(orientation: portrait)').matches) $('#c3 .tblbox')?.style.removeProperty('max-height');
}, 0));

/* ---- Step 3 back on screen ----
   The takeoff time, the actuals and the table are one card, and it is where the
   flight is worked. This puts the whole of it back, centred, measured against
   whatever room the viewport actually has so it holds in either orientation
   rather than assuming one of them. Used when the keypad closes over it, and on
   the idle timer below. */
function fitStep3(){
  const card = $('#c2'), table = card?.querySelector('.tblbox');
  if (!card || !table || card.classList.contains('hide')) return;
  table.style.removeProperty('max-height');
  // The table is already its own scroller. If the complete card cannot fit,
  // shorten that inner viewport just enough for the whole of it — takeoff time,
  // Actuals, and the table — to remain on screen.
  const room = innerHeight - 32;
  if (card.getBoundingClientRect().height > room){
    const chrome = card.getBoundingClientRect().height - table.getBoundingClientRect().height;
    table.style.maxHeight = Math.max(160, Math.floor(room - chrome)) + 'px';
  }
  const height = card.getBoundingClientRect().height;
  const top = Math.max(0, scrollY + card.getBoundingClientRect().top - Math.max(0, (innerHeight - height) / 2));
  scrollTo({ top, behavior: 'smooth' });
}

/* ---- back to Step 3 when the hands come off ----
   Everything else on the page — the plan, the checks, the weather, the charts —
   is looked at and left. So after a spell with nothing touched at all, the app
   puts Step 3 back by itself, and returning to it costs no scrolling however far
   the reading went. Anything the crew does resets the wait, and it never lands on
   top of them: a keypad up means an entry is in hand, and an open chart or guide
   is being read on purpose. */
const IDLE_RECENTRE_MS = 35000;
let idleT = null;
function idleRecentre(){
  if (document.hidden || NP_TARGET) return;
  if (!$('#charts').classList.contains('hide')) return;
  if (!$('#guide').classList.contains('hide')) return;
  fitStep3();                        // no-ops until Step 3 is on the page at all
}
function idlePoke(){
  clearTimeout(idleT);
  idleT = setTimeout(idleRecentre, IDLE_RECENTRE_MS);
}
// Capturing, so a scroll inside the table or the NOTAM list counts as a touch
// too: those never bubble, and reading a long list is not being idle.
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove', 'scroll'])
  document.addEventListener(ev, idlePoke, { passive: true, capture: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) idlePoke(); });
idlePoke();
$('#numpadHide').addEventListener('pointerdown', e => {
  e.preventDefault(); npClick(); npHideForce();
});
// A tap anywhere outside the field and the keypad itself dismisses it, the way
// tapping elsewhere on the page dismisses the system keyboard. Tapping the field
// again, or another .numkey field, is left alone — the second is already a
// focusin the listener above handles by switching the keypad to it.
document.addEventListener('pointerdown', e => {
  if (!NP_TARGET || e.target === NP_TARGET || numpad.contains(e.target)) return;
  npHideForce();
});
// A real scroll — one following an actual touch or wheel gesture, not the
// keypad's own scrollIntoView bringing the field above it into view — dismisses
// it too, the way scrolling the content behind the system keyboard does.
let NP_GESTURE = false, npGestureT = 0;
// The keypad is a control, not a handle for the page behind it. On iPadOS a
// vertical drag on this fixed panel can otherwise begin a document scroll; that
// scroll is then correctly recognised below, but incorrectly dismisses the pad.
// touch-action covers current browsers and preventDefault covers older WebKit.
numpad.addEventListener('touchmove', e => { e.preventDefault(); }, { passive: false });
// A touch that never actually scrolls anything — a light touch under the scroll
// threshold, or cockpit vibration jittering a resting finger — leaves no scroll
// event to clear this flag, so it expires on its own shortly after instead of
// staying armed indefinitely and dismissing the pad on some unrelated later
// scroll, including this app's own (the table's "follow the flight" auto-scroll,
// or the reflow scroll after the pad itself closes).
const npGestureElsewhere = e => {
  if (numpad.contains(e.target)) return;
  NP_GESTURE = true;
  clearTimeout(npGestureT);
  npGestureT = setTimeout(() => { NP_GESTURE = false; }, 400);
};
addEventListener('touchmove', npGestureElsewhere, { passive: true });
addEventListener('wheel', npGestureElsewhere, { passive: true });
// Capturing: a scroll inside the waypoint table or the NOTAM list is its own
// element and never bubbles, but the capture phase still reaches it on the way
// down, so one listener here covers every scrollable box on the page. The
// table's own auto-scroll (scrollRowToTop, tracked via autoTarget for its own
// scroll listener further down) is not a user gesture either and must not
// dismiss it.
document.addEventListener('scroll', e => {
  const ownTableScroll = autoTarget !== null && e.target === document.querySelector('.tblbox');
  if (NP_GESTURE && NP_TARGET && !ownTableScroll) npHideForce();
  NP_GESTURE = false;
}, { passive: true, capture: true });

// Marks a scrollable box while there is more below it, so the crew can see at a
// glance that the list goes on. Idempotent: safe to call again on the same box.
function scrollHint(el){
  const wrap = el && el.parentElement;
  if (!wrap || !wrap.classList.contains('scrollwrap')) return;
  const head = el.querySelector('thead');
  const upd = () => {
    wrap.toggleAttribute('data-more', el.scrollHeight - el.clientHeight - el.scrollTop > 4);
    wrap.toggleAttribute('data-prev', el.scrollTop > 4);
    if (head) wrap.style.setProperty('--stickyh', head.offsetHeight + 'px');
  };
  if (!el.dataset.hinted){
    el.dataset.hinted = '1';
    // The arrows are elements rather than pseudo-content: a pseudo-element cannot be
    // rotated apart from the strip it also carries, and both of the wrap's are spent
    // on the two strips.
    if (!wrap.querySelector('.chev'))
      for (const dir of ['up', 'dn']){
        const chev = mk('i', 'chev ' + dir);
        chev.setAttribute('aria-hidden', 'true');
        wrap.appendChild(chev);
      }
    el.addEventListener('scroll', upd, { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(upd).observe(el);
  }
  upd();
}

// watchForUpdates lives in offline-update.js, loaded before this file. A plan
// counts as "open" for as long as one is loaded, whatever step the crew is on.
watchForUpdates(() => !!PLAN, { navigator, document, location });

/* ================= theme ================= */
const hex2rgb = h => { const n = parseInt(h.slice(1), 16);
  return { r:(n >> 16 & 255)/255, g:(n >> 8 & 255)/255, b:(n & 255)/255 }; };
const rgbArr = h => { const c = hex2rgb(h); return [+c.r.toFixed(4), +c.g.toFixed(4), +c.b.toFixed(4)]; };

// dark print colours are unreadable on a dark background — lighten for screen only
function onScreen(h){
  if (document.documentElement.dataset.theme === 'light') return h;
  const c = hex2rgb(h), lum = .2126*c.r + .7152*c.g + .0722*c.b;
  if (lum >= .42) return h;
  const k = (.42 - lum) * 1.3, mix = v => Math.round(255 * (v + (1 - v) * k));
  return `rgb(${mix(c.r)},${mix(c.g)},${mix(c.b)})`;
}
// persist defaults to true — every caller except the device-preference sync
// below wants the choice remembered. That one caller passes false: writing a
// system-derived guess to storage would freeze it there, and every later
// launch would read the stale guess back instead of asking the device again.
function applyTheme(t, persist = true){
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('[data-theme-set]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === t)));
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.content = t === 'dark' ? '#0f1419' : '#f2f5f8';
  const cs = document.querySelector('meta[name=color-scheme]');
  if (cs) cs.content = t === 'dark' ? 'dark' : 'light';
  const s = document.documentElement.style;
  s.setProperty('--c-eto', onScreen(C.eto));
  s.setProperty('--c-ato', onScreen(C.ato));
  s.setProperty('--c-fuel', onScreen(C.fuel));
  RESULT.forEach(p => paint(p.i));
  if (persist) try { localStorage.setItem('etofill:theme', t); } catch(e){}
}
const guide = $('#guide');
const showGuide = on => {
  guide.classList.toggle('hide', !on);
  document.body.style.overflow = on ? 'hidden' : '';
};
$('#guideBtn').onclick = () => showGuide(true);
$('#jlogBtn').onclick = () => { location.href = './journey-log.html'; };

// Coming back from the Journey Log, which asks for #top: Safari would otherwise
// restore wherever this page was last scrolled to, and the header — and the
// button that crosses back — would not be where it was left.
// Where the page sits after a load is this app's decision, not the browser's:
// its own restoration of an old scroll position can land after restoreView()
// has put a reopened flight back where it was, and undo it.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
// Read before the hash is cleared below: restoreView() leaves the page at the
// top in this one case.
const ARRIVED_FROM_JOURNEY_LOG = location.hash === '#top';
if (ARRIVED_FROM_JOURNEY_LOG){
  history.replaceState(null, '', location.pathname + location.search);
  scrollTo(0, 0);
  addEventListener('load', () => scrollTo(0, 0), { once: true });
}
$('#guideClose').onclick = () => showGuide(false);
guide.onclick = e => { if (e.target === guide) showGuide(false); };
document.addEventListener('keydown', e => {
  const viewing = !$('#charts').classList.contains('hide');
  if (e.key === 'Escape'){ showGuide(false); if (viewing) openCharts(false); return; }
  if (!viewing) return;
  if (e.key === 'ArrowLeft')  $('#chartPrev').click();
  if (e.key === 'ArrowRight') $('#chartNext').click();
});

document.querySelectorAll('[data-theme-set]').forEach(b =>
  b.onclick = () => applyTheme(b.dataset.themeSet));
(() => {
  let t = null;
  try { t = localStorage.getItem('etofill:theme'); } catch(e){}
  if (t){ applyTheme(t, false); return; }        // an explicit choice from a previous launch
  const mq = matchMedia('(prefers-color-scheme: light)');
  applyTheme(mq.matches ? 'light' : 'dark', false);
  // Until the sun/moon button is actually tapped, the theme keeps following
  // the device's own — flipping the system switch flips this page with it,
  // the same launch or not, rather than freezing on whatever it read once.
  //
  // But not the moment it is told. As the app goes to the background iPadOS
  // takes its picture for the app switcher in both appearances, telling the
  // page the opposite one for a moment to take the second. Followed at once,
  // that repainted a dark page light just then — and a light picture of it
  // was what met the crew coming back from ForeFlight at night, ahead of the
  // page itself. So a change is taken only once it has held for a second with
  // the page on screen, and a real one made while the app was away (the iPad
  // going dark at sunset) is caught up the moment it is back in front.
  let appearT = 0;
  const follow = () => {
    if (document.hidden) return;
    let saved = null;
    try { saved = localStorage.getItem('etofill:theme'); } catch(err){}
    const want = mq.matches ? 'light' : 'dark';
    if (!saved && document.documentElement.dataset.theme !== want) applyTheme(want, false);
  };
  mq.addEventListener('change', () => { clearTimeout(appearT); appearT = setTimeout(follow, 1000); });
  document.addEventListener('visibilitychange', follow);
})();

/* ================= file loading ================= */
const drop = $('#drop');
drop.onclick = () => $('#file').click();
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over');
  if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); };
$('#file').onchange = e => { if (e.target.files[0]) load(e.target.files[0]); };

/* ---- pasting a PDF ----
   A desktop convenience only. Safari's clipboard hands a page text/plain,
   text/html, text/uri-list, image/png and its own "web " types — never
   application/pdf — and the paste event carries no files on iOS either, so there
   is no route to a pasted PDF on an iPad however the page asks. The button is
   hidden there rather than left to answer "no PDF on the clipboard" to someone
   who has just copied one. Dragging the file in from Files still works, and so
   does the picker. */
const APPLE_TOUCH = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (APPLE_TOUCH) $('#paste').classList.add('hide');
const pdfOf = list => [...(list || [])].find(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
document.addEventListener('paste', e => {
  const f = pdfOf(e.clipboardData && e.clipboardData.files);
  if (!f) return;
  e.preventDefault();
  load(f);
});
$('#paste').onclick = async () => {
  if (!navigator.clipboard || !navigator.clipboard.read){
    msg('#m1', 'This browser cannot read the clipboard. Use the box above to pick the file.', 'warn');
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items){
      const type = item.types.find(t => /pdf$/i.test(t));
      if (!type) continue;
      const blob = await item.getType(type);
      return loadBuffer('pasted.pdf', blob.size, await blob.arrayBuffer(), false);
    }
    msg('#m1', 'No PDF was found on the clipboard. Use the box above to pick the file.', 'warn');
  } catch (err){
    console.warn('Clipboard read failed:', err);
    msg('#m1', 'The clipboard could not be read. Use the box above to pick the file instead.', 'warn');
  }
};

/* ---- pasting a PDF from a Shortcut, on iPad/iPhone ----
   iOS never hands a web page application/pdf however it asks, so the
   companion Shortcut ("Import to OFP Viewer"-style: Base64 Encode, prefix,
   Copy to Clipboard as Local Only) carries the PDF as plain text instead —
   the one clipboard type Safari does expose to a page, on a deliberate tap. */
if (APPLE_TOUCH) $('#shortcutBtn').classList.remove('hide');
const SHORTCUT_PREFIX = 'OFPVIEWER-PDF-v1:';
const SHORTCUT_MAX = 3 * 1024 * 1024;
$('#shortcutBtn').onclick = async () => {
  if (!navigator.clipboard || !navigator.clipboard.readText){
    msg('#m1', 'Clipboard import is not available here.', 'err');
    return;
  }
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch (e){
    msg('#m1', 'iPad did not allow clipboard access. Tap this button again, then choose Allow Paste.', 'warn');
    return;
  }
  if (!text.startsWith(SHORTCUT_PREFIX)){
    msg('#m1', 'Nothing from the Shortcut is waiting. Share the PDF to the import Shortcut first.', 'warn');
    return;
  }
  // A Shortcut may insert a line break or coerce its result into a data URI —
  // both carry the same bytes, so only that presentation is stripped here;
  // no other MIME type is ever accepted.
  const copied = text.slice(SHORTCUT_PREFIX.length).trim();
  const b64 = copied
    .replace(/^data:application\/pdf(?:;[^,]*)?;base64,/i, '')
    .replace(/\s/g, '')
    .replace(/-/g, '+').replace(/_/g, '/');
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)){
    msg('#m1', 'The Shortcut data is incomplete. Share the PDF again and retry.', 'err');
    return;
  }
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const bytes = Math.floor(b64.length * 3 / 4) - padding;
  if (bytes > SHORTCUT_MAX){
    msg('#m1', 'This PDF is ' + (bytes / 1048576).toFixed(1) + ' MB. Shortcut import is limited to 3 MB; use the picker for this one.', 'warn');
    return;
  }
  let binary;
  try { binary = atob(b64); }
  catch (e){
    msg('#m1', 'The Shortcut data could not be decoded. Share the PDF again and retry.', 'err');
    return;
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  if (String.fromCharCode(...out.subarray(0, 5)) !== '%PDF-'){
    msg('#m1', 'The Shortcut did not contain a PDF.', 'err');
    return;
  }
  const opened = await loadBuffer('OFP from Shortcut.pdf', out.byteLength, out.buffer, false);
  if (opened){
    // Best effort only: an iOS paste permission can expire mid-parse, and the
    // plan is already read into memory regardless of whether this clears.
    try { await navigator.clipboard.writeText(''); } catch (e){}
  }
};

async function load(f){
  return loadBuffer(f.name, f.size, await f.arrayBuffer(), false);
}

// Shared by the file picker and by the session resumed out of IndexedDB after
// iPadOS has evicted the app from memory. A resumed session hands over what is
// already known about its PDF — the digest resumeRecord has just checked, and
// what reading it produced last time — so neither is worked out a second time.
// The stored reading is only trusted from this very build: a new release may
// read a document differently, and then it is read again.
const BUILD = ($('.build') || {}).textContent || '';
async function loadBuffer(name, size, buf, resumed, known = {}){
  if (typeof DecompressionStream === 'undefined'){
    msg('#m1', 'This browser is not supported. OFP Companion requires Safari/iPadOS 16.4 or later.', 'err');
    return false;
  }
  // Refused before anything is allocated for it, and with a message that says
  // what happened rather than a parse error out of the engine.
  if (size > PDFMini.LIMITS.bytes){
    msg('#m1', `That file is ${(size / 1048576).toFixed(0)} MB. This app reads flight plan `
             + `packages up to ${PDFMini.LIMITS.bytes / 1048576} MB.`, 'err');
    return false;
  }
  const token = ++LOADING;
  NAME = name; SIZE = size;
  // The saved state belongs to this PDF's bytes, not to its name — see the
  // stored-flight-data section below. A reopened flight arrives with its
  // digest already checked and, usually, without its bytes: those follow in
  // the background (ensureRaw) once the flight is back on screen.
  HASH = known.hash || await digestOf(buf);
  KEY = planKeyFor(HASH, name, size);
  showStoredCount();
  RAW = buf; RAW_WAIT = null; DOC = null; OPENQ = [];
  $('#fname').textContent = name + '  ·  ' + (size / 1048576).toFixed(1) + ' MB';
  drop.classList.add('loaded');
  hide('#m1'); hide('#m3');
  $('#c2').classList.remove('hide');
  for (const c of ['#c3','#c4','#c5','#c6','#c7','#c8']) $(c).classList.add('hide');
  for (const k in ACT) delete ACT[k];
  for (const k in TXT) delete TXT[k];
  for (const k in ALT) delete ALT[k];
  DCT.marks = []; syncDct();
  // Everything Calculate derived for the plan before this one goes too. It is
  // only rebuilt by the next Calculate, and until then Save PDF — shown as soon
  // as a plan is loaded — would write the old flight's ETOs onto this one, the
  // takeoff box would still hold the old takeoff time, and the old altimeter
  // checks would go on falling due.
  RESULT = []; CHECKS = []; FUEL = []; T0 = null;
  stepDue();
  $('#etd').value = ''; $('#fob').value = '';
  try {
    const kept = known.parsed && known.parsed.build === BUILD ? known.parsed : null;
    // A stored reading from another build is read again, which needs the bytes.
    if (!kept && !buf) buf = await ensureRaw();
    const r = kept || await parse(buf);
    if (token !== LOADING) return false;           // another PDF was chosen meanwhile
    // The document object parse() built is let go: it holds the whole file a
    // second time, as text, and is only wanted again at Save or for a chart.
    // Everything a tablet keeps in memory counts towards iPadOS choosing it to
    // unload when the crew switches to another app.
    DOC = null; OPENQ = r.openQ || [];
    PLAN = r.pairs; HDRS = r.headers; ANCHOR = r.anchor; FIELDS = r.fields; FPL = r.fpl;
    showIcao(r.icao);
    showOfp(r.ofp);
    showFigs(r.figs);
    showWx(r.wx);
    showCharts(r.charts);
    showPackage(r);
    const s1 = PLAN.filter(p => p.sec === 1).length;
    const attached = (r.mandatoryReads || []).length + (r.attachments || []).length;
    msg('#m1', `Found: ${s1} main route waypoints`
             + (PLAN.length - s1 ? `, ${PLAN.length - s1} alternate` : '')
             + (FIELDS.length ? `, ${FIELDS.length} document fields` : '')
             + (attached ? ` \u2014 and ${attached} attached document${attached > 1 ? 's' : ''} to read, listed below` : ''),
        attached ? 'warn' : 'ok');
    showFpl();
    const st = restore();
    if (st){
      $('#etd').value = st.etd || ''; $('#alt').checked = !!st.alt;
      $('#fob').value = st.fob || '';
      Object.assign(ACT, st.act || {}); Object.assign(TXT, st.txt || {});
      Object.assign(ALT, st.alt2 || {});
      DCT.marks = Array.isArray(st.dct) ? st.dct : []; syncDct();
    }
    renderFields();
    paintFob();
    if (FIELDS.length) $('#c4').classList.remove('hide');
    $('#c5').classList.remove('hide');
    if (st && st.etd){
      $('#calc').click();
      msg('#m1', resumed
        ? `Continued where you left off — ${name}, saved ${st.at ? fmt(st.at) + 'Z' : 'earlier'}.`
        : 'Restored previously entered data for this file.', 'ok');
    }
    // Kept whenever it had to be read: a fresh load, or a resumed one whose
    // stored reading came from another build.
    // A chart's decoded image is a blob: URL that dies with this page, so the
    // chart list is kept without one.
    if (!kept){
      const { doc, ...parsed } = r;
      keepSession(name, size, buf, { ...parsed, charts: r.charts.map(({ url, ...c }) => c), build: BUILD });
    }
    // preventScroll, or focusing this box hauls the page past the header and the
    // whole ICAO plan — on a phone that is well over a thousand pixels. The
    // keypad stays down for it too: the crew hasn't asked for the box yet.
    if (!resumed){ npSuppressNext(); $('#etd').focus({ preventScroll: true }); }
    return true;
  } catch (err){
    console.error('OFP parse failed:', err);
    msg('#m1', /encrypted/.test(err && err.message)
      ? 'This PDF is password-protected or encrypted, which this app cannot read. Use the unprotected OFP PDF.'
      : 'This PDF could not be read as a supported flight-plan package. Try another OFP PDF.', 'err');
    return false;
  }
}

/* ================= ICAO flight plan ================= */
let ICAO = null;
function showIcao(p){
  ICAO = p;
  const box = $('#fplBox');
  if (!p){ box.classList.add('hide'); $('#disc').classList.remove('hide'); return; }
  $('#disc').classList.add('hide');
  box.classList.remove('hide');
  // Read once to cross-check against the paper; collapsed by default so it
  // doesn't sit between the load box and the fields the crew fills in next.
  box.classList.add('collapsed');
  $('#fplText').textContent = p.lines.join('\n');
  $('#fplSrc').textContent = p.split
    ? `reassembled from pages ${p.pages[0]}\u2013${p.pages[p.pages.length - 1]}`
    : `page ${p.pages[0]}`;
}
$('#fplHead').onclick = () => $('#fplBox').classList.toggle('collapsed');

/* ================= OFP identity ================= */
let FIGS = null;
function showFigs(f){
  FIGS = f;
  const el = $('#ofpFigs');
  if (!f){ el.classList.add('hide'); el.textContent = ''; return; }
  el.textContent = ['TOW','LW','ZFW','PLD','CI'].filter(k => f[k])
    .map(k => k === 'CI' ? f.CI : k + ' ' + f[k]).join('   ·   ');
  el.classList.remove('hide');
}

function showOfp(o){
  const el = $('#ofpNo');
  if (!o){ el.classList.add('hide'); el.textContent = ''; return; }
  el.textContent = [o.route, o.req && 'REQ ' + o.req, o.issued].filter(Boolean).join('  ·  ');
  el.classList.remove('hide');
}

/* ================= weather and NOTAMs ================= */
let WX = null;
// A device-wide preference, not a per-plan one — it says how the crew wants the card
// read, not something the loaded plan has an opinion on, so it lives beside the theme
// rather than in the plan's own saved state.
let WXHI = true;
try { WXHI = localStorage.getItem('etofill:wxhi') !== '0'; } catch(e){}
$('#wxHi').checked = WXHI;
$('#wxHi').onchange = () => {
  WXHI = $('#wxHi').checked;
  try { localStorage.setItem('etofill:wxhi', WXHI ? '1' : '0'); } catch(e){}
  renderWx();
};
// The order the NOTAMs are listed in, kept for the device like the highlight it
// sorts by: as printed, or the highlighted ones first. With the highlights off
// there is nothing to sort by, so the list is as printed and the choice waits.
let NTMORDER = 'printed';
try { if (localStorage.getItem('etofill:ntmorder') === 'relevant') NTMORDER = 'relevant'; } catch(e){}
$('#wxOrder').value = NTMORDER;
$('#wxOrder').onchange = () => {
  NTMORDER = $('#wxOrder').value === 'relevant' ? 'relevant' : 'printed';
  try { localStorage.setItem('etofill:ntmorder', NTMORDER); } catch(e){}
  renderWx();
};
// NOTAM validity is DDMMMHHMM, sometimes with a spanning year, or a word such
// as PERM / WIE / UFN.
const stamp = s => {
  const m = String(s).match(/^(\d{2}[A-Z]{3})(\d{4})(?:\s+(\d{4}))?$/);
  return m ? `${m[1]} ${m[2]}Z${m[3] ? ' ' + m[3] : ''}` : s;
};
// The back-of-package bulletin runs the keyword into the code: "SPECIZWYN".
const spaced = s => s.replace(/^(METAR|SPECI|TAF)([A-Z]{4}\s)/, '$1 $2');

const GROUPS = [['flight', 'This flight'], ['company', 'Company notices'],
                ['fir', 'Areas along the route'], ['other', 'Other aerodromes']];

/* ---- when the flight is at each aerodrome ----
   FPL's own ETD/STD and ETA/STA, against the plan's DOF, are the only clock this app
   has for this. Without a DOF the day is a guess, and a guessed day is worse than
   none — so an undated plan gets no highlighting at all, the same way it gets no
   countdown. */
function flightWindow(){
  const dof = ICAO && ICAO.oneLine.match(/\bDOF\/(\d{6})\b/);
  const dep = FPL ? parseTime(FPL.ETD || FPL.STD) : null;
  if (!dof || dep === null) return null;
  const d = dof[1];
  const depMs = Date.UTC(2000 + +d.slice(0, 2), +d.slice(2, 4) - 1, +d.slice(4, 6)) + dep * 60000;
  const arr = FPL ? parseTime(FPL.ETA || FPL.STA) : null;
  const arrMs = arr === null ? null : depMs + norm(arr - dep) * 60000;
  return { depMs, arrMs, midMs: arrMs === null ? null : depMs + (arrMs - depMs) / 2 };
}
// Departure is read at ETD, destination and every alternate at ETA (a diversion is
// flown close to the arrival it replaces), the en-route alternate at the flight's
// midpoint — the plan gives no better instant for a stop that is only ever a
// contingency. An area along the route, or an aerodrome named for no role of its
// own, gets no instant this app can defend, so it stays unhighlighted rather than
// guessed.
function wxTarget(a, win){
  if (!win) return null;
  if (a.role === 'departure' && win.depMs != null) return { ms: win.depMs, label: 'ETD' };
  if ((a.role === 'destination' || a.role === 'alternate') && win.arrMs != null)
    return { ms: win.arrMs, label: 'ETA' };
  if (a.role === 'en-route alternate' && win.midMs != null) return { ms: win.midMs, label: 'mid' };
  return null;
}
const hhmmZ = ms => { const d = new Date(ms);
  return String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0') + 'Z'; };

/* ---- TAF change-group highlighting ----
   A TAF's own change groups — FM, BECMG, TEMPO, PROB30/PROB40 — carry a day-of-month
   and an hour (FM also a minute) but never a month or year, so each is only ever
   resolved against an instant already known to fall within a day or two of it: the
   flight's own clock, never the device's. ICAO Annex 3's own rules for how each group
   supersedes or overlays the one before it: FM replaces everything before it outright
   and holds until the next FM or BECMG; BECMG is a gradual change occupying its own
   window, in force afterwards until superseded; TEMPO and PROB30/PROB40 are
   fluctuations or probabilities superimposed on whichever of those is in force, valid
   only for the window printed on their own line. */
const RE_TAF_HDR = /\bTAF(?:\s+(?:AMD|COR))?\s+[A-Z]{4}\s+\d{6}Z\s+(\d{2})(\d{2})\/(\d{2})(\d{2})/;
const RE_CHG = /\b(FM(\d{2})(\d{2})(\d{2})|BECMG|TEMPO|PROB(?:30|40))\b/g;
const RE_WIN = /(\d{2})(\d{2})\/(\d{2})(\d{2})/;

// A day-of-month and hour (and, for FM, a minute) with no month of its own, resolved
// to whichever of the month before, the anchor's own month, or the month after puts it
// nearest the anchor — the flight is never sixty days from the plan it flew on.
function resolveDH(d, h, mi, anchorMs){
  const day = h === 24 ? d + 1 : d, hour = h === 24 ? 0 : h;
  const anchor = new Date(anchorMs);
  let best = null, bestDiff = Infinity;
  for (const dm of [-1, 0, 1]){
    const t = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + dm, day, hour, mi);
    const diff = Math.abs(t - anchorMs);
    if (diff < bestDiff){ bestDiff = diff; best = t; }
  }
  return best;
}

// Splits one TAF report into its change groups and marks which ones the flight
// actually flies into at `atMs`: the base group (the header's own conditions, or the
// FM/BECMG that has superseded them) in force at that instant, plus any TEMPO/PROB
// window that also covers it.
function tafChunks(text, atMs){
  const hdr = text.match(RE_TAF_HDR);
  if (!hdr || atMs == null) return null;
  const validFrom = resolveDH(+hdr[1], +hdr[2], 0, atMs);
  const validTo = resolveDH(+hdr[3], +hdr[4], 0, atMs);

  RE_CHG.lastIndex = 0;
  const toks = [];
  let m;
  while ((m = RE_CHG.exec(text))){
    const isFm = m[1].startsWith('FM');
    const tok = { index: m.index, base: isFm || m[1] === 'BECMG', from: null, to: null };
    if (isFm) tok.from = resolveDH(+m[2], +m[3], +m[4], atMs);
    else {
      const w = text.slice(m.index, m.index + 40).match(RE_WIN);
      if (w){ tok.from = resolveDH(+w[1], +w[2], 0, atMs); tok.to = resolveDH(+w[3], +w[4], 0, atMs); }
    }
    toks.push(tok);
  }

  const chunks = [{ text: text.slice(0, toks.length ? toks[0].index : text.length),
                    base: true, from: validFrom, to: null }];
  toks.forEach((t, i) => {
    const end = i + 1 < toks.length ? toks[i + 1].index : text.length;
    chunks.push({ text: text.slice(t.index, end), base: t.base,
                  from: t.from ?? validFrom, to: t.to });
  });

  // Base groups chain from the tail: each is in force until the next base group's own
  // start, or the TAF's end. A TEMPO/PROB keeps the window printed on its own line —
  // it does not split the base group it sits in.
  let nextBase = validTo;
  for (let i = chunks.length - 1; i >= 0; i--){
    const c = chunks[i];
    if (c.base){ c.to = nextBase; nextBase = c.from; }
  }
  for (const c of chunks) c.active = c.from != null && c.to != null && atMs >= c.from && atMs < c.to;
  return chunks;
}

/* ---- NOTAM validity highlighting ----
   Picked out the same way as the TAF change group above, and for the same reason: a
   NOTAM in force when the flight is actually at that aerodrome is worth a glance
   before the rest of the list. The day-and-month here is unambiguous — only the year
   is not, so it is resolved to whichever of the year before, the anchor's own year, or
   the year after lands nearest, which also carries a validity spanning a year-end the
   right way (27DEC in one year through, say, 03JAN in the next). */
const MON3 = { JAN:0, FEB:1, MAR:2, APR:3, MAY:4, JUN:5, JUL:6, AUG:7, SEP:8, OCT:9, NOV:10, DEC:11 };
const RE_NOTAM_DATE = /^(\d{2})([A-Z]{3})(\d{2})(\d{2})$/;
function resolveNotamDate(s, anchorMs){
  const m = s && s.match(RE_NOTAM_DATE);
  if (!m || !(m[2] in MON3)) return null;
  const day = +m[1], mon = MON3[m[2]], hh = +m[3], mi = +m[4];
  const anchor = new Date(anchorMs);
  let best = null, bestDiff = Infinity;
  for (const dy of [-1, 0, 1]){
    const t = Date.UTC(anchor.getUTCFullYear() + dy, mon, day, hh, mi);
    const diff = Math.abs(t - anchorMs);
    if (diff < bestDiff){ bestDiff = diff; best = t; }
  }
  return best;
}
// PERM has no end to resolve; WIE and UFN carry no date of their own either — already
// in effect, or in effect until told otherwise. A validity this app cannot parse gets
// no highlight, the same as an aerodrome with no defensible instant.
// Inside its validity a NOTAM may still apply only on some days and at some times —
// its schedule, at the head of its text (notamSchedule, ofp-core.js): a runway closed
// "01 08 15 22 29 1130-1300" is open the rest of the month.
// Kept beside the NOTAMs rather than on them: they are saved as they are for the
// reopen, and a function cannot be stored.
const NOTAM_SCHED = new WeakMap();
function notamActive(n, atMs){
  if (atMs == null) return false;
  const from = n.from === 'WIE' || n.from === 'UFN' ? -Infinity : resolveNotamDate(n.from, atMs);
  const to = n.to === 'PERM' || n.to === 'UFN' ? Infinity : resolveNotamDate(n.to, atMs);
  if (from == null || to == null || atMs < from || atMs >= to) return false;
  if (!NOTAM_SCHED.has(n)) NOTAM_SCHED.set(n, notamSchedule(n.text));
  const sched = NOTAM_SCHED.get(n);
  return !sched || sched(atMs);
}

/* ---- what a NOTAM is about ----
   Read off its own subject and text, not off any code the plan doesn't carry: these
   packages print NOTAMs as free text, not the ICAO Q-line that would otherwise
   classify them — Doc 8126's own Q-code marks the aerodrome FA, the runway MR, the
   taxiway MT, and CLSD as the condition LC, but that line never survives into the
   briefing. What does survive is Doc 8400's own abbreviations for the same three
   things — RWY, TWY, AD — so matching on those reads a NOTAM the way its Q-line
   would have, plural included: a NOTAM naming more than one runway or taxiway
   prints RWYS or TWYS. The whole aerodrome shut outranks the runway — it is the
   more limiting of the two, and gets its own, louder mark rather than sharing the
   runway's; a NOTAM naming both the runway and the taxiway is coloured for the
   runway. A navigation aid out of use (navaidOut, ofp-core.js) has a red of its
   own and a tag saying so, and outranks the runway: "RWY 28 LLZ U/S" is about
   the localizer, not the runway. */
const RE_NTM_RWY  = /\bRUNWAYS?\b|\bRWYS?\b/;
const RE_NTM_TWY  = /\bTAXIWAYS?\b|\bTWYS?\b/;
const RE_NTM_CLSD = /\b(?:AD|AERODROME|ARPT|AIRPORT)\s+CLOSED\b|\b(?:AD|AERODROME|ARPT)\s+CLSD\b/;
function notamHazard(n){
  const t = `${n.subject || ''} ${n.text || ''}`.toUpperCase();
  if (RE_NTM_CLSD.test(t)) return 'closed';
  if (navaidOut(t)) return 'nav';
  if (RE_NTM_RWY.test(t)) return 'rwy';
  if (RE_NTM_TWY.test(t)) return 'twy';
  return null;
}

function showWx(w){
  WX = w && w.airports.length ? w : null;
  const card = $('#c7'), sel = $('#wxApt');
  if (!WX){ card.classList.add('hide'); clear(sel); clear($('#wxOut')); return; }
  clear(sel);
  // An overflown area carrying a company notice — a special restricted area,
  // say — is listed with this flight's own aerodromes rather than left in the
  // long list of every FIR the route crosses, most of which say nothing.
  const noticed = a => a.group === 'fir' && a.co.length > 0;
  const inGroup = (a, g) => g === 'flight' ? (a.group === 'flight' || noticed(a))
                          : g === 'fir' ? (a.group === 'fir' && !noticed(a)) : a.group === g;
  for (const [g, label] of GROUPS){
    const items = WX.airports.map((a, n) => [a, n]).filter(([a]) => inGroup(a, g));
    if (!items.length) continue;
    const grp = document.createElement('optgroup');
    grp.label = label;
    for (const [a, n] of items){
      const op = document.createElement('option');
      op.value = String(n);
      op.textContent = a.icao + (noticed(a) ? ' — area, company notice'
                                : a.role ? ' — ' + a.role : a.name ? ' — ' + a.name : '');
      grp.appendChild(op);
    }
    sel.appendChild(grp);
  }
  sel.selectedIndex = 0;
  card.classList.remove('hide');
  renderWx();
}

function renderWx(){
  if (!WX) return;
  const a = WX.airports[+$('#wxApt').value] || WX.airports[0];
  $('#wxMeta').textContent = [[a.metar.length, 'METAR'], [a.taf.length, 'TAF'],
                              [a.notams.length, 'NOTAM'], [a.co.length, 'COMPANY']]
    .filter(([n]) => n).map(([n, s]) => n + ' ' + s).join('  ·  ');
  const tgt = WXHI ? wxTarget(a, flightWindow()) : null;
  const tgtNote = tgt && (tgt.label === 'mid' ? `flight's midpoint · ${hhmmZ(tgt.ms)}`
                                              : `at ${tgt.label} · ${hhmmZ(tgt.ms)}`);
  // A busy aerodrome carries eighty-odd NOTAMs; they scroll inside the card
  // rather than pushing everything else off the screen.
  // Every string below comes out of the PDF, so all of it is written as text
  // through the DOM: nothing read out of a document is ever parsed as markup.
  const block = (title, note, body, scroll) => {
    const box = mk('div', 'fplbox'), head = mk('div', 'fplhead'), sp = mk('span', null, title);
    if (note) sp.appendChild(mk('em', 'wxrole', note));
    head.appendChild(sp);
    box.appendChild(head);
    if (scroll){
      const wrap = mk('div', 'scrollwrap'), inner = mk('div', 'ntms');
      body.forEach(n => inner.appendChild(n));
      wrap.appendChild(inner); box.appendChild(wrap);
    } else body.forEach(n => box.appendChild(n));
    return box;
  };
  const pre = arr => [mk('pre', null, arr.map(t => spaced(t)).join('\n\n'))];
  // The change group the flight actually flies into, picked out in place — nothing
  // about what the TAF says has changed, so this is a tint, never a rewrite.
  const tafPre = arr => {
    const box = mk('pre');
    arr.forEach((t, k) => {
      if (k) box.appendChild(document.createTextNode('\n\n'));
      const disp = spaced(t), chunks = tgt && tafChunks(disp, tgt.ms);
      if (!chunks){ box.appendChild(document.createTextNode(disp)); return; }
      for (const c of chunks)
        box.appendChild(c.active ? mk('mark', 'tafnow', c.text) : document.createTextNode(c.text));
    });
    return [box];
  };
  const item = n => {
    const now = tgt && notamActive(n, tgt.ms);
    const hz = WXHI ? notamHazard(n) : null;
    const d = mk('div', ['ntm', hz, now ? 'now' : ''].filter(Boolean).join(' '));
    d.appendChild(mk('span', 'id', n.id));
    if (n.from)
      d.appendChild(mk('span', 'val',
        `${stamp(n.from)} → ${stamp(n.to || '?')}${n.est ? ' EST' : ''}`));
    if (n.fresh) d.appendChild(mk('span', 'newtag', 'NEW'));
    if (hz === 'nav') d.appendChild(mk('span', 'navtag', 'NAVAID U/S'));
    if (n.subject) d.appendChild(mk('span', 'subj', n.subject));
    d.appendChild(mk('p', null, n.text));
    return d;
  };
  // Relevant first: what is in effect for the flight ahead of everything else —
  // a closure or the runway before a taxiway before the rest — then what is
  // marked but not in effect, then the remainder. Each group keeps the printed
  // order, and a line marks where the reordered ones end.
  $('#wxOrder').disabled = !WXHI;
  const rank = n => {
    const now = !!(tgt && notamActive(n, tgt.ms)), hz = notamHazard(n);
    const tier = hz === 'closed' || hz === 'nav' || hz === 'rwy' ? 0 : hz === 'twy' ? 1 : 2;
    return now ? tier : tier < 2 ? 3 + tier : 5;
  };
  const items = list => {
    if (!WXHI || NTMORDER !== 'relevant') return list.map(item);
    const sorted = list.map((n, k) => ({ n, k, r: rank(n) })).sort((x, y) => x.r - y.r || x.k - y.k);
    const nodes = [];
    sorted.forEach((e, j) => {
      if (e.r === 5 && j > 0 && sorted[j - 1].r < 5) nodes.push(mk('div', 'ntmsep', 'The rest, as printed'));
      nodes.push(item(e.n));
    });
    return nodes;
  };
  const out = $('#wxOut');
  clear(out);
  if (a.metar.length) out.appendChild(block('METAR', '', pre(a.metar)));
  if (a.taf.length)   out.appendChild(block('TAF', tgtNote, tafPre(a.taf)));
  if (a.notams.length)
    out.appendChild(block('NOTAM', `${a.notams.length} items${tgtNote ? ' · ' + tgtNote : ''}`,
                          items(a.notams), true));
  if (a.co.length) out.appendChild(block('Company NOTAMs', '', items(a.co), true));
  if (!out.firstChild) out.appendChild(mk('p', 'disc', 'Nothing recorded for this aerodrome.'));
  document.querySelectorAll('#wxOut .ntms').forEach(scrollHint);
}
$('#wxApt').onchange = renderWx;

/* ================= in this package =================
   Everything the package carries beyond what the app sets out itself, so none
   of it goes unnoticed: the documents attached behind the OFP — mandatory reads
   by subject, anything else by the title on its first page — and the company
   notices that belong to no aerodrome (ADMIN, WAYPOINT, …), listed openly; the
   brief's own sections folded into a contents list beneath. A document or a
   section opens as printed, its own pages of the original PDF in the chart
   viewer; a company notice opens in the weather and NOTAMs card. All of it is
   found by the package's shape, so what the airline adds later is listed too. */
let PKG_OPEN = new Set(), PKG_OF = null;
function showPackage(r){
  if (r !== PKG_OF){ PKG_OF = r; PKG_OPEN = new Set(); }   // a new package starts folded
  const card = $('#c9'), out = $('#manOut');
  clear(out);
  const reads = (r && r.mandatoryReads) || [], atts = (r && r.attachments) || [];
  const sections = (r && r.sections) || [], total = (r && r.pageCount) || 0;
  const company = WX ? WX.airports.filter(a => a.group === 'company' && a.co.length) : [];
  const docs = reads.length + atts.length;
  card.classList.toggle('hide', !docs && !company.length && !sections.length);
  const notices = company.reduce((n, a) => n + a.co.length, 0);
  $('#manSum').textContent = [docs && `${docs} attached`, notices && `${notices} company NOTAM${notices > 1 ? 's' : ''}`]
    .filter(Boolean).join(' \u00b7 ');
  const pp = pages => { const a = pages[0] + 1, b = pages[pages.length - 1] + 1;
                        return pages.length > 1 ? `pp. ${a}\u2013${b}` : `p. ${a}`; };
  const row = (title, meta, go, onclick, cls) => {
    const b = mk('button', 'man' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.appendChild(mk('b', null, title));
    b.appendChild(mk('small', null, meta));
    b.appendChild(mk('span', 'go', go));
    b.onclick = onclick;
    return b;
  };
  // Each group folds to one line with its count, so the card stays short; a
  // group opened stays open while the same package is shown.
  const group = (key, title, count, cls) => {
    const det = mk('details', 'pkggrp' + (cls ? ' ' + cls : ''));
    det.open = PKG_OPEN.has(key);
    det.ontoggle = () => { det.open ? PKG_OPEN.add(key) : PKG_OPEN.delete(key); };
    const sum = mk('summary');
    sum.appendChild(mk('span', 'pkghd', title));
    sum.appendChild(mk('span', 'pkgn', String(count)));
    det.appendChild(sum);
    out.appendChild(det);
    return det;
  };
  if (docs){
    const g = group('docs', 'Attached \u2014 read before departure', docs, 'warn');
    for (const m of reads)
      g.appendChild(row(m.subject || 'MAN ' + m.man,
        ['Mandatory read', 'MAN ' + m.man, m.issue && 'issue ' + m.issue, m.rev && 'rev ' + m.rev, pp(m.pages)]
          .filter(Boolean).join(' · ') + (m.applic ? ' · for ' + m.applic : ''),
        'Open \u2197', () => openPages(m.pages, m.pages[0])));
    for (const d of atts)
      g.appendChild(row(d.title || 'Attached document', 'Attached document · ' + pp(d.pages),
        'Open \u2197', () => openPages(d.pages, d.pages[0])));
  }
  if (company.length){
    const g = group('co', 'Company NOTAMs for every flight', notices);
    for (const a of company)
      g.appendChild(row(a.icao, `${a.co.length} company NOTAM${a.co.length > 1 ? 's' : ''} · `
          + a.co.map(c => c.id).join(', '), 'View \u2193', () => {
        $('#wxApt').value = String(WX.airports.indexOf(a));
        renderWx();
        $('#c7').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 'co'));
  }
  if (sections.length){
    const det = group('toc', 'Briefing contents', sections.length);
    sections.forEach((sec, k) => {
      // The section's own pages: from where it starts to where the next begins.
      const end = k + 1 < sections.length ? Math.max(sec.page, sections[k + 1].page - 1)
                                          : Math.max(sec.page, total - 1);
      const pages = [];
      for (let n = sec.page; n <= end && pages.length < 40; n++) pages.push(n);
      const b = mk('button', 'toc');
      b.type = 'button';
      b.appendChild(mk('span', 'pg', 'p. ' + (sec.page + 1)));
      b.appendChild(document.createTextNode(sec.title));
      b.onclick = () => openPages(pages, sec.page);
      det.appendChild(b);
    });
  }
}

/* ================= chart viewer =================
   Decoding a 1800x1451 bitmap is not free, so it happens when the crew asks for
   the page and the object URL is kept for the rest of the session. */
// The sheets on show: the charts, or the original pages of a mandatory read
// opened from one of its page links.
let CHARTS = [], SHEETS = [], chartAt = 0;
function showCharts(list){
  for (const c of CHARTS) if (c.url) URL.revokeObjectURL(c.url);
  CHARTS = (list || []).map(c => ({ ...c, url: null }));
  chartAt = 0;
  $('#chartInfo').textContent = CHARTS.length
    ? `${CHARTS.length} full-page charts in this package — wind components, tropopause and significant weather.`
    : '';
  $('#c8').classList.toggle('hide', !CHARTS.length);
}

async function paintChart(){
  const c = SHEETS[chartAt];
  if (!c) return;
  $('#chartTitle').textContent = c.orig
    ? `Page ${c.page + 1} of the PDF` + (SHEETS.length > 1 ? `  ·  ${chartAt + 1} of ${SHEETS.length}` : '')
    : `Chart ${chartAt + 1} of ${SHEETS.length}  ·  page ${c.page + 1}`;
  $('#chartPrev').disabled = chartAt === 0;
  $('#chartNext').disabled = chartAt === SHEETS.length - 1;
  const box = $('#chartBox');
  const only = node => { clear(box); box.appendChild(node); };
  if (!c.url){
    only(mk('p', 'disc', 'Decoding…'));
    try {
      await ensureRaw();
      const doc = ensureDoc();
      c.url = c.orig
        ? URL.createObjectURL(new Blob([PDFMini.pagePdf(doc, c.page)], { type: 'application/pdf' }))
        : await chartUrl(doc, doc.pages()[c.page], c.key);
    }
    catch (e){ only(mk('p', 'disc', 'Could not read this page: ' + e.message)); return; }
    if (SHEETS[chartAt] !== c) return;              // paged on while decoding
  }
  const img = document.createElement('img');
  img.src = c.url;                                  // a blob: URL this app made itself
  img.alt = c.orig ? `Page ${c.page + 1}` : `Chart on page ${c.page + 1}`;
  // An original page is a one-page PDF, which Safari draws as a picture like any
  // other, at its size in points; it is laid out at twice that so there is
  // detail left to zoom into. Where a browser cannot draw a PDF as a picture,
  // the page is offered to its own PDF viewer instead.
  if (c.orig){
    img.dataset.k = '2';
    img.className = 'orig';
    img.onerror = () => {
      const msgP = mk('p', 'disc', 'This browser cannot show a PDF page here. ');
      const a = mk('a', null, `Open page ${c.page + 1} in its PDF viewer`);
      a.href = c.url; a.target = '_blank'; a.rel = 'noopener';
      msgP.appendChild(a);
      only(msgP);
    };
  }
  only(img);
  chartZoomW = null;
  box.classList.remove('zoom');
  img.style.width = '';
  img.onload = () => { img.style.width = chartFitWidth(img); scrollHint(box); };
  $('#chartZoom').textContent = 'Zoom';
  box.scrollTop = box.scrollLeft = 0;
}

/* ---- pinch-to-zoom, the same gesture Journey Log's sheet viewer uses ----
   The page itself is held at one scale (maximum-scale=1 in the viewport
   meta), so a chart pinch is caught here and turned into the image's own
   size rather than competing with a native page-zoom. `chartZoomW` is the
   image's explicit pixel width once zoomed past fit; `null` means fit,
   the plain CSS default (.chartbox img{max-width:100%...}). */
const CHART_ZOOM_MIN = 0.3, CHART_ZOOM_MAX = 6;   // multiples of the image's natural width
let chartZoomW = null, chartPinch = null, chartLastTap = 0;
const chartImg = () => document.querySelector('#chartBox img');
// The width an image counts as at 1:1 — twice its points for an original page.
const chartNatural = img => img.naturalWidth * (+img.dataset.k || 1);
// Fit is the CSS default for a chart; an original page is set to fill the box
// (up to twice its points) rather than sit at its small size in points.
const chartFitWidth = img => (+img.dataset.k || 1) === 1 ? ''
  : Math.min($('#chartBox').clientWidth || Infinity, chartNatural(img)) + 'px';
function chartScaleW(){
  const img = chartImg();
  if (!img) return 0;
  return chartZoomW != null ? chartZoomW : (img.getBoundingClientRect().width || img.naturalWidth);
}
function setChartZoom(w, anchor){
  const img = chartImg(), box = $('#chartBox');
  if (!img || !img.naturalWidth) return;
  const before = chartScaleW();
  if (w == null) chartZoomW = null;
  else {
    const min = chartNatural(img) * CHART_ZOOM_MIN, max = chartNatural(img) * CHART_ZOOM_MAX;
    chartZoomW = Math.min(max, Math.max(min, w));
  }
  box.classList.toggle('zoom', chartZoomW != null);
  img.style.width = chartZoomW != null ? chartZoomW + 'px' : chartFitWidth(img);
  $('#chartZoom').textContent = chartZoomW != null ? 'Fit' : 'Zoom';
  if (anchor){
    // hold the point under the fingers still while the scale changes around it
    const k = chartScaleW() / before;
    box.scrollLeft = (box.scrollLeft + anchor.x) * k - anchor.x;
    box.scrollTop  = (box.scrollTop  + anchor.y) * k - anchor.y;
  }
}
const chartGap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const chartAnchor = t => {
  const box = $('#chartBox'), r = box.getBoundingClientRect();
  return { x: (t[0].clientX + t[1].clientX) / 2 - r.left + box.scrollLeft,
           y: (t[0].clientY + t[1].clientY) / 2 - r.top + box.scrollTop };
};
$('#chartBox').addEventListener('touchstart', e => {
  if (e.touches.length !== 2){ chartPinch = null; return; }
  const t = [e.touches[0], e.touches[1]];
  chartPinch = { d: chartGap(t) || 1, w: chartScaleW() };
}, { passive: true });
$('#chartBox').addEventListener('touchmove', e => {
  if (!chartPinch || e.touches.length !== 2) return;
  e.preventDefault();                      // ours to handle, not the scroller's
  const t = [e.touches[0], e.touches[1]];
  setChartZoom(chartPinch.w * chartGap(t) / chartPinch.d, chartAnchor(t));
}, { passive: false });
['touchend', 'touchcancel'].forEach(ev =>
  $('#chartBox').addEventListener(ev, () => { chartPinch = null; }, { passive: true }));
// A trackpad pinch arrives as a wheel with ctrl held; so does ⌘+scroll.
$('#chartBox').addEventListener('wheel', e => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const box = $('#chartBox'), r = box.getBoundingClientRect();
  setChartZoom(chartScaleW() * (1 - e.deltaY / 300),
    { x: e.clientX - r.left + box.scrollLeft, y: e.clientY - r.top + box.scrollTop });
}, { passive: false });
// Two taps on the chart reset it to fit, the way Journey Log's sheet does.
$('#chartBox').addEventListener('touchend', e => {
  if (e.touches.length || e.changedTouches.length !== 1) return;
  const now = Date.now();
  if (now - chartLastTap < 320){ setChartZoom(null); chartLastTap = 0; } else chartLastTap = now;
}, { passive: true });
// A decoded chart is a full-size bitmap — 1800 x 1451 is some ten megabytes
// once drawn — so none is kept once the viewer closes: they are decoded again
// the next time it opens. Memory the page holds on to while the crew is in
// another app is what gets it unloaded.
// An original page is a copy of the whole file with one page made its own, so
// it goes the same way.
const openCharts = (on, list, at) => {
  $('#charts').classList.toggle('hide', !on);
  document.body.style.overflow = on ? 'hidden' : '';
  if (on){
    if (list){ SHEETS = list; chartAt = Math.max(0, at || 0); }
    else { if (SHEETS !== CHARTS) chartAt = 0; SHEETS = CHARTS; }
    paintChart();
    return;
  }
  clear($('#chartBox'));
  for (const c of [...CHARTS, ...SHEETS]) if (c.url){ URL.revokeObjectURL(c.url); c.url = null; }
};
// A mandatory read's page link: that page, with the rest of the document's
// pages either side of it for Prev and Next.
const openPages = (pages, at) =>
  openCharts(true, pages.map(page => ({ page, orig: true, url: null })), pages.indexOf(at));
$('#chartOpen').onclick = () => openCharts(true);
$('#chartClose').onclick = () => openCharts(false);
$('#charts').onclick = e => { if (e.target === $('#charts')) openCharts(false); };
$('#chartPrev').onclick = () => { if (chartAt > 0){ chartAt--; paintChart(); } };
$('#chartNext').onclick = () => { if (chartAt < SHEETS.length - 1){ chartAt++; paintChart(); } };
$('#chartZoom').onclick = () => {
  const img = chartImg();
  setChartZoom(chartZoomW == null && img ? chartNatural(img) : null);
  scrollHint($('#chartBox'));
};

$('#fplCopy').onclick = async e => {
  e.stopPropagation();   // sits inside the header the click also toggles
  if (!ICAO) return;
  const btn = $('#fplCopy'), txt = ICAO.oneLine;
  let ok = false;
  try { await navigator.clipboard.writeText(txt); ok = true; } catch(e){}
  if (!ok) try {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    ok = document.execCommand('copy'); ta.remove();
  } catch(e){}
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
};

/* ================= PDF parsing ================= */
function courierName(doc, page){
  const fonts = doc.get(page.Resources && page.Resources.Font);
  if (!fonts) return null;
  for (const k in fonts){
    const fd = doc.get(fonts[k]);
    if (fd && fd.BaseFont && /^Courier$/i.test(fd.BaseFont.name)) return k;
  }
  return null;
}
function tokenize(chars, cw){
  const t = []; let cur = '', prev = null;
  for (const c of chars){
    if (prev !== null && c.x - prev > cw * 1.5){ if (cur) t.push(cur); cur = ''; }
    cur += c.ch; prev = c.x;
  }
  if (cur) t.push(cur);
  return t;
}
function tokensX(chars, cw){
  const t = []; let cur = '', x0 = 0, prev = null;
  for (const c of chars){
    if (prev !== null && c.x - prev > cw * 1.5){ if (cur) t.push({ t: cur, x: x0, x1: prev + cw }); cur = ''; }
    if (!cur) x0 = c.x;
    cur += c.ch; prev = c.x;
  }
  if (cur) t.push({ t: cur, x: x0, x1: prev + cw });
  return t;
}
// field label: words before the dots, numbers dropped, after the last colon
function labelOf(tokens){
  const out = [];
  for (let i = tokens.length - 1; i >= 0 && out.length < 4; i--){
    if (/^[\d.,%/+-]+$/.test(tokens[i])) break;
    out.unshift(tokens[i]);
  }
  let ci = -1;
  out.forEach((s, k) => { if (/:$/.test(s)) ci = k; });
  const tail = (ci >= 0 && ci < out.length - 1) ? out.slice(ci + 1) : out;
  return tail.join(' ').replace(/[:\-]+$/, '').trim();
}
// blank document fields: runs of 5+ consecutive dots
function dotFields(chars, cw){
  const out = []; let i = 0, lastEnd = 0;
  while (i < chars.length){
    if (chars[i].ch !== '.'){ i++; continue; }
    let j = i;
    while (j + 1 < chars.length && chars[j + 1].ch === '.' &&
           Math.abs(chars[j + 1].x - chars[j].x - cw) < 0.6) j++;
    const n = j - i + 1;
    if (n >= 5){
      const tk = tokenize(chars.slice(lastEnd, i), cw);
      out.push({ x: chars[i].x, n, label: labelOf(tk), pre: tk });
      lastEnd = j + 1;
    }
    i = j + 1;
  }
  if (out.length > 1 && out[0].pre.length > 1) out.rowLabel = labelOf(out[0].pre.slice(0, -1));
  return out;
}

// spread a value across the segments of one field, breaking on spaces
function layout(value, segs){
  const out = []; let rest = value;
  segs.forEach((s, k) => {
    if (!rest){ out.push(''); return; }
    if (rest.length <= s.n || k === segs.length - 1){ out.push(rest.slice(0, s.n)); rest = rest.slice(s.n); return; }
    let cut = s.n;
    const sp = rest.lastIndexOf(' ', s.n);
    if (sp > s.n * 0.4) cut = sp;
    out.push(rest.slice(0, cut).replace(/\s+$/, ''));
    rest = rest.slice(cut).replace(/^\s+/, '');
  });
  return out;
}

/* Free-text blanks are often shorter than the room actually available: give them
   whatever is empty to the right, and a second line below when that is free too. */
function growFields(fields, raw, page0){
  if (!fields.length || !page0.length) return;
  const cw = raw[0].cw;
  const RIGHT = Math.max(...raw.map(r => r.x + r.n * cw));        // right edge the form itself uses
  const bases = [...new Set(page0.map(l => l.base))].sort((a, b) => b - a);
  let lineH = 12.05;
  for (let i = 1; i < bases.length; i++){
    const d = bases[i - 1] - bases[i];
    if (d > 6 && d < lineH + 0.01) lineH = d;
  }
  const lineAt = y => page0.find(l => Math.abs(l.base - y) < 1);
  const busy = new Set(raw.map(r => Math.round(r.base)));         // lines already holding blanks
  const snap = x => 30 + Math.ceil((x - 30) / cw - 0.001) * cw;

  for (const f of fields){
    if (f.n < 12) continue;                                       // leave short numeric boxes alone
    const seg = f.segs[f.segs.length - 1];
    const line = lineAt(seg.base);

    // 1) nothing to the right on its own line -> take that room
    const end = seg.x + seg.n * cw;
    if (line && end >= line.maxX - 0.5){
      const grow = Math.floor((RIGHT - end) / cw + 0.001);
      if (grow > 0){ seg.n += grow; f.n += grow; }
    }
    // 2) the line below is free -> continue there
    const nb = seg.base - lineH;
    if (busy.has(Math.round(nb))) continue;
    const bl = lineAt(nb);
    const startX = snap(bl ? bl.maxX + 2 * cw : 30);
    const room = Math.floor((RIGHT - startX) / cw + 0.001);
    if (room < 12) continue;
    f.segs.push({ page: seg.page, base: nb, x: startX, n: room,
                  size: seg.size, cw, font: seg.font });
    f.n += room;
    busy.add(Math.round(nb));
  }
}

/* The ICAO plan is printed between two markers and often breaks across a page,
   with headers and footers landing in the middle. Stitch it back into one text. */
function icaoPlan(lines){
  const s = lines.findIndex(l => /START OF ICAO FLIGHT PLAN/i.test(l.text));
  const e = lines.findIndex(l => /END OF ICAO FLIGHT PLAN/i.test(l.text));
  if (s < 0 || e <= s) return null;
  const slice = lines.slice(s + 1, e);
  const pages = [...new Set(slice.map(l => l.page + 1))];
  const body = slice.map(l => l.text.trim())
    .filter(t => t && !/^AIR ASTANA BRIEF/i.test(t) && !/^PAGE \d+ OF \d+$/i.test(t));
  if (!body.length) return null;
  const fieldsOut = [];                       // a line starting with '-' opens a new ICAO field
  for (const t of body){
    if (fieldsOut.length && !t.startsWith('-')) fieldsOut[fieldsOut.length - 1] += ' ' + t;
    else fieldsOut.push(t);
  }
  return { lines: fieldsOut, oneLine: fieldsOut.join(''), pages,
           split: pages.length > 1 };
}

/* ---- chart pages -------------------------------------------------------------
   The wind-component and significant-weather charts are the only pages in the
   package whose whole content is a single large picture: no body text, one image
   XObject. Scanned paperwork at the back carries three layers and is left out. */
function chartPage(doc, page, i, textCount, out){
  if (textCount > 4) return;                       // more than a header and footer
  const res = page.Resources;
  if (!res) return;
  const xo = doc.get(res.XObject);
  if (!xo) return;
  const keys = Object.keys(xo);
  if (keys.length !== 1) return;
  const o = doc.get(xo[keys[0]]);
  const d = o && o.dict;
  if (!d || (doc.get(d.Subtype) || {}).name !== 'Image') return;
  const w = doc.get(d.Width), h = doc.get(d.Height);
  if (!(w >= 600 && h >= 400)) return;             // not a logo or a rule
  // A chart is decoded into a canvas of w x h pixels — four bytes each, twice
  // over while the ImageData is copied in. Past the cap it is not offered at
  // all, rather than offered and then failing on the tablet that opened it.
  if (!chartFits(w, h)) return;
  out.push({ page: i, key: keys[0], w, h });
}

// What this app is willing to decode into a canvas. 8000 x 8000 is well past
// any briefing chart and still inside every mobile browser's own canvas cap.
const CHART_MAX_SIDE = 8000, CHART_MAX_PIXELS = 40e6;
const chartFits = (w, h) =>
  Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
  && w <= CHART_MAX_SIDE && h <= CHART_MAX_SIDE && w * h <= CHART_MAX_PIXELS;

// Decode one chart to a blob URL. Handles the two encodings these packages use:
// a raw RGB or palette bitmap under FlateDecode, and a plain JPEG under DCTDecode.
async function chartUrl(doc, page, key){
  const o = doc.get(doc.get(page.Resources.XObject)[key]), d = o.dict;
  const f = doc.get(d.Filter), fn = (Array.isArray(f) ? f[0] : f) || {};
  const w = doc.get(d.Width), h = doc.get(d.Height);
  if (!chartFits(w, h)) throw new Error(`chart is too large to decode (${w}\u00d7${h})`);
  if (fn.name === 'DCTDecode')
    return URL.createObjectURL(new Blob([doc.bytes.subarray(o.start, o.start + o.length)],
                                        { type: 'image/jpeg' }));
  if (fn.name !== 'FlateDecode' && fn.name !== 'Fl')
    throw new Error('unsupported chart encoding: ' + fn.name);

  const data = await doc.stream(o);
  const cs = doc.get(d.ColorSpace);
  const indexed = Array.isArray(cs) && cs[0] && cs[0].name === 'Indexed';
  let pal = null;
  if (indexed){
    const lut = cs[3];
    pal = lut && typeof lut.text === 'string'
        ? Uint8Array.from(lut.text, c => c.charCodeAt(0) & 255)
        : await doc.stream(doc.get(lut));
  } else if (!(cs && cs.name === 'DeviceRGB')){
    throw new Error('unsupported chart colour space');
  }
  // A stream shorter than the bitmap it claims to be would otherwise read as
  // undefined and paint the remainder of the chart black without saying so.
  const need = indexed ? w * h : w * h * 3;
  if (data.length < need)
    throw new Error('chart data is short: ' + data.length + ' of ' + need + ' bytes');
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h);
  for (let i = 0, n = w * h; i < n; i++){
    const s = indexed ? data[i] * 3 : i * 3;
    const src = indexed ? pal : data;
    img.data[i * 4] = src[s]; img.data[i * 4 + 1] = src[s + 1];
    img.data[i * 4 + 2] = src[s + 2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  cv.width = cv.height = 0;                        // release the backing store
  return URL.createObjectURL(blob);
}

/* ---- OFP identity and briefing sections ---- */
const CHROME = t => /^AIR ASTANA BRIEF/i.test(t) || /^PAGE \d+ OF \d+$/i.test(t);

// Aerodromes and areas named by the ICAO flight plan: field 13 is departure,
// field 16 destination + alternates, field 18 carries EET/ (the FIRs crossed)
// and RALT/ (en-route alternates).
function routeAirports(icao){
  const role = new Map(), fir = new Set();
  if (!icao) return { role, fir };
  const dep = icao.lines.find(l => /^-[A-Z]{4}\d{4}$/.test(l.trim()));
  if (dep) role.set(dep.trim().slice(1, 5), 'departure');
  const dst = icao.lines.find(l => /^-[A-Z]{4}\d{4}(\s+[A-Z]{4})*\s*$/.test(l) && l !== dep);
  if (dst){
    const codes = dst.trim().slice(1).split(/\s+/);
    role.set(codes[0].slice(0, 4), 'destination');
    for (const c of codes.slice(1)) if (/^[A-Z]{4}$/.test(c) && !role.has(c)) role.set(c, 'alternate');
  }
  const all = icao.lines.join(' ');
  const eet = all.match(/\bEET\/((?:[A-Z]{4}\d{4}\s*)+)/);
  if (eet) for (const m of eet[1].matchAll(/([A-Z]{4})\d{4}/g)) fir.add(m[1]);
  const ralt = all.match(/\bRALT\/([A-Z]{4}(?:\s+[A-Z]{4})*)/);
  if (ralt) for (const c of ralt[1].split(/\s+/)) if (!role.has(c)) role.set(c, 'en-route alternate');
  return { role, fir };
}

// OFP identity, read from the first page. Air Astana prints it as
// "ROUTE ID: ALAICN01  GENERATED: 13/08/2026 15:26 GMT  --- REQUEST # 83104 ---".
function ofpIdent(lines){
  const page1 = lines.filter(l => l.page === 0 && !CHROME(l.text)).map(l => l.text.trim());
  let route = null, req = null, issued = null;
  const FALLBACK = [
    /\bOFP\s*(?:NO|NR|NUM(?:BER)?|#)?\.?\s*:?\s*([A-Z0-9][A-Z0-9\-\/]{0,14})\b/i,
    /\bFLIGHT\s+PLAN\s+(?:NO|NR|NUMBER)\.?\s*:?\s*([A-Z0-9][A-Z0-9\-\/]{0,14})\b/i,
  ];
  for (const t of page1){
    let m;
    if (!route && (m = t.match(/\bROUTE\s*ID\s*:\s*(\S+)/i))) route = m[1];
    if (!req   && (m = t.match(/\bREQUEST\s*#?\s*(\d+)/i))) req = m[1];
    if (!issued && (m = t.match(/\bGENERATED\s*:\s*(\S+)\s+(\d{1,2}:\d{2})/i)))
      issued = m[1] + ' ' + m[2] + 'Z';
    if (!req) for (const re of FALLBACK){ const f = t.match(re); if (f){ req = f[1]; break; } }
  }
  return (route || req || issued) ? { route, req, issued } : null;
}

// The weights the crew checks at a glance, from page 1:
// "TOW 145979 LW 122928 ZFW 116632 PLD 22500 BLKF 29647 DOI 46.59",
// plus the cost index printed in the SPEED column of the flight row.
// Each label is anchored to a word boundary so MTOW, MLW and MPLD on the line
// above cannot be mistaken for the planned figures.
function keyFigures(lines){
  const page1 = lines.filter(l => l.page === 0 && !CHROME(l.text)).map(l => l.text.trim());
  const out = {};
  for (const t of page1){
    for (const k of ['TOW', 'LW', 'ZFW', 'PLD', 'BLKF']){
      if (out[k]) continue;
      const m = t.match(new RegExp('(?:^|\\s)' + k + '\\s+(\\d{3,7})(?:\\s|$)'));
      if (m) out[k] = m[1];
    }
    if (!out.CI){ const m = t.match(/\bCI(\d{2,3})\b/); if (m) out.CI = 'CI' + m[1]; }
  }
  return Object.keys(out).length ? out : null;
}

/* ---- METAR / TAF / NOTAM ----------------------------------------------------
   Every report and NOTAM item in this package names its own aerodrome, so the
   grouping keys off the item lines themselves and never off the page headings.
   Headings are used only to end the item above them and to label the aerodrome. */
// The raw bulletin at the back of the package runs the keyword into the code
// ("SPECIZLIC"), exactly as it does for NOTAMs, hence \s* rather than \s+.
const RE_METAR  = /^(?:METAR|SPECI)(?:\s+(?:COR|AMD))?\s*([A-Z]{4})\s+\d{6}Z/;
const RE_TAF    = /^TAF(?:\s+(?:AMD|COR))?\s*([A-Z]{4})\s+\d{6}Z/;
// "- UAAA A3725/26 30JUN0500-30SEP0500", the run-together "NOTAMUAAA A4947/26 ...",
// and "NEW  OAKN G0348/26 ..." — a NOTAM issued since the last briefing, flagged
// in the margin where the others carry their dash. Missing that last one ran each
// new NOTAM, and the subject line above it, into the end of the one before.
// A NOTAM for more than one place names each, as item A) does: "NOTAMOPKR OPLR
// A0590/26 ..." is both Pakistani FIRs, "- UCFM UCFO A0110/26" the FIR and the
// aerodrome, and it is listed under each.
// The validity that follows comes in half a dozen shapes — PERM, a trailing EST,
// and a spanning year that may sit against either date — so it is captured whole
// and split on its first hyphen rather than enumerated.
const RE_NTM    = /^(?:-\s*|NOTAM\s*|(NEW)\s+)([A-Z]{4}(?:\s+[A-Z]{4})*)\s+([A-Z]\d{3,4}\/\d{2})\s+((?:\d{2}[A-Z]{3}\d{4}|WIE)\b[^]*?)\s*$/;
// The same flag on a NOTAM whose header has no room for it is on its first line
// instead: "NEW   NDB HRT FREQ 412KHZ U/S", out in the margin with the headers
// where the NOTAM's own text is indented — which is how it is told from a NOTAM
// that simply says "NEW WPT ... ESTABLISHED". It is the briefing's mark, not the
// NOTAM's words, so it is shown as a tag and kept out of the text.
const RE_NEWMARK = /^NEW\s+/;

function validity(s){
  const i = s.indexOf('-');
  if (i < 0) return null;
  const cut = t => ({ est: /\bEST\b/.test(t), t: t.replace(/\s*\bEST\b/g, '').trim() });
  const a = cut(s.slice(0, i)), b = cut(s.slice(i + 1));
  return { from: a.t, to: b.t, est: a.est || b.est };
}
// "UAAA-00001 Oper: Y 28MAY25/0432", the route form "UAAA-RKSI-00002 Oper: ...",
// and every other category's own: "ADMIN-00001", "RUDEK-00001" (a waypoint),
// "EI-KEB-00001" (the aircraft).
const RE_CONTM  = /^([A-Z0-9]+(?:-[A-Z0-9]+)*?)-(\d{4,6})\s+Oper:/;
// The company NOTAMs come in categories, each under its own heading: STATION
// (and under it each aerodrome's own "OMDB COMPANY NOTAMS"), ROUTE, FIR, ADMIN,
// RELEASE, the registration, EQUIP, FLTNUM, AIRWAY, WAYPOINT, GEOGRAPHIC AREA —
// a ": NIL" one empty. Only the station ones belong to an aerodrome; the rest
// were dropped for want of one, and they are where the airline puts what
// applies to every flight: the EFB versions, the dispatch numbers, an uplift
// limit, an oxygen-route procedure. Each category is listed on its own now, and
// one the airline adds later is picked up by its heading like the others.
const RE_COCAT  = /^(.+?) COMPANY NOTAMS(?::\s*NIL)?$/;
const RE_VALID  = /^VALID FROM:\s*(\S+)\s+TO:\s*(\S+)/;
const RE_APT    = /^([A-Z]{4})\s+([A-Z]{3})\s+RWY/;          // "UAAA ALA RWY05L 4500M ..."
const RE_ROLE   = /^(DEPARTURE|ARRIVAL|OTHER):\s*(.+)$/;
const RE_CONHD  = /\bCOMPANY NOTAMS\b/;

function weatherNotams(lines, icao){
  const { role, fir } = routeAirports(icao);
  const by = new Map(), named = new Set();
  const at = code => {
    if (!by.has(code)) by.set(code, { icao: code, iata: null, name: null,
                                      role: role.get(code) || null,
                                      metar: [], taf: [], notams: [], co: [] });
    return by.get(code);
  };
  const kept = lines.filter(l => l.text.trim() && !CHROME(l.text.trim()));
  const src = kept.map(l => l.text.trim()), xs = kept.map(l => l.x);

  let open = null, pending = null, subject = null, coCat = null;
  const close = () => {
    if (!open) return;
    const body = open.buf.join(' ').replace(/\s+/g, ' ').trim();
    if (body || open.kind === 'notams' || open.kind === 'co'){
      if (open.kind === 'notams')
        for (const c of open.codes)
          at(c).notams.push({ id: open.id, from: open.from, to: open.to, est: open.est,
                              subject: open.subject, text: body, fresh: open.fresh });
      else if (open.kind === 'co')
        for (const c of open.codes)
          at(c).co.push({ id: open.id, from: open.from, to: open.to, text: body });
      else at(open.code)[open.kind].push(body.replace(/\s*=$/, ''));   // bulletin terminator
    }
    open = null;
  };

  for (let i = 0; i < src.length; i++){
    const t = src[i];
    let m;

    // Headings: they close whatever is open and never become part of it.
    if ((m = t.match(RE_ROLE))){
      close(); subject = null;
      // "OTHER:" names an aerodrome without giving it a part in this flight.
      pending = { role: m[1] === 'OTHER' ? null : m[1].toLowerCase(), name: m[2].trim() };
      continue;
    }
    if ((m = t.match(RE_APT))){
      close(); subject = null;
      const a = at(m[1]);
      a.iata = m[2]; named.add(m[1]);
      if (pending){ a.name = pending.name; if (!a.role) a.role = pending.role; pending = null; }
      continue;
    }
    if ((m = t.match(RE_COCAT))){
      close(); subject = null;
      // An aerodrome's own heading inside STATION keeps the category.
      if (!(coCat === 'STATION' && /^[A-Z]{4}$/.test(m[1]))) coCat = m[1].trim();
      continue;
    }
    if (RE_CONHD.test(t)){ close(); subject = null; continue; }

    if ((m = t.match(RE_METAR))){ close(); open = { kind: 'metar', code: m[1], buf: [t] }; continue; }
    if ((m = t.match(RE_TAF)))  { close(); open = { kind: 'taf',   code: m[1], buf: [t] }; continue; }

    if ((m = t.match(RE_NTM))){
      const v = validity(m[4]);
      if (v){
        close();
        open = { kind: 'notams', codes: [...new Set(m[2].split(/\s+/))], id: m[3], ...v, subject, fresh: !!m[1],
                 x: xs[i], buf: [] };
        continue;
      }
    }
    if ((m = t.match(RE_CONTM))){
      close();
      // A station item goes to its aerodrome, and a route one (UAAA-RKSI-00002)
      // to both ends of the leg; every other category's to that category.
      const parts = m[1].split('-');
      const aerodromes = (!coCat || coCat === 'STATION' || coCat === 'ROUTE' || coCat === 'FIR')
        && parts.length <= 2 && parts.every(x => /^[A-Z]{4}$/.test(x));
      const codes = aerodromes ? parts : ['CO:' + (coCat || 'COMPANY')];
      open = { kind: 'co', codes, id: m[0].split(/\s+/)[0], from: null, to: null, buf: [] };
      continue;
    }
    if (open && open.kind === 'co' && !open.buf.length && (m = t.match(RE_VALID))){
      open.from = m[1]; open.to = m[2]; continue;
    }

    // The briefing's own divider between groups of NOTAMs ("..D..") and the
    // heading of each FIR's ("Fir: OPKR Region: KARACHI") belong to neither side.
    if (/^\.+[A-Z]?\.+$/.test(t) || /^Fir:\s*[A-Z]{4}\b/.test(t)){ close(); subject = null; continue; }
    // A bare short line directly above a NOTAM item is that item's subject
    // ("ILS III", "APCH LGT"), not a continuation of the item above it.
    if (t.length <= 40 && !/[.,:]$/.test(t) && RE_NTM.test(src[i + 1] || '')){
      close(); subject = t; continue;
    }
    if (open && open.kind === 'notams' && !open.buf.length && RE_NEWMARK.test(t)
        && xs[i] != null && open.x != null && xs[i] < open.x + 8){
      open.fresh = true;
      open.buf.push(t.replace(RE_NEWMARK, ''));
      continue;
    }
    if (open) open.buf.push(t);
  }
  close();

  const rank = { departure: 0, arrival: 1, destination: 1, alternate: 2, 'en-route alternate': 3 };
  // "Areas" are the FIRs the plan crosses that are not aerodromes in their own right.
  const group = a => a.icao.startsWith('CO:') ? 'company'
                   : a.role ? 'flight'
                   : (fir.has(a.icao) && !named.has(a.icao)) ? 'fir'
                   : 'other';
  const airports = [...by.values()]
    .filter(a => a.metar.length || a.taf.length || a.notams.length || a.co.length)
    .map(a => a.icao.startsWith('CO:')
      ? { ...a, icao: a.icao.slice(3), name: 'company notices', group: 'company' }
      : { ...a, group: group(a) })
    .sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.icao.localeCompare(b.icao));
  return { airports };
}

async function parse(buf){
  // One mark per reading of a package, so how often one is read again can be
  // seen from outside — a reopened flight is meant to need none.
  performance.mark('ofp:parse');
  const doc = new PDFMini.Doc(new Uint8Array(buf));
  const pages = doc.pages();
  const dotRows = [], headers = [], rawFields = [], page0 = [], allLines = [], charts = [], openQ = [];
  const manPages = [], pinfo = [];
  // The OFP's own WIND column, found by its heading and carried from page to
  // page: the columns stand at the same x throughout the waypoint table.
  let windSpan = null;
  let anchor = 0, fpl = null;

  for (let p = 0; p < pages.length; p++){
    const items = PDFMini.textItems(await doc.content(pages[p]));
    pages[p].openQ = openQ[p] = items.openQ;   // for the overlay to close before it draws
    const font = courierName(doc, pages[p]);
    chartPage(doc, pages[p], p, items.length, charts);
    // A mandatory read is set in a proportional font at a size the plan's own
    // tables never use, so the lines below never collect it; it is read on a
    // path of its own (manPage, in ofp-core.js).
    const man = manPage(items, p);
    if (man) manPages.push(man);
    // What kind of page this is in the package: the brief's own, or attached.
    {
      const mb = pages[p].MediaBox || [0, 0, 612, 792];
      const W = Math.round(Math.abs(mb[2] - mb[0])), H = Math.round(Math.abs(mb[3] - mb[1]));
      const brief = briefPage(items);
      pinfo.push({ brief, size: W + 'x' + H, title: brief ? null : attachmentTitle(items, H) });
    }
    const byLine = new Map();
    for (const it of items){
      if (it.size < 9 || it.size > 13) continue;
      const key = Math.round(it.y * 2) / 2;
      if (!byLine.has(key)) byLine.set(key, []);
      const arr = byLine.get(key);
      for (let i = 0; i < it.str.length; i++){
        const ch = it.str[i];
        if (ch === ' ') continue;
        arr.push({ ch, x: it.x + i * it.cw, base: it.y, size: it.size, cw: it.cw });
      }
    }
    const windHeads = [], pageRows = [];
    for (const [, chars] of byLine){
      chars.sort((a, b) => a.x - b.x);
      const last = chars[chars.length - 1];
      if (!last) continue;
      const cw = last.cw;
      const wh = tokensX(chars, cw).find(t => t.t === 'WIND');
      if (wh) windHeads.push({ base: last.base, x: wh.x, x1: wh.x1 });

      if (p === 0){
        page0.push({ base: last.base, chars, cw, maxX: last.x + cw,
                     size: last.size, dots: chars.some(c => c.ch === '.') });
        const runs = dotFields(chars, cw);
        runs.forEach((f, k) => rawFields.push({ page: p, base: last.base, size: last.size, cw, font,
          x: f.x, n: f.n, label: f.label, rowLabel: k === 0 ? (runs.rowLabel || '') : '',
          // The form prints the planned block fuel just left of the PIC BLOCK blank
          // ("BLOCK FUEL 06.49 29647 PIC BLOCK: ......"). Kept for reference only.
          // The whole-number test skips the block time, which carries a dot.
          ref: /^PIC BLOCK$/i.test(f.label)
             ? (f.pre.filter(t => /^\d{3,6}$/.test(t)).pop() || null) : null }));
      }
      const tk = tokenize(chars, cw);
      allLines.push({ page: p, base: last.base, x: chars[0].x, text: tk.join(' ') });
      if (tk[tk.length - 1] === 'ATO' && last.x > 460 && last.x < 540){
        headers.push({ page: p, base: last.base, size: last.size, cw, font });
        continue;
      }
      const dots = chars.filter(c => c.ch === '.' && c.x > 440 && c.x < 540);
      if (dots.length !== 4) continue;
      let ok = true;
      for (let i = 1; i < 4; i++) if (Math.abs(dots[i].x - dots[0].x - cw * i) > 0.8) ok = false;
      if (!ok) continue;
      anchor = Math.max(anchor, dots[0].x + 4 * cw);
      pageRows.push(dotRows.length);
      dotRows.push({ page: p, base: dots[0].base, size: dots[0].size, cw, x: dots[0].x, font,
                     tx: tokensX(chars.filter(c => c.x < dots[0].x - 3), cw),
                     tok: tokenize(chars.filter(c => c.x < dots[0].x - 3), cw) });
    }

    /* The planned wind: what the waypoint's upper line prints under the WIND
       heading — "33016", direction and speed run together. The heading is the
       one standing on the table's own header, at or just above its ATO line;
       the word anywhere else on the page (a NOTAM, a weather page) is not it.
       The actual is printed on the blank line above the planned figure, so the
       row also records whether that line really is blank there, for the wind
       and a temperature after it. */
    const head = windHeads.find(w => headers.some(h => h.page === p
      && w.base - h.base >= 0 && w.base - h.base < 16));
    if (head) windSpan = head;
    if (windSpan){
      const pageChars = [...byLine.values()].flat();
      for (const k of pageRows){
        const row = dotRows[k], cw = row.cw;
        let best = null, bd = 1e9;
        for (const t of row.tx){
          const ov = Math.min(t.x1, windSpan.x1) - Math.max(t.x, windSpan.x);
          if (ov <= Math.min(t.x1 - t.x, windSpan.x1 - windSpan.x) * 0.25) continue;
          const d = Math.abs((t.x + t.x1) / 2 - (windSpan.x + windSpan.x1) / 2);
          if (d < bd){ bd = d; best = t; }
        }
        if (!best || !/^\d{5,6}$/.test(best.t)) continue;
        row.wind = best.t; row.wx = best.x;
        const above = row.base + 12, from = best.x - cw, to = best.x + 11 * cw;
        row.wfree = !pageChars.some(c => Math.abs(c.base - above) < 4 && c.x >= from && c.x <= to);
      }
    }
  }

  // a run without its own label continues the previous field
  rawFields.sort((a, b) => b.base - a.base || a.x - b.x);
  const fields = [];
  for (const r of rawFields){
    const prev = fields[fields.length - 1];
    if (!r.label && prev){ prev.segs.push(r); prev.n += r.n; continue; }
    fields.push({ i: fields.length, label: r.label, rowLabel: r.rowLabel, n: r.n,
                  ref: r.ref, segs: [r] });
  }
  growFields(fields, rawFields, page0);

  // flight header: STD ETD STA ETA and the row of values
  page0.sort((a, b) => b.base - a.base);
  for (let i = 0; i < page0.length && !fpl; i++){
    const head = tokensX(page0[i].chars, page0[i].cw), cols = {};
    for (const t of head) if (['STD','ETD','STA','ETA'].includes(t.t)) cols[t.t] = (t.x + t.x1) / 2;
    if (Object.keys(cols).length < 4) continue;
    for (let j = i + 1; j < Math.min(i + 4, page0.length); j++){
      const row = tokensX(page0[j].chars, page0[j].cw);
      const pick = cx => {
        let best = null, bd = 1e9;
        for (const t of row){
          const d = Math.abs((t.x + t.x1) / 2 - cx);
          if (/^\d{4}$/.test(t.t) && d < bd){ bd = d; best = t.t; }
        }
        return bd < 24 ? best : null;
      };
      const v = { STD: pick(cols.STD), ETD: pick(cols.ETD), STA: pick(cols.STA), ETA: pick(cols.ETA) };
      if (v.ETD){ fpl = v; break; }
    }
  }
  // Trip time, from the fuel block a few lines down: "TRIP 05.10 23051".
  if (fpl) for (const l of page0){
    const t = tokenize(l.chars, l.cw);
    if (t[0] === 'TRIP' && /^\d{1,2}\.\d{2}$/.test(t[1])){ fpl.TRIP = t[1]; break; }
  }

  dotRows.sort((a, b) => a.page - b.page || b.base - a.base);
  const pairs = [];
  const reTT = /^\d+\.\d\d$/, reET = /^\d+$/;
  let cum = 0, prev = -1, sec = 1;

  for (let i = 0; i < dotRows.length; i++){
    const a = dotRows[i], b = dotRows[i + 1];
    if (!b || b.page !== a.page || Math.abs(a.base - b.base - 12) > 2) continue;
    if (a.tok.length < 3 || b.tok.length < 3) continue;
    const et = a.tok[a.tok.length - 2], tt = b.tok[b.tok.length - 2], rem = b.tok[b.tok.length - 1];
    if (!reET.test(et) || !reTT.test(tt)) continue;
    const ttm = +tt.split('.')[0] * 60 + +tt.split('.')[1];
    if (ttm < prev){ sec++; cum = 0; }
    prev = ttm; cum += +et;
    pairs.push({ i: pairs.length, wp: a.tok[0], et: +et, cum, sec, page: a.page,
                 wind: a.wind || null, wx: a.wind ? a.wx : null, wfree: !!a.wfree,
                 ex: a.x, ey: a.base, ax: b.x, ay: b.base, size: a.size, cw: a.cw, font: a.font,
                 rem: /^\d+$/.test(rem) ? +rem : null, drift: cum !== ttm });
    i++;
  }
  if (!pairs.length) throw new Error('ETO column not found — unexpected plan format');
  if (pairs.some(p => !p.font)) throw new Error('no Courier font on the page');
  allLines.sort((a, b) => a.page - b.page || b.base - a.base);
  const icao = icaoPlan(allLines);
  const reads = mandatoryReads(manPages);
  // Only a package that marks its own pages can say which pages are attached.
  const marked = pinfo.some(pg => pg.brief);
  const attachments = marked ? groupAttachments(pinfo, new Set(reads.flatMap(r => r.pages))) : [];
  const sections = briefSections(allLines.filter(l => !marked || (pinfo[l.page] && pinfo[l.page].brief)));
  // Two the app knows by what it read there rather than by a heading.
  if (headers.length) sections.push({ title: 'Navigation log', page: headers[0].page });
  if (charts.length) sections.push({ title: 'Charts', page: charts[0].page });
  sections.sort((a, b) => a.page - b.page);
  return { doc, pairs, headers, anchor, fields, fpl, icao, charts, openQ,
           ofp: ofpIdent(allLines), figs: keyFigures(allLines),
           wx: weatherNotams(allLines, icao), mandatoryReads: reads, attachments, sections,
           pageCount: pages.length };
}

/* ---- the PDF itself, only when it is needed ----
   Everything the screen shows comes out of parse(), and a reopened flight
   brings that back from storage. The document object — the whole file turned
   into text and its cross-reference table read — is only needed to decode a
   chart or to write the saved PDF, so a reopened flight builds it the first
   time one of those asks for it: a moment's work at Save, rather than a pause
   in the way of the crew's first taps after the app comes back. */
let OPENQ = [], LOADING = 0, RAW_WAIT = null;
function ensureDoc(){
  if (DOC) return DOC;
  if (!RAW) throw new Error('the PDF is still being read');
  DOC = new PDFMini.Doc(new Uint8Array(RAW));
  DOC.pages().forEach((pg, i) => { pg.openQ = OPENQ[i] || 0; });
  return DOC;
}
// The PDF's bytes: in memory for a plan loaded from a file, fetched from the
// resume copy — and checked against the digest this flight is saved under —
// for one that was reopened.
function ensureRaw(){
  if (RAW) return Promise.resolve(RAW);
  if (!RAW_WAIT){
    const token = LOADING;
    RAW_WAIT = OFPStorage.readPdf(HASH).then(buf => {
      if (token === LOADING) RAW = buf;
      return buf;
    }, err => { RAW_WAIT = null; throw err; });
  }
  return RAW_WAIT;
}

/* ================= calculation =================
   parseTime, norm, fmt, hhmm, wrapMin, computeResult, hourlyChecks, fuelBox,
   fuelChecks and directSkips all live in ofp-core.js, loaded before this file.
   They take no page state, and the test suite checks them there. */

function showFpl(){
  const el0 = $('#fpl');
  if (!FPL){ el0.className = 'hint hide'; return; }
  el0.className = 'hint';
  clear(el0);
  el0.appendChild(document.createTextNode('From document: '));
  const parts = [['STD', FPL.STD || '—'], ['ETD', FPL.ETD], ['STA', FPL.STA || '—'],
                 ['ETA', FPL.ETA || '—']];
  if (FPL.TRIP) parts.push(['TRIP', FPL.TRIP]);
  parts.forEach(([k, v], i) => {
    el0.appendChild(document.createTextNode((i ? ' · ' : '') + k + ' '));
    el0.appendChild(mk('b', null, v));
  });
  const n = document.createElement('span');
  n.style.fontSize = '12px';
  n.textContent = 'ETD is off-block time — takeoff is normally later';
  el0.appendChild(n);
  $('#etd').placeholder = FPL.ETD;
}

// One handler, not two: a second assignment to oninput silently replaced the
// filter that used to sit on its own line above this one.
$('#etd').oninput = () => {
  $('#etd').value = $('#etd').value.replace(/[^\d:]/g, '');
  const v = $('#etd').value, bad = v.length > 0 && parseTime(v) === null;
  $('#etd').classList.toggle('bad', bad);
  $('#etd').setAttribute('aria-invalid', bad ? 'true' : 'false');
};
$('#etd').onkeydown = e => { if (e.key === 'Enter'){ e.target.blur(); $('#calc').click(); } };
$('#alt').onchange = () => { if (RESULT.length) $('#calc').click(); };

$('#calc').onclick = () => {
  const firstRun = $('#c3').classList.contains('hide');
  const t0 = parseTime($('#etd').value);
  if (t0 === null){
    $('#etd').classList.add('bad'); $('#etd').setAttribute('aria-invalid', 'true');
    msg('#m2', 'Enter the time as HHMM, for example 0210', 'err'); return;
  }
  $('#etd').classList.remove('bad'); $('#etd').setAttribute('aria-invalid', 'false');
  if (!PLAN){ msg('#m2', 'Load a PDF first', 'err'); return; }
  T0 = t0;
  const { rows, arr } = computeResult(PLAN, t0, $('#alt').checked);
  RESULT = rows;
  const drift = RESULT.filter(p => p.drift).length;
  drift ? msg('#m2', `Warning: at ${drift} waypoints the ET sum did not match T/T.`, 'warn') : hide('#m2');
  render(t0, arr);
  renderAlt();
  renderFuel();
  $('#c3').classList.remove('hide');
  if (CHECKS.length) $('#c6').classList.remove('hide');
  // Filling the fields is done on the ground; the first Calculate — the move
  // into cruise — folds the card to its one-line summary. A later recalculation
  // (the ALTN box, a corrected time) leaves it wherever the crew put it.
  if (firstRun) $('#c4').classList.add('collapsed');
  save();
};

/* ---- the clock ----
   Ticks once a second on its own. The heavier refreshes below run every 15 s,
   which is fine for due times but would make a wall clock lie by a quarter minute. */
const pad2 = n => String(n).padStart(2, '0');
function clockTick(){
  const d = new Date();
  const t = pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  const s = $('#stUtc'); if (s) s.textContent = t;
  const u = $('#utc');   if (u) u.textContent = 'UTC now ' + t;
}
setInterval(clockTick, 1000);
clockTick();

/* ---- due-time monitoring ---- */
const nowUtc = () => { const d = new Date(); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
// minutes past the due time: on the flight's own timeline once there is a
// takeoff time, otherwise wrapped to ±12 h
const sinceDue = target => T0 === null ? sinceDueAt(nowUtc(), target) : sinceDueFrom(nowUtc(), target, T0);
const chkState = c => {
  const v = ALT[c.mark] || {};
  const n = ['a1','sb','a2'].filter(k => v[k]).length;
  if (n === 3) return 'done';
  if (n > 0) return 'part';
  const d = sinceDue(c.due);
  return d >= 0 ? 'late' : d >= -10 ? 'soon' : 'wait';
};

// A check that has fallen due and is still not recorded makes its step's badge
// flash, blue and red, until its figures are in: the altimeter cross-checks on
// "4", the fuel checks on "3" — the card the fuel goes into. No sound: a beep
// went off in a cockpit with no way to tell what it was for.
function stepDue(){
  const altDue = CHECKS.some(c => sinceDue(c.due) >= 0 && chkState(c) !== 'done');
  const off = RESULT.length ? currentOffset() : 0;
  const fuelDue = FUEL.some(c => fuelState(c, off) === 'late');
  $('#step4').classList.toggle('due', altDue);
  $('#step3').classList.toggle('due', fuelDue);
}

function refreshAlt(){
  stepDue();
  if (!CHECKS.length){ hide('#m4'); return; }
  let late = 0;
  for (const c of CHECKS){
    const st = chkState(c), row = document.getElementById('altrow' + c.mark),
          tag = document.getElementById('altst' + c.mark);
    if (st === 'late') late++;
    if (row) row.classList.toggle('late', st === 'late');
    if (tag){
      const d = sinceDue(c.due);
      tag.className = 'st ' + st;
      tag.textContent = st === 'done' ? 'recorded'
        : st === 'part' ? 'incomplete — finish this entry'
        : st === 'late' ? `overdue by ${d} min — due at ${fmt(c.due)}`
        : st === 'soon' ? `due at ${fmt(c.due)}, in ${-d} min`
        : `due at ${fmt(c.due)}`;
    }
  }
  late ? msg('#m4', late === 1
          ? 'One altimeter cross-check is due and not recorded.'
          : `${late} altimeter cross-checks are due and not recorded.`, 'err')
       : hide('#m4');
}
/* ---- Direct To ----------------------------------------------------------------
   ATC shortcuts the route and the paper form no longer matches what is being
   flown. Nothing here reaches the PDF and no ETO is rewritten — the point is only
   to keep the highlight on the waypoint that is actually next to write down.

   Only one direct is ever in effect: a fresh clearance replaces whatever was there
   before rather than stacking onto it, and its own skipped range is measured from
   wherever the flight actually is on the plain route right now — not from
   whatever edge the direct being replaced happened to leave behind.

   A direct is over once the waypoint it ran to is behind the aeroplane: the
   flight is back on the route, and every sign of the direct — its chip, the DCT
   badge, ABEAM — goes. What it cut out stays cut out, though, quietly: those
   waypoints were passed abeam, not overflown, and the fuel windows, the altimeter
   checks and the running offset were all worked on that footing. Forgetting it —
   which a new direct used to do to the one before — moved checks back onto
   waypoints never flown over and threw away the readings recorded against the
   ones that were. So a finished direct is kept as history (done), and so is the
   part of a replaced one already flown; only what still lies ahead is given back
   to the route.

   The waypoints a direct cuts out are not gone from the sky — the aeroplane still
   goes past them, so they keep their own place on the clock as abeam positions.
   They are left looking like any other row; the only mark is the ABEAM badge on
   whichever one is currently the thing to write down. */
let DCT = { marks: [] }, DCTSKIP = new Set(), dctPick = false;
const syncDct = () => { DCTSKIP = new Set(DCT.marks.flatMap(m => m.skipped)); };
const isSkipped = i => DCTSKIP.has(+i);
// The one direct in effect, if any: the rest are history.
const activeDct = () => DCT.marks.find(m => !m.done) || null;
const isAbeamNow = i => { const m = activeDct(); return !!m && m.skipped.includes(+i); };

// The time written against a waypoint, or null where there is none to read.
const atoOf = p => {
  const a = ACT[p.i];
  return a && a.ato ? parseTime(a.ato) : null;
};

// How far the flight is actually running from the plan, and the waypoint that
// figure is drawn from: the most recent one with an ATO entered, searching
// backward past anything a direct has cut out. This is worked out in the
// background and never touches the ETO column printed in the table — it
// exists only so the highlight can tell which waypoint is next. Abeam points
// are left out of it: a direct cuts the corner, so passing one happens
// earlier than its printed time and says nothing about the plan's own drift.
function offsetSource(){
  for (let n = RESULT.length - 1; n >= 0; n--){
    const p = RESULT[n];
    if (isSkipped(p.i)) continue;
    const t = atoOf(p);
    if (t !== null) return { idx: n, off: wrapMin(t - norm(p.t)) };
  }
  return { idx: -1, off: 0 };
}
const currentOffset = () => offsetSource().off;

// The last row whose time has come and the first whose has not, over whichever
// rows satisfy `want`.
function scanIdx(want, off){
  let ci = -1, ni = -1;
  RESULT.forEach((p, n) => {
    if (!want(p)) return;
    if (sinceDue(p.t + off) >= 0) ci = n;
    else if (ni < 0) ni = n;
  });
  return { ci, ni };
}
// Position on the plain route, ignoring any direct in effect — where the flight
// would be judged to be if the one currently active were thrown away. A fresh
// direct is measured from here, since it replaces the old one rather than
// building on it.
const routeIdx = off => scanIdx(() => true, off);

// Where the flight actually is, over every waypoint in printed order — a
// direct's cut-out ones included, since the aeroplane still goes past them and
// tracking has to keep moving through them rather than stall on the first one
// left unwritten. Everything up to and including the last waypoint actually
// reached counts as passed outright: an ATO logged against a waypoint means
// everything before it was necessarily flown through too, whatever the
// shifted clock comparison alone would say about them — an entry made out of
// order, or one that is simply wrong, must not read as the flight not having
// reached waypoints it demonstrably has. Only what comes after that waypoint
// is judged against the clock, shifted by how far the entry says the flight
// is running from the plan. A cut-out waypoint also counts as passed once its
// own ATO is logged, which can happen well before its printed time: a direct
// cuts a corner.
//
// "Actually reached" takes the wall clock into account, not just whether a
// box has a value in it: a crew that takes its actuals from the FMC ahead of
// overflying — the normal way of working, not an edge case — logs a time the
// clock has not reached yet. That entry still drives the running offset,
// since it is exactly the kind of advance reading that offset is for, but the
// waypoint itself is a prediction until the clock actually gets there, and
// tracking must not run ahead of where the flight really is. A waypoint
// printed the same instant as the last one actually reached is reached right
// along with it, though — chained forward for as long as that holds, so a run
// of co-located points is carried past together the moment the clock does
// reach that instant, not one step behind it.
function trackIdx(){
  const { off } = offsetSource();
  let reachedIdx = -1;
  for (let n = RESULT.length - 1; n >= 0; n--){
    const p = RESULT[n];
    if (isSkipped(p.i)) continue;
    const t = atoOf(p);
    if (t !== null && sinceDue(t) >= 0){ reachedIdx = n; break; }
  }
  let sameInstantEnd = reachedIdx;
  while (sameInstantEnd >= 0 && sameInstantEnd + 1 < RESULT.length && RESULT[sameInstantEnd + 1].et === 0)
    sameInstantEnd++;
  let ci = -1, ni = -1;
  RESULT.forEach((p, n) => {
    const ato = atoOf(p);
    const passed = n <= sameInstantEnd || sinceDue(p.t + off) >= 0
      || (isSkipped(p.i) && ato !== null && sinceDue(ato) >= 0);
    if (passed) ci = n; else if (ni < 0) ni = n;
  });
  return { ci, ni };
}

// Which of a direct's abeam positions to put the crew straight onto right
// after taking it — the rule itself is in ofp-core.js, alongside the rest of
// the flight arithmetic. Only used for that one moment: ongoing tracking
// follows trackIdx above instead, which keeps moving on its own.
const abeamIdx = off => abeamAt(RESULT,
  p => isSkipped(p.i),
  p => atoOf(p) !== null,
  p => sinceDue(p.t + off) >= 0);

function paintDct(i){
  const tr = rowOf(i);
  if (!tr) return;
  const act = activeDct();
  const cell = tr.cells[0], want = !!act && act.to === +i;
  const badge = cell.querySelector('.dctbadge');
  if (want && !badge){
    const b = document.createElement('span');
    b.className = 'dctbadge'; b.textContent = 'DCT';
    cell.appendChild(b);
  } else if (!want && badge) badge.remove();
}

function renderDctChips(){
  const box = $('#dctChips');
  if (!box) return;
  clear(box);
  const m = activeDct();
  if (!m) return;
  const p = RESULT.find(x => x.i === m.to);
  const chip = mk('span', 'dctchip', `DIRECT → ${p ? p.wp : '?'} `);
  const x = mk('b', null, '✕');
  x.title = 'Undo';
  x.onclick = () => undoDirect();
  chip.appendChild(x);
  box.appendChild(chip);
}

function setPick(on){
  dctPick = on && RESULT.length > 0;
  const box = document.querySelector('.tblbox');
  if (box) box.classList.toggle('picking', dctPick);
  $('#dctBtn').textContent = dctPick ? 'Cancel' : 'Direct to…';
  dctPick ? msg('#m7', 'Tap the waypoint you have been cleared direct to.', 'warn') : hide('#m7');
}

function applyDirect(target){
  const n = RESULT.findIndex(p => p.i === +target);
  if (n < 0) return;
  // A new direct always replaces whatever was there before, so it is measured
  // from the plain route rather than from any skip the old one left behind.
  const { ci } = routeIdx(currentOffset());
  if (n <= ci){ msg('#m7', 'That waypoint is not ahead of you.', 'err'); return; }
  // What the direct being replaced had already put behind the aeroplane stays
  // cut out, as history; what it cut out further ahead is this one's to decide.
  const old = activeDct();
  const history = DCT.marks.filter(m => m.done);
  if (old){
    const behind = old.skipped.filter(i => RESULT.findIndex(p => p.i === i) <= ci);
    if (behind.length) history.push({ to: null, skipped: behind, done: true });
  }
  const kept = new Set(history.flatMap(m => m.skipped));
  DCT.marks = [...history, { to: RESULT[n].i, skipped: directSkips(RESULT, ci, n, i => kept.has(i)) }];
  syncDct();
  setPick(false);
  afterDct();
  // Land the crew on the first waypoint the direct puts abeam — the next time
  // they will have to write down — and never on the waypoint the direct runs to,
  // which is a long way ahead and has nothing owing on it yet. refreshProgress
  // has just scrolled that same row to the top. preventScroll keeps focus() from
  // pulling it back off, but select() has no such option, and the browser applies
  // its own scroll-into-view a frame later rather than inside the call itself — a
  // correction issued straight after select() lands before that and gets overrun
  // by it regardless. Asking again next frame, once the browser has had its say,
  // is what actually keeps scrollRowToTop's own call the last word. Focusing a
  // numkey field also opens the on-screen numpad, whose own focusin handler
  // reveals the field with scrollIntoView — unlike scrollRowToTop, that walks
  // every scrollable ancestor and can take the page down with it too. Told to
  // stand down this once, the keypad still opens; only its own reveal is
  // skipped, since scrollRowToTop is what positions the field instead.
  const ab = abeamIdx(currentOffset());
  const abAt = ab.ci >= 0 ? ab.ci : ab.ni;
  const abeamRow = abAt >= 0 && rowOf(RESULT[abAt].i);
  const abeamInput = abeamRow && abeamRow.querySelector('input.ato');
  if (abeamInput){
    npSuppressScrollNext();
    abeamInput.focus({ preventScroll: true });
    abeamInput.setSelectionRange(0, abeamInput.value.length);
    requestAnimationFrame(() => scrollRowToTop(abeamRow));
  }
}

function undoDirect(){
  DCT.marks = DCT.marks.filter(m => m.done);
  syncDct();
  afterDct();
}

// Back on the route: the waypoint the direct ran to is behind — its time is
// written and has come, or tracking has moved past it — so the direct is over
// and its signs go. Its cut-out waypoints stay as history (see above).
function finishDirect(trackCi){
  const m = activeDct();
  if (!m) return;
  const n = RESULT.findIndex(p => p.i === m.to);
  const ato = n >= 0 ? atoOf(RESULT[n]) : null;
  if (n >= 0 && !(trackCi >= n || (ato !== null && sinceDue(ato) >= 0))) return;
  m.done = true;
  RESULT.forEach(p => paintDct(p.i));
  renderDctChips();
  save();
}

function afterDct(){
  RESULT.forEach(p => paintDct(p.i));
  renderDctChips();
  lastNext = null;
  refreshProgress();
  renderAlt();                     // checks follow the waypoints a direct removed
  renderFuel();                    // windows follow the waypoints a direct removed
  refreshInputValidity();          // fuel-trend warnings follow the flown route too
  save();
}

$('#dctBtn').onclick = () => setPick(!dctPick);

/* ---- where the flight has got to ----------------------------------------------
   Exactly one row is ever highlighted: the waypoint the crew has to write down
   next, found by trackIdx above and never stalled — a direct's cut-out waypoints
   keep moving with the clock exactly like any other, so tracking never sits
   waiting on one write-up that never comes. Whichever row that lands on is
   marked ABEAM if it happens to be one of those cut out. Nothing else in the
   table is tinted — an ATO or a fuel figure already entered is shown by the
   number in the box and by nothing else, and the waypoints a direct cuts out
   are otherwise left looking like any other row. Kept out of refreshAlt because
   that one returns early when the plan is shorter than an hour and has no
   checks — the table still needs its highlight. */
let lastActivityAt = 0, autoTarget = null, autoT = null, lastNext = null;
let pendingTarget = null, pendingSince = 0;

// Scrolled to the box's own scrollTop rather than with scrollIntoView, which
// walks every scrollable ancestor and used to drag the whole page with it. The
// sticky column headings cover the top of the box, so the row is placed right
// under them — the first one clear of the header — rather than centred in
// what they leave visible: with the row at the top, the waypoints still ahead
// read down the table in order below it.
// Anchored one row earlier than the tracked one, not on it: the header carries
// its own fade-and-chevron overlay for however much is scrolled past, and that
// covers the first stretch right below it — landing the tracked row there read
// as obscured rather than highlighted. The row before it takes that spot
// instead, so the tracked row itself sits just clear, as the first fully
// legible one.
function scrollRowToTop(row){
  const box = document.querySelector('.tblbox');
  if (!box || !row) return;
  const head = box.querySelector('thead');
  const headH = head ? head.offsetHeight : 0;
  const anchor = row.previousElementSibling || row;
  const rel = anchor.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  const top = rel - headH;
  const want = Math.round(Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight)));
  if (Math.abs(want - box.scrollTop) < 2) return;
  // Marked by target rather than by a stopwatch: a smooth scroll takes as long as
  // it takes, and its tail used to be read back as the crew's own scroll.
  autoTarget = want;
  clearTimeout(autoT);
  autoT = setTimeout(() => { autoTarget = null; }, 3000);
  // A flight being reopened is shown already in place: a table gliding to its
  // row as the page appears is one more thing moving on a page that should
  // simply be there.
  const reopening = document.documentElement.hasAttribute('data-resuming');
  box.scrollTo({ top: want, behavior: reopening ? 'instant' : 'smooth' });
}

function markAbeam(row, want){
  const cell = row.cells[0], badge = cell.querySelector('.abbadge');
  if (want && !badge){
    const s = document.createElement('span');
    s.className = 'abbadge'; s.textContent = 'ABEAM';
    cell.appendChild(s);
  } else if (!want && badge) badge.remove();
}

function refreshProgress(){
  if (!RESULT.length) return;
  const off = currentOffset();
  const { ci: trackCi, ni: trackAt } = trackIdx();
  finishDirect(trackCi);
  const target = trackAt >= 0 ? RESULT[trackAt] : null;
  const isAbeam = !!target && isAbeamNow(target.i);

  RESULT.forEach((p, n) => {
    const row = rowOf(p.i);
    if (!row) return;
    const on = n === trackAt;
    row.classList.toggle('next', on);
    markAbeam(row, on && isAbeam);
  });

  const st = $('#stNext');
  if (st){
    const mins = target ? -sinceDue(target.t + off) : null;
    st.querySelector('b').textContent = target ? target.wp : '—';
    st.querySelector('span').textContent = target
      ? `Next · ${fmt(target.t)} · in ${mins} min`
        + (isAbeam ? ' · ABEAM' : '')
        + (off ? ` · ${off > 0 ? '+' : ''}${off} on plan` : '')
      : 'All waypoints passed';
  }
  // Follow the flight, but never fight the hands — up to a point. Two rules,
  // either enough on its own: a touch anywhere on the page, not only the
  // table itself, holds the follow back for twenty seconds after it (so a
  // busy stretch already quiet when the target changes can still follow
  // sooner than the other rule below, once it's been quiet that long); but
  // the target changing at all starts its own twenty-second clock that
  // nothing resets, so the row is guaranteed onto screen within twenty
  // seconds of actually becoming the tracked one no matter what keeps
  // happening on the page after that — a box left focused, Enter chaining
  // through more fields, anything. Focus is no test on its own: Enter steps
  // to the next field, so a box stays focused for the rest of the flight and
  // that alone must never be read as reason to hold the follow back forever.
  if (target && target.i !== lastNext){
    if (target.i !== pendingTarget){ pendingTarget = target.i; pendingSince = Date.now(); }
    if (Date.now() - pendingSince >= 20000 || Date.now() - lastActivityAt > 20000){
      lastNext = target.i;
      scrollRowToTop(rowOf(target.i));
    }
  }
}
{
  const box = document.querySelector('.tblbox');
  // The table's own scroll needs the autoTarget check no other touch does: it
  // fires on the auto-scroll's own way to its target too, which is not the
  // crew's hand and must not read as one — that would keep the twenty-second
  // wait from ever actually elapsing.
  box.addEventListener('scroll', () => {
    if (autoTarget !== null && Math.abs(box.scrollTop - autoTarget) > 2) return;   // still ours
    autoTarget = null;
    lastActivityAt = Date.now();
  }, { passive: true });
}
// Anywhere else on the page — typing in a document field, scrolling the
// NOTAMs, opening a chart — counts the same as a touch on the table itself.
// Capturing, so a scroll inside a nested box reaches this too: those never
// bubble. The table's own scroll is excluded here and left to the listener
// above instead, which alone knows to tell its own auto-scroll apart from
// the crew's hand.
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove', 'scroll'])
  document.addEventListener(ev, e => {
    if (ev === 'scroll' && e.target === document.querySelector('.tblbox')) return;
    lastActivityAt = Date.now();
  }, { passive: true, capture: true });

const tick = () => {
  // Updating a hidden standalone app forces WebKit to redraw several fixed and
  // blurred layers just as it is being frozen. Leave the screen untouched until
  // it is visible again; the resume hook below catches the UI up in one frame.
  if (document.hidden) return;
  refreshProgress(); refreshAlt(); refreshFuel();
};
setInterval(tick, 15000);
let resumeFrame = 0;
function settleAfterResume(){
  if (document.hidden) return;
  const root = document.documentElement;
  root.classList.add('app-resuming');
  if (resumeFrame) cancelAnimationFrame(resumeFrame);
  // Give Safari one frame to restore its surfaces, then update the time-based
  // statuses with transitions held off for that paint. The next frame restores
  // normal motion before the crew can interact with the page.
  resumeFrame = requestAnimationFrame(() => {
    resumeFrame = requestAnimationFrame(() => {
      tick();
      root.classList.remove('app-resuming');
      resumeFrame = 0;
    });
  });
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) settleAfterResume();
});
addEventListener('pageshow', e => { if (e.persisted) settleAfterResume(); });

// waypoints reached at each full hour after takeoff
function renderAlt(){
  CHECKS = hourlyChecks(flown(), T0);
  // A direct can change which waypoint a given hourly mark falls on. A reading
  // recorded before that change belongs to the old waypoint, not the new one now sitting on the same mark — an untagged entry
  // (saved before this check existed) is trusted until it is next edited.
  for (const c of CHECKS){
    const v = ALT[c.mark];
    if (v && v.wp !== undefined && v.wp !== c.wp.i){
      delete ALT[c.mark];
    }
  }
  $('#c6').classList.toggle('hide', !CHECKS.length);
  const box = $('#altrows'); clear(box);
  for (const c of CHECKS){
    const row = document.createElement('div'); row.className = 'altrow'; row.id = 'altrow' + c.mark;
    const tag = document.createElement('div'); tag.className = 'tag';
    // The TOC fallback's own waypoint is named TOC too — "at TOC" alongside a
    // TOC label would just repeat itself, so it's dropped for that row only.
    tag.appendChild(document.createTextNode(c.label + ' \u00a0 '));
    tag.appendChild(mk('b', null, fmt(c.wp.t)));
    if (c.wp.wp !== c.label) tag.appendChild(document.createTextNode(' \u00a0 at ' + c.wp.wp));
    tag.appendChild(document.createElement('br'));
    const st = mk('span', 'st wait');
    st.id = 'altst' + c.mark;
    tag.appendChild(st);
    row.appendChild(tag);
    for (const [key, cap] of [['a1','ALTM1'],['sb','STBY'],['a2','ALTM2']]){
      const cell = document.createElement('div'); cell.className = 'cell';
      const s = document.createElement('small'); s.textContent = cap;
      const inp = document.createElement('input');
      inp.type = 'text'; inp.maxLength = 5; inp.inputMode = 'none'; inp.pattern = '[0-9]*';
      inp.className = 'numkey';
      inp.autocomplete = 'off'; inp.spellcheck = false; inp.enterKeyHint = 'next';
      inp.setAttribute('autocorrect', 'off');
      inp.placeholder = '....';
      inp.value = (ALT[c.mark] || {})[key] || '';
      inp.oninput = () => {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 5);
        ALT[c.mark] = ALT[c.mark] || {};
        ALT[c.mark].wp = c.wp.i;
        ALT[c.mark][key] = inp.value;
        if (!ALT[c.mark].a1 && !ALT[c.mark].sb && !ALT[c.mark].a2) delete ALT[c.mark];
        refreshAlt(); save();
      };
      inp.onfocus = () => inp.select();
      inp.onkeydown = e => { if (e.key === 'Enter'){
        e.preventDefault();
        const all = [...box.querySelectorAll('input')];
        const next = all[all.indexOf(inp) + (e.shiftKey ? -1 : 1)];
        if (next){ next.focus(); next.select(); }
        else if (!e.shiftKey) inp.blur();
      } };
      cell.append(s, inp);
      row.appendChild(cell);
    }
    box.appendChild(row);
  }
  const altInputs = [...box.querySelectorAll('input')];
  altInputs.forEach((inp, i) => { inp.enterKeyHint = i === altInputs.length - 1 ? 'done' : 'next'; });
  refreshAlt();
}

/* ---- fuel checks ----
   "A fuel check must be done when overflying the waypoint or at least every 30
   minutes." The record already exists: the fuel column of the waypoint table. So
   these rows only watch the clock and read that column — nothing to type twice. */
// Minutes from takeoff at which a waypoint is actually reached: the plan's own
// figure, moved by however far the flight is running from it. A direct is the
// case that matters — it brings every later waypoint forward, and windows matched
// on the planned figure then point at waypoints the aeroplane never flew.
const flown = () => RESULT.filter(p => p.sec === 1 && !isSkipped(p.i));

// When a waypoint is actually passed: its own ATO once that has been entered,
// otherwise the plan's time carried by however far the flight is running from it.
const atTime = (p, off) => {
  const a = ACT[p.i] && ACT[p.i].ato ? parseTime(ACT[p.i].ato) : null;
  return a === null ? p.t + off : a;
};

const hasFuel = p => validFuelEntry((ACT[p.i] || {}).fuel);
const checksFor = off => fuelChecks(flown(), off, hasFuel, atTime);
const boxFor = (c, off) => fuelBox(flown(), c, off);
// The waypoint the check falls on: the last one before the half-hour mark, so the
// reading is taken at the mark rather than anywhere inside the window. A figure
// entered at any point in the window still satisfies it — only the ring narrows.
const fuelPoint = (c, off) => { const w = boxFor(c, off); return w.length ? w[w.length - 1] : null; };
const fuelState = (c, off) => {
  if (boxFor(c, off).some(hasFuel)) return 'done';
  const d = sinceDue(c.due);
  return d >= 0 ? 'late' : d >= -10 ? 'soon' : 'wait';
};

const renderFuel = () => refreshFuel();   // the windows are rebuilt on every refresh

/* The windows are no longer listed: they are derived entirely from the fuel column
   of the table above, so they are shown on it. One tile carries the state, the
   banner carries an overdue one, and the fuel boxes of the window that is due are
   ringed — which is where the figure has to go. */
function refreshFuel(){
  // Rebuilt here rather than only on render: which waypoints a window covers moves
  // with the offset, and the offset changes every time an ATO is entered.
  const off = RESULT.length ? currentOffset() : 0;
  FUEL = checksFor(off);
  stepDue();
  document.querySelectorAll('#tbl td.fu.due').forEach(td => td.classList.remove('due', 'late'));
  const tile = $('#stFuel');
  if (!FUEL.length){
    hide('#m6');
    if (tile){ tile.querySelector('b').textContent = '—'; tile.querySelector('span').textContent = 'Fuel check'; }
    return;
  }
  const late = FUEL.filter(c => fuelState(c, off) === 'late');
  // The one to act on: the earliest overdue window, or failing that the next due.
  const open = late[0] || FUEL.find(c => fuelState(c, off) !== 'done');

  if (tile){
    const st = open ? fuelState(open, off) : 'done';
    const d = open ? sinceDue(open.due) : 0;
    tile.className = 'stat ' + (st === 'late' ? 'bad' : st === 'soon' ? 'warn' : '');
    tile.querySelector('b').textContent = open ? fmt(open.due) : 'done';
    tile.querySelector('span').textContent =
      !open ? 'All fuel checks recorded'
      : st === 'late' ? `Fuel check · overdue by ${d} min`
      : `Fuel check · in ${-d} min`;
  }

  if (open && fuelState(open, off) !== 'done'){
    const p = fuelPoint(open, off), row = p && rowOf(p.i);
    const td = row && row.querySelector('td.fu');
    if (td){ td.classList.add('due'); td.classList.toggle('late', fuelState(open, off) === 'late'); }
  }

  late.length ? msg('#m6', late.length === 1
          ? `Fuel check due at ${fmt(late[0].due)} with no fuel recorded — the box is ringed in the table.`
          : `${late.length} fuel checks are due with no fuel recorded.`, 'err')
       : hide('#m6');
}

// One table cell holding one of the two entry boxes. Its attributes are set as
// properties rather than interpolated into markup, so no row is ever parsed.
function cellInput(cls, i, len, placeholder, value, tdCls){
  const td = mk('td', tdCls || null), inp = document.createElement('input');
  inp.className = cls;
  inp.dataset.i = i;
  inp.maxLength = len;
  inp.type = 'text';
  inp.inputMode = 'none'; inp.pattern = '[0-9]*';
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.enterKeyHint = 'next';
  inp.setAttribute('autocorrect', 'off');
  inp.placeholder = String(placeholder);
  inp.value = String(value);
  td.appendChild(inp);
  return td;
}

function render(t0, arr){
  const last = RESULT.filter(p => p.sec === 1).slice(-1)[0];
  const stats = $('#stats');
  clear(stats);
  for (const [id, value, caption] of [
        [null,       fmt(t0),                      'Takeoff'],
        [null,       last ? fmt(arr) : '—',        'Arrival (ETO)'],
        [null,       last ? hhmm(last.cum) : '—',  'Time en route'],
        [null,       RESULT.length,                'Waypoints'],
        ['stFilled', 0,                            'Actuals entered'],
        ['stNext',   '—',                          'Next waypoint'],
        ['stFuel',   '—',                          'Fuel check']]){
    const d = mk('div', 'stat');
    if (id) d.id = id;
    d.appendChild(mk('b', null, value));
    d.appendChild(mk('span', null, caption));
    stats.appendChild(d);
  }
  clockTick();

  const tb = $('#tbl tbody'); clear(tb);
  let lastSec = 0;
  for (const p of RESULT){
    if (p.sec !== lastSec){
      lastSec = p.sec;
      const h = tb.insertRow(); h.className = 'hdr';
      const td = mk('td', null, p.sec === 1 ? 'Main route' : 'Alternate route (ALTN)');
      td.colSpan = 9;
      h.appendChild(td);
    }
    const a = ACT[p.i] || {};
    const r = tb.insertRow(); r.dataset.i = p.i;
    // The waypoint name is document text — written as text, never as markup.
    r.appendChild(mk('td', null, p.wp));
    r.appendChild(mk('td', 'num', p.et));
    r.appendChild(mk('td', 'num', hhmm(p.cum)));
    r.appendChild(mk('td', 'eto', fmt(p.t)));
    r.appendChild(cellInput('ato numkey', p.i, 4, fmt(p.t), a.ato || ''));
    const remTd = mk('td', 'num', p.rem ?? '—');
    remTd.appendChild(mk('span', 'fobexp'));
    r.appendChild(remTd);
    r.appendChild(cellInput('fuel numkey', p.i, 5, p.rem ?? '', a.fuel || '', 'fu'));
    const diff = mk('td', 'diff');
    diff.dataset.d = p.i;
    r.appendChild(diff);
    // The OFP's own wind for the waypoint stands greyed in the box; the actual
    // is typed over it, in the same form.
    const wt = cellInput('wind numkey', p.i, 6, p.wind || 'wind', a.wind || '', 'wt');
    const temp = wt.appendChild(document.createElement('input'));
    Object.assign(temp, { className: 'temp numkey', type: 'text', maxLength: 3, inputMode: 'none',
                          autocomplete: 'off', spellcheck: false, enterKeyHint: 'next',
                          placeholder: '\u00b1°', value: a.temp || '' });
    temp.dataset.i = p.i;
    temp.dataset.plus = /^\+/.test(a.temp || '') ? '1' : '';
    temp.setAttribute('autocorrect', 'off');
    r.appendChild(wt);
    r.appendChild(mk('td', 'num', p.page + 1));
    paint(p.i);
    paintDct(p.i);
  }
  bindInputs(); countFilled(); paintFob(); lastNext = null;
  tb.onclick = e => {
    if (!dctPick) return;
    const tr = e.target.closest('tr[data-i]');
    if (tr) applyDirect(tr.dataset.i);
  };
  renderDctChips(); refreshProgress();
  scrollHint(document.querySelector('.tblbox'));
}

const rowOf = i => $(`#tbl tbody tr[data-i="${i}"]`);
const planOf = i => RESULT.find(p => p.i === +i);

function paint(i){
  const p = planOf(i), a = ACT[i] || {}, td = $(`td.diff[data-d="${i}"]`);
  if (!td || !p) return;
  const f = validFuelEntry(a.fuel) ? +a.fuel : null;
  if (f === null || p.rem === null){ td.textContent = '—'; td.style.color = 'var(--fld)'; }
  else {
    const d = f - p.rem;
    td.textContent = (d > 0 ? '+' : '') + d;
    td.style.color = onScreen(d === 0 ? C.fuel : d > 0 ? C.pos : C.neg);
  }
}
// A wind needs its whole direction and a speed; a temperature, its figures.
function validWindTemp(kind, v){
  if (kind === 'temp') return /^(0|[+-]\d{1,2})$/.test(v);
  const m = /^(\d{3})(\d{2,3})$/.exec(v);
  return !!m && +m[1] <= 360 && +m[2] <= 299;
}
function countFilled(){
  const n = RESULT.filter(p => { const a = ACT[p.i]; return a && (a.ato || a.fuel); }).length;
  const el = $('#stFilled'); if (el) el.querySelector('b').textContent = n;
}
function refreshInputValidity(){
  let previousFuel = null;
  for (const inp of document.querySelectorAll('#tbl input')){
    const kind = kindOf(inp), isAto = kind === 'ato', value = inp.value;
    if (kind === 'wind' || kind === 'temp'){
      const bad = value.length > 0 && !validWindTemp(kind, value);
      inp.classList.toggle('bad', bad);
      inp.setAttribute('aria-invalid', bad ? 'true' : 'false');
      inp.title = bad ? (kind === 'wind' ? 'Wind as the OFP prints it, 33016: direction 000–360, then the speed.'
                                         : 'Temperature in whole degrees.') : '';
      continue;
    }
    const bad = value.length > 0 && (isAto ? parseTime(value) === null : !validFuelEntry(value));
    inp.classList.toggle('bad', bad);
    inp.setAttribute('aria-invalid', bad ? 'true' : 'false');
    inp.classList.remove('suspect');
    inp.removeAttribute('title');
    if (bad){
      inp.title = isAto ? 'Enter a valid UTC time as HHMM.' : 'Fuel must be a positive number.';
      continue;
    }
    if (!isAto && validFuelEntry(value) && !isSkipped(inp.dataset.i)){
      const fuel = +value;
      if (previousFuel !== null && fuel > previousFuel){
        inp.classList.add('suspect');
        inp.title = 'Fuel is higher than the previous entered value — check the entry.';
      }
      previousFuel = fuel;
    }
  }
}

// The table's entry boxes in Enter order — the wind and temperature ones only
// while they are switched on and therefore on screen.
const tableInputs = () => [...document.querySelectorAll('#tbl input')]
  .filter(inp => !inp.closest('.wt') || $('#tbl').classList.contains('wt-on'));
const kindOf = inp => ['ato', 'fuel', 'wind', 'temp'].find(k => inp.classList.contains(k));
// Wind as the OFP prints it, direction and speed run together: 33016. A
// temperature is below zero unless the sign key made it plus.
function formatEntry(inp){
  const k = kindOf(inp), d = inp.value.replace(/\D/g, '');
  if (k === 'ato') return d.slice(0, 4);
  if (k === 'fuel') return d.slice(0, 5);
  if (k === 'wind') return d.slice(0, 6);
  const t = d.slice(0, 2);
  return !t ? '' : +t === 0 ? '0' : (inp.dataset.plus ? '+' : '-') + t;
}
function bindInputs(){
  for (const inp of document.querySelectorAll('#tbl input')){
    inp.oninput = () => {
      const i = inp.dataset.i, k = kindOf(inp);
      inp.value = formatEntry(inp);
      ACT[i] = ACT[i] || {};
      ACT[i][k] = inp.value;
      if (!ACT[i].ato && !ACT[i].fuel && !ACT[i].wind && !ACT[i].temp) delete ACT[i];
      refreshInputValidity();
      paint(i); countFilled(); refreshFuel(); refreshProgress(); save();
    };
    inp.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault();
      const all = tableInputs(), nx = all[all.indexOf(inp) + (e.shiftKey ? -1 : 1)];
      if (nx){ nx.focus(); nx.select(); } else if (!e.shiftKey) inp.blur(); } };
    inp.onfocus = () => inp.select();
  }
  refreshInputValidity();
}

/* ---- fuel on board before start ----
   Optional, read off the fuel panel before engine start. The DIFF column stays
   against the OFP. What this adds is what each waypoint should then show: the
   OFP's own burn to that point, taken from the fuel actually on board rather
   than from the planned block fuel — its REM moved by the difference. */
const plannedBlock = () => {
  const f = FIELDS.find(x => /^PIC BLOCK$/i.test(x.label) && x.ref);
  const v = (FIGS && FIGS.BLKF) || (f && f.ref);
  return v && /^\d+$/.test(v) ? +v : null;
};
function fobOffset(){
  const v = $('#fob').value, blk = plannedBlock();
  return validFuelEntry(v) && blk !== null ? +v - blk : null;
}
function paintFob(){
  const v = $('#fob').value, blk = plannedBlock(), off = fobOffset(), note = $('#fobNote');
  $('#fob').classList.toggle('bad', v.length > 0 && !validFuelEntry(v));
  if (!v){ note.className = 'hint hide'; }
  else {
    note.className = 'hint';
    note.textContent = blk === null
      ? 'The planned block fuel was not found in this OFP, so nothing is worked out from the FOB.'
      : off === null ? 'Enter the fuel on board as read on the panel.'
      : `FOB ${v} against planned block ${blk}: ${off > 0 ? '+' : ''}${off}. `
        + 'Under each REM: what the waypoint should show from this FOB.';
  }
  $('#remFobHdr').textContent = off !== null ? 'from FOB' : '';
  for (const p of RESULT){
    const span = rowOf(p.i) && rowOf(p.i).querySelector('.fobexp');
    if (span) span.textContent = off !== null && p.rem !== null ? String(p.rem + off) : '';
  }
}
$('#fob').oninput = () => {
  $('#fob').value = $('#fob').value.replace(/\D/g, '').slice(0, 5);
  paintFob(); save();
};
$('#fob').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };

// Whether the wind and temperature boxes are on the table: the crew's own way of
// working, so it is kept for the device rather than for one plan.
function applyWt(on){
  $('#wtOn').checked = on;
  $('#tbl').classList.toggle('wt-on', on);
}
try { applyWt(localStorage.getItem('etofill:wt') === '1'); } catch(e){ applyWt(false); }
$('#wtOn').onchange = () => {
  applyWt($('#wtOn').checked);
  try { localStorage.setItem('etofill:wt', $('#wtOn').checked ? '1' : '0'); } catch(e){}
};

/* ================= document fields ================= */
function renderFields(){
  const box = $('#fields'); clear(box);
  const groups = [];
  for (const f of FIELDS){
    const s = f.segs[0], key = s.page + ':' + s.base, g = groups[groups.length - 1];
    if (g && g.key === key) g.items.push(f); else groups.push({ key, items: [f] });
  }

  const mkInput = f => {
    const inp = document.createElement('input');
    inp.type = 'text'; inp.id = 'fd' + f.i; inp.maxLength = f.n; inp.value = TXT[f.i] || '';
    inp.placeholder = '.'.repeat(Math.min(f.n, 40));
    inp.autocapitalize = 'characters'; inp.spellcheck = false; inp.enterKeyHint = 'next';
    inp.autocomplete = 'off'; inp.setAttribute('autocorrect', 'off');
    if (/^(ALTM\d|STBY|QNH|PIC BLOCK)$/i.test(f.label)){   // digits-only fields
      inp.inputMode = 'none'; inp.pattern = '[0-9]*'; inp.classList.add('numkey');
    }
    inp.oninput = () => {
      // The PDF overlay can only carry printable ASCII (Courier-Bold under
      // StandardEncoding), so anything else — a Cyrillic layout left switched
      // on, a curly quote — is refused here, where the crew sees it, rather
      // than turned into '?' on the saved document.
      inp.value = inp.value.toUpperCase().replace(/[^\x20-\x7e]/g, '').slice(0, f.n);
      TXT[f.i] = inp.value;
      if (!inp.value) delete TXT[f.i];
      fieldsSummary();
      const c = document.getElementById('cnt' + f.i);
      if (c) c.textContent = inp.value.length + ' / ' + f.n;
      save();
    };
    inp.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault();
      const nx = document.getElementById('fd' + (f.i + (e.shiftKey ? -1 : 1)));
      if (nx) nx.focus(); else if (!e.shiftKey) inp.blur(); } };
    return inp;
  };

  for (const g of groups){
    // Each field's label/input/counter travels together, so a landscape row can
    // hold two of them side by side without a field's own counter drifting under
    // its neighbour's input.
    const fgrp = document.createElement('div');
    fgrp.className = 'fgrp';
    if (g.items.length === 1){
      const f = g.items[0];
      const lab = document.createElement('label');
      lab.htmlFor = 'fd' + f.i; lab.textContent = f.label || 'field ' + (f.i + 1);
      const inp = mkInput(f);
      const cnt = document.createElement('div');
      cnt.className = 'cnt'; cnt.id = 'cnt' + f.i;
      cnt.textContent = inp.value.length + ' / ' + f.n;
      if (f.ref){
        // Pinned inside the box rather than used as the placeholder: it is wanted
        // most at the moment of typing, which is when a placeholder disappears.
        const cell = document.createElement('div');
        cell.className = 'withref';
        const ref = document.createElement('span');
        ref.className = 'ref';
        ref.textContent = 'PLANNED BLKF (' + f.ref + ')';
        cell.append(inp, ref);
        fgrp.append(lab, cell, cnt);
      } else fgrp.append(lab, inp, cnt);
    } else {
      // Already three inputs wide — takes the row to itself rather than pairing
      // with a neighbour.
      fgrp.classList.add('wide');
      const lab = document.createElement('label');
      lab.textContent = g.items[0].rowLabel || g.items.map(f => f.label).join(' / ');
      const wrap = document.createElement('div');
      wrap.className = 'multi';
      for (const f of g.items){
        const cell = document.createElement('div');
        const cap = document.createElement('small');
        cap.textContent = f.label || 'field ' + (f.i + 1);
        cell.append(cap, mkInput(f));
        wrap.appendChild(cell);
      }
      fgrp.append(lab, wrap);
    }
    box.appendChild(fgrp);
  }
  fieldsSummary();
}
// What the collapsed card shows in place of the grid — read at a glance rather
// than reopened just to check whether anything was missed.
function fieldsSummary(){
  const el = $('#fldSum'); if (!el) return;
  const n = FIELDS.filter(f => TXT[f.i]).length;
  el.textContent = n + ' of ' + FIELDS.length + ' filled';
}
$('#c4Head').onclick = () => $('#c4').classList.toggle('collapsed');

$('#clearAct').onclick = () => {
  if (!confirm('Clear all entered ATO and fuel values?')) return;
  for (const k in ACT) delete ACT[k];
  document.querySelectorAll('#tbl input').forEach(i => {
    i.value = ''; if (i.dataset.plus) i.dataset.plus = ''; i.classList.remove('bad', 'suspect'); i.setAttribute('aria-invalid', 'false'); i.removeAttribute('title');
  });
  RESULT.forEach(p => paint(p.i)); countFilled(); refreshFuel(); save();
};

/* ================= stored flight data =================
   What the crew enters is kept on this device against the plan it was entered
   for. A plan used to be identified by its file name and byte length, which two
   different packages can share — one flight's takeoff time, ATO, fuel,
   altimeter readings and directs would then be handed to another. The identity
   is the PDF's own SHA-256 instead: two files carry the same state only if they
   are the same file, byte for byte.

   Nothing here leaves the device, and nothing here is kept forever: entries age
   out after RETAIN_DAYS and only the MAX_PLANS most recent are kept, so a
   shared tablet does not accumulate other people's flights. */
// PLAN_PREFIX, legacyKeyFor, planKeyFor, planKeysIn and prunePlans are in
// ofp-core.js; only the device-side wiring is here.
const RETAIN_DAYS = 30, MAX_PLANS = 20;

const digestOf = OFPStorage.digestOf;

const storedPlanKeys = () => planKeysIn(localStorage);
function readPlan(key){
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch(e){ return null; }
}
function dropPlan(key){ try { localStorage.removeItem(key); } catch(e){} }

const pruneStoredPlans = () => prunePlans(localStorage, Date.now(), RETAIN_DAYS, MAX_PLANS);

function showStoredCount(){}

// The plan that is open stays: a crew clearing the device's history part-way
// through a flight must not lose the flight they are flying. Everything else —
// and the resume copy of the PDF itself — goes.
async function clearStoredPlans(keep){
  for (const k of storedPlanKeys()) if (k !== keep) dropPlan(k);
  if (!keep) await dropSession();
  showStoredCount();
}

/* ================= autosave ================= */
let saveT = null;
function writeState(){
  if (!KEY) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({
      etd: $('#etd').value, alt: $('#alt').checked, fob: $('#fob').value, act: ACT, txt: TXT, alt2: ALT,
      dct: DCT.marks,
      at: nowUtc(), savedAt: Date.now() }));
    OFPStorage.touchSession();
    const d = new Date();
    $('#saved').textContent = 'saved ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
    showStoredCount();
  } catch(e){ $('#saved').textContent = 'storage unavailable'; }
}
function save(){
  if (!KEY) return;
  clearTimeout(saveT);
  saveT = setTimeout(writeState, 250);
}
function flushSave(){ if (saveT){ clearTimeout(saveT); saveT = null; writeState(); } }
function restore(){
  const st = readPlan(KEY);
  if (st || !HASH) return st;
  // One-time carry-over from the name-and-size key this file would have used
  // before: a crew part-way through a flight must not lose what they entered
  // to an app update. The old entry is then dropped, and this plan is content
  // -addressed from here on.
  const legacy = legacyKeyFor(NAME, SIZE);
  const old = readPlan(legacy);
  if (!old) return null;
  dropPlan(legacy);
  try { localStorage.setItem(KEY, JSON.stringify({ ...old, savedAt: Date.now() })); } catch(e){}
  return old;
}
// iPadOS evicts backgrounded tabs without warning, and the 250 ms debounce would
// swallow the last keystrokes. Both events fire before the app is frozen.
addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });

/* ---- light in the background ----
   While the crew is in ForeFlight iPadOS unloads whichever app in the
   background holds the most it can take back, and an unloaded app is reloaded
   on the way back — behind a white veil and a black screen of iPadOS's own,
   drawn before a line of this app runs. So what is not needed in the background
   is let go on the way into it, and taken up again when next wanted:
   - the keypad's sound engine, which otherwise runs from the first key press
     to the end of the session — an audio thread and its buffers, for a click;
   - the PDF's 2 MB in memory, when the stored copy of this very PDF is there
     to read it back from (ensureRaw does, and checks its digest, the first
     time Save or a chart needs it). Not while a chart or a document is open
     on screen: that is coming straight back. */
function lightenForBackground(){
  npRelease();
  if (!RAW || DOC || !HASH || !$('#charts').classList.contains('hide')) return;
  let meta = null;
  try { meta = JSON.parse(localStorage.getItem(OFPStorage.LAST) || 'null'); } catch(e){}
  if (!meta || meta.hash !== HASH || meta.name !== NAME || meta.size !== SIZE) return;
  RAW = null; RAW_WAIT = null;
}
addEventListener('pagehide', lightenForBackground);
document.addEventListener('visibilitychange', () => { if (document.hidden) lightenForBackground(); });

/* ================= session survival =================
   The form state fits in localStorage, the PDF does not — it goes to IndexedDB so
   a cold start can pick the flight up where it stopped instead of showing an empty
   drop zone. Every failure here is non-fatal: the app just loses the resume. */
async function keepSession(name, size, buf, parsed){
  return OFPStorage.keepSession(name, size, HASH, buf, parsed);
}
async function dropSession(){ return OFPStorage.dropSession(); }
// While a flight is being reopened the page is held back — theme-init.js marks
// it before its first paint whenever there is a flight to reopen — and it is
// shown once, complete and scrolled to where it was left, instead of an empty
// load screen that fills in and then jumps.
//
// Normally it is never seen held back at all. The stored reading comes out of
// localStorage, so nothing on the way to the screen waits on anything: this
// runs to the end in the same turn as the script itself, before the page has
// finished loading, and the first frame drawn is the flight. Only when that
// copy is missing does the reopen wait on IndexedDB, behind a plain page in
// the theme's own colour — the colour of the launch screen in front of it.
//
// The PDF's bytes are read only a few seconds later: nothing on screen needs
// them, and reading 2 MB out of IndexedDB and checking its digest is not free
// in the first moments the crew is using the page again.
async function resumeSession(){
  let reopened = false;
  try {
    const rec = await OFPStorage.resumeRecord();
    reopened = !!rec && await loadBuffer(rec.name, rec.size, rec.buf, true, { hash: rec.hash, parsed: rec.parsed });
    if (reopened){ restoreView(); performance.mark('ofp:resumed'); }
  } finally {
    const root = document.documentElement;
    delete root.dataset.resuming;
    // A cold start's launch cover (index.html, html[data-launch]) is lifted now
    // that the flight is in place: it fades from the frame after the first one
    // drawn (theme-init.js, liftLaunch). Once it has faded it is taken off
    // altogether, so nothing can ever start it again.
    if (root.dataset.launch === '' && window.liftLaunch){
      window.liftLaunch();
      setTimeout(() => delete root.dataset.launch, 2000);
    }
  }
  if (reopened && !RAW) setTimeout(() => ensureRaw().catch(err => {
    console.error('Stored PDF unreadable:', err);
    msg('#m3', 'The stored copy of this PDF could not be read. Open the PDF again before saving.', 'err');
  }), 3000);
}

// Where the page was scrolled to, so a flight reopened after iPadOS unloaded
// the app comes back where it was left instead of at the top. Coming back from
// the Journey Log is the exception: that asks for the top on purpose (#top).
const VIEW = 'etofill:view';
function keepView(){
  if (!KEY) return;
  try { localStorage.setItem(VIEW, JSON.stringify({ key: KEY, y: Math.round(scrollY) })); } catch(e){}
}
function restoreView(){
  if (ARRIVED_FROM_JOURNEY_LOG) return;
  let v = null;
  try { v = JSON.parse(localStorage.getItem(VIEW) || 'null'); } catch(e){}
  if (v && v.key === KEY && v.y > 0) scrollTo({ top: v.y, behavior: 'instant' });
}
addEventListener('pagehide', keepView);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepView(); });
pruneStoredPlans();
showStoredCount();
resumeSession();

/* ================= PDF generation ================= */
function build(){
  const doc = ensureDoc();
  const per = new Map();
  const ops = pi => { if (!per.has(pi)) per.set(pi, new PDFMini.Ops()); return per.get(pi); };
  const WHITE = [1, 1, 1];
  const C_ETO = rgbArr(C.eto), C_ATO = rgbArr(C.ato), C_FUEL = rgbArr(C.fuel), C_DOC = rgbArr(C.doc);
  const right = (x, cw, w, t) => x + (w - t.length) * cw;

  const fuelPages = new Set(RESULT.filter(p => ACT[p.i] && ACT[p.i].fuel).map(p => p.page));
  for (const h of HDRS){
    if (!fuelPages.has(h.page)) continue;
    const o = ops(h.page), A = ANCHOR + h.cw;
    o.text(BOLD, h.size, right(A, h.cw, 5, 'DIFF'), h.base + 12, 'DIFF', C_FUEL);
    o.text(BOLD, h.size, right(A, h.cw, 5, 'FUEL'), h.base, 'FUEL', C_FUEL);
    o.text(BOLD, h.size, A, h.base - 12, '-----', C_FUEL);
  }

  for (const p of RESULT){
    const o = ops(p.page), cw = p.cw, a = ACT[p.i] || {};
    o.rect(p.ex - 1, p.ey - 2.6, cw * 4 + 1.5, p.size + .5, WHITE);
    o.text(BOLD, p.size, p.ex, p.ey, fmt(p.t), C_ETO);

    if (parseTime(a.ato) !== null){
      o.rect(p.ax - 1, p.ay - 2.6, cw * 4 + 1.5, p.size + .5, WHITE);
      o.text(BOLD, p.size, p.ax, p.ay, a.ato, C_ATO);
    }
    if (validFuelEntry(a.fuel)){
      const A = ANCHOR + cw;
      o.text(BOLD, p.size, right(A, cw, 5, a.fuel), p.ay, a.fuel, C_FUEL);
      if (p.rem !== null){
        const d = +a.fuel - p.rem, t = (d > 0 ? '+' : '') + d;
        o.text(BOLD, p.size, right(A, cw, 5, t), p.ey, t,
               rgbArr(d === 0 ? C.fuel : d > 0 ? C.pos : C.neg));
      }
    }
  }

  const PGS = doc.pages();
  // The actual wind — and a temperature after it — on the blank line above the
  // OFP's own wind, in the actuals' colour. Only where that line is blank: a
  // row whose wind could not be found, or with print over it, is left alone
  // (and Save says so).
  for (const p of RESULT){
    const t = windTempText(ACT[p.i]);
    if (!t || !windPrintable(p)) continue;
    ops(p.page).text(BOLD, p.size, p.wx, p.ey + (p.ey - p.ay), t, C_ATO);
  }

  for (const c of CHECKS){
    const v = ALT[c.mark];
    if (!v || (!v.a1 && !v.sb && !v.a2)) continue;
    const p = c.wp, o = ops(p.page), cw = p.cw, lh = p.ey - p.ay;
    const pad = s => (s || '....').padStart(4, ' ');
    const line = 'ALTM CHK   ALTM1 ' + pad(v.a1) + '   STBY ' + pad(v.sb) + '   ALTM2 ' + pad(v.a2);
    const mb = (PGS[p.page] && PGS[p.page].MediaBox) || [0, 0, 612, 792];
    const x = mb[0] + ((mb[2] - mb[0]) - line.length * cw) / 2;   // centred on the page
    o.rect(x - 1, p.ay - lh - 2.6, cw * line.length + 2, p.size + .5, WHITE);
    o.text(BOLD, p.size, x, p.ay - lh, line, C_DOC);
  }

  for (const f of FIELDS){
    const v = TXT[f.i] || '';
    if (!v) continue;
    layout(v, f.segs).forEach((part, k) => {
      if (!part) return;
      const s = f.segs[k], o = ops(s.page);
      o.rect(s.x - 1, s.base - 2.6, s.cw * s.n + 1.5, s.size + .5, WHITE);
      o.text(BOLD, s.size, s.x, s.base, part, C_DOC);
    });
  }

  const map = new Map([...per].map(([k, v]) => [k, v.done()]));
  const fonts = [{ name: BOLD,
    dict: '<</Type/Font/BaseFont/Courier-Bold/Encoding/StandardEncoding/Subtype/Type1>>' }];
  return new Blob([PDFMini.append(doc, map, { fonts })], { type: 'application/pdf' });
}
// What is printed for a waypoint's actual wind and temperature, if anything.
function windTempText(a){
  if (!a) return '';
  return [a.wind && validWindTemp('wind', a.wind) ? a.wind : null,
          a.temp && validWindTemp('temp', a.temp) ? a.temp : null].filter(Boolean).join(' ');
}
const windPrintable = p => p.wx != null && p.wfree;
const outName = () => NAME.replace(/\.pdf$/i, '') + '_ETO.pdf';

$('#dl').onclick = async () => {
  const missing = CHECKS.filter(c => ['late','part','soon','wait'].includes(chkState(c)));
  const noFuel = FUEL.filter(c => fuelState(c, currentOffset()) === 'late');
  const warn = [];
  if (missing.length) warn.push(
    `${missing.length} altimeter cross-check${missing.length > 1 ? 's are' : ' is'} not recorded `
    + `(${missing.map(c => '+' + c.mark / 60 + 'h').join(', ')}).`);
  const unplaced = RESULT.filter(p => windTempText(ACT[p.i]) && !windPrintable(p));
  if (unplaced.length) warn.push(
    `The actual wind/temp for ${unplaced.length} waypoint${unplaced.length > 1 ? 's' : ''} `
    + `(${unplaced.map(p => p.wp).join(', ')}) has no clear place on this OFP and is not printed.`);
  if (noFuel.length) warn.push(
    `${noFuel.length} fuel check${noFuel.length > 1 ? 's are' : ' is'} overdue with no fuel recorded.`);
  if (warn.length && !confirm(warn.join('\n') + '\n\nSave anyway?')) return;
  const b = $('#dl'); b.disabled = true; b.textContent = 'Building…';
  // Both the share-succeeded and the share-cancelled paths return from inside the
  // try, so the button has to be restored in a finally or it stays dead.
  try {
    await ensureRaw();
    const blob = build(), name = outName();
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })){
      try { await navigator.share({ files: [file], title: name });
            msg('#m3', 'Ready — choose “Save to Files” in the share sheet.', 'ok'); return; }
      catch (e){ if (e.name === 'AbortError'){ hide('#m3'); return; } }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    msg('#m3', 'Saved: ' + name, 'ok');
  } catch (e){
    console.error('OFP PDF save failed:', e);
    msg('#m3', 'The completed OFP PDF could not be saved. Try Save PDF again.', 'err');
  }
  finally { b.disabled = false; b.textContent = 'Save PDF'; }
};

$('#open').onclick = () => {
  // The preview tab has to open inside the tap itself, so there is no waiting
  // for the stored copy here; it is normally in long before anyone asks.
  if (!RAW){
    ensureRaw().catch(() => {});
    msg('#m3', 'The PDF is still being read — try the preview again in a moment.', 'warn');
    return;
  }
  try {
    const url = URL.createObjectURL(build());
    const w = window.open(url, '_blank');
    if (!w) msg('#m3', 'The browser blocked the preview tab — use “Save PDF” instead.', 'warn');
    else hide('#m3');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e){
    console.error('OFP PDF preview failed:', e);
    msg('#m3', 'The PDF preview could not be opened. Use Save PDF instead.', 'err');
  }
};


$('#reset').onclick = () => {
  if (!confirm('Reset everything?\n\nThe loaded plan and all entered data will be discarded.')) return;
  if (KEY) dropPlan(KEY);
  clearTimeout(saveT); saveT = null;
  dropSession();
  LOADING++; RAW_WAIT = null;
  RAW = null; DOC = null; PLAN = null; RESULT = []; FIELDS = []; FPL = null;
  HDRS = []; CHECKS = []; FUEL = []; T0 = null;
  NAME = ''; SIZE = 0; HASH = null; KEY = '';
  showStoredCount();
  stepDue();
  DCT.marks = []; syncDct(); setPick(false); renderDctChips();
  for (const k in ACT) delete ACT[k];
  for (const k in TXT) delete TXT[k];
  for (const k in ALT) delete ALT[k];
  showIcao(null); showOfp(null); showFigs(null); showWx(null); showCharts(null); showPackage(null); openCharts(false);
  $('#file').value = ''; $('#etd').value = ''; $('#etd').placeholder = '----';
  $('#fob').value = ''; paintFob();
  $('#fname').textContent = ''; $('#saved').textContent = '';
  drop.classList.remove('loaded');
  $('#c4').classList.remove('collapsed'); $('#fplBox').classList.remove('collapsed');
  for (const c of ['#c2','#c3','#c4','#c5','#c6','#c7','#c8']) $(c).classList.add('hide');
  $('#fpl').className = 'hint hide';
  hide('#m1'); hide('#m2'); hide('#m3');
};
