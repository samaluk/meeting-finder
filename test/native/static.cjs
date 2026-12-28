const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { checkClipboard } = require("./clipboard.cjs");
const csp = JSON.parse(fs.readFileSync("vercel.json")).headers[0].headers[0].value;

async function checkManualInstall(page, commands, blocked) {
  await page.route(blocked, (route) => route.abort("blockedbyclient"));
  const [request] = await Promise.all([page.waitForEvent("requestfailed"), page.reload()]);
  assert.match(request.url(), blocked);
  if (request.url().includes("wasm.generated")) {
    await page.locator("#summary").filter({ hasText: "could not run" }).waitFor();
  }
  assert(await commands.button.isDisabled());
  const field = page.getByRole("textbox", { name: "Installation commands" });
  assert(await field.isVisible());
  assert(await field.evaluate((el) => el.readOnly));
  assert.match(await page.locator("#copy-status").innerText(), /select and copy/i);
  await page.getByRole("link", { name: "Setup guide" }).focus();
  await page.keyboard.press("Tab");
  assert(await field.evaluate((el) => document.activeElement === el));
  await page.keyboard.press("Control+a");
  assert.equal(
    await field.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    commands.text,
  );
  await page.evaluate(() => navigator.clipboard.writeText("before manual copy"));
  await page.keyboard.press("Control+c");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), commands.text);
  assert(await field.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth));
  await page.unroute(blocked);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    for (const width of [1366, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      const failures = [];
      page.on("pageerror", (e) => failures.push(String(e)));
      page.on("console", (msg) => {
        if (msg.type() === "error") failures.push(msg.text());
      });
      page.setDefaultTimeout(4000);
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://meeting.example.test") {
          failures.push(u.href);
          return route.abort();
        }
        return route.fulfill({
          path: path.resolve("dist/site", "." + (u.pathname === "/" ? "/index.html" : u.pathname)),
          headers: { "Content-Security-Policy": csp },
        });
      });
      await page.goto("https://meeting.example.test/");
      await page.locator(".person-row").first().waitFor();
      assert.equal(await page.locator("[data-slot]").count(), 72);
      assert.match(await page.locator("#summary").textContent(), /85.7%/);
      const commands = {
        button: page.locator("#copy-install"),
        text: await page.locator("#install-commands").textContent(),
      };
      assert.match(
        commands.text,
        /^git clone [^\n]+\ncd meeting-finder\nscripts\/engine.sh install\n[^\n]+ --demo --port 4310$/,
      );
      const status = page.locator("#copy-status");
      await checkClipboard(page, commands, commands, status, "Commands copied");
      await commands.button.evaluate(async (button) => {
        button.click();
        document.querySelector('[data-action="preset"][value="required"]').click();
        await navigator.clipboard.readText();
      });
      assert.equal(await status.textContent(), "");
      assert.match(await page.locator("#summary").textContent(), /Blocked/);
      await page.locator('[data-action="candidate"][data-index="1"]').click();
      assert.equal(
        await page
          .locator('[data-action="candidate"][data-index="1"]')
          .getAttribute("aria-pressed"),
        "true",
      );
      await page.locator('[data-action="preset"][value="optional"]').click();
      assert.match(await page.locator("#summary").textContent(), /42.9%/);
      await page.locator('[data-action="weight"][data-index="0"]').fill("7");
      await page.locator('[data-action="weight"][data-index="0"]').press("Tab");
      await page.locator('[data-action="rule"][data-index="2"]').selectOption("start");
      assert.equal(await page.locator('[data-action="weight"][data-index="0"]').inputValue(), "7");
      await page.locator('[data-action="required"][data-index="0"]').uncheck();
      await page.locator('[data-action="required"][data-index="1"]').uncheck();
      assert.match(await page.locator("#summary").textContent(), /at least one required/);
      await page.locator('[data-action="required"][data-index="0"]').check();
      assert.match(await page.locator("#summary").textContent(), /coverage/);
      assert.deepEqual(failures, []);
      await checkManualInstall(page, commands, /\/wasm\.generated-.*\.js$/);
      await checkManualInstall(page, commands, /\/index-.*\.js$/);
      for (const failure of failures.splice(0)) assert.match(failure, /ERR_BLOCKED_BY_CLIENT/);
      await page.reload();
      await page.locator(".person-row").first().waitFor();
      assert(await commands.button.isEnabled());
      assert.equal(await status.textContent(), "");
      assert.equal(await page.locator("#install-commands").textContent(), commands.text);
      assert.deepEqual(failures, []);
      console.log(width, "OK", await page.evaluate(() => document.documentElement.scrollWidth));
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
