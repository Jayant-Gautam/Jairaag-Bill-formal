import ProductPicker from './ProductPicker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Trash2, FileDown } from 'lucide-react';
import { supabase, Product, CustomerAddress } from '../lib/supabase';
import {
  Bill,
  loadBill,
  Company,
  formalBilling,
  informalBilling,
  cents,
  newLine,
  readProducts,
  readAddresses,
  notifyStock,
  downloadBill,
  message,
} from '../lib/billing';

export default function InvoiceForm({
  company,
  workflow,
  editId,
}: {
  company: Company;
  editId?: string;
  workflow: typeof formalBilling | typeof informalBilling;
}) {
  const formal = workflow.kind === 'formal';
  const latestLink = '/latest?type=' + workflow.kind;
  const navigate = useNavigate();
  const [latest, setLatest] = useState<string | null>();
  const [original, setOriginal] = useState<Bill>();
  const [deduct, setDeduct] = useState(true);
  const issuer = original?.company ?? company;
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [items, setItems] = useState([newLine()]);
  const attempt = useRef({ payload: '', id: '' });
  const submitting = useRef(false);
  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [boxes, setBoxes] = useState('');
  const [taxType, setTaxType] = useState<'IGST' | 'SGST_CGST'>('SGST_CGST');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toLocaleDateString('sv-SE'));
  const [customerAddresses, setCustomerAddresses] = useState<CustomerAddress[]>([]);
  const [selected, setSelected] = useState<CustomerAddress>();
  const [openError, setOpenError] = useState('');
  useEffect(() => {
    let active = true;
    async function open() {
      if (editId) {
        const bill = await loadBill(editId);
        if (!active) return;
        if (bill.bill_type !== workflow.kind) throw Error('This bill belongs to the other inventory.');
        setOriginal(bill);
        if (!formal) setBillNumber(bill.invoice_number);
        setCustomerName(bill.customer_name);
        setCustomerAddress(bill.customer_address);
        setCustomerPhone(bill.customer_phone);
        setCustomerGstin(bill.customer_gstin ?? '');
        setInvoiceDate(bill.invoice_date);
        setTaxType(bill.tax_type ?? 'SGST_CGST');
        setBoxes(bill.boxes ?? '');
        setDeduct(formal || bill.deduct_stock);
        setItems(
          bill.items.map((i) => ({
            productId: i.product_id,
            search: i.product_name,
            unitPrice: i.unit_price,
            quantity: i.quantity,
          })),
        );
        setLatest(bill.id);
      } else {
        const { data, error } = await supabase
          .from('invoices')
          .select('id')
          .eq('bill_type', workflow.kind)
          .eq('is_latest', true)
          .maybeSingle();
        if (error) throw error;
        if (active) setLatest(data?.id ?? null);
      }
    }
    open().catch((e) => {
      if (active) setOpenError(message(e));
    });
    return () => {
      active = false;
    };
  }, [editId, formal, workflow.kind]);
  const revision = useRef(0);
  const addressRevision = useRef(0);
  const refresh = useCallback(async (stockOnly = false) => {
    const version = ++revision.current;
    const addressVersion = stockOnly ? null : ++addressRevision.current;
    try {
      const [stock, addresses] = await Promise.all([readProducts(), stockOnly ? null : readAddresses()]);
      if (addresses && addressVersion === addressRevision.current) setCustomerAddresses(addresses);
      if (version === revision.current) {
        setProducts(stock);
        setLoadError('');
      }
    } catch (e) {
      if (version === revision.current) setLoadError(message(e));
    } finally {
      if (version === revision.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
    const changed = (e: StorageEvent) => {
      if (e.key === 'stock-change') refresh();
    };
    window.addEventListener('storage', changed);
    const focus = () => refresh();
    window.addEventListener('focus', focus);
    // A multi-line transaction may emit one realtime notification per product.
    let timer: number | undefined;
    const scheduleRefresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => refresh(true), 150);
    };
    const channel = supabase
      .channel('inventory')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleRefresh)
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('storage', changed);
      window.removeEventListener('focus', focus);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const counts = new Map<string, number>();
  for (const p of products) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  const catalogLabel = (p: Product) =>
    counts.get(p.name) === 1 ? p.name : p.name + ' · ' + p.hsn + ' · ' + p.id.slice(0, 8);
  const addItem = () => setItems([...items, newLine()]);
  const removeItem = (index: number) => setItems(items.filter((_, i) => i !== index));
  function updateItem(index: number, field: 'quantity' | 'unitPrice', value: number) {
    setItems(
      items.map((row, i) => {
        if (i !== index) return row;
        return { ...row, [field]: value };
      }),
    );
  }
  function balance(product: Product) {
    const current = formal ? product.stock_available : product.informal_stock;
    const credit = original?.deduct_stock
      ? original.items.reduce(
          (sum, line) => sum + (line.product_id === product.id ? line.quantity : 0),
          0,
        )
      : 0;
    return current + credit;
  }
  function available(index: number) {
    const id = items[index].productId;
    const product = products.find((p) => p.id === id);
    const stock = product ? balance(product) : 0;
    return Math.max(
      0,
      stock -
        items.reduce(
          (sum, item, i) =>
            i !== index && item.productId === id ? sum + Math.max(0, item.quantity) : sum,
          0,
        ),
    );
  }
  const subtotalCents = items.reduce((sum, item) => sum + cents(item), 0);
  const subTotal = subtotalCents / 100;
  const totalTax = workflow.tax(subtotalCents) / 100;
  const grandTotal = (subtotalCents + workflow.tax(subtotalCents)) / 100;

  async function handleGeneratePDF() {
    if (submitting.current) return;
    setNotice('');
    setError('');
    if (
      !customerName.trim() ||
      !invoiceDate ||
      !workflow.validContact(customerAddress.trim(), customerPhone.trim())
    ) {
      setError('Fill in the required customer details and invoice date.');
      return;
    }
    const trimmedNumber = billNumber.trim();
    if (!formal && trimmedNumber && !/^[A-Za-z0-9-]{0,23}[0-9]$/.test(trimmedNumber)) {
      setError('Use up to 24 letters, numbers or hyphens and end the bill number with a digit.');
      return;
    }
    const draft = {
      ...(!formal && trimmedNumber ? { invoice_number: trimmedNumber } : {}),
      bill_type: workflow.kind,
      latest_id: latest,
      editing: !!original,
      deduct_stock: formal || deduct,
      ...workflow.fields(issuer, taxType, customerGstin),
      address_id: selected?.id,
      address_version: selected?.version,
      customer_name: customerName.trim(),
      customer_address: customerAddress.trim(),
      customer_phone: customerPhone.trim(),
      boxes: boxes.trim(),
      invoice_date: invoiceDate,
      items: items.map((item) => ({
        product_id: item.productId,
        quantity: item.quantity,
        unit_price: item.unitPrice,
      })),
    };
    const payload = JSON.stringify(draft);
    if (payload !== attempt.current.payload) {
      if (subTotal > 1e12) {
        setError('Bill exceeds amount limit.');
        return;
      }
      if (
        items.some(
          (item, i) =>
            !item.productId ||
            !Number.isInteger(item.quantity) ||
            item.quantity < 1 ||
            (deduct && item.quantity > available(i)) ||
            item.unitPrice < 0 ||
            item.unitPrice > 999999999.99 ||
            Number(item.unitPrice.toFixed(2)) !== item.unitPrice,
        )
      ) {
        setError('Select products, enter valid rates and check quantities against available stock.');
        return;
      }
      attempt.current = { payload, id: crypto.randomUUID() };
    }
    submitting.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('finalize_bill', {
        draft: { ...draft, id: attempt.current.id },
      });
      // Keep the same ID on any failed response. The server may already have committed.
      if (error) throw error;
      attempt.current = { payload: '', id: '' };
      setLatest(data);
      setBillNumber('');
      setDeduct(true);
      setCustomerName('');
      setCustomerAddress('');
      setCustomerPhone('');
      setCustomerGstin('');
      setSelected(undefined);
      setBoxes('');
      setItems([newLine()]);
      setNotice('Bill saved. You can download it again from Latest bills.');
      notifyStock();
      try {
        await downloadBill(data);
        if (original) navigate(latestLink, { replace: true });
      } catch (e) {
        if (original) setOpenError('Saved. Download from Latest bills.');
        setError('Saved. Download from Latest bills. ' + message(e));
      }
    } catch (e) {
      setError(message(e) + ' Check Latest bills before changing a failed submission.');
    } finally {
      await refresh();
      submitting.current = false;
      setBusy(false);
    }
  }
  const handleAddress = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;

    const address = customerAddresses.find((addr) => addr.id === selectedId);
    setSelected(address);
    if (address) {
      setCustomerName(address.customer_name);
      setCustomerAddress(address.customer_address);
      setCustomerPhone(address.customer_phone);
      setCustomerGstin(address.customer_gstin || '');
    } else {
      setCustomerName('');
      setCustomerAddress('');
      setCustomerPhone('');
      setCustomerGstin('');
    }
  };

  if (openError)
    return (
      <main className="shell">
        <p role="alert">{openError}</p>
        <Link className="secondary" to={latestLink}>
          Latest bills
        </Link>
      </main>
    );
  if (loading || latest === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">Loading...</div>
      </div>
    );
  }

  return (
    <fieldset disabled={busy} className="shell min-w-0">
      <div className="flex justify-between items-start gap-3 flex-wrap">
        <div>
          <p className="uppercase font-semibold tracking-widest text-xs text-emerald-800 mb-2">
            {issuer}
          </p>
          <h1>
            {original
              ? 'Edit ' + workflow.label.toLowerCase() + ' #' + original.invoice_number
              : workflow.label + ' billing'}
          </h1>
        </div>
        {original && (
          <Link to={latestLink} className="secondary">
            Discard changes
          </Link>
        )}
      </div>
      <div className="panel">
        {loadError && (
          <div role="alert" className="text-red-700">
            {loadError}{' '}
            <button onClick={() => refresh()} className="underline">
              Retry
            </button>
          </div>
        )}
        <label htmlFor="address-book">Saved customer</label>
        <select
          id="address-book"
          value={selected?.id ?? ''}
          onChange={handleAddress}
          className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent mt-2 mb-2"
        >
          <option value="">New customer or address</option>
          {customerAddresses.map((address) => (
            <option key={address.id} value={address.id}>
              {[address.customer_name, address.customer_address, address.customer_phone]
                .filter(Boolean)
                .join(' · ')}
            </option>
          ))}
        </select>
        {selected && formal && !original && (
          <p className="text-sm text-gray-600">
            Saving this bill will update the selected customer. Choose “New customer or address” for a
            separate entry.
          </p>
        )}
      </div>

      <div className="max-w-4xl mx-auto">
        <div className="panel">
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="customerName" className="block text-sm font-medium text-gray-700 mb-2">
                  Customer Name *
                </label>
                <input
                  type="text"
                  id="customerName"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  placeholder="Dr. Kaushal Rao"
                />
              </div>

              <div>
                <label htmlFor="customerPhone" className="block text-sm font-medium text-gray-700 mb-2">
                  Phone Number {formal ? '*' : '(optional)'}
                </label>
                <input
                  type="tel"
                  id="customerPhone"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  placeholder="9888730624"
                />
              </div>
            </div>

            <div>
              <label htmlFor="customerAddress" className="block text-sm font-medium text-gray-700 mb-2">
                Customer Address {formal ? '*' : '(optional)'}
              </label>
              <textarea
                id="customerAddress"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="Full address"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {!formal && (
                <div>
                  <label htmlFor="billNumber" className="block text-sm font-medium text-gray-700 mb-2">
                    Bill number
                  </label>
                  <input
                    id="billNumber"
                    className="field"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    maxLength={24}
                    placeholder={original?.invoice_number ?? 'Automatic'}
                    aria-describedby="billNumberHelp"
                  />
                  <p id="billNumberHelp" className="mt-1 text-xs text-slate-600">
                    {original
                      ? 'Change this number or leave it blank to keep the current one.'
                      : 'Leave blank for automatic numbering. Enter 0604 or JH-0604 to start a series.'}
                  </p>
                </div>
              )}
              {formal && (
                <div>
                  <label
                    htmlFor="customerGstin"
                    className="block text-sm font-medium text-gray-700 mb-2"
                  >
                    Customer GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    id="customerGstin"
                    value={customerGstin}
                    onChange={(e) => setCustomerGstin(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder="03XXXXX1234X1XX"
                  />
                </div>
              )}

              <div>
                <label htmlFor="boxes" className="block text-sm font-medium text-gray-700 mb-2">
                  Boxes
                </label>
                <input
                  type="text"
                  id="boxes"
                  value={boxes}
                  onChange={(e) => setBoxes(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  placeholder="034+2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="invoiceDate" className="block text-sm font-medium text-gray-700 mb-2">
                  Invoice Date
                </label>
                <input
                  type="date"
                  id="invoiceDate"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
              </div>

              {formal && (
                <div>
                  <label htmlFor="taxType" className="block text-sm font-medium text-gray-700 mb-2">
                    Tax Type *
                  </label>
                  <select
                    id="taxType"
                    value={taxType}
                    onChange={(e) => setTaxType(e.target.value as 'IGST' | 'SGST_CGST')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  >
                    <option value="SGST_CGST">SGST + CGST (2.5% + 2.5%)</option>
                    <option value="IGST">IGST (5%)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="border-t pt-6">
              <h2 className="mb-4">Products</h2>
              {!formal && (
                <div className="mb-4 rounded-xl p-4 flex items-center justify-between gap-4 bg-emerald-50">
                  <div>
                    <strong className="text-sm">Deduct informal stock</strong>
                    <p className="text-xs mt-1 text-slate-600">
                      {deduct
                        ? 'Check quantities and deduct when saved.'
                        : 'No stock check or deduction for this bill.'}
                    </p>
                  </div>
                  <button
                    className={
                      'shrink-0 rounded-full text-sm font-semibold w-16 py-2 ' +
                      (deduct ? 'bg-emerald-800 text-white' : 'bg-slate-200')
                    }
                    role="switch"
                    aria-label="Deduct informal stock"
                    aria-checked={deduct}
                    onClick={() => setDeduct(!deduct)}
                  >
                    {deduct ? 'On' : 'Off'}
                  </button>
                </div>
              )}

              <div className="space-y-4">
                {items.map((item, index) => (
                  <div key={index} className="flex gap-2 items-start bg-gray-50 p-3 rounded-lg">
                    <div className="min-w-0 flex-1 grid grid-cols-2 md:grid-cols-[2fr_1fr_1fr_1fr] gap-3">
                      <ProductPicker
                        products={products}
                        label={catalogLabel}
                        balance={balance}
                        value={item.search}
                        selectedId={item.productId}
                        onChange={(search, product) => {
                          setItems(
                            items.map((row, i) =>
                              i === index
                                ? {
                                    ...newLine(),
                                    search,
                                    productId: product?.id ?? '',
                                    unitPrice: product?.default_price ?? 0,
                                  }
                                : row,
                            ),
                          );
                        }}
                      />
                      <div className="flex flex-col">
                        <label className="mb-1">Quantity</label>
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => updateItem(index, 'quantity', Number(e.target.value))}
                          placeholder="Qty"
                          min="1"
                          aria-label="Quantity"
                          max={deduct ? available(index) : undefined}
                          className="min-w-0 w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                        />
                        {item.productId && deduct && (
                          <span className="text-xs text-gray-500 mt-1">
                            Available: {available(index)}{' '}
                            {item.quantity > available(index) && '· Insufficient stock'}
                          </span>
                        )}
                      </div>

                      <label>
                        Rate (₹)
                        <input
                          type="number"
                          value={item.unitPrice}
                          onChange={(e) =>
                            updateItem(index, 'unitPrice', parseFloat(e.target.value) || 0)
                          }
                          aria-label="Unit Price"
                          placeholder="Unit Price"
                          step="0.01"
                          min="0"
                          className="mt-1 min-w-0 w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                        />
                      </label>

                      <div className="col-span-2 md:col-span-1 self-center text-sm font-semibold break-words">
                        ₹ {(cents(item) / 100).toFixed(2)}
                      </div>
                    </div>

                    <button
                      aria-label="Remove product"
                      onClick={() => removeItem(index)}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-md transition-colors"
                      disabled={items.length === 1}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>

              <button
                disabled={items.length >= 500}
                onClick={addItem}
                className="mt-4 flex items-center gap-2 px-4 py-2 bg-green-50 text-green-700 rounded-md hover:bg-green-100 transition-colors"
              >
                <Plus size={18} />
                Add Product
              </button>
            </div>

            <div className="border-t pt-6">
              <div className="bg-gray-50 p-4 rounded-lg space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Sub Total:</span>
                  <span className="font-medium">₹ {subTotal.toFixed(2)}</span>
                </div>
                {formal && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">
                      Tax ({taxType === 'IGST' ? 'IGST 5%' : 'SGST 2.5% + CGST 2.5%'}):
                    </span>
                    <span className="font-medium">₹ {totalTax.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-lg font-bold border-t pt-2 mt-2">
                  <span>Grand Total:</span>
                  <span className="text-green-700">₹ {grandTotal.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {notice && (
              <p role="status" className="text-green-700">
                {notice}
              </p>
            )}
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            <p className="text-sm text-slate-600">
              {original
                ? 'Saving replaces this version and adjusts stock for the difference.'
                : formal
                  ? 'Only the latest formal invoice can be edited or downloaded. Older invoices keep all details except product lines.'
                  : 'Only the latest informal bill is kept. Download a copy before creating the next one.'}
            </p>
            <button disabled={!!loadError} onClick={handleGeneratePDF} className="primary w-full">
              <FileDown size={20} />
              {busy ? 'Saving…' : original ? 'Save changes and download PDF' : 'Save and download PDF'}
            </button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}
