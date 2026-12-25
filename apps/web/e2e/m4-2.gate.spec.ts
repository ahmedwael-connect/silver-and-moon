import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `m42-admin-${runTag}@example.com`;
const readerEmail = `m42-reader-${runTag}@example.com`;
const user2Email = `m42-user2-${runTag}@example.com`;
const basePassword = "m42-strong-password-123";
const branchCode = `B${runTag.slice(-6)}`;
const appApi = `inv_${runTag.slice(-6)}`;

let mainCompanyId = "";
let branchCompanyId = "";
let catHardwareId = "";
let catElectricalId = "";
let staleModelId = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.2 Record List Views E2E Gate (L01–L15)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

    // 1. Resolve MAIN company and create second company
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    mainCompanyId = mainCompany?.id ?? "";

    const branchRes = await request.post(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
      data: { name: `Cairo Branch ${runTag.slice(-4)}`, code: branchCode },
    });
    expect(branchRes.ok()).toBe(true);
    branchCompanyId = ((await branchRes.json()) as { data: { id: string } }).data.id;

    // 2. Create users
    for (const u of [
      { email: adminEmail, name: "M42 Admin", roles: ["admin"] },
      { email: readerEmail, name: "M42 Reader", roles: ["m42_reader"] },
      { email: user2Email, name: "M42 User Two", roles: ["m42_reader"] },
    ]) {
      const uRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: basePassword,
          roles: u.roles,
          companyIds: [mainCompanyId, branchCompanyId],
          defaultCompanyId: mainCompanyId,
        },
      });
      expect(uRes.ok()).toBe(true);
    }

    // 3. Create inventory app
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "Inventory" },
    });
    expect(appRes.ok()).toBe(true);
    const appId = ((await appRes.json()) as { id: string }).id;

    // 4. Create category model (company scope)
    const catModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "category",
        label: "Category",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(catModelRes.ok()).toBe(true);
    const catModelId = ((await catModelRes.json()) as { id: string }).id;

    // 5. Create product model (company scope, all 8 field types)
    const prodModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "product",
        label: "Product",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "sku", label: "SKU", type: "text", required: true },
          { apiName: "quantity", label: "Quantity", type: "number" },
          {
            apiName: "price",
            label: "Price",
            type: "decimal",
            config: { precision: 18, scale: 3 },
          },
          { apiName: "active", label: "Active", type: "boolean" },
          { apiName: "release_date", label: "Release Date", type: "date" },
          { apiName: "checked_at", label: "Checked At", type: "datetime" },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            config: {
              options: [
                { value: "in_stock", label: "In Stock" },
                { value: "backorder", label: "Backorder" },
                { value: "discontinued", label: "Discontinued" },
              ],
            },
          },
          {
            apiName: "category_id",
            label: "Category",
            type: "many_to_one",
            config: { targetModelId: catModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    expect(prodModelRes.ok()).toBe(true);
    const prodModelId = ((await prodModelRes.json()) as { id: string }).id;

    // 6. Create shared model (currency), empty model (empty_bin), restricted model (secret_vault), and stale_item model
    const currencyRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "currency",
        label: "Currency",
        scope: "shared",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
      },
    });
    expect(currencyRes.ok()).toBe(true);
    const currencyModelId = ((await currencyRes.json()) as { id: string }).id;

    const emptyBinRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "empty_bin",
        label: "Empty Bin",
        scope: "company",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
      },
    });
    expect(emptyBinRes.ok()).toBe(true);
    const emptyBinModelId = ((await emptyBinRes.json()) as { id: string }).id;

    const secretRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "secret_vault",
        label: "Secret Vault",
        scope: "company",
        fields: [{ apiName: "note", label: "Note", type: "text" }],
      },
    });
    expect(secretRes.ok()).toBe(true);

    const staleRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "stale_item",
        label: "Stale Item",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "legacy_code", label: "Legacy Code", type: "text" },
          { apiName: "weight", label: "Weight", type: "number" },
        ],
      },
    });
    expect(staleRes.ok()).toBe(true);
    staleModelId = ((await staleRes.json()) as { id: string }).id;

    // 7. Grant read-only permissions to m42_reader on category, product, currency, empty_bin, stale_item
    for (const mId of [catModelId, prodModelId, currencyModelId, emptyBinModelId, staleModelId]) {
      const pRes = await request.put(`${API_BASE}/meta/permissions`, {
        headers: DEV_HEADERS,
        data: {
          role: "m42_reader",
          modelId: mId,
          canRead: true,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        },
      });
      expect(pRes.ok()).toBe(true);
    }

    // 8. Seed categories in MAIN
    const mainHeaders = { ...DEV_HEADERS, "X-Company-Id": mainCompanyId };
    const cat1Res = await request.post(`${API_BASE}/data/${appApi}/category`, {
      headers: mainHeaders,
      data: { name: "Industrial Hardware" },
    });
    expect(cat1Res.ok()).toBe(true);
    catHardwareId = ((await cat1Res.json()) as { data: { id: string } }).data.id;

    const cat2Res = await request.post(`${API_BASE}/data/${appApi}/category`, {
      headers: mainHeaders,
      data: { name: "Electrical Supplies" },
    });
    expect(cat2Res.ok()).toBe(true);
    catElectricalId = ((await cat2Res.json()) as { data: { id: string } }).data.id;

    // 9. Seed 250 products in MAIN (batched 25 at a time)
    const totalMainProducts = 250;
    const batchSize = 25;
    for (let batchStart = 1; batchStart <= totalMainProducts; batchStart += batchSize) {
      const promises: Array<Promise<unknown>> = [];
      for (let i = batchStart; i < batchStart + batchSize && i <= totalMainProducts; i++) {
        const padded = String(i).padStart(3, "0");
        const isFirst = i === 1;
        const isTiedGroup = i >= 2 && i <= 121; // 120 rows sharing quantity = 500

        const payload = isFirst
          ? {
              name: "Alpha Bolt 100%Special_One",
              sku: "SKU-001",
              quantity: 1000,
              price: "12345.670",
              active: true,
              release_date: "2026-03-15",
              checked_at: "2026-03-15T10:30:00.000Z",
              status: "in_stock",
              category_id: catHardwareId,
            }
          : isTiedGroup
            ? {
                name: `Standard Fastener ${padded}`,
                sku: `SKU-${padded}`,
                quantity: 500,
                price: "50.000",
                active: false,
                release_date: "2026-04-01",
                checked_at: "2026-04-01T08:00:00.000Z",
                status: "backorder",
                category_id: catHardwareId,
              }
            : {
                name: `Copper Cable ${padded}`,
                sku: `SKU-${padded}`,
                quantity: i,
                price: "19.950",
                active: true,
                release_date: "2026-05-10",
                checked_at: "2026-05-10T14:00:00.000Z",
                status: "discontinued",
                category_id: catElectricalId,
              };

        promises.push(
          request
            .post(`${API_BASE}/data/${appApi}/product`, {
              headers: mainHeaders,
              data: payload,
            })
            .then((r) => expect(r.ok()).toBe(true)),
        );
      }
      await Promise.all(promises);
    }

    // 10. Seed distinct products in company B (branchCompanyId)
    const branchHeaders = { ...DEV_HEADERS, "X-Company-Id": branchCompanyId };
    for (let i = 1; i <= 5; i++) {
      const bRes = await request.post(`${API_BASE}/data/${appApi}/product`, {
        headers: branchHeaders,
        data: {
          name: `Cairo Exclusive Item ${i}`,
          sku: `CAIRO-SKU-${i}`,
          quantity: i * 10,
          price: "99.000",
          active: true,
          release_date: "2026-06-01",
          checked_at: "2026-06-01T12:00:00.000Z",
          status: "in_stock",
        },
      });
      expect(bRes.ok()).toBe(true);
    }

    // 11. Seed shared currency and stale_item rows
    const curRes = await request.post(`${API_BASE}/data/${appApi}/currency`, {
      headers: mainHeaders,
      data: { code: "USD" },
    });
    expect(curRes.ok()).toBe(true);

    const staleRowRes = await request.post(`${API_BASE}/data/${appApi}/stale_item`, {
      headers: mainHeaders,
      data: { title: "Stale Widget A", legacy_code: "OLD-1", weight: 42 },
    });
    expect(staleRowRes.ok()).toBe(true);
  });

  test("L01: typed cells render in position order with exact decimal, boolean, select label, date, datetime, and relation label", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product?q=SKU-001`);

    // Assert column headers in position order
    const headers = page.locator("thead th[data-column-id]");
    await expect(headers).toHaveCount(9);
    const headerTexts = await headers.allInnerTexts();
    expect(headerTexts.map((h) => h.trim())).toEqual([
      "Name",
      "SKU",
      "Quantity",
      "Price",
      "Active",
      "Release Date",
      "Checked At",
      "Status",
      "Category",
    ]);

    const row = page.getByTestId("record-row");
    await expect(row).toHaveCount(1);

    await expect(row.locator('td[data-column-id="name"]')).toHaveText("Alpha Bolt 100%Special_One");
    await expect(row.locator('td[data-column-id="sku"]')).toHaveText("SKU-001");
    await expect(row.locator('td[data-column-id="quantity"]')).toHaveText("1,000");

    // Decimal cell: exact string formatting + right-aligned
    const priceCell = row.locator('td[data-column-id="price"]');
    await expect(priceCell).toHaveText("12,345.670");
    await expect(priceCell).toHaveClass(/text-end/);

    // Boolean cell: icon + accessible text
    await expect(row.locator('td[data-column-id="active"]')).toContainText("Yes");

    // Date cell: calendar date without shift
    await expect(row.locator('td[data-column-id="release_date"]')).toHaveText("Mar 15, 2026");

    // Datetime cell: UTC tooltip present
    await expect(
      row.locator('td[data-column-id="checked_at"] span[title="2026-03-15T10:30:00.000Z"]'),
    ).toBeVisible();

    // Select cell: human label "In Stock", not raw value "in_stock"
    await expect(row.locator('td[data-column-id="status"]')).toHaveText("In Stock");

    // Relation cell: target display label "Industrial Hardware" via expand
    await expect(row.locator('td[data-column-id="category_id"]')).toHaveText("Industrial Hardware");
  });

  test("L02: paging supports 25/50/100 page sizes, next/prev, total count, and deterministic ordering across 120 tied rows", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);

    const summary = page.getByTestId("pagination-summary");
    await expect(summary).toHaveText("Showing 1 to 50 of 250");
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    // Switch page size to 25 and 100
    await page.getByTestId("page-size-select").selectOption("25");
    await expect(summary).toHaveText("Showing 1 to 25 of 250");
    await expect(page.getByTestId("record-row")).toHaveCount(25);

    await page.getByTestId("page-size-select").selectOption("100");
    await expect(summary).toHaveText("Showing 1 to 100 of 250");
    await expect(page.getByTestId("record-row")).toHaveCount(100);

    // Filter to the 120 rows sharing quantity = 500 and sort by quantity (tie-broken by id)
    const tiedFilter = JSON.stringify({
      match: "all",
      conditions: [{ field: "quantity", op: "eq", value: 500 }],
    });
    await page.goto(
      `/c/MAIN/apps/${appApi}/product?f=${encodeURIComponent(tiedFilter)}&sort=quantity&size=50`,
    );

    await expect(summary).toHaveText("Showing 1 to 50 of 120");
    const page1Ids = await page
      .getByTestId("record-row")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-record-id") ?? ""));
    expect(page1Ids).toHaveLength(50);

    await page.getByTestId("page-next-btn").click();
    await expect(summary).toHaveText("Showing 51 to 100 of 120");
    const page2Ids = await page
      .getByTestId("record-row")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-record-id") ?? ""));
    expect(page2Ids).toHaveLength(50);

    await page.getByTestId("page-next-btn").click();
    await expect(summary).toHaveText("Showing 101 to 120 of 120");
    const page3Ids = await page
      .getByTestId("record-row")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-record-id") ?? ""));
    expect(page3Ids).toHaveLength(20);

    const allTiedIds = [...page1Ids, ...page2Ids, ...page3Ids];
    expect(allTiedIds).toHaveLength(120);
    expect(new Set(allTiedIds).size).toBe(120);

    // Previous button navigates back
    await page.getByTestId("page-prev-btn").click();
    await expect(summary).toHaveText("Showing 51 to 100 of 120");
  });

  test("L03: sorting cycles asc/desc/none, shift-click adds up to 3 keys with notice on 4th, and relation columns are not sortable", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    const priceTh = page.locator('th[data-column-id="price"]');
    const priceBtn = page.getByTestId("sort-header-price");

    // Initial state: aria-sort="none"
    await expect(priceTh).toHaveAttribute("aria-sort", "none");

    // 1st click -> ascending
    await priceBtn.click();
    await expect(page).toHaveURL(/sort=price/);
    await expect(priceTh).toHaveAttribute("aria-sort", "ascending");

    // 2nd click -> descending
    await priceBtn.click();
    await expect(page).toHaveURL(/sort=-price/);
    await expect(priceTh).toHaveAttribute("aria-sort", "descending");

    // 3rd click -> none
    await priceBtn.click();
    await expect(page).not.toHaveURL(/sort=/);
    await expect(priceTh).toHaveAttribute("aria-sort", "none");

    // Multi-sort up to 3 keys via Shift+click
    await priceBtn.click();
    await expect(page).toHaveURL(/sort=price/);
    await page.getByTestId("sort-header-quantity").click({ modifiers: ["Shift"] });
    await expect(page).toHaveURL(/sort=price%2Cquantity|sort=price,quantity/);
    await page.getByTestId("sort-header-name").click({ modifiers: ["Shift"] });
    await expect(page).toHaveURL(/sort=price%2Cquantity%2Cname|sort=price,quantity,name/);

    // 4th Shift+click shows notice and keeps 3 keys
    await page.getByTestId("sort-header-sku").click({ modifiers: ["Shift"] });
    await expect(page.getByTestId("max-sort-notice")).toBeVisible();
    await expect(page).toHaveURL(/sort=price%2Cquantity%2Cname|sort=price,quantity,name/);

    // Relation column (category_id) is not sortable
    await expect(page.getByTestId("sort-header-category_id")).toHaveCount(0);
    await expect(page.locator('th[data-column-id="category_id"]')).not.toHaveAttribute("aria-sort");
  });

  test("L04: filter builder supports all 8 field types, match all/any, removable chips, URL sync, and reload restoration", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);

    await page.getByTestId("toggle-filter-builder").click();
    const fieldSelect = page.getByTestId("filter-field-select");
    const opSelect = page.getByTestId("filter-op-select");
    const addBtn = page.getByTestId("add-filter-condition-btn");

    // 1. text: name contains "Alpha Bolt"
    await fieldSelect.selectOption("name");
    await opSelect.selectOption("contains");
    await page.getByTestId("filter-value-input").fill("Alpha Bolt");
    await addBtn.click();

    // 2. number: quantity eq 1000
    await fieldSelect.selectOption("quantity");
    await opSelect.selectOption("eq");
    await page.getByTestId("filter-value-input").fill("1000");
    await addBtn.click();

    // 3. decimal: price gte "12345.670"
    await fieldSelect.selectOption("price");
    await opSelect.selectOption("gte");
    await page.getByTestId("filter-value-input").fill("12345.670");
    await addBtn.click();

    // 4. boolean: active eq true
    await fieldSelect.selectOption("active");
    await opSelect.selectOption("eq");
    await page.getByTestId("filter-value-input").selectOption("true");
    await addBtn.click();

    // 5. date: release_date eq "2026-03-15"
    await fieldSelect.selectOption("release_date");
    await opSelect.selectOption("eq");
    await page.getByTestId("filter-value-input").fill("2026-03-15");
    await addBtn.click();

    // 6. datetime: checked_at gt "2026-03-14T10:00"
    await fieldSelect.selectOption("checked_at");
    await opSelect.selectOption("gt");
    await page.getByTestId("filter-value-input").fill("2026-03-14T10:00");
    await addBtn.click();

    // 7. select: status eq "in_stock"
    await fieldSelect.selectOption("status");
    await opSelect.selectOption("eq");
    await page.getByTestId("filter-value-input").selectOption("in_stock");
    await addBtn.click();

    // 8. many_to_one: category_id eq catHardwareId (chosen from relation picker)
    await fieldSelect.selectOption("category_id");
    await opSelect.selectOption("eq");
    await expect(
      page.getByTestId("filter-value-input").locator(`option[value="${catHardwareId}"]`),
    ).toHaveText("Industrial Hardware");
    await page.getByTestId("filter-value-input").selectOption(catHardwareId);
    await addBtn.click();

    await expect(page.getByTestId("filter-chip")).toHaveCount(8);
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 1 of 1");

    // Reload restores all 8 chips and the filtered view from the URL
    await page.reload();
    await expect(page.getByTestId("filter-chip")).toHaveCount(8);
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 1 of 1");

    // Switch match mode to "any" (OR)
    await page.getByTestId("toggle-filter-builder").click();
    await page.getByTestId("filter-match-select").selectOption("any");
    await expect(page.getByTestId("pagination-summary")).not.toHaveText("Showing 1 to 1 of 1");

    // Remove a chip
    await page.getByTestId("remove-filter-chip-0").click();
    await expect(page.getByTestId("filter-chip")).toHaveCount(7);
  });

  test("L05: quick search matches case-insensitively, treats % and _ literally, and clearing restores the list", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);

    const searchInput = page.getByTestId("quick-search-input");

    // Case-insensitive search
    await searchInput.fill("alpha bolt");
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 1 of 1");

    // Literal % and _ search (does not act as wildcard matching other rows)
    await searchInput.fill("100%Special_One");
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 1 of 1");
    await expect(page.getByTestId("record-row").first()).toContainText(
      "Alpha Bolt 100%Special_One",
    );

    // Clear restores full list
    await page.getByTestId("quick-search-clear").click();
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");
  });

  test("L06: hostile URL state shows notice, loads defaults, and sends no invalid request to the API", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);

    const dataRequestUrls: string[] = [];
    page.on("request", (req) => {
      if (
        req.url().includes(`/data/${appApi}/product`) &&
        !req.url().includes(`/data/${appApi}/product/views`)
      ) {
        dataRequestUrls.push(req.url());
      }
    });

    const hostileUrl = `/c/MAIN/apps/${appApi}/product?f=%7Bmalformed-json&sort=non_existent,category_id&size=777&page=-3`;
    await page.goto(hostileUrl);

    await expect(page.getByTestId("url-state-notice")).toBeVisible();
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");

    expect(dataRequestUrls.length).toBeGreaterThan(0);
    for (const reqUrl of dataRequestUrls) {
      const parsed = new URL(reqUrl);
      expect(parsed.searchParams.get("filter")).toBeNull();
      expect(parsed.searchParams.get("sort")).toBeNull();
      expect(parsed.searchParams.get("limit")).toBe("50");
      expect(parsed.searchParams.get("offset")).toBe("0");
    }
  });

  test("L07: column chooser hides/shows user and system columns, persists per user and model, prevents hiding last column, and drops removed fields", async ({
    page,
    browser,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);

    await page.getByTestId("column-chooser-trigger").click();
    await expect(page.getByTestId("column-chooser-panel")).toBeVisible();

    // Hide SKU and show Created at
    await page.getByTestId("col-toggle-sku").uncheck();
    await page.getByTestId("col-toggle-createdAt").check();

    await expect(page.locator('th[data-column-id="sku"]')).toHaveCount(0);
    await expect(page.locator('th[data-column-id="createdAt"]')).toHaveCount(1);

    // Reload preserves choice for readerEmail
    await page.reload();
    await expect(page.locator('th[data-column-id="sku"]')).toHaveCount(0);
    await expect(page.locator('th[data-column-id="createdAt"]')).toHaveCount(1);

    // Second user in a fresh browser context does not inherit readerEmail's choice
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await loginViaUi(page2, user2Email, basePassword);
    await page2.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page2.locator('th[data-column-id="sku"]')).toHaveCount(1);
    await expect(page2.locator('th[data-column-id="createdAt"]')).toHaveCount(0);
    await ctx2.close();

    // Prevent hiding the last visible column
    await page.getByTestId("column-chooser-trigger").click();
    for (const col of [
      "quantity",
      "price",
      "active",
      "release_date",
      "checked_at",
      "status",
      "category_id",
      "createdAt",
    ]) {
      await page.getByTestId(`col-toggle-${col}`).uncheck();
    }
    // Only "name" remains checked -> its checkbox must be disabled
    await expect(page.getByTestId("col-toggle-name")).toBeChecked();
    await expect(page.getByTestId("col-toggle-name")).toBeDisabled();

    // Inject a removed field into localStorage and reload -> dropped silently
    await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith("erp:columns:")) {
          localStorage.setItem(k, JSON.stringify(["name", "sku", "removed_ghost_field"]));
        }
      }
    });
    await page.reload();
    await expect(page.locator("thead th[data-column-id]")).toHaveCount(2);

    // Reset columns back to defaults
    await page.getByTestId("column-chooser-trigger").click();
    await page.getByTestId("reset-columns-btn").click();
    await expect(page.locator("thead th[data-column-id]")).toHaveCount(9);
  });

  test("L08: empty model, filter with no matches, and no-permission URL each show their distinct state", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);

    // 1. Model with no records
    await page.goto(`/c/MAIN/apps/${appApi}/empty_bin`);
    await expect(page.getByTestId("empty-no-records")).toBeVisible();
    await expect(page.getByRole("heading", { name: "No Empty Bin records yet" })).toBeVisible();

    // 2. Filter with no matches + clear filters button
    await page.goto(`/c/MAIN/apps/${appApi}/product?q=no_such_item_xyz_999`);
    await expect(page.getByTestId("empty-no-matches")).toBeVisible();
    await page.getByTestId("empty-clear-filters-btn").click();
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");

    // 3. No-permission model URL -> 404 page
    await page.goto(`/c/MAIN/apps/${appApi}/secret_vault`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("L09: loading shows skeleton on first load and keeps previous rows without flashing empty while paging or sorting", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);

    let delayMs = 350;
    await page.route(`**/data/${appApi}/product*`, async (route) => {
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      await route.continue();
    });

    // Navigate via Lunar Desktop Launcher (or Launchpad if unpinned) + Top Sub-Menu Bar so first data fetch shows skeleton rows
    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();
    const launcherTile = page.getByTestId(`launcher-app-${appApi}`);
    if ((await launcherTile.count()) > 0) {
      await launcherTile.click();
    } else {
      await page.getByTestId("desktop-open-launchpad-btn").click();
      await page.getByTestId(`launchpad-app-card-${appApi}`).getByRole("link").click();
    }
    await page.getByTestId("submenu-model-product").click();
    await expect(page.getByTestId("table-skeleton-row").first()).toBeVisible();
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    // Now click Next page while 350ms route delay is active: previous 50 rows must stay rendered
    await page.getByTestId("page-next-btn").click();
    await expect(page.getByTestId("record-row")).toHaveCount(50);
    await expect(page.getByTestId("empty-no-records")).toHaveCount(0);
    await expect(page.getByTestId("pagination-summary")).toHaveText("Showing 51 to 100 of 250");

    delayMs = 0;
    await page.unroute(`**/data/${appApi}/product*`);
  });

  test("L10: switching company shows only that company's rows without cross-company flash and two tabs stay independent", async ({
    context,
  }) => {
    const tab1 = await context.newPage();
    await loginViaUi(tab1, readerEmail, basePassword);
    await tab1.goto(`/c/MAIN/apps/${appApi}/product`);

    await expect(tab1.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");
    await expect(tab1.locator("tbody")).not.toContainText("Cairo Exclusive Item");

    // Open tab 2 on MAIN before switching tab 1
    const tab2 = await context.newPage();
    await tab2.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(tab2.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");

    // Switch tab 1 to branchCode
    await tab1.getByTestId("company-switcher").click();
    await tab1.getByTestId(`company-option-${branchCode}`).click();
    await expect(tab1).toHaveURL(new RegExp(`/c/${branchCode}`));

    await tab1.goto(`/c/${branchCode}/apps/${appApi}/product`);
    await expect(tab1.getByTestId("pagination-summary")).toHaveText("Showing 1 to 5 of 5");
    await expect(tab1.locator("tbody")).toContainText("Cairo Exclusive Item 1");
    await expect(tab1.locator("tbody")).not.toContainText("Alpha Bolt");

    // Tab 2 remains on MAIN after reload
    await tab2.reload();
    await expect(tab2).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/product`));
    await expect(tab2.getByTestId("pagination-summary")).toHaveText("Showing 1 to 50 of 250");
    await tab2.close();
    await tab1.close();
  });

  test("L11: read-only user sees no New button, hidden model URL shows 404, and admin sees New button", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page.getByTestId("new-record-btn")).toHaveCount(0);

    await page.goto(`/c/MAIN/apps/${appApi}/secret_vault`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

    // Sign out and sign in as admin
    await page.goto("/c/MAIN");
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await loginViaUi(page, adminEmail, basePassword);

    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    const newBtn = page.getByTestId("new-record-btn");
    await expect(newBtn).toBeVisible();
    await newBtn.click();
    await expect(page.getByRole("heading", { name: "New Product" })).toBeVisible();
  });

  test("L12: forced 500 shows ErrorState with retry and no SQL/stack, while forced FILTER_INVALID renders inline and keeps table data", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);

    // 1. Forced 500 on initial load
    await page.route(`**/data/${appApi}/product*`, (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "INTERNAL_ERROR",
            message: "SELECT * FROM secret_table WHERE stack_trace = 1",
          },
        }),
      }),
    );

    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("SELECT * FROM secret_table");

    // Unroute and click Retry -> data loads
    await page.unroute(`**/data/${appApi}/product*`);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    // 2. Forced FILTER_INVALID on next request keeps existing 50 rows and shows inline error on filter bar
    await page.route(`**/data/${appApi}/product*`, (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "FILTER_INVALID",
            message: "Invalid filter value",
          },
        }),
      }),
    );

    await page.getByTestId("quick-search-input").fill("trigger-filter-err");
    await expect(page.getByTestId("inline-filter-error")).toBeVisible();
    await expect(page.getByTestId("record-row")).toHaveCount(50);
    await page.unroute(`**/data/${appApi}/product*`);
  });

  test("L13: list view, filter bar, and column chooser have zero serious/critical axe violations and full keyboard operability", async ({
    page,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    // Open filter builder and column chooser and run axe audit
    await page.getByTestId("toggle-filter-builder").click();
    await page.getByTestId("column-chooser-trigger").click();

    const axeResults = await new AxeBuilder({ page }).analyze();
    const severe = axeResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(severe).toEqual([]);

    // Close column chooser and activate first row with Enter key
    await page.getByTestId("column-chooser-trigger").click();
    const firstRow = page.getByTestId("record-row").first();
    const recordId = await firstRow.getAttribute("data-record-id");
    await firstRow.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/product/${recordId}`));
  });

  test("L14: at 375px width table scrolls inside its own labelled focusable region with zero page horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product`);
    await expect(page.getByTestId("record-row")).toHaveCount(50);

    const scrollRegion = page.getByTestId("table-scroll-region");
    await expect(scrollRegion).toHaveAttribute("role", "region");
    await expect(scrollRegion).toHaveAttribute("tabindex", "0");

    const dimensions = await page.evaluate(() => {
      const region = document.querySelector('[data-testid="table-scroll-region"]');
      return {
        pageScrollWidth: document.documentElement.scrollWidth,
        pageClientWidth: document.documentElement.clientWidth,
        regionScrollWidth: region ? region.scrollWidth : 0,
        regionClientWidth: region ? region.clientWidth : 0,
      };
    });

    expect(dimensions.pageScrollWidth).toBeLessThanOrEqual(dimensions.pageClientWidth);
    expect(dimensions.regionScrollWidth).toBeGreaterThan(dimensions.regionClientWidth);
    await expect(page.getByTestId("quick-search-input")).toBeVisible();
  });

  test("L15: stale catalog after M2 field rename/archive triggers one catalog refetch, drops missing fields with notice, and does not loop", async ({
    page,
    request,
  }) => {
    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/stale_item`);

    await expect(page.locator('th[data-column-id="legacy_code"]')).toHaveCount(1);
    await expect(page.getByTestId("record-row")).toHaveCount(1);

    let catalogFetchCount = 0;
    page.on("request", (req) => {
      if (req.url().endsWith("/catalog")) {
        catalogFetchCount += 1;
      }
    });

    // Admin archives "legacy_code" on stale_item via M2 plan + apply while the page is open
    const modelRes = await request.get(`${API_BASE}/meta/models/${staleModelId}`, {
      headers: DEV_HEADERS,
    });
    expect(modelRes.ok()).toBe(true);
    const liveModel = (await modelRes.json()) as {
      apiName: string;
      label: string;
      revision: number;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };

    const desiredSpec = {
      apiName: liveModel.apiName,
      label: liveModel.label,
      fields: liveModel.fields
        .filter((f) => f.apiName !== "legacy_code")
        .map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
    };

    const planRes = await request.post(`${API_BASE}/meta/models/${staleModelId}/plan`, {
      headers: DEV_HEADERS,
      data: desiredSpec,
    });
    expect(planRes.ok()).toBe(true);
    const planBody = (await planRes.json()) as { planHash: string };

    const applyRes = await request.post(`${API_BASE}/meta/models/${staleModelId}/apply`, {
      headers: DEV_HEADERS,
      data: {
        desiredSpec,
        planHash: planBody.planHash,
        acknowledge: "destructive",
      },
    });
    expect(applyRes.ok()).toBe(true);

    // User clicks sort on "weight" in the still-open list view (which still requests fields=...,legacy_code)
    await page.getByTestId("sort-header-weight").click();

    // Stale catalog error triggers 1 catalog refetch, drops legacy_code, and shows notice
    await expect(page.getByTestId("stale-catalog-notice")).toBeVisible();
    await expect(page.locator('th[data-column-id="legacy_code"]')).toHaveCount(0);
    await expect(page.locator('th[data-column-id="title"]')).toHaveCount(1);
    await expect(page.locator('th[data-column-id="weight"]')).toHaveCount(1);
    await expect(page.getByTestId("record-row")).toHaveCount(1);
    expect(catalogFetchCount).toBe(1);
  });
});
