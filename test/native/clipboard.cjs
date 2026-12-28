const assert = require("node:assert/strict");

async function checkClipboard(page, first, second, status, success) {
  const context = page.context();
  const fallback = page.locator("textarea[readonly]:visible");
  const focused = (control) => control.evaluate((el) => el === document.activeElement);
  const identity = await first.button.elementHandle();

  await context.clearPermissions();
  await context.grantPermissions(["clipboard-read"]);
  await first.button.press("Enter");
  await fallback.waitFor();
  assert.match(await status.textContent(), /Clipboard unavailable/);
  assert.equal(await fallback.inputValue(), first.text);
  assert(await focused(first.button));
  await page.keyboard.press("Tab");
  assert(await focused(fallback));
  await page.keyboard.press("Control+a");
  assert.equal(
    await fallback.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    first.text,
  );
  assert(await fallback.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth));

  await context.clearPermissions();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await first.button.press("Enter");
  await status.filter({ hasText: success }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), first.text);
  assert.equal(await fallback.count(), 0);
  assert(await focused(first.button));

  const messages = await status.evaluate(
    async (status, buttons) => {
      const messages = [];
      const observer = new MutationObserver(() => {
        if (status.textContent) messages.push(status.textContent);
      });
      observer.observe(status, { childList: true });
      for (const button of buttons) button.click();
      await navigator.clipboard.readText();
      observer.disconnect();
      return messages;
    },
    [identity, await second.button.elementHandle()],
  );
  assert.deepEqual(messages, [success]);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), second.text);
  assert(await identity.evaluate((el) => el.isConnected));
}

module.exports = { checkClipboard };
