-- Refreshments: vending machines or drinks, and a restaurant, snack bar or coffee shop on site.
alter table public.markets
  add column if not exists has_refreshments boolean,   -- vending machines or drinks for sale
  add column if not exists has_food boolean,           -- restaurant, snack bar or coffee shop
  add column if not exists food_notes text check (char_length(food_notes) <= 300);
grant insert (has_refreshments, has_food, food_notes), update (has_refreshments, has_food, food_notes) on public.markets to authenticated;
