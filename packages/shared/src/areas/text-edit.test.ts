import { describe, expect, it } from 'vitest';
import { editStats, searchPhrase, statsLine, wordDiff, wordDiffText } from './text-edit.ts';

describe('wordDiff', () => {
  it('keeps unchanged text and marks a cut as one removal', () => {
    const ops = wordDiff('Our powerful, cutting-edge platform helps you ship faster.', 'We help you ship faster.');
    expect(wordDiffText(ops)).toBe('[-Our powerful, cutting-edge platform helps-]{+We help+} you ship faster.');
  });
  it('reads a pure deletion', () => {
    expect(wordDiffText(wordDiff('Simply click the button below to get started right away.', 'Click the button to get started.'))).toBe(
      '[-Simply click-]{+Click+} the button [-below -]to get started[- right away-].',
    );
  });
  it('handles an emptied passage and a new one', () => {
    expect(wordDiff('Gone now.', '')).toEqual([{ op: '-', text: 'Gone now.' }]);
    expect(wordDiff('', 'New')).toEqual([{ op: '+', text: 'New' }]);
    expect(wordDiff('same', 'same')).toEqual([{ op: '=', text: 'same' }]);
  });
  it('counts words', () => {
    const s = editStats([{ before: 'one two three four', after: 'one four' }]);
    expect(s).toEqual({ removed: 2, added: 0, before: 4, after: 2 });
    expect(statsLine(s)).toBe('cut 2 words');
  });
  it('picks a search phrase', () => {
    expect(searchPhrase('Don\'t worry if this seems complicated at first, we will walk you through it.')).toBe("Don't worry if this seems complicated at first,");
  });
});
