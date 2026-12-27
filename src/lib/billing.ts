import { supabase, type Invoice, type Product, type CustomerAddress } from './supabase';

export const companies = {
  'M/s A.D. TRADERS': {
    gstin: '06ACAFA3701G1Z2',
    fssai: '20823020000311',
    accountNumber: '00000041687809184',
  },
  'JAIRAAG HERBALS': {
    gstin: '06ALPPK6857M1Z9',
    fssai: '20825020000490',
    accountNumber: '00000044008726414',
  },
};
export type Company = keyof typeof companies;
export type Bill = Invoice & {
  id: string;
  deduct_stock: boolean;
  bill_type: 'formal' | 'informal';
  company: Company | null;
  cancelled_at: string | null;
};
export type Line = { search: string; productId: string; quantity: number; unitPrice: number };
export const newLine = (): Line => ({ search: '', productId: '', quantity: 1, unitPrice: 0 });
export const cents = (item: Line) => Math.round(item.unitPrice * 100) * item.quantity;
export const formalBilling = {
  kind: 'formal',
  label: 'Formal',
  validContact: (address: string, phone: string) => Boolean(address && phone),
  tax: (subtotal: number) => Math.round(subtotal / 20),
  fields: (company: Company, tax: Invoice['tax_type'], gst: string) => ({
    company,
    tax_type: tax,
    customer_gstin: gst.trim(),
  }),
} as const;
export const informalBilling = {
  kind: 'informal',
  label: 'Informal',
  validContact: () => true,
  tax: () => 0,
  fields: () => ({ company: 'JAIRAAG HERBALS' }),
} as const;

export async function loadBill(id: string) {
  const { data, error } = await supabase
    .from('invoices')
    .select('*,items:invoice_items(*)')
    .eq('id', id)
    .eq('is_latest', true)
    .order('position', { referencedTable: 'items' })
    .single<Bill>();
  if (error) throw error;
  if (!data.company || !data.items.length || data.cancelled_at)
    throw Error('This bill is unavailable for download.');
  return data;
}

export async function downloadBill(id: string) {
  const data = await loadBill(id);
  if (!data.company) throw Error('Missing issuer');
  if (data.bill_type === 'informal') {
    const { generateInformalPDF } = await import('../utils/informalPDF');
    return generateInformalPDF(data);
  }
  const { generateInvoicePDF } = await import('../utils/pdfGenerator');
  const profile = companies[data.company];
  generateInvoicePDF({
    invoiceData: data,
    invoiceProps: {
      title: data.company,
      ...profile,
      bankingDetails: {
        bankName: 'State Bank of India',
        ifsc: 'SBIN0061721',
        bankAddress: 'Omaxe City, Sonepat',
        accountNumber: profile.accountNumber,
      },
    },
  });
}

async function readAll<T>(table: string, column: string) {
  const rows: T[] = [];
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(column)
      .order('id')
      .range(rows.length, rows.length + 499);
    if (error) throw error;
    rows.push(...(data as T[]));
    if (data.length < 500) return rows;
  }
}
export const readProducts = () => readAll<Product>('products', 'name');
export const readAddresses = () => readAll<CustomerAddress>('customer_address', 'customer_name');
export function notifyStock() {
  localStorage.setItem('stock-change', crypto.randomUUID());
}
export function message(error: unknown) {
  return typeof error === 'object' && error && 'message' in error
    ? String(error.message)
    : 'Request failed. Please try again.';
}
