-- A numeric informal number may match a formal number. Keep each series unique.
create unique index active_number_per_bill_type on invoices(bill_type,invoice_number)
  where cancelled_at is null;
drop index active_invoice_number;

create or replace function finalize_bill(draft jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  prior invoices%rowtype;
  editing boolean := coalesce((draft->>'editing')::boolean,false);
  deduct boolean := coalesce((draft->>'deduct_stock')::boolean,true);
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
  suffix text;
  incremented text;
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
  if kind is null or kind not in ('formal','informal') then raise exception 'Unknown billing type'; end if;
  -- A token from the opened form prevents late retries from recreating a
  -- replaced bill, without keeping an unbounded log of request IDs.
  perform pg_advisory_xact_lock(hashtextextended(kind,0));
  select * into prior from invoices where bill_type=kind and is_latest for update;
  if prior.id=bid then return bid; end if;
  if not (draft ? 'latest_id') or (draft->>'latest_id')::uuid is distinct from prior.id then
    raise exception 'The latest bill changed. Check Latest bills and reopen the form.';
  end if;
  if editing and (prior.id is null or prior.cancelled_at is not null) then
    raise exception 'Only the latest active bill can be edited';
  end if;

  if kind = 'formal' then
    if coalesce(issuer,'') not in ('M/s A.D. TRADERS','JAIRAAG HERBALS')
       or coalesce(tax,'') not in ('IGST','SGST_CGST') or addr='' or phone='' then
      raise exception 'Check formal issuer, tax, address and phone';
    end if;
    rate := 0.05;
    deduct := true;
  else
    issuer := 'JAIRAAG HERBALS';
    tax := null;
    gst := null;
    rate := 0;
  end if;

  -- The per-type transaction lock above serializes numbering. Derive the
  -- number from committed bills so a rollback never consumes a number.
  if kind='informal' and nullif(btrim(draft->>'invoice_number'),'') is not null then
    num := btrim(draft->>'invoice_number');
    if length(num)>24 or num !~ '^[A-Za-z0-9-]*[0-9]$' then
      raise exception 'Use up to 24 letters, numbers or hyphens and end with a digit';
    end if;
    if not editing and prior.cancelled_at is null and num=prior.invoice_number then
      raise exception 'This number is already on the latest informal bill';
    end if;
  elsif editing or prior.cancelled_at is not null then
    num := prior.invoice_number;
  elsif kind='formal' then
    if prior.id is not null then
      num := (prior.invoice_number::bigint + 1)::text;
    else
      -- Older installations have formal headers but no editable latest bill.
      select (coalesce(max(invoice_number::bigint),0)+1)::text into num
      from invoices where bill_type='formal' and cancelled_at is null
        and invoice_number ~ '^[0-9]+$';
    end if;
  elsif prior.id is null then
    num := 'I-0001';
  else
    -- Increment just the trailing digits, retaining prefixes and leading zeros.
    suffix := substring(prior.invoice_number from '[0-9]+$');
    incremented := (suffix::numeric + 1)::text;
    num := left(prior.invoice_number, -length(suffix)) ||
           lpad(incremented, greatest(length(suffix),length(incremented)), '0');
    if num is null or length(num)>24 then
      raise exception 'Enter a new informal bill number to start another series';
    end if;
  end if;

  if kind='formal' and not editing then
    if aid is null then
      insert into customer_address(customer_name,customer_address,customer_phone,customer_gstin)
        select cname,addr,phone,gst where not exists (
          select from customer_address where customer_name=cname and customer_address=addr
            and customer_phone=phone and customer_gstin is not distinct from gst);
    else
      update customer_address set version=version+1,customer_name=cname,
        customer_address=addr,customer_phone=phone,customer_gstin=gst
        where id=aid and (version=(draft->>'address_version')::integer or
          (customer_name=cname and customer_address=addr and customer_phone=phone
            and customer_gstin is not distinct from gst));
      if not found then raise exception 'Address changed. Reselect the customer.'; end if;
    end if;
  end if;

  -- Lock the union once in a stable order before returning the old quantities.
  perform 1 from products where id in (
    select (value->>'product_id')::uuid from jsonb_array_elements(draft->'items')
    union select product_id from invoice_items where invoice_id=prior.id and editing
  ) order by id for update;
  if editing and prior.deduct_stock then
    perform restore_bill_stock(prior.id,kind);
  end if;
  -- Retiring a sale must not reverse its stock.
  if not editing and kind='formal' then
    delete from invoice_items where invoice_id=prior.id;
    update invoices set is_latest=false where id=prior.id;
  else
    delete from invoices where id=prior.id;
  end if;

  insert into invoices(id,is_latest,deduct_stock,bill_type,company,invoice_number,customer_name,customer_address,
    customer_phone,customer_gstin,boxes,invoice_date,tax_type,sub_total,total_tax,grand_total)
  values(bid,true,deduct,kind,issuer,num,cname,addr,phone,gst,btrim(draft->>'boxes'),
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
    if not deduct then
      select * into product from products where id=line.pid;
    elsif kind='formal' then
      update products set stock_available=stock_available-line.qty::integer
        where id=line.pid and stock_available>=line.qty returning * into product;
    else
      update products set informal_stock=informal_stock-line.qty::integer
        where id=line.pid and informal_stock>=line.qty returning * into product;
    end if;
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
