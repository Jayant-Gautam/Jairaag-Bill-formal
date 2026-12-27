import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Product } from '../lib/supabase';

interface Props {
  products: Product[];
  value: string;
  selectedId: string;
  label: (product: Product) => string;
  balance: (product: Product) => number;
  onChange: (value: string, product?: Product) => void;
}

export default function ProductPicker({ products, value, selectedId, label, balance, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [active, setActive] = useState(-1);
  const [showAll, setShowAll] = useState(false);
  const query = showAll ? '' : value.trim().toLowerCase();
  const matches = open ? products.filter((p) => !query || label(p).toLowerCase().includes(query)) : [];
  const highlighted = matches[active];

  useEffect(() => {
    if (highlighted) document.getElementById(id + highlighted.id)?.scrollIntoView({ block: 'nearest' });
  }, [highlighted, id]);

  function expand(all: boolean) {
    const rect = input.current?.getBoundingClientRect();
    setAbove(
      !!rect && window.innerHeight - rect.bottom < 260 && rect.top > window.innerHeight - rect.bottom,
    );
    setShowAll(all);
    setActive(-1);
    setOpen(true);
  }

  function choose(product: Product) {
    if (product.id !== selectedId) onChange(label(product), product);
    setOpen(false);
  }

  return (
    <div className="min-w-0 col-span-2 md:col-span-1">
      <label htmlFor={id} className="block mb-1">
        Product
      </label>
      <div className="relative">
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-label="Search product"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? id + '-list' : undefined}
          aria-activedescendant={highlighted ? id + highlighted.id : undefined}
          autoComplete="off"
          placeholder="Search products"
          className="w-full border rounded-md p-2 pr-10 text-sm"
          value={value}
          onClick={() => expand(!!selectedId)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            const text = e.target.value;
            onChange(
              text,
              products.find((p) => label(p) === text),
            );
            expand(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (highlighted || matches.length === 1) choose(highlighted ?? matches[0]);
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const down = e.key === 'ArrowDown';
              if (!open) expand(!!selectedId);
              const count = open ? matches.length : products.length;
              setActive(
                down
                  ? open && active + 1 < count
                    ? active + 1
                    : 0
                  : open && active > 0
                    ? active - 1
                    : count - 1,
              );
            }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle product list"
          aria-expanded={open}
          className="absolute inset-y-0 right-0 px-2.5 text-slate-600 hover:text-emerald-800"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            input.current?.focus();
            if (open) setOpen(false);
            else expand(true);
          }}
        >
          <ChevronDown size={18} aria-hidden="true" className={open ? 'rotate-180' : ''} />
        </button>
        {open && (
          <ul
            id={id + '-list'}
            role="listbox"
            aria-label="Products"
            onMouseDown={(e) => e.preventDefault()}
            className={
              'absolute z-20 w-full max-h-60 overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-lg ' +
              (above ? 'bottom-full mb-1' : 'top-full mt-1')
            }
          >
            {matches.map((product, index) => (
              <li
                key={product.id}
                id={id + product.id}
                role="option"
                aria-selected={selectedId === product.id}
                onClick={() => choose(product)}
                className={
                  'cursor-pointer break-words border-b last:border-0 px-3 py-2 text-sm hover:bg-emerald-50 ' +
                  (index === active ? 'bg-emerald-100' : '')
                }
              >
                <span className="block font-semibold text-slate-900">{label(product)}</span>
                <span className="text-xs text-slate-600">
                  {balance(product)} available · ₹{product.default_price.toFixed(2)}
                </span>
              </li>
            ))}
            {!matches.length && <li className="p-3 text-sm text-slate-500">No matching products</li>}
          </ul>
        )}
      </div>
      {!open && value && !selectedId && <small>Choose a listed product</small>}
    </div>
  );
}
