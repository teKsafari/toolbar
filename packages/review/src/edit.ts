// The Edit text tool (D-215): the page's text becomes editable, the reviewer cuts and rewrites in
// place, and Done turns what changed into passages of before and after text. The page is read as
// text blocks (the nearest non-inline element around each run of text, with the text of its
// inline children); blocks unchanged on both sides anchor the comparison, and each run of changed
// blocks between two anchors is one passage, so a paragraph merged into the one above or split in
// two still reads as one change.
import { UI_HOST_TAG } from '@toolbar/shared/constants';
import type { TextEditHunk } from '@toolbar/shared/areas/text-edit';
import { targetOf } from './page';
import { wordDiff } from '@toolbar/shared/areas/text-edit';

/** A cut the reviewer made in suggesting mode: the text stays on the page, struck through, until Done. */
export const isCut = (n: Node | null): n is HTMLElement => !!n && n.nodeType === 1 && (n as Element).localName === 'del' && (n as Element).hasAttribute('data-tb-diff');

export interface Block {
  el: Element;
  text: string;
}

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'input', 'select', 'option', 'svg', 'canvas', 'video', 'audio', 'iframe']);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Every text block of the page in document order, with its text (whitespace collapsed). */
export function readBlocks(root: Element = document.body): Block[] {
  const blockOf = new Map<Element, Element | null>();
  const isBlock = (el: Element): boolean => {
    const d = getComputedStyle(el).display;
    return d !== 'contents' && !d.startsWith('inline') && d !== 'ruby';
  };
  const visible = new Map<Element, boolean>();
  const shown = (el: Element) => {
    let v = visible.get(el);
    if (v === undefined) {
      v = typeof el.checkVisibility === 'function' ? el.checkVisibility() : true;
      visible.set(el, v);
    }
    return v;
  };
  const nearest = (start: Element): Element | null => {
    const seen: Element[] = [];
    let found: Element | null = null;
    for (let e: Element | null = start; e; e = e.parentElement) {
      const known = blockOf.get(e);
      if (known !== undefined) {
        found = known;
        break;
      }
      seen.push(e);
      if (e === root || isBlock(e)) {
        found = e;
        break;
      }
    }
    for (const s of seen) blockOf.set(s, found);
    return found;
  };
  const parts = new Map<Element, string[]>();
  let last: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        const el = n as Element;
        if (el.localName === UI_HOST_TAG || SKIP.has(el.localName) || el.getAttribute('aria-hidden') === 'true' || isCut(el)) return NodeFilter.FILTER_REJECT;
        return el.localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.nodeType === 1 ? (n as Element).parentElement : n.parentElement;
    if (!parent) continue;
    const b = nearest(parent);
    if (!b || !shown(b)) continue;
    const text = n.nodeType === 1 ? ' ' : (n as Text).data;
    if (!text) continue;
    let list = parts.get(b);
    if (!list) {
      // a block's place in the order is where its first text is
      if (!/\S/.test(text)) continue;
      parts.set(b, (list = []));
    }
    // text of this block resumes after a nested block: keep the words apart
    if (last !== b && list.length) list.push(' ');
    list.push(text);
    last = b;
  }
  const out: Block[] = [];
  for (const [el, list] of parts) {
    const text = norm(list.join(''));
    if (text) out.push({ el, text });
  }
  return out;
}

export interface Passage extends TextEditHunk {
  /** the element the pin goes on: the first changed block still on the page, else the one before */
  at: Element | null;
  /** one element on both sides: the diff can be drawn inside it on the page */
  el?: Element;
}

const clipEnd = (s: string, n: number) => (s.length > n ? `…${s.slice(s.length - n + 1)}` : s);

/** The passages that changed between two readings of the page. */
export function diffBlocks(before: Block[], after: Block[]): Passage[] {
  const afterAt = new Map<Element, number>();
  after.forEach((b, j) => afterAt.set(b.el, j));
  // anchors: blocks on both sides with the same text, in the same order
  const anchors: [number, number][] = [[-1, -1]];
  let lastJ = -1;
  before.forEach((b, i) => {
    const j = afterAt.get(b.el);
    if (j !== undefined && j > lastJ && after[j]!.text === b.text) {
      anchors.push([i, j]);
      lastJ = j;
    }
  });
  anchors.push([before.length, after.length]);
  const out: Passage[] = [];
  for (let k = 1; k < anchors.length; k++) {
    const [pi, pj] = anchors[k - 1]!;
    const [ci, cj] = anchors[k]!;
    const was = before.slice(pi + 1, ci);
    const now = after.slice(pj + 1, cj);
    if (!was.length && !now.length) continue;
    // the same elements on both sides: one passage each, as the source has them
    if (was.length === now.length && was.every((b, i) => b.el === now[i]!.el)) {
      was.forEach((b, i) => {
        if (b.text !== now[i]!.text) out.push({ ...passage([b], [now[i]!], i === 0 ? (pi >= 0 ? before[pi]! : null) : was[i - 1]!, headingBefore(before, pi + 1 + i)), el: b.el });
      });
      continue;
    }
    const p = passage(was, now, pi >= 0 ? before[pi]! : null, headingBefore(before, pi + 1));
    if (p.before !== p.after) out.push(p);
  }
  return out;
}

/** The text the nearest heading above block `i` had before the edit (the source still says that). */
function headingBefore(before: Block[], i: number): string | undefined {
  for (let k = i - 1; k >= 0; k--) if (/^h[1-6]$/.test(before[k]!.el.localName)) return before[k]!.text.slice(0, 300);
  return undefined;
}

function passage(was: Block[], now: Block[], prev: Block | null, heading: string | undefined): Passage {
  const beforeText = was.map((b) => b.text).join('\n');
  const afterText = now.map((b) => b.text).join('\n');
  const prevEl = prev?.el ?? null;
  const at = now.find((b) => b.el.isConnected)?.el ?? was.find((b) => b.el.isConnected)?.el ?? (prevEl?.isConnected ? prevEl : null);
  const t = at ? targetOf(at) : null;
  return {
    before: beforeText.slice(0, 20_000),
    after: afterText.slice(0, 20_000),
    ...(t ? { selector: t.selector.slice(0, 2000), tag: t.tag.slice(0, 40) } : {}),
    ...(heading ? { heading } : {}),
    ...(prev ? { prev: clipEnd(prev.text, 120) } : {}),
    at,
  };
}

// ---------- suggesting mode (D-215) ----------
// Like a word processor's suggesting mode: deleting text does not remove it, it wraps it in a
// struck-through <del data-tb-diff> (not editable, left out of readBlocks), typed text is marked
// with a green CSS highlight, and both show while the reviewer edits. Done reads the page without
// the cuts; when the note is added or cancelled the cuts are taken off the page.

const INS = 'tb-edit-ins';
let sheet: CSSStyleSheet | null = null;

/** Our styles in the page's own document: a constructed sheet, so a strict CSP still applies it. */
function pageStyles() {
  if (sheet) return;
  sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `del[data-tb-diff]{color:#b91c1c!important;background:rgb(220 38 38 / .12)!important;text-decoration:line-through!important;text-decoration-thickness:1px!important;cursor:pointer;border-radius:2px}
del[data-tb-diff]:hover{background:rgb(220 38 38 / .22)!important}
ins[data-tb-diff]{color:inherit!important;background:rgb(22 163 74 / .22)!important;text-decoration:none!important;border-radius:2px}`,
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

/** Text nodes whose nearest block is `el`, in order, cuts left out (the text readBlocks gave the block). */
function ownText(el: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        const e = n as Element;
        if (e.localName === UI_HOST_TAG || SKIP.has(e.localName) || e.getAttribute('aria-hidden') === 'true' || isCut(e)) return NodeFilter.FILTER_REJECT;
        const d = getComputedStyle(e).display;
        if (d !== 'contents' && !d.startsWith('inline') && d !== 'ruby') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** Ranges of the words typed into `el` (the + runs of its word diff), or none when the text does not match. */
export function insertRanges(el: Element, before: string, after: string): Range[] {
  if (!el.isConnected) return [];
  const map: { n: Text; o: number }[] = [];
  let norm = '';
  let space: { n: Text; o: number } | null = null;
  for (const n of ownText(el)) {
    for (let o = 0; o < n.data.length; o++) {
      if (/\s/.test(n.data[o]!)) {
        if (norm && !space) space = { n, o };
        continue;
      }
      if (space) {
        norm += ' ';
        map.push(space);
        space = null;
      }
      norm += n.data[o];
      map.push({ n, o });
    }
  }
  if (norm !== after) return [];
  const out: Range[] = [];
  let pos = 0;
  for (const op of wordDiff(before, after)) {
    if (op.op === '-') continue;
    if (op.op === '+') {
      // the space that joins the typed words to the text is not part of what was typed
      const lead = op.text.length - op.text.trimStart().length;
      const trail = op.text.length - op.text.trimEnd().length;
      const a = map[pos + lead];
      const b = map[pos + op.text.length - 1 - trail];
      if (a && b && op.text.trim()) {
        const r = document.createRange();
        r.setStart(a.n, a.o);
        r.setEnd(b.n, b.o + 1);
        out.push(r);
      }
    }
    pos += op.text.length;
  }
  return out;
}

/** Mark the typed words on the page (replaces what was marked before). */
export function markInserts(ranges: Range[]) {
  if (typeof Highlight !== 'function' || !CSS.highlights) return;
  pageStyles();
  if (ranges.length) CSS.highlights.set(INS, new Highlight(...ranges));
  else CSS.highlights.delete(INS);
}

/** Put a cut's text back. */
export function restoreCut(del: Element) {
  del.replaceWith(...del.childNodes);
}

/** Take the struck-through cuts and the typed-word marks off the page: it shows the edited text. */
export function clearSuggestions() {
  for (const d of document.querySelectorAll('del[data-tb-diff]')) d.remove();
  for (const i of document.querySelectorAll('ins[data-tb-diff]')) i.replaceWith(...i.childNodes);
  markInserts([]);
}

/** Wrap the editable text of `range` in cuts; the cuts, merged with cuts beside them. */
function strike(range: Range): HTMLElement[] {
  const root = range.commonAncestorContainer;
  const texts: Text[] = [];
  if (root.nodeType === 3) texts.push(root as Text);
  else {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (range.intersectsNode(n)) texts.push(n as Text);
  }
  const dels: HTMLElement[] = [];
  for (const t of texts) {
    if (!t.parentElement?.isContentEditable || t.parentElement.closest('del[data-tb-diff]')) continue;
    const start = t === range.startContainer ? range.startOffset : 0;
    const end = t === range.endContainer ? range.endOffset : t.data.length;
    if (end <= start) continue;
    // the reviewer's own typing: deleting it removes it
    const typed = t.parentElement.closest('ins[data-tb-diff]');
    if (typed) {
      t.deleteData(start, end - start);
      if (!typed.textContent) typed.remove();
      continue;
    }
    let node = t;
    if (end < node.data.length) node.splitText(end);
    if (start > 0) node = node.splitText(start);
    let del: HTMLElement = document.createElement('del');
    del.dataset.tbDiff = '';
    del.setAttribute('contenteditable', 'false');
    node.before(del);
    del.append(node);
    const prev = del.previousSibling;
    if (isCut(prev)) {
      prev.append(...del.childNodes);
      del.remove();
      del = prev;
    }
    const next = del.nextSibling;
    if (isCut(next)) {
      del.append(...next.childNodes);
      next.remove();
    }
    if (!dels.includes(del)) dels.push(del);
  }
  return dels;
}

/** Insert typed text at the caret inside a green mark: the one the caret is in or right after, else a new one. */
function typeText(text: string) {
  const sel = getSelection();
  if (!sel?.rangeCount) return;
  const r = sel.getRangeAt(0);
  let node: Node = r.startContainer;
  let off = r.startOffset;
  const markOf = (n: Node | null) => (n && n.nodeType === 1 && (n as Element).matches('ins[data-tb-diff]') ? (n as Element) : null);
  let t: Text | null = null;
  const inMark = (node.nodeType === 3 ? node.parentElement : (node as Element))?.closest('ins[data-tb-diff]');
  if (inMark && node.nodeType === 3) t = node as Text;
  else {
    // right after a mark: keep typing into it
    const before = node.nodeType === 3 ? (off === 0 ? node.previousSibling : null) : node.childNodes[off - 1] ?? null;
    const prev = markOf(before);
    if (prev) {
      t = (prev.lastChild as Text | null) ?? prev.appendChild(document.createTextNode(''));
      off = t.data.length;
    }
  }
  if (!t) {
    const ins = document.createElement('ins');
    ins.dataset.tbDiff = '';
    t = ins.appendChild(document.createTextNode(''));
    off = 0;
    r.insertNode(ins);
  }
  t.insertData(off, text);
  const c = document.createRange();
  c.setStart(t, off + text.length);
  c.collapse(true);
  sel.removeAllRanges();
  sel.addRange(c);
}

const DELETES = /^delete/;
const REPLACES = new Set(['insertText', 'insertReplacementText', 'insertFromPaste', 'insertFromDrop', 'insertParagraph', 'insertLineBreak', 'insertFromYank']);

/**
 * Edit mode on the page in suggesting mode: the body becomes editable (our own host stays
 * read-only, spell checking off), deletions become cuts and `changed` runs after every edit.
 * Returns the function that puts the page back to normal editing state (cuts stay until cleared).
 */
export function makeEditable(changed: () => void): () => void {
  pageStyles();
  const body = document.body;
  const host = document.querySelector(UI_HOST_TAG);
  const had = { ce: body.getAttribute('contenteditable'), sc: body.getAttribute('spellcheck'), host: host?.getAttribute('contenteditable') ?? null };
  body.setAttribute('contenteditable', 'true');
  body.setAttribute('spellcheck', 'false');
  host?.setAttribute('contenteditable', 'false');
  body.dataset.tbEditing = '';
  const undo: HTMLElement[] = [];
  const caret = (node: Node, after: boolean) => {
    const s = getSelection();
    if (!s) return;
    const r = document.createRange();
    if (after) r.setStartAfter(node);
    else r.setStartBefore(node);
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
  };
  const onBefore = (ev: Event) => {
    const e = ev as InputEvent;
    const t = e.target as Element | null;
    if (!t || t.localName === UI_HOST_TAG || !(t as HTMLElement).isContentEditable || t.closest('input,textarea')) return;
    const sel = getSelection();
    if (!sel?.rangeCount) return;
    if (e.inputType === 'historyUndo') {
      const d = undo.pop();
      if (d?.isConnected) {
        e.preventDefault();
        restoreCut(d);
        changed();
      }
      return;
    }
    if (DELETES.test(e.inputType)) {
      e.preventDefault();
      const back = /Backward/.test(e.inputType);
      let range = sel.getRangeAt(0).cloneRange();
      // a caret: take the character, word or line beside it, stepping over cuts already made
      for (let i = 0; i < 6 && range.collapsed; i++) {
        sel.modify('extend', back ? 'backward' : 'forward', /Word/.test(e.inputType) ? 'word' : /Line/.test(e.inputType) ? 'lineboundary' : 'character');
        const r = sel.getRangeAt(0).cloneRange();
        if (r.collapsed) break;
        const frag = r.cloneContents();
        const plain = [...frag.childNodes].some((n) => !isCut(n) && (n.textContent ?? '') !== '');
        if (plain) range = r;
        else {
          // only cuts in reach: move past them and try again
          if (back) sel.collapseToStart();
          else sel.collapseToEnd();
        }
      }
      if (range.collapsed) return;
      const dels = strike(range);
      if (!dels.length) return;
      undo.push(...dels);
      caret(back ? dels[0]! : dels[dels.length - 1]!, !back);
      changed();
      return;
    }
    if (!REPLACES.has(e.inputType)) return;
    const paragraph = e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak';
    if (paragraph && sel.isCollapsed) return; // a new line: the browser's own
    e.preventDefault();
    if (!sel.isCollapsed) {
      const dels = strike(sel.getRangeAt(0));
      if (dels.length) {
        undo.push(...dels);
        caret(dels[dels.length - 1]!, true);
      } else sel.collapseToEnd();
    }
    if (e.inputType === 'insertParagraph') document.execCommand('insertParagraph');
    else if (e.inputType === 'insertLineBreak') document.execCommand('insertLineBreak');
    else {
      const text = (e.data ?? e.dataTransfer?.getData('text/plain') ?? '').replace(/\s*\n\s*/g, ' ');
      if (text) typeText(text);
    }
    changed();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onInput = () => {
    clearTimeout(timer);
    timer = setTimeout(changed, 120);
  };
  document.addEventListener('beforeinput', onBefore, true);
  document.addEventListener('input', onInput, true);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('beforeinput', onBefore, true);
    document.removeEventListener('input', onInput, true);
    const put = (el: Element | null | undefined, name: string, v: string | null) => (v === null ? el?.removeAttribute(name) : el?.setAttribute(name, v));
    put(body, 'contenteditable', had.ce);
    put(body, 'spellcheck', had.sc);
    put(host, 'contenteditable', had.host);
    delete body.dataset.tbEditing;
  };
}
