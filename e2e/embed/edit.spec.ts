// The Edit text tool (D-215) through the embed, on the lab's wordy landing page (/copy): the
// reviewer turns the tool on, cuts and rewrites text in place, links do not open while editing,
// Esc opens the composer with the word diff, "Write like this" is chosen, Send. The capture holds
// one `edit` item with every passage, and the agent's folder README has a Text edits section with
// git word diffs and the edit file.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LAB, SERVER, embedCaptures, ensureProject, labUrl, nextCapture, rotateKey, signInOwner, toolbarShown, ui, wake, type Owner } from './helpers.ts';

let owner: Owner;
let key: string;
const OUT = process.env.EDIT_SAMPLE_DIR;

test.beforeAll(async ({ browser }) => {
  owner = await signInOwner(browser);
  key = await rotateKey(owner, await ensureProject(owner, LAB));
});
test.afterAll(async () => {
  await owner?.close();
});

/** Select `text` inside the first element matching `sel`. */
async function select(page: Page, sel: string, text: string) {
  const ok = await page.evaluate(
    ([sel, text]) => {
      const root = document.querySelector(sel!);
      if (!root) return false;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const i = n.data.indexOf(text!);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + text!.length);
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
        return true;
      }
      return false;
    },
    [sel, text],
  );
  expect(ok, `"${text}" in ${sel}`).toBe(true);
}

test('edit the page text in place: the agent gets the passages and a word diff', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const before = (await embedCaptures(owner)).map((c) => c.id);
  await page.goto(labUrl(key, '/copy'));
  await toolbarShown(page);
  await wake(page);
  await page.keyboard.press('e');
  await expect(ui(page, 'review-tool-edit')).toHaveAttribute('aria-pressed', 'true');
  await expect(ui(page, 'review-edit-row')).toBeVisible();
  expect(await page.evaluate(() => document.body.isContentEditable)).toBe(true);

  // a link does not open while editing
  await page.locator('a.cta').click();
  expect(new URL(page.url()).hash).toBe('');

  await select(page, 'h1', "with Shiftly's powerful, all-in-one scheduling platform");
  await page.keyboard.press('Backspace');
  await select(page, '.lede', "Whether you're a small business owner just starting out or a seasoned manager with years of experience, Shiftly is here to help you every step of the way. Simply sign");
  await page.keyboard.type('Sign');
  await select(page, '.lede', ". It's really that easy!");
  await page.keyboard.type('.');
  await select(page, '.features article p', "Don't worry if you've never scheduled a shift before! Our intuitive, user-friendly scheduler is designed to guide you through every single step of the process, so you can feel confident and empowered as you build");
  await page.keyboard.type('Build');
  await select(page, '.faq p', 'Not at all! We understand that learning new software can be intimidating, so we\'ve made sure that Shiftly is as simple and straightforward as possible. In fact, most');
  await page.keyboard.type('No. Most');
  await select(page, '.faq p', ', ready and eager to help you with any questions you might have');
  await page.keyboard.press('Delete');
  // one letter replaced and one letter cut: the marks hold exactly those letters
  await select(page, '.faq h2', 'q');
  await page.keyboard.type('p');
  expect(await page.locator('.faq h2 del[data-tb-diff]').allTextContents()).toEqual(['q']);
  expect(await page.locator('.faq h2 ins[data-tb-diff]').allTextContents()).toEqual(['p']);
  await select(page, '.faq h3:nth-of-type(2)', 'l');
  await page.keyboard.press('Backspace');
  expect(await page.locator('.faq h3 ins[data-tb-diff]').count()).toBe(0);
  await expect(ui(page, 'review-edit-card').filter({ hasText: 'Cut "q", added "p"' })).toBeVisible();
  // undo both, so the rest of the test sees the four passages
  await page.locator('.faq h3 del[data-tb-diff]').click();
  await page.locator('.faq h2 ins[data-tb-diff]').evaluate((n) => n.remove());
  await page.locator('.faq h2 del[data-tb-diff]').click();
  await expect(page.locator('.faq h2')).toHaveText('Frequently asked questions');
  await expect(page.locator('del[data-tb-diff]').first()).toBeVisible();
  await ui(page, 'review-edit-card-note').nth(1).fill('Nobody needs to be told who the product is for twice.');
  await page.evaluate(() => scrollTo(0, 0));
  if (OUT) await page.screenshot({ path: `${OUT}/editing.png` });

  await page.keyboard.press('Escape'); // leaves the card's field
  await page.keyboard.press('Escape');
  await expect(ui(page, 'review-composer')).toHaveAttribute('data-kind', 'edit');
  expect(await page.evaluate(() => document.body.isContentEditable), 'edit mode ends').toBe(false);
  await expect(page.locator('del[data-tb-diff]').first()).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  if (OUT) await page.screenshot({ path: `${OUT}/inline.png` });
  await ui(page, 'review-edit-direction').click();
  await ui(page, 'review-comment').fill('Too much hand-holding. Trust the reader: say what it does once and stop.');
  if (OUT) await page.screenshot({ path: `${OUT}/composer.png` });
  await ui(page, 'review-add').click();
  await expect(ui(page, 'review-pin')).toHaveCount(1);
  expect(await page.locator('del[data-tb-diff]').count(), 'the drawn diff comes off the page').toBe(0);
  await expect(page.locator('h1')).toHaveText('Unlock the full potential of your team');

  await ui(page, 'review-send').click();
  await page.keyboard.type('Landing copy: cut the hand-holding');
  await page.keyboard.press('Enter');
  await expect(page.locator('toolbar-root [role=status]', { hasText: 'Sent 1 note' })).toBeVisible({ timeout: 30_000 });

  const cap = await nextCapture(owner, before);
  const r = await owner.api.get(`${SERVER}/api/v1/recordings/${cap.id}/feedback`);
  const items = ((await r.json()) as { items: { kind: string; edit?: { mode: string; hunks: { before: string; after: string }[] } }[] }).items;
  expect(items).toHaveLength(1);
  expect(items[0]!.kind).toBe('edit');
  expect(items[0]!.edit!.mode).toBe('direction');
  expect(items[0]!.edit!.hunks.length).toBe(4);
  expect(items[0]!.edit!.hunks[0]!.after).toBe('Unlock the full potential of your team');

  const tgz = await owner.api.get(`${SERVER}/api/v1/recordings/${cap.id}/folder`);
  expect(tgz.status()).toBe(200);
  const dir = OUT ?? test.info().outputPath('folder');
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/folder.tgz`, await tgz.body());
  execFileSync('tar', ['xzf', `${dir}/folder.tgz`, '-C', dir]);
  const readme = readFileSync(`${dir}/.feedback/${cap.id}/README.md`, 'utf8');
  expect(readme).toContain('## Text edits');
  expect(readme).toContain("[- with Shiftly's powerful, all-in-one scheduling platform-]");
  expect(readme).toContain('Mode `direction` (Write like this).');
  expect(readme).toContain('Nobody needs to be told who the product is for twice.');
  const ed = JSON.parse(readFileSync(`${dir}/.feedback/${cap.id}/annotations/a01.edit.json`, 'utf8')) as { hunks: unknown[] };
  expect(ed.hunks).toHaveLength(4);
});
