import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import type { Bill } from '../lib/billing';
type Row = Omit<Bill, 'items' | 'bill_type' | 'deduct_stock'>;
const blank = { name: '', from: '', to: '' };
export default function History() {
  const [rows, setRows] = useState<Row[]>([]);
  const [filters, setFilters] = useState(blank);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState('');
  const invalid = !!filters.to && filters.from > filters.to;
  useEffect(() => {
    let active = true;
    setError('');
    setLoading(!invalid);
    setRows([]);
    setMore(false);
    if (invalid) return;
    const timer = setTimeout(async () => {
      let query = supabase.from('bill_history').select('*');
      if (filters.from) query = query.gte('invoice_date', filters.from);
      if (filters.to) query = query.lte('invoice_date', filters.to);
      if (filters.name.trim())
        query = query.ilike('customer_name', '%' + filters.name.trim().replace(/[\\_%]/g, '\\$&') + '%');
      const { data, error } = await query
        .order('created_at', { ascending: false, nullsFirst: false })
        .order('id')
        .range(page * 25, page * 25 + 25);
      if (!active) return;
      if (error) setError(error.message);
      setRows(data?.slice(0, 25) ?? []);
      setMore((data?.length ?? 0) > 25);
      setLoading(false);
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [filters, page, invalid]);
  return (
    <main className="shell">
      <h1>Bill history</h1>
      <p className="text-sm text-slate-600">
        Formal invoices only.{' '}
        <Link className="underline text-emerald-800" to="/latest">
          Edit the latest bill
        </Link>
      </p>
      <fieldset className="panel grid gap-3 grid-cols-2 md:grid-cols-[2fr_1fr_1fr_auto] items-end">
        {(['name', 'from', 'to'] as const).map((key) => (
          <label className={key === 'name' ? 'col-span-2 md:col-span-1' : ''} key={key}>
            {{ name: 'Customer name', from: 'From', to: 'To' }[key]}
            <input
              type={key === 'name' ? 'search' : 'date'}
              placeholder="Search names"
              className="field mt-1"
              value={filters[key]}
              onChange={(e) => {
                setPage(0);
                setFilters({ ...filters, [key]: e.target.value });
              }}
            />
          </label>
        ))}
        <button
          className="secondary"
          onClick={() => {
            setFilters(blank);
            setPage(0);
          }}
        >
          Clear
        </button>
      </fieldset>
      {(invalid || error) && (
        <p role="alert" className="text-red-700">
          {invalid ? 'Choose an end date on or after the start date.' : error}
        </p>
      )}
      {loading ? 'Loading…' : !invalid && !error && !rows.length && 'No matching bills.'}
      {rows.map((row) => (
        <article key={row.id} className="panel space-y-3 break-words">
          <div className="flex flex-wrap justify-between items-start gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap gap-2 text-sm items-center text-slate-600">
                {row.company && row.company + ' · '}#{row.invoice_number} ·{' '}
                {row.invoice_date.split('-').reverse().join('/')}
              </div>
              <h2 className="mt-2">{row.customer_name}</h2>
            </div>
            <strong className="text-lg">
              ₹{row.grand_total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </strong>
          </div>
          {row.cancelled_at && <strong className="text-red-700">Cancelled</strong>}
          <div className="text-sm text-slate-600 space-y-1">
            <p className="whitespace-pre-wrap">{row.customer_address}</p>
            <p>
              {[
                row.customer_phone,
                row.customer_gstin && 'GSTIN ' + row.customer_gstin,
                row.boxes && 'Boxes ' + row.boxes,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="border-t pt-2">
              Subtotal ₹{row.sub_total.toFixed(2)} ·{' '}
              {row.tax_type === 'SGST_CGST' ? 'SGST + CGST' : (row.tax_type ?? 'Tax')} ₹
              {row.total_tax.toFixed(2)}
            </p>
          </div>
        </article>
      ))}
      {(page > 0 || more) && (
        <div className="flex justify-between">
          <button className="secondary" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button className="secondary" disabled={!more} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </main>
  );
}
