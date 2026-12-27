-- Names are display values. Only an explicit selection may edit an address.
alter table customer_address add column version integer not null default 1,
  drop constraint if exists customer_address_customer_name_key;
create index customer_address_name on customer_address(customer_name);
alter table invoices
  add column bill_type text not null default 'formal' check (bill_type in ('formal','informal')),
  add column company text,
  add column cancelled_at timestamptz;
alter table invoice_items add column position integer;
create index invoice_lines on invoice_items(invoice_id, position);
alter table products add constraint nonnegative_stock check (stock_available >= 0);

create sequence formal_number;
create sequence informal_number;
select setval('formal_number', coalesce(max(invoice_number::bigint),0)+1, false)
from invoices where invoice_number ~ '^[0-9]+$';

-- No client-side absolute stock writes or destructive edits to finalized bills.
revoke insert, update, delete, truncate on invoices, invoice_items, customer_address, products
  from public, anon, authenticated;
grant select on invoices, invoice_items, customer_address, products to anon, authenticated;

create function finalize_bill(draft jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  bid uuid := (draft->>'id')::uuid;
  kind text := draft->>'bill_type';
  issuer text := draft->>'company';
  tax text := draft->>'tax_type';
  aid uuid := (draft->>'address_id')::uuid;
  cname text := btrim(draft->>'customer_name', E' \t\r\n');
  addr text := btrim(coalesce(draft->>'customer_address',''), E' \t\r\n');
  phone text := btrim(coalesce(draft->>'customer_phone',''), E' \t\r\n');
  gst text := nullif(btrim(draft->>'customer_gstin'),'');
  num text;
  rate numeric;
  line record;
  product products%rowtype;
  subtotal numeric := 0;
  amount numeric;
begin
  if bid is null or coalesce(cname,'') = '' or jsonb_typeof(draft->'items') is distinct from 'array'
     or jsonb_array_length(draft->'items') not between 1 and 500 then
    raise exception 'Provide a customer and 1–500 products';
  end if;
  -- Serialize retries of the same submission, including a lost HTTP response.
  perform pg_advisory_xact_lock(hashtextextended(bid::text,0));
  if exists(select from invoices where id = bid) then return bid; end if;

  if kind = 'formal' then
    if coalesce(issuer,'') not in ('M/s A.D. TRADERS','JAIRAAG HERBALS')
       or coalesce(tax,'') not in ('IGST','SGST_CGST') or addr='' or phone='' then
      raise exception 'Check formal issuer, tax, address and phone';
    end if;
    rate := 0.05;
    num := nextval('formal_number')::text;
  elsif kind = 'informal' then
    issuer := 'JAIRAAG HERBALS';
    tax := null;
    gst := null;
    rate := 0;
    num := 'I-' || to_char(nextval('informal_number'),'FM9999999999999990000');
  else
    raise exception 'Unknown billing type';
  end if;

  if aid is null then
    insert into customer_address(customer_name,customer_address,customer_phone,customer_gstin)
      values(cname,addr,phone,gst);
  else
    -- A concurrent edit must not be silently overwritten by an older form.
    update customer_address set version=version+1, customer_name=cname,customer_address=addr,customer_phone=phone,
      customer_gstin=case when kind='formal' then gst else customer_gstin end where id=aid and (
        version=(draft->>'address_version')::integer or
        (customer_name=cname and customer_address=addr and customer_phone=phone
          and (kind='informal' or customer_gstin is not distinct from gst))
      );
    if not found then raise exception 'Address changed or removed. Reselect the customer and review the details'; end if;
  end if;

  insert into invoices(id,bill_type,company,invoice_number,customer_name,customer_address,
    customer_phone,customer_gstin,boxes,invoice_date,tax_type,sub_total,total_tax,grand_total)
  values(bid,kind,issuer,num,cname,addr,phone,gst,btrim(draft->>'boxes'),
    (draft->>'invoice_date')::date,tax,0,0,0);

  -- All stock writers acquire rows in product ID order. Repeated products
  -- see previous deductions in this transaction, even with different rates.
  for line in
    select (value->>'product_id')::uuid as pid, (value->>'quantity')::numeric as qty,
      (value->>'unit_price')::numeric as price, ordinality as pos
    from jsonb_array_elements(draft->'items') with ordinality order by pid, pos
  loop
    if line.qty is null or line.qty <> trunc(line.qty) or line.qty not between 1 and 2147483647
       or line.price is null or line.price not between 0 and 999999999.99
       or line.price <> round(line.price,2) then raise exception 'Invalid quantity or price'; end if;
    update products set stock_available=stock_available-line.qty::integer
      where id=line.pid and stock_available>=line.qty::integer returning * into product;
    if not found then raise exception 'Insufficient stock or missing product'; end if;
    amount := line.qty * line.price;
    subtotal := subtotal + amount;
    if subtotal > 1000000000000 then raise exception 'Bill exceeds amount limit'; end if;
    insert into invoice_items(invoice_id,position,product_id,product_name,hsn,quantity,unit_price,net_value,tax_amount)
      values(bid,line.pos,line.pid,product.name,product.hsn,line.qty,line.price,amount,
        round(subtotal*rate,2)-round((subtotal-amount)*rate,2));
  end loop;
  update invoices set sub_total=subtotal,total_tax=round(subtotal*rate,2),
    grand_total=subtotal+round(subtotal*rate,2) where id=bid;
  return bid;
end $$;

create function cancel_bill(bid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare line record;
begin
  update invoices set cancelled_at=now() where id=bid and cancelled_at is null and company is not null;
  if not found then raise exception 'Bill already cancelled or legacy bill without stock records'; end if;
  for line in select product_id,sum(quantity) as qty from invoice_items where invoice_id=bid
              group by product_id order by product_id loop
    update products set stock_available=stock_available+line.qty where id=line.product_id;
    if not found then raise exception 'Missing product'; end if;
  end loop;
end $$;

create function replenish_stock(entries jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare line record;
begin
  for line in select * from jsonb_to_recordset(entries) as x(product_id uuid,quantity integer)
              order by product_id loop
    if line.quantity is null or line.quantity <= 0 then raise exception 'Invalid quantity'; end if;
    update products set stock_available=stock_available+line.quantity where id=line.product_id;
    if not found then raise exception 'Missing product'; end if;
  end loop;
end $$;

revoke execute on function finalize_bill(jsonb), cancel_bill(uuid), replenish_stock(jsonb) from public;
grant execute on function finalize_bill(jsonb), cancel_bill(uuid), replenish_stock(jsonb) to anon, authenticated;

do $$ begin
  if exists (select from pg_publication where pubname='supabase_realtime')
    and not exists (select from pg_publication_tables where pubname='supabase_realtime'
                    and schemaname='public' and tablename='products') then
    alter publication supabase_realtime add table products;
  end if;
end $$;
