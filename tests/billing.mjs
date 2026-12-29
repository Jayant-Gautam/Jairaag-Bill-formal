// Run only against a disposable local migrated database via a local PostgREST instance.
import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:55439';
async function request(path, body, success = true) {
  const response = await fetch(base + '/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  assert.equal(response.ok, success, path + ' ' + text);
  return text && JSON.parse(text);
}
const [product, second] = await request('products?order=name');
const stock = async () => (await request('products?id=eq.' + product.id))[0].stock_available;
assert.equal(await stock(), 100);
const line = (quantity) => ({ product_id: product.id, unit_price: 1.23, quantity });
const draft = {
  latest_id: null,
  deduct_stock: false,
  id: crypto.randomUUID(),
  company: 'M/s A.D. TRADERS',
  bill_type: 'formal',
  customer_name: ' Test ',
  customer_address: ' A\nB ',
  customer_phone: '123',
  customer_gstin: 'GST',
  invoice_date: '2026-10-11',
  tax_type: 'IGST',
  items: [line(10)],
};
const save = (d, ok) => request('rpc/finalize_bill', { draft: d }, ok);
await Promise.all([save(draft), save(draft)]);
assert.equal(await stock(), 90);
const [formal] = await request('invoices?id=eq.' + draft.id);
assert.equal(formal.total_tax, 0.62);
assert.equal(formal.grand_total, 12.92);
await save({ ...draft, id: crypto.randomUUID(), customer_address: '   ' }, false);
const [address] = await request('customer_address?customer_name=eq.Test');
assert.equal(address.customer_address, 'A\nB');
const next = (prev, extra = {}) => ({ ...prev, id: crypto.randomUUID(), latest_id: prev.id, ...extra });
const edit = (prev, extra) => next(prev, { editing: true, ...extra });
const available = async () => (await request('products?id=eq.' + product.id))[0].informal_stock;
assert.equal(await available(), 0);
const entries = [{ product_id: product.id, quantity: 15 }];
await request('rpc/replenish_stock', { entries, kind: 'informal' });
assert.equal(await available(), 15);
assert.equal(await stock(), 90);
const informal = {
  ...draft,
  id: crypto.randomUUID(),
  bill_type: 'informal',
  customer_name: 'One-time',
  customer_address: '',
  customer_phone: '',
  items: [line(2), line(3)],
  deduct_stock: true,
};
await save(informal);
assert.equal(await available(), 10);
assert.equal(await stock(), 90);
assert.equal((await request('customer_address')).length, 1);
const free = edit(informal, { deduct_stock: false, items: [line(500)] });
await save(free);
assert.equal(await available(), 15);
const counted = edit(free, { deduct_stock: true, items: [line(7)] });
await save(counted);
await save(free, false);
assert.equal(await available(), 8);
const replacement = next(counted, { editing: false, customer_name: 'Latest', items: [line(2)] });
await save(replacement);
assert.equal(await available(), 6);
assert.equal((await request('invoice_items?invoice_id=eq.' + counted.id)).length, 0);
assert.equal((await request('invoices?bill_type=eq.informal')).length, 1);
assert.equal((await request('customer_address')).length, 1);
for (const items of [
  [line(10), line(6)],
  [line(0)],
  [line(-1)],
  [line(1.5)],
  [line(1), { ...line(11), product_id: second.id }],
  [],
]) {
  await save(edit(replacement, { items }), false);
  assert.equal(await available(), 6);
}
const corrected = edit(draft, { items: [line(8)] });
await save(corrected);
assert.equal(await stock(), 92);
assert.equal((await request('invoices?id=eq.' + corrected.id))[0].invoice_number, formal.invoice_number);
const newSale = next(corrected, {
  editing: false,
  address_id: address.id,
  address_version: address.version,
  customer_name: 'Updated',
  items: [line(3)],
});
await save(newSale);
assert.equal(await stock(), 89);
assert.equal((await request('customer_address'))[0].customer_name, 'Updated');
await save(next(newSale, { customer_name: 'Stale' }), false);
assert.equal((await request('invoices?is_latest=eq.false')).length, 1);
assert.equal((await request('invoice_items')).length, 2);
const history = await request('bill_history?order=created_at');
assert.equal(history.length, 2);
assert.equal(history[0].customer_address, 'A\nB');
assert.equal(history[0].customer_gstin, 'GST');
assert.equal(history[1].customer_name, 'Updated');
assert.equal(history[0].total_tax, 0.49);
await request('rpc/cancel_bill', { bid: corrected.id }, false);
const race = [edit(newSale, { items: [line(90)] }), edit(newSale, { items: [line(90)] })];
const results = await Promise.allSettled(race.map((d) => save(d)));
assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
assert.equal(await stock(), 2);
for (const b of [race[results.findIndex((r) => r.status === 'fulfilled')], replacement]) {
  await request('rpc/cancel_bill', { bid: b.id });
  await request('rpc/cancel_bill', { bid: b.id }, false);
}
assert.equal(await stock(), 92);
assert.equal(await available(), 8);
// Each series reuses its own cancelled number until a replacement succeeds.
for (const kind of ['formal', 'informal']) {
  const current = async () => (await request('invoices?is_latest=eq.true&bill_type=eq.' + kind))[0];
  const cancelled = await current();
  const number = kind === 'formal' ? '2' : 'I-0002';
  assert.equal(cancelled.invoice_number, number);
  const balance = kind === 'formal' ? stock : available;
  const initial = await balance();
  const create = (id, quantity) => ({
    ...draft,
    bill_type: kind,
    id: crypto.randomUUID(),
    latest_id: id,
    deduct_stock: true,
    items: [line(quantity)],
  });
  await save(create(cancelled.id, initial + 1), false);
  assert.equal((await current()).id, cancelled.id);
  const first = create(cancelled.id, 1);
  await Promise.all([save(first), save(first)]);
  assert.equal((await current()).invoice_number, number);
  assert.equal(await balance(), initial - 1);
  await request('rpc/cancel_bill', { bid: first.id });
  assert.equal(await balance(), initial);
  const second = create(first.id, 1);
  await save(second);
  assert.equal((await current()).invoice_number, number);
  await save(create(second.id, initial + 1), false);
  await save(create(second.id, 1));
  assert.equal((await current()).invoice_number, kind === 'formal' ? '3' : 'I-0003');
  assert.equal(await balance(), initial - 2);
}
const reused = await request('bill_history?invoice_number=eq.2');
assert.equal(reused.filter((row) => row.cancelled_at).length, 2);
assert.equal(reused.filter((row) => !row.cancelled_at).length, 1);
assert.equal(new Set(reused.map((row) => row.id)).size, 3);
assert.equal((await request('invoices?bill_type=eq.informal')).length, 1);
console.log('Passed cancelled number reuse and failed-save numbering for both types');
console.log(
  'Passed independent stock, optional deductions, edits, retention, concurrency, rollback, address and cancellation checks',
);

const latest = async (kind) => (await request('invoices?is_latest=eq.true&bill_type=eq.' + kind))[0];
const beforeManual = await latest('informal');
const manual = next(
  { ...informal, id: beforeManual.id },
  { invoice_number: '0604', deduct_stock: false },
);
await save(manual);
assert.equal((await latest('informal')).invoice_number, '0604');
await save(next(manual), false);
const automatic = next(manual, { invoice_number: '' });
await save(automatic);
assert.equal((await latest('informal')).invoice_number, '0605');
const beforeEdit = await available();
const unchanged = edit(automatic, { invoice_number: undefined });
await save(unchanged);
assert.equal((await latest('informal')).invoice_number, '0605');
const changed = edit(unchanged, { invoice_number: 'JH-0099' });
await save(changed);
assert.equal((await latest('informal')).invoice_number, 'JH-0099');
assert.equal(await available(), beforeEdit);
await save(edit(changed, { invoice_number: 'invalid/number' }), false);
const following = next(changed, { editing: false, invoice_number: undefined });
await save(following);
assert.equal((await latest('informal')).invoice_number, 'JH-0100');
await request('rpc/cancel_bill', { bid: following.id });
const reusedCustom = next(following);
await save(reusedCustom);
assert.equal((await latest('informal')).invoice_number, 'JH-0100');
await save(next(reusedCustom, { invoice_number: '4' }));
await save(
  next({ ...draft, id: (await latest('formal')).id }, { invoice_number: '9876', items: [line(1)] }),
);
assert.equal((await latest('formal')).invoice_number, '4');
console.log(
  'Passed informal numbering, edits, automatic increments, cancellation and separate formal numbering',
);
