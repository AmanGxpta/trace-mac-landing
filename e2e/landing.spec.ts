import { test, expect } from '@playwright/test';

/**
 * The shape every agent-authored flow should follow: drive the real page,
 * assert something a human actually cares about, and leave a video behind.
 *
 * Deliberately read-only. `lib/waitlist.ts` writes to the Postgres named in
 * `.env`, so submitting the waitlist form here would put junk rows in a real
 * table — the "remote agent reaches the production database" property that
 * makes this whole approach possible is also the one that makes a careless
 * test expensive. Nothing in this file submits a form.
 */

test('landing page states the promise above the fold', async ({ page }) => {
  await page.goto('/');

  const h1 = page.getByRole('heading', {
    level: 1,
    name: /the personal context manager for everyone/i,
  });
  await expect(h1).toBeVisible();

  // The sub-headline is the half of the promise that says what Trace *is*, and
  // it only does that job in the position it was asked for: under the h1 and
  // above the email field. Asserting the text alone would still pass if it had
  // drifted below the form, so the order is what's checked here.
  const sub = page.getByText(
    /brings your tasks, ideas, decisions and work history together so you can resume work instantly/i
  );
  await expect(sub).toBeVisible();

  // Scoped to the hero's #waitlist wrapper: the same form is rendered again in
  // the final CTA, and it's specifically the one above the fold that has to sit
  // below the new copy.
  const email = page.locator('#waitlist').getByLabel('Join the waitlist');
  await expect(email).toBeVisible();

  const [h1Y, subY, emailY] = await Promise.all(
    [h1, sub, email].map(async (el) => (await el.boundingBox())!.y)
  );
  expect(h1Y).toBeLessThan(subY);
  expect(subY).toBeLessThan(emailY);

  // The nav is the site's table of contents; a missing entry is the most
  // common thing a layout change silently breaks.
  //
  // Scoped to the nav landmark rather than the page: every one of these labels
  // also appears in the footer, and an unscoped match is ambiguous — which
  // Playwright treats as a failure rather than silently picking one. That
  // strictness is worth keeping, because "the footer link still works" is not
  // the thing being asserted.
  const nav = page.getByRole('navigation');
  for (const label of ['Commands', 'Screens', 'Features', 'Developers', 'Changelog']) {
    await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
});

test('changelog is reachable from the nav and renders entries', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Changelog', exact: true }).click();
  await expect(page).toHaveURL(/\/changelog/);

  // A changelog that loads but lists nothing is the actual failure mode worth
  // catching — the route existing proves much less than it looks like.
  await expect(page.getByRole('heading').first()).toBeVisible();
  await expect(page.locator('body')).toContainText(/v?\d+\.\d+/);
});

/**
 * The route the Mac app's onboarding tour sends people to.
 *
 * Asserted by the *exact* path rather than "a welcome page exists", because
 * the URL is baked into a link Trace files into the user's library during the
 * tour — renaming this route breaks a link already sitting in installs that
 * have shipped, and nothing on this side would otherwise notice.
 */
test('the onboarding hand-off page welcomes a finished tour', async ({ page }) => {
  const response = await page.goto('/welcome');
  expect(response?.status()).toBe(200);

  // Apostrophes on this site are typographic (&rsquo;), so the patterns here
  // deliberately avoid them rather than matching a character that is one copy
  // edit away from being a straight quote again.
  await expect(
    page.getByRole('heading', { level: 1, name: /the whole loop/i })
  ).toBeVisible();

  // The four things the tour actually walks you through. If the tour's steps
  // and this page's recap drift apart, someone arrives having done four things
  // and is told they did different ones.
  const main = page.getByRole('main');
  for (const step of ['/task', '/log']) {
    await expect(main.getByText(step, { exact: true })).toBeVisible();
  }

  // The library is the surface the last coach mark teaches, and this page is
  // opened *from* it — so it is the one card that has to be here.
  await expect(
    page.getByRole('heading', { name: /the library you just opened/i })
  ).toBeVisible();

  // A hand-off page that dead-ends wastes the one moment someone's attention
  // is on us right after they got it.
  await expect(main.getByRole('link', { name: /new$/i })).toBeVisible();
  await expect(main.getByRole('link', { name: /something not behaving/i })).toBeVisible();
});

test('the beta download page thanks you and starts the file itself', async ({ page }) => {
  // The download begins on its own, so the listener has to be armed before the
  // navigation — by the time `goto` resolves the iframe may already have it.
  const started = page.waitForEvent('download');

  const response = await page.goto('/download-beta-access');
  // The whole point of the change: this path answers with a page now, not with
  // 20 MB of disk image.
  expect(response?.status()).toBe(200);
  expect(response?.headers()['content-type']).toContain('text/html');

  await expect(
    page.getByRole('heading', { level: 1, name: /thank you/i })
  ).toBeVisible();
  await expect(page.getByText(/your download will begin in a moment/i)).toBeVisible();

  // And the file still arrives, which is the half a thank-you page is most
  // likely to quietly break.
  const download = await started;
  expect(download.suggestedFilename()).toBe('Trace-Beta-Installer.dmg');
  // Cancelled rather than saved: the assertion is that it started, and the
  // installer is 20 MB that nothing here reads.
  await download.cancel();

  // The way back for anyone the automatic start didn't work for. Always
  // present, never behind a timeout — a blocked download is silent, so the
  // button that answers it can't be.
  await expect(
    page.getByRole('button', { name: /start the download again/i })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /get in touch/i })
  ).toBeVisible();
});
