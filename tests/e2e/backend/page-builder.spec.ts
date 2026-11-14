import type { FrameLocator, Locator, Page } from '@playwright/test';
import { escapeRegExp } from '../support/content';
import { isDesktopProject, runId } from '../support/env';
import { acceptDialogs } from '../support/forms';
import { expectAfterReload } from '../support/navigation';
import { expect, test } from '../support/session';

/**
 * Page builder (Admin → Pages → editor): add block, undo, redo, preview,
 * publish, restore a version.
 *
 * What the test leans on (stable contracts in components/pagebuilder):
 *   · "New page" dialog: template radios, "Page title", "Address", "Create and open editor"
 *   · the section list is `<ol aria-label="Page sections">` with one "Reorder …" handle per block
 *   · "Add the first section" / "Add a section at the end" open the block picker dialog
 *     (search box "Search sections")
 *   · the live canvas is an iframe titled "Live preview of the page draft" showing
 *     /preview/<pageId>, where every block is a `section[data-block-id]`
 *   · toolbar: "Undo (Ctrl+Z)", "Redo (Ctrl+Shift+Z)", "History", "Publish" (native confirm)
 *   · "Version history" lists versions with "Live" / "Published earlier" badges and a Restore button
 *   · field labels come from the block definitions (heading block → "Heading")
 * It creates its own page (`/e2e-page-<id>`) and never touches existing pages.
 * Desktop only: the editor is a desktop tool.
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');

const SAVE_TIMEOUT = 20_000; // autosave of the draft + canvas refresh

type Editor = {
  page: Page;
  canvas: FrameLocator;
  /** blocks as rendered in the live canvas */
  canvasBlocks: Locator;
  /** one drag handle per block in the section list */
  treeBlocks: Locator;
};

function editorOf(page: Page): Editor {
  const canvas = page.frameLocator('iframe[title="Live preview of the page draft"]');
  return {
    page,
    canvas,
    canvasBlocks: canvas.locator('section[data-block-id]'),
    treeBlocks: page.getByRole('list', { name: 'Page sections' }).getByRole('button', { name: /^Reorder / }),
  };
}

/** "Add section" → search the picker → choose a block by its label. */
async function addBlock(editor: Editor, label: string): Promise<void> {
  // an empty page offers "Add the first section"; afterwards the list ends with "Add a section at the end"
  await editor.page.getByRole('button', { name: /^Add (the first section|a section at the end)$/ }).click();
  const picker = editor.page.getByRole('dialog');
  await picker.getByRole('searchbox', { name: 'Search sections' }).fill(label);
  await picker.getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}`) }).click();
  await expect(picker).toBeHidden();
}

/** Select a block in the section list so the properties panel shows its fields. */
async function selectBlock(editor: Editor, label: string): Promise<void> {
  await editor.page
    .getByRole('list', { name: 'Page sections' })
    .getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}`) })
    .last() // the test appends its blocks at the end, after anything a template created
    .click();
}

/** Publish asks "Publish this page? …" with a native confirm(), which acceptDialogs() answers. */
async function publish(admin: Page): Promise<void> {
  await admin.getByRole('button', { name: 'Publish', exact: true }).click();
  // exact: "Unpublished changes" must not count
  await expect(
    admin.getByText('Published', { exact: true }).first(),
    'editor shows the page as published',
  ).toBeVisible({
    timeout: SAVE_TIMEOUT,
  });
}

const undo = (page: Page) => page.getByRole('button', { name: /undo/i }).first();
const redo = (page: Page) => page.getByRole('button', { name: /redo/i }).first();

test('page builder: add block, undo, redo, preview, publish, restore', async ({
  adminPage: admin,
  page: visitor,
}, testInfo) => {
  test.skip(!isDesktopProject(testInfo), 'desktop project only');
  test.setTimeout(300_000);
  acceptDialogs(admin);

  const id = runId();
  const title = `E2E Page ${id}`;
  const slug = `e2e-page-${id}`;
  const headingV1 = `E2E heading ${id} first version`;
  const headingV2 = `E2E heading ${id} second version`;
  let pageId = '';

  await test.step('create a new page', async () => {
    await admin.goto('/admin/pages');
    const dialog = admin.getByRole('dialog', { name: 'New page' });
    // Retried: "New page" is a client island; a click before hydration does nothing.
    await expect(async () => {
      if (!(await dialog.isVisible()))
        await admin.getByRole('button', { name: 'New page' }).click({ timeout: 2_000 });
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });

    await dialog.getByRole('radio', { name: /^Blank page/ }).check();
    await dialog.getByLabel('Page title').fill(title);
    // the address is derived from the title while typing ("E2E Page x" → "e2e-page-x")
    await expect(dialog.getByLabel('Address')).toHaveValue(slug);
    await dialog.getByRole('button', { name: 'Create and open editor' }).click();

    await expect(admin).toHaveURL(/\/admin\/pages\/[0-9a-f-]{36}/, { timeout: 30_000 });
    pageId = /\/admin\/pages\/([0-9a-f-]{36})/.exec(admin.url())![1]!;
    // not public until it is published
    expect((await visitor.request.get(`/${slug}`)).status()).toBe(404);
  });

  const editor = editorOf(admin);

  await test.step('add a block', async () => {
    const before = await editor.treeBlocks.count();
    await addBlock(editor, 'Heading + paragraph');
    await expect(editor.treeBlocks).toHaveCount(before + 1);
    await expect(editor.canvasBlocks).toHaveCount(before + 1, { timeout: SAVE_TIMEOUT });

    // edit its content in the properties panel; the canvas follows
    await selectBlock(editor, 'Heading + paragraph');
    await admin.getByRole('textbox', { name: 'Heading', exact: true }).fill(headingV1);
    await expect(editor.canvas.getByRole('heading', { name: headingV1 })).toBeVisible({
      timeout: SAVE_TIMEOUT,
    });
  });

  await test.step('undo and redo', async () => {
    await addBlock(editor, 'Rich text');
    const withRichText = await editor.treeBlocks.count();
    await expect(editor.canvasBlocks).toHaveCount(withRichText, { timeout: SAVE_TIMEOUT });

    await undo(admin).click();
    await expect(editor.treeBlocks, 'undo removes the block that was just added').toHaveCount(
      withRichText - 1,
    );
    await expect(editor.canvasBlocks).toHaveCount(withRichText - 1, { timeout: SAVE_TIMEOUT });
    // undo must not eat earlier work
    await expect(editor.canvas.getByRole('heading', { name: headingV1 })).toBeVisible();

    await expect(redo(admin), 'redo is offered after an undo').toBeEnabled();
    await redo(admin).click();
    await expect(editor.treeBlocks, 'redo brings it back').toHaveCount(withRichText);
    await expect(redo(admin), 'nothing left to redo').toBeDisabled();
    await expect(editor.canvasBlocks).toHaveCount(withRichText, { timeout: SAVE_TIMEOUT });
    await expect(editor.canvas.getByRole('heading', { name: headingV1 })).toBeVisible();
  });

  await test.step('preview shows the draft, and only to people allowed to see it', async () => {
    const preview = await admin.context().newPage();
    await preview.goto(`/preview/${pageId}`);
    await expect(preview.getByRole('heading', { name: headingV1 })).toBeVisible();
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await preview.close();

    // a signed-out visitor gets neither the draft nor the unpublished page
    await visitor.goto(`/preview/${pageId}`);
    await expect(visitor.getByRole('heading', { name: headingV1 })).toHaveCount(0);
    expect((await visitor.request.get(`/${slug}`)).status()).toBe(404);
  });

  await test.step('publish makes it live', async () => {
    await publish(admin);

    await visitor.goto(`/${slug}`);
    await expectAfterReload(
      visitor,
      async () => {
        await expect(visitor.getByRole('heading', { name: headingV1 })).toBeVisible({ timeout: 3_000 });
      },
      { timeout: 60_000, message: 'published page should be live' },
    );
    // live pages never carry editor hooks
    await expect(visitor.locator('section[data-block-id]')).toHaveCount(0);
  });

  await test.step('a later edit stays a draft until it is published', async () => {
    await selectBlock(editor, 'Heading + paragraph');
    await admin.getByRole('textbox', { name: 'Heading', exact: true }).fill(headingV2);
    await expect(editor.canvas.getByRole('heading', { name: headingV2 })).toBeVisible({
      timeout: SAVE_TIMEOUT,
    });

    await visitor.reload();
    await expect(
      visitor.getByRole('heading', { name: headingV1 }),
      'live page still shows version 1',
    ).toBeVisible();

    await publish(admin);
    await expectAfterReload(
      visitor,
      async () => {
        await expect(visitor.getByRole('heading', { name: headingV2 })).toBeVisible({ timeout: 3_000 });
      },
      { timeout: 60_000, message: 'second version should be live' },
    );
  });

  await test.step('restore the first version from history', async () => {
    await admin.getByRole('button', { name: 'History', exact: true }).click();
    const history = admin.getByRole('dialog', { name: 'Version history' });
    await expect(history).toBeVisible();
    const versions = history.getByRole('listitem');
    // two publishes: the second is live, the first is the one to bring back
    await expect(versions.filter({ hasText: /\bLive\b/ })).toHaveCount(1);
    const firstPublish = versions.filter({ hasText: 'Published earlier' });
    await expect(firstPublish).toHaveCount(1);
    // "Load version n into the draft?" is a native confirm(), accepted by acceptDialogs()
    await firstPublish.getByRole('button', { name: 'Restore' }).click();

    // the draft is version 1 again…
    await expect(editor.canvas.getByRole('heading', { name: headingV1 })).toBeVisible({
      timeout: SAVE_TIMEOUT,
    });
    await expect(editor.canvas.getByRole('heading', { name: headingV2 })).toHaveCount(0);

    // restoring keeps everything: the replaced draft was saved as its own version
    await expect(versions.filter({ hasText: /Version \d+/ }).first()).toBeVisible();
    await expect
      .poll(() => versions.count(), { message: 'restore adds a version, it never deletes one' })
      .toBeGreaterThanOrEqual(3);

    // …and publishing it puts version 1 back on the live site (close the history drawer first)
    await admin.keyboard.press('Escape');
    await expect(history).toBeHidden();
    await publish(admin);
    await expectAfterReload(
      visitor,
      async () => {
        await expect(visitor.getByRole('heading', { name: headingV1 })).toBeVisible({ timeout: 3_000 });
        await expect(visitor.getByRole('heading', { name: headingV2 })).toHaveCount(0, { timeout: 1_000 });
      },
      { timeout: 60_000, message: 'restored version should be live' },
    );
  });
});
