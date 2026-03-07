import { expect, test } from "@playwright/test";

test.describe("Home Page", () => {
  test("renders the landing page and onboarding shell at root", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Clara/);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", {
        name: /A better clean starts with understanding the home/i,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: /Create account/i,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Apply as Cleaner/i }).first(),
    ).toBeVisible();
  });

  test("redirects /home to the new root landing page", async ({ page }) => {
    await page.goto("/home");
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", {
        name: /A better clean starts with understanding the home/i,
      }),
    ).toBeVisible();
  });

  test("should expose manifest metadata in the document head", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.webmanifest",
    );
  });

  test("should serve the web app manifest and service worker", async ({
    request,
  }) => {
    const manifestResponse = await request.get("/manifest.webmanifest");
    expect(manifestResponse.ok()).toBeTruthy();
    expect(manifestResponse.headers()["content-type"]).toContain("json");

    const manifestBody = await manifestResponse.json();
    expect(manifestBody.name).toBe("Clara");
    expect(manifestBody.display).toBe("standalone");
    expect(manifestBody.start_url).toBe("/");

    const serviceWorkerResponse = await request.get("/sw.js");
    expect(serviceWorkerResponse.ok()).toBeTruthy();
    expect(serviceWorkerResponse.headers()["content-type"]).toContain(
      "application/javascript",
    );
    expect(serviceWorkerResponse.headers()["cache-control"]).toContain(
      "no-cache",
    );
  });

  test("should serve booking placeholder route", async ({ page }) => {
    await page.goto("/bookings/new");
    await expect(
      page.getByRole("heading", {
        name: /Your Clara booking space is ready for the next task/i,
      }),
    ).toBeVisible();
  });
});
