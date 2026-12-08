/**
 * Phase 1 acceptance (plan section 9): routes, keyboard and taskbar navigation, both safety
 * valves, reduced motion, no-JavaScript baseline, and an automated accessibility scan.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// One page per project, internship and achievement, in deck order (src/lib/pages.ts).
const SLIDE_IDS = [
  'hero',
  'about',
  'logiclens',
  'gaia-agent',
  'deepweeds',
  'airline-tweets',
  'pollux',
  'hf-agentic-ai-course',
  'nus-malay-elementary',
  'orbital-gemini',
  'ibm-data-science',
  'contact',
];

async function openDeck(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-scroll', 'deck');
}

/** The slide whose top edge sits at the top of the screen, if any. */
async function slideAtTop(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = Array.from(document.querySelectorAll<HTMLElement>('[data-slide]')).find(
      (s) => Math.abs(s.getBoundingClientRect().top) < 2,
    );
    return el?.id ?? null;
  });
}

test('home serves one page per item and one taskbar key per group', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  expect(await page.locator('[data-slide]').evaluateAll((els) => els.map((e) => e.id))).toEqual(
    SLIDE_IDS,
  );
  const tabs = page.getByRole('navigation', { name: 'Pages' }).locator('[data-group-link]');
  expect(await tabs.allInnerTexts()).toEqual([
    'Home',
    'About',
    'Internship (1)',
    'Projects (4)',
    'Achievements (4)',
    'Contact',
  ]);
});

test('unknown routes return the 404 page', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('no console errors on the home page or the 404 page', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    // The 404 page's own document is meant to return 404; anything else is a real error.
    if (m.type() === 'error' && !m.location().url.endsWith('/no-such-page')) {
      errors.push(`${m.text()} (${m.location().url})`);
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-scroll', /deck|plain/);
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('deck behaviour on screens where every slide fits', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'The About slide is taller than a 360x640 screen, so the deck is off there by design.',
  );

  test('keyboard moves one slide at a time, without clicking first', async ({ page }) => {
    await openDeck(page);
    const historyLength = await page.evaluate(() => history.length);

    await page.keyboard.press('PageDown');
    await expect(page).toHaveURL(/#about$/);
    await expect.poll(() => slideAtTop(page)).toBe('about');

    await page.keyboard.press('ArrowDown');
    await expect.poll(() => slideAtTop(page)).toBe('logiclens');

    await page.keyboard.press('End');
    await expect(page).toHaveURL(/#contact$/);
    await expect.poll(() => slideAtTop(page)).toBe('contact');

    await page.keyboard.press('Home');
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => slideAtTop(page)).toBe('hero');

    // replaceState, not pushState: moving between slides adds no history entries.
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  test("a taskbar key jumps to its group's first page and is marked current", async ({ page }) => {
    await openDeck(page);
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await nav.getByRole('link', { name: 'Achievements' }).click();
    await expect(page).toHaveURL(/#hf-agentic-ai-course$/);
    await expect.poll(() => slideAtTop(page)).toBe('hf-agentic-ai-course');
    await expect(nav.getByRole('link', { name: 'Achievements' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
  });

  test('the key stays current on every page of its group', async ({ page }) => {
    await page.goto('/#orbital-gemini');
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await expect(nav.getByRole('link', { name: 'Achievements' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(page.locator('#orbital-gemini')).toContainText('Achievements 3 of 4');
  });

  test('the step keys move one page down and up', async ({ page }) => {
    await openDeck(page);
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await expect(nav.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await nav.getByRole('button', { name: 'Next page' }).click();
    await expect.poll(() => slideAtTop(page)).toBe('about');
    await nav.getByRole('button', { name: 'Next page' }).click();
    await expect.poll(() => slideAtTop(page)).toBe('logiclens');
    await nav.getByRole('button', { name: 'Previous page' }).click();
    await expect.poll(() => slideAtTop(page)).toBe('about');
  });

  test('the mouse wheel turns exactly one page per gesture', async ({ page }) => {
    await openDeck(page);
    await page.mouse.move(640, 300);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => slideAtTop(page)).toBe('about');
    await page.waitForTimeout(1000); // let the turn and its quiet period finish

    // A burst of wheel events (a flick, or trackpad inertia) still turns only one page.
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 60);
    await expect.poll(() => slideAtTop(page)).toBe('logiclens');
    await page.waitForTimeout(1200);
    expect(await slideAtTop(page)).toBe('logiclens');

    await page.mouse.wheel(0, -120);
    await expect.poll(() => slideAtTop(page)).toBe('about');
  });

  test('opening a slide link directly lands on that slide', async ({ page }) => {
    await page.goto('/#ibm-data-science');
    await expect.poll(() => slideAtTop(page)).toBe('ibm-data-science');
  });

  test('manual switch turns the deck off and the choice persists', async ({ page }) => {
    await openDeck(page);
    const toggle = page.getByRole('button', { name: 'Deck' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'plain');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'plain');

    await page.getByRole('button', { name: 'Deck' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'deck');
  });

  test('automatic safety valve: a slide taller than the screen forces plain scrolling', async ({
    page,
  }) => {
    await openDeck(page);
    await page.evaluate(() => {
      const filler = document.createElement('div');
      filler.id = 'test-filler';
      filler.style.height = '3000px';
      document.querySelector('#about .slide__inner')?.append(filler);
    });
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'plain');
    const toggle = page.getByRole('button', { name: 'Deck' });
    await expect(toggle).toBeDisabled(); // aria-disabled: still focusable, so its title can be read

    // Even a raw click event cannot turn the deck back on while a slide overflows.
    await toggle.dispatchEvent('click');
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'plain');

    await page.evaluate(() => document.getElementById('test-filler')?.remove());
    await expect(page.locator('html')).toHaveAttribute('data-scroll', 'deck');
    await expect(toggle).toBeEnabled();
  });

  test('reduced motion turns off smooth scrolling', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDeck(page);
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior),
    ).toBe('auto');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the page is a readable, normally scrolling page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveAttribute('data-scroll', /.*/);
    for (const id of SLIDE_IDS) {
      await expect(page.locator(`#${id} :is(h1, h2)`)).toHaveCount(1);
    }
    await expect(page.getByRole('button', { name: 'Deck' })).toBeHidden();
  });
});

test('no serious or critical accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test('on a 360x640 phone the tall About slide switches the page to plain scrolling', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'phone', 'Phone only');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-scroll', 'plain');
  await expect(page.getByRole('button', { name: 'Deck' })).toBeDisabled();
});

test('no page scrolls sideways', async ({ page }) => {
  for (const path of [
    '/',
    '/projects/',
    '/projects/deepweeds/',
    '/projects/logiclens/',
    '/projects/gaia-agent/',
    '/projects/airline-tweets/',
    '/projects/pollux/',
  ]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

async function expectTaskbarFits(page: Page, keys: number): Promise<void> {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-scroll', /deck|plain/);
  const viewport = page.viewportSize()!;
  const boxes = await page.locator('nav[aria-label="Pages"] .key').evaluateAll((all) =>
    all
      .filter((k) => k.getClientRects().length > 0)
      .map((k) => {
        const r = k.getBoundingClientRect();
        return {
          name: k.getAttribute('aria-label') ?? k.textContent?.trim() ?? '',
          left: r.left,
          right: r.right,
        };
      }),
  );
  expect(boxes).toHaveLength(keys);
  for (const b of boxes) {
    expect(b.left, b.name).toBeGreaterThanOrEqual(0);
    expect(b.right, b.name).toBeLessThanOrEqual(viewport.width);
  }
  for (let n = 1; n < boxes.length; n++) {
    expect(
      boxes[n]!.left,
      `${boxes[n]!.name} overlaps ${boxes[n - 1]!.name}`,
    ).toBeGreaterThanOrEqual(boxes[n - 1]!.right);
  }
}

test('every taskbar key is fully on screen and none overlap', async ({ page, isMobile }) => {
  // Six tabs, two step keys and the Deck switch, plus the Motion switch where the name moves.
  await expectTaskbarFits(page, isMobile ? 9 : 10);
});

test('the taskbar fits at laptop widths, either side of each label breakpoint', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Laptop widths only.');
  // 1093px is a 1366px laptop at 125% zoom. Labels change at 1152px and 1360px (Taskbar.astro).
  for (const width of [1024, 1093, 1151, 1152, 1280, 1359, 1360, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    await test.step(`${width}px`, () => expectTaskbarFits(page, 10));
  }
});

test('every in-page link points at an element on the page', async ({ page }) => {
  await page.goto('/');
  const missing = await page
    .locator('a[href^="#"]')
    .evaluateAll((as) =>
      as
        .map((a) => a.getAttribute('href')!.slice(1))
        .filter((id) => id && !document.getElementById(id)),
    );
  expect(missing).toEqual([]);
});

test.describe('motion', () => {
  test.skip(({ isMobile }) => isMobile, 'The name only moves on wide screens, where it is large.');

  test('the name moves, and the Motion key stops it and is remembered', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    const name = page.locator('.hero__name');
    const key = page.getByRole('button', { name: 'Motion', exact: true });
    await expect(html).toHaveAttribute('data-motion', 'on');
    await expect(key).toHaveAttribute('aria-pressed', 'true');
    await expect(key).toContainText('On');
    expect(await name.evaluate((el) => getComputedStyle(el).animationName)).toBe('name-depth');

    await key.click();
    await expect(html).toHaveAttribute('data-motion', 'paused');
    await expect(key).toHaveAttribute('aria-pressed', 'false');
    await expect(key).toContainText('Off');
    expect(await name.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');

    await page.reload();
    await expect(html).toHaveAttribute('data-motion', 'paused');
    await expect(key).toContainText('Off');
  });

  test('with reduced motion the name is still and there is no Motion key', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveAttribute('data-motion', /.*/);
    await expect(page.getByRole('button', { name: 'Motion', exact: true })).toBeHidden();
  });

  test('a page rises in as it scrolls into view, but not on first paint', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#hero .slide__inner')).not.toHaveClass(/is-entering/);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.locator('#about .slide__inner')).toHaveClass(/is-entering/);
  });
});

test.describe('motion without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the name is still and the Motion key is not shown', async ({ page }) => {
    await page.goto('/');
    expect(
      await page.locator('.hero__name').evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
    await expect(page.locator('[data-motion-toggle]')).toBeHidden();
  });
});
