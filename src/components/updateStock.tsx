import { notifyStock, readProducts, message } from '../lib/billing';
import { useEffect, useState } from 'react';
import { Product, supabase } from '../lib/supabase';
import { Plus, Trash2 } from 'lucide-react';

const empty = () => ({ product_id: '', quantity: 1 });
export default function UpdateStock() {
  const [kind, setKind] = useState('formal');
  const [products, setProducts] = useState<Product[]>([]);
  const [entries, setEntries] = useState([empty()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function refresh() {
    try {
      setProducts(await readProducts());
    } catch (e) {
      setError(message(e));
    }
  }
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  async function submit() {
    setNotice('');
    setError('');
    if (entries.some((e) => !e.product_id || !Number.isInteger(e.quantity) || e.quantity < 1)) {
      setError('Select a product and enter a positive whole quantity in each row.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('replenish_stock', { entries, kind });
      if (error) throw error;
      setEntries([empty()]);
      setNotice('Added to ' + kind + ' inventory.');
      notifyStock();
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="shell">
      <h1>Inventory</h1>
      <fieldset className="panel space-y-5" disabled={busy}>
        <div className="grid grid-cols-2 bg-slate-100 rounded-xl p-1">
          {['formal', 'informal'].map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              className={
                'rounded-lg py-3 capitalize font-semibold text-sm ' +
                (kind === k ? 'bg-white shadow-sm text-emerald-800' : 'text-slate-500')
              }
              onClick={() => {
                if (k !== kind) {
                  setKind(k);
                  setNotice('');
                  setError('');
                  setEntries([empty()]);
                }
              }}
            >
              {k} stock
            </button>
          ))}
        </div>
        <h2>Receive stock</h2>
        {entries.map((item, i) => (
          <div className="flex items-end gap-2" key={i}>
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-[2fr_1fr] flex-1 min-w-0">
              <label>
                Product and current stock
                <select
                  className="field mt-1"
                  value={item.product_id}
                  onChange={(e) =>
                    setEntries(
                      entries.map((row, j) => (j === i ? { ...row, product_id: e.target.value } : row)),
                    )
                  }
                >
                  <option value="">Choose product</option>
                  {products.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name} ({kind === 'formal' ? p.stock_available : p.informal_stock})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quantity to add
                <input
                  className="field mt-1"
                  type="number"
                  min="1"
                  value={item.quantity}
                  onChange={(e) =>
                    setEntries(
                      entries.map((row, j) =>
                        j === i ? { ...row, quantity: Number(e.target.value) } : row,
                      ),
                    )
                  }
                />
              </label>
            </div>
            <button
              aria-label="Remove product"
              disabled={entries.length === 1}
              className="text-red-700 p-3"
              onClick={() => setEntries(entries.filter((_, j) => i !== j))}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        <button className="secondary gap-2" onClick={() => setEntries([...entries, empty()])}>
          <Plus size={16} />
          Add product
        </button>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-emerald-800">
            {notice}
          </p>
        )}
        <button className="primary w-full" onClick={submit}>
          {busy ? 'Updating…' : 'Add to ' + kind + ' inventory'}
        </button>
      </fieldset>
    </main>
  );
}
