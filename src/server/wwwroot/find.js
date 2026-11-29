'use strict';
/* Hledat v konverzaci (Ctrl+F). Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Hledat v konverzaci (Ctrl+F) – bez diakritiky, zvýraznění přes CSS Highlight API ---------- */
const FD = { ranges: [], cur: -1, timer: null, obs: null, max: 2000 };
const canHighlight = () => !!(window.CSS && CSS.highlights && window.Highlight);

function openFind() {
  const bar = $('#find');
  bar.hidden = false;
  const i = $('#find-input');
  i.focus();
  i.select();
  if (!FD.obs) FD.obs = new MutationObserver(() => {
    if ($('#find').hidden || !$('#find-input').value.trim()) return;
    clearTimeout(FD.timer);
    FD.timer = setTimeout(() => runFind(true), 300); // nový obsah během psaní odpovědi
  });
  FD.obs.observe(chat(), { childList: true, subtree: true, characterData: true });
  if (i.value.trim()) runFind(false);
}
function closeFind() {
  $('#find').hidden = true;
  if (FD.obs) FD.obs.disconnect();
  clearTimeout(FD.timer);
  FD.ranges = [];
  FD.cur = -1;
  if (canHighlight()) { CSS.highlights.delete('acd-find'); CSS.highlights.delete('acd-find-cur'); }
  $('#find-count').textContent = '';
  $('#prompt').focus();
}
function runFind(keep) {
  const q = $('#find-input').value;
  if (q.trim()) showOlderHistory(true); // hledá se v celé historii, ne jen ve vykreslené části
  const prev = FD.cur;
  FD.ranges = [];
  if (q.trim()) {
    const skip = '#empty, .msg-bar, .diff-form, button';
    const w = document.createTreeWalker(chat(), NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = w.nextNode(); n && FD.ranges.length < FD.max; n = w.nextNode()) {
      for (const [a, b] of Review.findAll(n.data, q)) {
        const r = document.createRange();
        r.setStart(n, a);
        r.setEnd(n, b);
        FD.ranges.push(r);
      }
    }
  }
  const n = FD.ranges.length;
  FD.cur = !n ? -1 : keep ? Math.min(Math.max(prev, 0), n - 1) : 0;
  paintFind(!keep);
}
function paintFind(reveal) {
  const n = FD.ranges.length;
  const q = $('#find-input').value.trim();
  $('#find-count').textContent = !q ? '' : n ? `${FD.cur + 1} z ${n}${n >= FD.max ? '+' : ''}` : _t('Nic nenalezeno');
  if (canHighlight()) {
    CSS.highlights.set('acd-find', new Highlight(...FD.ranges));
    if (FD.cur >= 0) CSS.highlights.set('acd-find-cur', new Highlight(FD.ranges[FD.cur]));
    else CSS.highlights.delete('acd-find-cur');
  }
  if (reveal && FD.cur >= 0) revealRange(FD.ranges[FD.cur]);
}
function revealRange(r) {
  const c = chat();
  // Výskyt ve sbalené kartě nástroje → kartu rozbalit.
  for (let p = r.startContainer.parentElement; p && p !== c; p = p.parentElement) if (p.tagName === 'DETAILS' && !p.open) p.open = true;
  const rect = r.getBoundingClientRect(), cr = c.getBoundingClientRect();
  if (rect.top < cr.top + 40 || rect.bottom > cr.bottom - 40) c.scrollTop += rect.top - cr.top - c.clientHeight / 2;
  if (!canHighlight()) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
}
function stepFind(delta) {
  if (!FD.ranges.length) { runFind(false); return; }
  FD.cur = (FD.cur + delta + FD.ranges.length) % FD.ranges.length;
  paintFind(true);
}
function setupFind() {
  const i = $('#find-input');
  i.addEventListener('input', () => { clearTimeout(FD.timer); FD.timer = setTimeout(() => runFind(false), 150); });
  i.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(FD.timer); stepFind(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
  });
  $('#find-next').addEventListener('click', () => stepFind(1));
  $('#find-prev').addEventListener('click', () => stepFind(-1));
  $('#find-close').addEventListener('click', closeFind);
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return; // v dialozích hledá prohlížeč
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); }
    else if (e.key === 'F3' && !$('#find').hidden) { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  });
}
