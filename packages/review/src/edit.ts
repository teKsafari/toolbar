// The Edit text tool (D-215): the page's text becomes editable, the reviewer cuts and rewrites in
// place, and Done turns what changed into passages of before and after text. The page is read as
// text blocks (the nearest non-inline element around each run of text, with the text of its
// inline children); blocks unchanged on both sides anchor the comparison, and each run of changed
// blocks between two anchors is one passage, so a paragraph merged into the one above or split in
// two still reads as one change.
import { UI_HOST_TAG } from '@toolbar/shared/constants';
import type { TextEditHunk } from '@toolbar/shared/areas/text-edit';
import { targetOf } from './page';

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
        if (el.localName === UI_HOST_TAG || SKIP.has(el.localName) || el.getAttribute('aria-hidden') === 'true') return NodeFilter.FILTER_REJECT;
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
        if (b.text !== now[i]!.text) out.push(passage([b], [now[i]!], i === 0 ? (pi >= 0 ? before[pi]! : null) : was[i - 1]!, headingBefore(before, pi + 1 + i)));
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

/**
 * Edit mode on the page: the body becomes editable (our own host stays read-only), spell checking
 * is off so the page does not fill with red lines. Returns the function that puts it back.
 */
export function makeEditable(): () => void {
  const body = document.body;
  const host = document.querySelector(UI_HOST_TAG);
  const had = { ce: body.getAttribute('contenteditable'), sc: body.getAttribute('spellcheck'), host: host?.getAttribute('contenteditable') ?? null };
  body.setAttribute('contenteditable', 'true');
  body.setAttribute('spellcheck', 'false');
  host?.setAttribute('contenteditable', 'false');
  body.dataset.tbEditing = '';
  return () => {
    const put = (el: Element | null | undefined, name: string, v: string | null) => (v === null ? el?.removeAttribute(name) : el?.setAttribute(name, v));
    put(body, 'contenteditable', had.ce);
    put(body, 'spellcheck', had.sc);
    put(host, 'contenteditable', had.host);
    delete body.dataset.tbEditing;
  };
}
