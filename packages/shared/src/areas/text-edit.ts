// Text edits (D-215): the reviewer edits the page's text in place (the toolbar's Edit text tool)
// and the agent gets what changed, as before and after text per passage and a word diff. One
// feedback item of kind `edit` holds one edit session: every passage changed between turning the
// tool on and Done. Import from '@toolbar/shared/areas/text-edit'.
import { z } from 'zod';

/**
 * How the agent should read the edits.
 * - `exact`: put this wording in the source, as the reviewer typed it
 * - `direction`: these edits show the voice the reviewer wants; apply them, then make the same
 *   kind of change to similar text elsewhere
 */
export const TEXT_EDIT_MODES = ['exact', 'direction'] as const;
export type TextEditMode = (typeof TEXT_EDIT_MODES)[number];

export const textEditHunkSchema = z.object({
  /** the passage's text before the edit, as the page rendered it (whitespace collapsed, blocks joined by newlines) */
  before: z.string().max(20_000),
  /** the same passage after the edit */
  after: z.string().max(20_000),
  /** selector of the first element of the passage */
  selector: z.string().max(2000).optional(),
  /** its tag (h1, p, li ...) */
  tag: z.string().max(40).optional(),
  /** the nearest heading above it, for finding it in the source */
  heading: z.string().max(300).optional(),
  /** the unchanged text just before the passage, so a passage cut whole still has a place */
  prev: z.string().max(300).optional(),
  /** the reviewer's note on this passage: why it was cut or changed */
  note: z.string().max(4000).optional(),
});
export type TextEditHunk = z.infer<typeof textEditHunkSchema>;

export const textEditSchema = z.object({
  mode: z.enum(TEXT_EDIT_MODES).default('exact'),
  hunks: z.array(textEditHunkSchema).min(1).max(200),
});
export type TextEdit = z.infer<typeof textEditSchema>;

// ---------- word diff ----------

export type DiffOp = { op: '=' | '-' | '+'; text: string };

/** Words, runs of whitespace and single punctuation marks, so "you." against "you" changes only the dot. */
export function tokenize(s: string): string[] {
  return s.match(/\s+|[\p{L}\p{N}'’_-]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

const MAX_CELLS = 4_000_000;

/**
 * Word diff of two texts: equal, removed and added runs in order. LCS over tokens after the common
 * head and tail are cut; past MAX_CELLS the middle is one removal and one addition.
 */
export function wordDiff(before: string, after: string): DiffOp[] {
  const a = tokenize(before);
  const b = tokenize(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const A = a.slice(head, a.length - tail);
  const B = b.slice(head, b.length - tail);
  const raw: DiffOp[] = [];
  if (head) raw.push({ op: '=', text: a.slice(0, head).join('') });
  if (A.length && B.length && A.length * B.length <= MAX_CELLS) {
    const n = A.length;
    const m = B.length;
    // lcs[i][j] = LCS of A[i..] and B[j..], one flat array
    const lcs = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--) lcs[i * (m + 1) + j] = A[i] === B[j] ? lcs[(i + 1) * (m + 1) + j + 1]! + 1 : Math.max(lcs[(i + 1) * (m + 1) + j]!, lcs[i * (m + 1) + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) {
        raw.push({ op: '=', text: A[i]! });
        i++;
        j++;
      } else if (lcs[(i + 1) * (m + 1) + j]! >= lcs[i * (m + 1) + j + 1]!) raw.push({ op: '-', text: A[i++]! });
      else raw.push({ op: '+', text: B[j++]! });
    }
    while (i < n) raw.push({ op: '-', text: A[i++]! });
    while (j < m) raw.push({ op: '+', text: B[j++]! });
  } else {
    if (A.length) raw.push({ op: '-', text: A.join('') });
    if (B.length) raw.push({ op: '+', text: B.join('') });
  }
  if (tail) raw.push({ op: '=', text: a.slice(a.length - tail).join('') });
  return tidy(raw);
}

/**
 * Merge runs, and fold short equal runs (whitespace, or one word between two changes) into the
 * changes around them, so a cut reads as one removal instead of a comb of pieces.
 */
function tidy(ops: DiffOp[]): DiffOp[] {
  const merged = merge(ops);
  const out: DiffOp[] = [];
  for (let k = 0; k < merged.length; k++) {
    const o = merged[k]!;
    const prev = out[out.length - 1];
    const next = merged[k + 1];
    if (o.op === '=' && prev && prev.op !== '=' && next && next.op !== '=' && (/^\s*$/.test(o.text) || (o.text.trim().length <= 3 && tokenize(o.text).filter((t) => t.trim()).length === 1))) {
      out.push({ op: '-', text: o.text }, { op: '+', text: o.text });
      continue;
    }
    out.push(o);
  }
  // group each change region as all removals then all additions
  const grouped: DiffOp[] = [];
  let del = '';
  let ins = '';
  const flush = () => {
    if (del) grouped.push({ op: '-', text: del });
    if (ins) grouped.push({ op: '+', text: ins });
    del = ins = '';
  };
  for (const o of out) {
    if (o.op === '-') del += o.text;
    else if (o.op === '+') ins += o.text;
    else {
      flush();
      grouped.push(o);
    }
  }
  flush();
  // a removal and an addition that are the same text cancel out
  return merge(grouped).flatMap((o, k, all) => {
    const n = all[k + 1];
    if (o.op === '-' && n?.op === '+' && n.text === o.text) return [{ op: '=' as const, text: o.text }];
    if (o.op === '+' && all[k - 1]?.op === '-' && all[k - 1]!.text === o.text) return [];
    return [o];
  });
}

function merge(ops: DiffOp[]): DiffOp[] {
  const out: DiffOp[] = [];
  for (const o of ops) {
    if (!o.text) continue;
    const last = out[out.length - 1];
    if (last && last.op === o.op) last.text += o.text;
    else out.push({ ...o });
  }
  return out;
}

/** git's word-diff format: [-removed-]{+added+} inside the unchanged text. */
export function wordDiffText(ops: DiffOp[]): string {
  return ops.map((o) => (o.op === '=' ? o.text : o.op === '-' ? `[-${o.text}-]` : `{+${o.text}+}`)).join('');
}

export const wordCount = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) ?? []).length;

/** Words removed and added over every passage of an edit. */
export function editStats(hunks: readonly Pick<TextEditHunk, 'before' | 'after'>[]): { removed: number; added: number; before: number; after: number } {
  let removed = 0;
  let added = 0;
  let before = 0;
  let after = 0;
  for (const h of hunks) {
    before += wordCount(h.before);
    after += wordCount(h.after);
    for (const o of wordDiff(h.before, h.after)) {
      if (o.op === '-') removed += wordCount(o.text);
      else if (o.op === '+') added += wordCount(o.text);
    }
  }
  return { removed, added, before, after };
}

/** "cut 120 words, added 4" */
export function statsLine(s: { removed: number; added: number }): string {
  const w = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;
  const parts = [s.removed ? `cut ${w(s.removed)}` : '', s.added ? `added ${w(s.added)}` : ''].filter(Boolean);
  return parts.join(', ') || 'no word changes';
}

/**
 * A phrase from the passage's old text that is likely to be in the source verbatim: the longest
 * run of words inside one line with no markup-prone punctuation, at most eight words.
 */
export function searchPhrase(before: string): string {
  const lines = before.split('\n').map((l) => l.trim()).filter(Boolean);
  let best = '';
  for (const line of lines) {
    for (const piece of line.split(/[“”"<>{}\[\]|*_`#&]+/)) {
      const words = piece.trim().split(/\s+/).filter(Boolean);
      const cand = words.slice(0, 8).join(' ');
      if (cand.length > best.length) best = cand;
    }
    if (best.split(' ').length >= 6) break;
  }
  return best;
}

export const MODE_TEXT: Record<TextEditMode, string> = {
  exact: 'Make the source render the new text of each passage exactly. Change nothing else.',
  direction:
    'Make the source render the new text of each passage, then make the same kind of cut to similar text the reviewer did not touch (other sections of this page, sibling pages, shared components): remove what the reviewer removed in kind (reassurance, filler, repetition, hype), keep what they kept in kind, and never change what the text claims.',
};

/** The mode as the README and the toolbar name it. */
export const MODE_LABEL: Record<TextEditMode, string> = { exact: 'Use this wording', direction: 'Write like this' };
