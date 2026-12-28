import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

async function manualCopy(page, button, expected) {
  await page.context().grantPermissions(["clipboard-read"]);
  await button.press("Enter");
  await expect(page.getByRole("status")).toContainText("Clipboard unavailable");
  await expect(button).toBeFocused();
  await page.keyboard.press("Tab");
  const field = page.locator("textarea[readonly]:visible");
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+a");
  expect(await field.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(
    expected,
  );
  expect(await field.evaluate((el) => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await page.keyboard.press("Control+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
}

async function typeWeight(page, field) {
  await field.press("Control+a");
  await page.keyboard.press("Backspace");
  const cleared = await field.inputValue();
  await page.keyboard.press("1");
  await page.keyboard.press("0");
  await page.keyboard.press("Tab");
  expect({ cleared, committed: await field.inputValue() }).toEqual({
    cleared: "",
    committed: "10",
  });
}

async function editPolicy(page) {
  const first = (kind) => page.locator(`[data-action="${kind}"][data-index="0"]`);
  const required = first("required");
  const checked = await required.isChecked();
  await required.press("Space");
  expect(await required.isChecked()).toBe(!checked);
  await expect(required).toBeFocused();
  await required.press("Space");
  expect(await required.isChecked()).toBe(checked);
  await first("rule").press("ArrowDown");
  await expect(first("rule")).toHaveValue("start");
  await expect(first("rule")).toBeFocused();
}

for (const width of [1366, 390]) {
  test(`loopback demo at ${width}px`, async ({ page }) => {
    const server = spawn(
      resolve("dist/meeting-finder"),
      ["serve", "--demo", "--port", "0", "--config", "test/native/requests/team.json"],
      { env: { PATH: "/nonexistent", HOME: "/nonexistent" } },
    );
    try {
      const [ready] = await once(server.stderr, "data");
      const url = String(ready).trim().split(" ").pop();
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      await page.setViewportSize({ width, height: 850 });
      await page.goto(url);
      await expect(page.locator(".person")).toHaveCount(21);
      await expect(page.locator(".option")).toHaveCount(0);
      const weight = page.getByRole("spinbutton", {
        name: "Weight for p1@example.test",
        exact: true,
      });
      await typeWeight(page, weight);
      await expect(page.locator('[data-action="remove"][data-index="0"]')).toBeFocused();
      await editPolicy(page);
      await page.getByRole("button", { name: "Search", exact: true }).press("Enter");
      const option = page.locator("#option-0");
      await option.locator("summary").press("Enter");
      await expect(option.locator(".option-meta")).toContainText("Weight 39 of 39");
      const text = await option.locator("#proposal-0").textContent();
      expect(text).toMatch(/^Simulated proposal .*2030.*America\/Santiago/);
      await manualCopy(page, option.getByRole("button", { name: "Copy proposal" }), text);
      await weight.press("ArrowDown");
      await expect(page.locator(".option")).toHaveCount(0);
    } finally {
      server.kill();
    }
  });
  test(`static demo at ${width}px`, async ({ page }) => {
    const origin = "https://meeting.example.test";
    const csp = JSON.parse(readFileSync("vercel.json")).headers[0].headers[0].value;
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      return route.fulfill({
        path: resolve("dist/site", "." + (u.pathname === "/" ? "/index.html" : u.pathname)),
        headers: { "Content-Security-Policy": csp },
      });
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto(origin);
    await expect(page.locator("#summary")).toContainText("85.7%");
    await expect(page.getByRole("checkbox", { name: "Required Alex", exact: true })).toBeVisible();
    await typeWeight(page, page.getByRole("spinbutton", { name: "Weight for Alex", exact: true }));
    await expect(
      page.getByRole("combobox", { name: "Attendance rule for Alex", exact: true }),
    ).toBeFocused();
    await expect(page.locator("#summary")).toContainText("90.5% weighted coverage");
    await editPolicy(page);
    await page.getByRole("button", { name: "Everyone required" }).press("Enter");
    await expect(page.locator("#summary")).toContainText("Blocked alternative");
    const second = page.locator("#candidates button").nth(1);
    await second.press("Enter");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(second).toBeFocused();
    await manualCopy(
      page,
      page.locator("#copy-install"),
      await page.locator("#install-commands").textContent(),
    );
  });
}
