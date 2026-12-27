import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bill,
  downloadBill,
  message,
  notifyStock,
  formalBilling,
  informalBilling,
} from '../lib/billing';
import { supabase } from '../lib/supabase';
import InvoiceForm from './InvoiceForm';

export default function LatestBills() {
  const [params] = useSearchParams();
  const informal = params.get('type') === 'informal';
  const kind = informal ? 'informal' : 'formal';
  const edit = params.get('edit');
  if (edit)
    return (
      <InvoiceForm
        key={edit}
        company="JAIRAAG HERBALS"
        workflow={informal ? informalBilling : formalBilling}
        editId={edit}
      />
    );
  return (
    <main className="shell">
      <h1>Latest bills</h1>
      <p className="text-sm text-slate-600">
        Edit or download the most recently generated bill in each category.
      </p>
      <div className="flex rounded-xl bg-slate-200 p-1">
        {['formal', 'informal'].map((k) => (
          <Link
            key={k}
            to={'/latest?type=' + k}
            aria-current={k === kind ? 'page' : undefined}
            className={
              'flex-1 py-2.5 rounded-lg text-center font-semibold text-sm ' +
              (k === kind ? 'bg-white shadow-sm text-emerald-900' : 'text-slate-600')
            }
          >
            {k === 'formal' ? 'Formal bill' : 'Informal bill'}
          </Link>
        ))}
      </div>
      <Latest key={kind} kind={kind} />
    </main>
  );
}

function Latest({ kind }: { kind: Bill['bill_type'] }) {
  const [bill, setBill] = useState<Omit<Bill, 'items'> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    supabase
      .from('invoices')
      .select('*')
      .eq('bill_type', kind)
      .eq('is_latest', true)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setError(error.message);
        setBill(data);
        setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [kind]);
  async function action(row: Omit<Bill, 'items'>, cancel = false) {
    if (!row.id) return;
    if (
      cancel &&
      !confirm(
        row.deduct_stock
          ? 'Cancel this bill and return its stock?'
          : 'Cancel this bill? Inventory will stay unchanged.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      if (cancel) {
        const { error } = await supabase.rpc('cancel_bill', { bid: row.id });
        if (error) throw error;
        setBill({ ...row, cancelled_at: new Date().toISOString() });
        notifyStock();
      } else await downloadBill(row.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel space-y-4 break-words">
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {busy && <p>Loading…</p>}
      {bill ? (
        <>
          <div className="flex flex-wrap gap-3 justify-between">
            <div>
              <p className="text-sm text-slate-600">
                {bill.company} · #{bill.invoice_number} ·{' '}
                {bill.invoice_date.split('-').reverse().join('/')}
              </p>
              <h2 className="mt-2">{bill.customer_name}</h2>
            </div>
            <strong className="text-xl">₹{bill.grand_total.toFixed(2)}</strong>
          </div>
          <div className="whitespace-pre-wrap text-slate-600 text-sm">
            {bill.customer_address}
            <p>{bill.customer_phone}</p>
          </div>
          {bill.cancelled_at ? (
            <strong className="text-red-700">Cancelled</strong>
          ) : (
            <>
              <p className="text-sm">{bill.deduct_stock ? 'Stock deducted' : 'Stock unchanged'}</p>
              <div className="flex flex-wrap gap-2">
                {!busy && (
                  <Link className="primary" to={'/latest?type=' + kind + '&edit=' + bill.id}>
                    Edit bill
                  </Link>
                )}
                <button className="secondary" disabled={busy} onClick={() => action(bill)}>
                  Download PDF
                </button>
                <button
                  className="text-red-700 text-sm font-medium p-2"
                  disabled={busy}
                  onClick={() => action(bill, true)}
                >
                  Cancel bill
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        !busy && !error && <p>No {kind} bill available.</p>
      )}
    </article>
  );
}
