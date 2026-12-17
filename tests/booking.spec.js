// @ts-check
import { test, expect } from "@playwright/test";
import { FORMSPREE } from "./pages.js";

/** @param {import('@playwright/test').Page} page */
async function fillRequiredFields(page) {
  await page.getByLabel("Full Name").fill("Test Client");
  await page.getByLabel("Phone").fill("555-555-0100");
  await page.getByLabel("Possible Booking Dates").fill("August 20");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/booking.html");
});

test("successful submission posts the form and redirects to thank-you", async ({
  page,
}) => {
  /** @type {import('@playwright/test').Request | undefined} */
  let sent;
  await page.route(FORMSPREE, (route) => {
    sent = route.request();
    return route.fulfill({ status: 200, json: { ok: true } });
  });

  await fillRequiredFields(page);
  await page.getByRole("button", { name: "Send Booking Request" }).click();

  await expect(page).toHaveURL(/thank-you\.html$/);
  expect(sent?.method()).toBe("POST");
  expect(sent?.headers()["accept"]).toBe("application/json");
  expect(sent?.postData()).toContain("Test Client");
});

test("failed submission shows an error and re-enables the button", async ({
  page,
}) => {
  await page.route(FORMSPREE, (route) =>
    route.fulfill({ status: 500, json: {} }),
  );

  await fillRequiredFields(page);
  const button = page.locator("#submit-button");
  await button.click();

  await expect(page.locator("#form-status")).toHaveText(/Something went wrong/);
  await expect(page.locator("#form-status")).toHaveClass(/error/);
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Send Booking Request");
  await expect(page).toHaveURL(/booking\.html$/);
});

test("required fields block submission when empty", async ({ page }) => {
  let called = false;
  await page.route(FORMSPREE, (route) => {
    called = true;
    return route.fulfill({ status: 200, json: {} });
  });

  await page.getByRole("button", { name: "Send Booking Request" }).click();
  await expect(page).toHaveURL(/booking\.html$/);
  expect(called).toBe(false);
});

test("form posts to the configured Formspree form, not a placeholder", async ({
  page,
}) => {
  const action = await page.locator("#booking-form").getAttribute("action");
  expect(action).toMatch(/^https:\/\/formspree\.io\/f\/[A-Za-z0-9]+$/);
  expect(action).not.toMatch(/YOUR_FORM_ID/);
});

test("Book Now is keyboard reachable from any page and opens the booking form", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "keyboard focus order is a desktop interaction");
  await page.goto("/index.html");
  const cta = page
    .getByRole("navigation")
    .getByRole("link", { name: "Book Now" });
  await cta.focus();
  await expect(cta).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/booking\.html$/);
});

test.describe("booking form behavior", () => {
  const status = (/** @type {import('@playwright/test').Page} */ page) =>
    page.locator("#form-status");

  test("submission includes email (reply-to), subject and an empty honeypot", async ({
    page,
  }) => {
    /** @type {string} */
    let body = "";
    await page.route(FORMSPREE, (route) => {
      body = route.request().postData() ?? "";
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await fillRequiredFields(page);
    await page.getByLabel("Email").fill("client@example.org");
    await page.getByLabel("Location").fill("Downtown");
    await page.getByLabel("Tell me about your shoot").fill("Hello");
    await page.getByRole("button", { name: "Send Booking Request" }).click();
    await expect(page).toHaveURL(/thank-you\.html$/);

    expect(body).toMatch(/name="email"\r\n\r\nclient@example\.org/);
    expect(body).toMatch(/name="_subject"\r\n\r\n[^\r]*Booking/i);
    expect(body).toMatch(/name="_gotcha"\r\n\r\n\r\n/);
    for (const v of ["Test Client", "555-555-0100", "Downtown", "August 20"]) {
      expect(body).toContain(v);
    }
    // The message carries what kind of shoot it is; there is no type field.
    expect(body).toMatch(/name="details"\r\n\r\nHello/);
    expect(body).not.toContain("shoot-type");
  });

  test("email is optional but must be valid when given", async ({ page }) => {
    let calls = 0;
    await page.route(FORMSPREE, (route) => {
      calls++;
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await fillRequiredFields(page);
    const email = page.getByLabel("Email");
    await expect(email).not.toHaveAttribute("required", "");
    await expect(email).toHaveAttribute("type", "email");
    await email.fill("not-an-email");
    await page.getByRole("button", { name: "Send Booking Request" }).click();
    await expect(page).toHaveURL(/booking\.html$/);
    expect(calls).toBe(0);
    expect(
      await email.evaluate(
        (el) => /** @type {HTMLInputElement} */ (el).validity.typeMismatch,
      ),
    ).toBe(true);
  });

  test("spam honeypot exists and is hidden from people and assistive tech", async ({
    page,
  }) => {
    const trap = page.locator('input[name="_gotcha"]');
    await expect(trap).toHaveCount(1);
    await expect(trap).toHaveAttribute("tabindex", "-1");
    await expect(trap).toHaveAttribute("autocomplete", "off");
    await expect(trap).not.toBeVisible();
    await expect(trap).not.toHaveAttribute("required", "");
  });

  test("states the request is not a confirmed appointment", async ({
    page,
  }) => {
    await expect(page.locator(".booking-section")).toContainText(
      /not a confirmed appointment/i,
    );
  });

  test("shows a busy state and sends only one request when submitted twice", async ({
    page,
  }) => {
    let calls = 0;
    /** @type {() => void} */
    let release = () => {};
    const gate = new Promise((r) => (release = () => r(undefined)));
    await page.route(FORMSPREE, async (route) => {
      calls++;
      await gate;
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await fillRequiredFields(page);
    const button = page.locator("#submit-button");
    await button.click();
    await expect(button).toBeDisabled();
    await expect(page.locator("#booking-form")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(status(page)).toHaveText(/Sending/);
    // A second submit (e.g. pressing Enter in a field) must be ignored.
    await page.getByLabel("Full Name").press("Enter");
    release();
    await expect(page).toHaveURL(/thank-you\.html$/);
    expect(calls).toBe(1);
  });

  for (const [label, fulfil] of /** @type {const} */ ([
    [
      "network failure",
      (/** @type {import('@playwright/test').Route} */ r) => r.abort("failed"),
    ],
    [
      "server error",
      (/** @type {import('@playwright/test').Route} */ r) =>
        r.fulfill({ status: 500, json: {} }),
    ],
  ])) {
    test(`${label} keeps what was typed and never reports success`, async ({
      page,
    }) => {
      await page.route(FORMSPREE, fulfil);
      await fillRequiredFields(page);
      await page.getByLabel("Tell me about your shoot").fill("Keep me");
      await page.locator("#submit-button").click();
      await expect(status(page)).toHaveText(/Something went wrong/);
      await expect(status(page)).toHaveAttribute("role", "alert");
      await expect(page.locator("#booking-form")).not.toHaveAttribute(
        "aria-busy",
        "true",
      );
      await expect(page.getByLabel("Full Name")).toHaveValue("Test Client");
      await expect(page.getByLabel("Tell me about your shoot")).toHaveValue(
        "Keep me",
      );
      await expect(page.locator("#submit-button")).toBeEnabled();
      await expect(page).toHaveURL(/booking\.html$/);
    });
  }

  test("Formspree validation errors are shown to the visitor", async ({
    page,
  }) => {
    await page.route(FORMSPREE, (route) =>
      route.fulfill({
        status: 422,
        json: { errors: [{ field: "email", message: "should be an email" }] },
      }),
    );
    await fillRequiredFields(page);
    await page.locator("#submit-button").click();
    await expect(status(page)).toContainText("should be an email");
    await expect(page.getByLabel("Full Name")).toHaveValue("Test Client");
  });

  test("the whole form works by keyboard", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard flow is a desktop interaction");
    await page.route(FORMSPREE, (route) =>
      route.fulfill({ status: 200, json: { ok: true } }),
    );
    await page.getByLabel("Full Name").focus();
    await page.keyboard.type("Key Board");
    await page.keyboard.press("Tab");
    await page.keyboard.type("555-0100");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Email")).toBeFocused(); // honeypot is skipped
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Package")).toBeFocused(); // optional, skipped
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Possible Booking Dates")).toBeFocused();
    await page.keyboard.type("Soon");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Location")).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.locator("#submit-button")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/thank-you\.html$/);
  });
});

test("the form does not ask for a type of shoot", async ({ page }) => {
  // Clients describe the shoot in their message instead.
  await expect(page.getByLabel(/type of shoot/i)).toHaveCount(0);
  await expect(page.locator('#booking-form [name="shoot-type"]')).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Tell me about your shoot")).toBeVisible();
  await expect(page.getByLabel("Tell me about your shoot")).not.toHaveAttribute(
    "required",
    "",
  );
});

test.describe("query-string prefill", () => {
  test("?package= selects the matching package, case-insensitively", async ({
    page,
  }) => {
    await page.goto("/booking.html?package=mini+session");
    await expect(page.getByLabel("Package")).toHaveValue("Mini Session");
  });

  test("the visitor can change a prefilled selection", async ({ page }) => {
    await page.goto("/booking.html?package=Mini+Session");
    await page.getByLabel("Package").selectOption("Full Session");
    await expect(page.getByLabel("Package")).toHaveValue("Full Session");
  });

  test("obsolete ?type= links still open a working, prefilled form", async ({
    page,
  }) => {
    const errors = /** @type {string[]} */ ([]);
    page.on("pageerror", (e) => errors.push(String(e)));
    let body = "";
    await page.route(FORMSPREE, (route) => {
      body = route.request().postData() ?? "";
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto("/booking.html?type=Commercial&package=Full+Session");
    await expect(page.getByLabel("Package")).toHaveValue("Full Session");
    await fillRequiredFields(page);
    await page.getByRole("button", { name: "Send Booking Request" }).click();
    await expect(page).toHaveURL(/thank-you\.html$/);
    expect(body).not.toContain("shoot-type");
    expect(body).not.toContain("Commercial");
    expect(errors).toEqual([]);
  });

  for (const query of [
    "package=bogus",
    "package=",
    "package=%3Cscript%3Ealert(1)%3C%2Fscript%3E",
    "package=Full%20Session%00",
    "type=Portrait",
    "shoot-type=Portrait",
    "unknown=Full+Session",
  ]) {
    test(`ignores unsupported input: ?${query}`, async ({ page }) => {
      await page.goto(`/booking.html?${query}`);
      await expect(page.getByLabel("Package")).toHaveValue("");
    });
  }

  test("never prefills personal fields from the query string", async ({
    page,
  }) => {
    await page.goto(
      "/booking.html?package=Mini+Session&name=Jane&phone=5551234&email=a@b.co",
    );
    await expect(page.getByLabel("Full Name")).toHaveValue("");
    await expect(page.getByLabel("Phone")).toHaveValue("");
    await expect(page.getByLabel("Email")).toHaveValue("");
  });
});

test("explains how required fields are marked", async ({ page }) => {
  await expect(page.getByText("* indicates a required field")).toBeVisible();
  for (const label of ["Full Name", "Phone", "Possible Booking Dates"]) {
    await expect(page.getByLabel(label)).toHaveAttribute("required", "");
  }
  await expect(page.getByLabel("Email")).not.toHaveAttribute("required", "");
  await expect(page.getByLabel("Location")).not.toHaveAttribute("required", "");
  // Asterisks are decorative; the required attribute carries the semantics.
  await expect(
    page.locator("#booking-form label .required-mark[aria-hidden='true']"),
  ).toHaveCount(3);
});

test("privacy note names Formspree and links its privacy policy", async ({
  page,
}) => {
  const note = page.locator("#booking-form .privacy-note");
  await expect(note).toBeVisible();
  await expect(note).toContainText("Formspree");
  await expect(note).toContainText("respond to your photography inquiry");
  const link = note.getByRole("link", { name: /Formspree.*privacy policy/i });
  await expect(link).toHaveAttribute(
    "href",
    "https://formspree.io/legal/privacy-policy/",
  );
  await expect(link).toHaveAttribute("rel", /noopener/);
  // Sits with the submit button: same form, immediately after it.
  await expect(
    page.locator(
      "#submit-button + .privacy-note, #submit-button ~ .privacy-note",
    ),
  ).toHaveCount(1);
});

test.describe("booking CTAs", () => {
  const FULL = "booking.html?package=Full+Session";
  const MINI = "booking.html?package=Mini+Session";

  test("session CTAs carry their package", async ({ page }) => {
    await page.goto("/pricing.html");
    await expect(
      page.getByRole("link", { name: "Book 1 Hour" }),
    ).toHaveAttribute("href", FULL);
    await expect(
      page.getByRole("link", { name: "Book 30 Minutes" }),
    ).toHaveAttribute("href", MINI);
  });

  test("general CTAs have no session parameters", async ({ page }) => {
    for (const path of [
      "/index.html",
      "/about.html",
      "/portfolio.html",
      "/pricing.html",
    ]) {
      await page.goto(path);
      const hrefs = await page
        .locator('a[href^="booking.html"]')
        .evaluateAll((as) =>
          as.map((a) => [a.textContent?.trim(), a.getAttribute("href")]),
        );
      for (const [text, href] of hrefs) {
        if (/Book 1 Hour|Book 30 Minutes/.test(text ?? "")) continue;
        expect(href, `${path}: ${text}`).toBe("booking.html");
      }
    }
  });

  test("journey: pricing CTA → prefilled form → change → mocked submit", async ({
    page,
  }) => {
    const errors = /** @type {string[]} */ ([]);
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    /** @type {string} */
    let body = "";
    await page.route(FORMSPREE, (route) => {
      body = route.request().postData() ?? "";
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto("/pricing.html");
    await page.getByRole("link", { name: "Book 30 Minutes" }).click();
    await expect(page).toHaveURL(/booking\.html\?/);
    await expect(page.getByLabel("Package")).toHaveValue("Mini Session");
    await page.getByLabel("Package").selectOption("Full Session");
    await page.getByLabel("Full Name").fill("Test Client");
    await page.getByLabel("Phone").fill("555-555-0100");
    await page.getByLabel("Possible Booking Dates").fill("August 20");
    await page.getByRole("button", { name: "Send Booking Request" }).click();
    await expect(page).toHaveURL(/thank-you\.html$/);
    expect(body).toMatch(/name="package"\r\n\r\nFull Session/);
    expect(body).not.toContain("shoot-type");
    expect(page.url()).not.toContain("Test");
    expect(errors).toEqual([]);
    await expect(page.locator(".thank-you-content")).toContainText(
      /not confirmed/i,
    );
  });

  test("package is optional and invalid package values are ignored", async ({
    page,
  }) => {
    await page.goto("/booking.html?package=Platinum&type=Portrait");
    await expect(page.getByLabel("Package")).toHaveValue("");
    await expect(page.getByLabel("Package")).not.toHaveAttribute(
      "required",
      "",
    );
  });

  test("every internal booking-related link resolves", async ({
    page,
    request,
  }) => {
    for (const path of ["/pricing.html", "/booking.html", "/thank-you.html"]) {
      await page.goto(path);
      const hrefs = await page
        .locator(
          'a[href]:not([href^="http"]):not([href^="mailto"]):not([href^="tel"]):not([href^="#"])',
        )
        .evaluateAll((as) =>
          as.map((a) => /** @type {HTMLAnchorElement} */ (a).href),
        );
      for (const href of new Set(hrefs)) {
        expect((await request.get(href)).status(), href).toBe(200);
      }
    }
  });
});
