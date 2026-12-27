-- Only for a fresh, disposable PostgreSQL database after applying all migrations.
insert into products(name,hsn,default_price,stock_available) values
  ('CALCIUM+ TABLET','100',180,100),
  ('Herbal Tea','101',10.01,10);
