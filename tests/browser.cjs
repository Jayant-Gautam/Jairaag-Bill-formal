const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    const [formal, informal] = await Promise.all(
      ['/invoice', '/informal'].map(async (route) => {
        const p = await ctx.newPage();
        p.on('pageerror', (e) => console.log(e.message));
        p.setDefaultTimeout(6500);
        await p.goto('http://127.0.0.1:55440' + route);
        await p.getByRole('button', { name: 'Toggle product list' }).click();
        const option = p.getByRole('option', { name: /CALCIUM. TABLET/ });
        assert.match(await option.innerText(), /available · ₹180.00/);
        await p.getByLabel('Search product').fill('calc');
        assert.equal(await p.getByRole('listbox').getByRole('option').count(), 1);
        if (route === '/invoice') await option.click();
        else
          await p
            .getByLabel('Search product')
            .press('ArrowDown')
            .then(() => p.getByLabel('Search product').press('Enter'));
        assert.equal(await p.getByLabel('Unit Price').inputValue(), '180');
        return p;
      }),
    );
    async function download(p, file) {
      const pending = p.waitForEvent('download');
      await p.getByText('Save and download PDF').click();
      try {
        await (await pending).saveAs('/tmp/' + file + '.pdf');
      } catch (e) {
        console.log(await p.locator('body').innerText());
        throw e;
      }
    }
    await formal.getByPlaceholder('Dr. Kaushal Rao').fill('Dr. Kaushal Rai');
    await formal.locator('textarea').fill('Khanna Punjab');
    await formal.locator('[type=tel]').fill('919888730624');
    await formal.getByLabel('Quantity').fill('10');
    await formal.locator('#invoiceDate').fill('2026-01-04');
    assert.equal(await formal.getByLabel('Bill number').count(), 0);
    await download(formal, 'formal');
    await informal.getByText('Available: 0').waitFor();
    const inventory = await ctx.newPage();
    await inventory.goto('http://127.0.0.1:55440/update-stock');
    await inventory.getByText('informal stock', { exact: true }).click();
    await inventory.locator('select').selectOption({ index: 1 });
    await inventory.getByLabel('Quantity to add').fill('15');
    await inventory.getByText('Add to informal inventory').click();
    await inventory.getByRole('status').waitFor();
    await informal.getByText('Available: 15').waitFor();
    await informal.locator('select').selectOption({ index: 1 });
    assert.equal(await informal.locator('textarea').inputValue(), 'Khanna Punjab');
    await informal.locator('#customerName').fill('Walk In');
    await informal.locator('#invoiceDate').fill('2026-01-04');
    await informal.getByLabel('Quantity').fill('16');
    await informal.getByText('Save and download PDF').click();
    await informal.getByRole('alert').waitFor();
    await informal.getByLabel('Quantity').fill('5');
    await informal.getByText('Add Product').click();
    await informal.getByLabel('Search product').last().fill('Herbal Tea');
    await informal.getByText('₹ 910.01').first().waitFor();
    await informal.getByLabel('Remove product').last().click();
    await informal.getByLabel('Bill number').fill('0604');
    await download(informal, 'informal');
    for (const [p, n] of [
      [formal, 90],
      [informal, 10],
    ]) {
      await p.getByLabel('Search product').fill('CALCIUM+ TABLET');
      await p.getByText('Available: ' + n).waitFor();
    }
    await informal.setViewportSize({ width: 360, height: 800 });
    const fits = async () => assert.equal(await informal.evaluate(() => document.body.scrollWidth), 360);
    await fits();
    await informal.getByRole('link', { name: 'Bill history' }).click();
    await informal.getByText('Dr. Kaushal Rai').waitFor();
    assert.equal(await informal.getByText('Walk In').count(), 0);
    await fits();
    await informal.getByLabel('Customer name').fill('Walk In');
    await informal.getByText('No matching bills.').waitFor();
    await informal.getByLabel('Customer name').fill('kaushal');
    await informal.getByText('Dr. Kaushal Rai').waitFor();
    await informal.getByLabel('From').fill('2026-01-05');
    await informal.getByText('No matching bills.').waitFor();
    await informal.getByLabel('From').fill('2026-01-04');
    await informal.getByLabel('To', { exact: true }).fill('2026-01-04');
    await informal.getByText('Dr. Kaushal Rai').waitFor();
    assert.equal(await informal.getByText('Walk In').count(), 0);
    assert.equal(await informal.locator('article').count(), 1);
    await informal.getByRole('link', { name: 'Latest bills', exact: true }).click();
    await informal.getByRole('link', { name: 'Informal bill', exact: true }).click();
    await informal.getByText('Walk In').waitFor();
    await fits();
    const pending = informal.waitForEvent('download');
    await informal.getByText('Download PDF').click();
    await (await pending).saveAs('/tmp/reprint.pdf');
    await informal.getByText('Edit bill').click();
    const number = informal.getByLabel('Bill number');
    await number.waitFor();
    assert.equal(await number.inputValue(), '0604');
    await number.fill('JH-0088');
    await informal.getByRole('switch').click();
    await informal.getByLabel('Quantity').fill('200');
    const edited = informal.waitForEvent('download');
    await informal.getByText('Save changes and download PDF').click();
    assert.equal((await edited).suggestedFilename(), 'Informal-JH-0088.pdf');
    await informal.getByText(/#JH-0088/).waitFor();
    await informal.getByText('Stock unchanged').waitFor();
    await informal.getByRole('link', { name: 'Formal bill', exact: true }).click();
    await informal.locator('article').filter({ hasText: 'Kaushal' }).getByText('Edit bill').click();
    await informal.getByLabel('Quantity').fill('12');
    const editFormal = informal.waitForEvent('download');
    await informal.getByText('Save changes and download PDF').click();
    await editFormal;
    await formal.getByText('Available: 88').waitFor();
    await informal.getByRole('link', { name: 'Informal', exact: true }).click();
    await informal.getByLabel('Search product').fill('CALCIUM+ TABLET');
    await informal.getByText('Available: 15').waitFor();
    await informal.screenshot({ path: '/tmp/mobile-billing.png', fullPage: true });
    console.log('Passed independent inventory, filters, mobile, history, PDFs and editing both types');
  } finally {
    await browser.close();
  }
})();
