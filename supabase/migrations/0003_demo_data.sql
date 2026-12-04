-- Demo data for the Treasure Route prototype. Every Market, booth and business here is made up.

insert into public.categories (name) values
 ('Antiques'),('Vintage clothing'),('Furniture'),('Collectibles'),('Tools'),('Home decor'),
 ('Books & media'),('Jewelry'),('Toys & games'),('Handmade crafts'),('Glassware & kitchen'),
 ('Records & music'),('Western & Americana'),('Art & frames'),('Outdoor & garden');

-- ---------------------------------------------------------------- demo accounts (password for all: TreasureDemo!2026)
do $$
declare u record;
begin
  for u in select * from (values
    ('a0000000-0000-4000-8000-000000000001'::uuid, 'admin@treasureroute.demo',   'Avery',  'Admin'),
    ('a0000000-0000-4000-8000-000000000002'::uuid, 'market@treasureroute.demo',  'Morgan', 'Market'),
    ('a0000000-0000-4000-8000-000000000003'::uuid, 'vendor@treasureroute.demo',  'Val',    'Vendor'),
    ('a0000000-0000-4000-8000-000000000004'::uuid, 'shopper@treasureroute.demo', 'Sam',    'Shopper')
  ) as t(id, email, first_name, last_name)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('TreasureDemo!2026', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}',
      jsonb_build_object('first_name', u.first_name, 'last_name', u.last_name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), u.id, u.id::text,
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now());
  end loop;
end $$;

update public.profiles set is_admin = true where id = 'a0000000-0000-4000-8000-000000000001';
update public.profiles set home_city = 'Joplin', home_state = 'MO', home_zip = '64801', age_confirmed = true
  where id = 'a0000000-0000-4000-8000-000000000004';
insert into public.optins (user_id, target_type) values
  ('a0000000-0000-4000-8000-000000000004', 'company'),
  ('a0000000-0000-4000-8000-000000000001', 'company');

-- ---------------------------------------------------------------- Markets
insert into public.markets (id, owner_id, name, street, city, state, zip, phone, website, email, lat, lng, sq_ft, vendor_count,
                            status, allow_vendor_sales, qr_code) values
 ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','Route 66 Relics Market','1200 Main St','Joplin','MO','64801','(417) 555-0101','https://example.com','hello@route66relics.demo',37.0842,-94.5133,18000,85,'approved',true,'joplin66'),
 ('b0000000-0000-4000-8000-000000000002',null,'Carthage Square Antique Mall','300 Grant St','Carthage','MO','64836','(417) 555-0102',null,null,37.1767,-94.3102,12000,60,'approved',true,'carthsq1'),
 ('b0000000-0000-4000-8000-000000000003',null,'Prairie Junction Flea','510 Broadway','Pittsburg','KS','66762','(620) 555-0103',null,null,37.4109,-94.7049,9000,40,'approved',false,'prairiej'),
 ('b0000000-0000-4000-8000-000000000004',null,'Neosho River Trading Post','22 Main St','Miami','OK','74354','(918) 555-0104',null,null,36.8745,-94.8775,7000,35,'approved',true,'neosho01'),
 ('b0000000-0000-4000-8000-000000000005',null,'Grand Lake Treasures','98 Main St','Grove','OK','74344','(918) 555-0105',null,null,36.5937,-94.7691,10000,50,'approved',true,'grandlk1'),
 ('b0000000-0000-4000-8000-000000000006',null,'Pearl Street Flea & Vintage','1500 E 6th St','Tulsa','OK','74120','(918) 555-0106',null,null,36.1540,-95.9728,22000,110,'approved',true,'pearlst1'),
 ('b0000000-0000-4000-8000-000000000007',null,'Ozark Attic Antique Mall','2100 W Walnut St','Rogers','AR','72756','(479) 555-0107',null,null,36.3320,-94.1185,25000,140,'approved',true,'ozattic1'),
 ('b0000000-0000-4000-8000-000000000008',null,'Hilltop Thrift & Finds','405 N College Ave','Fayetteville','AR','72701','(479) 555-0108',null,null,36.0626,-94.1574,6000,20,'approved',false,'hilltop1'),
 ('b0000000-0000-4000-8000-000000000009',null,'Webb City Junk Barn','17 Broadway','Webb City','MO','64870','(417) 555-0109',null,null,37.1464,-94.4630,8000,30,'unclaimed',false,'webbjunk');

-- hours: closed Mon-Tue, 9-5 Wed-Sat, 12-5 Sunday (Tulsa and Rogers also open Mon-Tue 10-6)
insert into public.market_hours (market_id, day, open_time, close_time, closed)
select m.id, d.day,
  case when d.day = 0 then '12:00'::time when d.day in (1,2) then '10:00'::time else '09:00'::time end,
  case when d.day in (1,2) then '18:00'::time else '17:00'::time end,
  d.day in (1,2) and m.city not in ('Tulsa','Rogers')
from public.markets m cross join generate_series(0,6) as d(day);

-- staff PIN for the demo Market: 1234
insert into app.market_secrets (market_id, staff_pin_hash)
values ('b0000000-0000-4000-8000-000000000001', extensions.crypt('1234', extensions.gen_salt('bf')));

-- ---------------------------------------------------------------- Storefronts
insert into public.storefronts (id, market_id, owner_id, name, booth_number, description, qr_code) values
 ('c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','Rusty Rooster Vintage','12','Farmhouse decor, enamelware, old signs and the occasional tractor seat.','rooster12'),
 ('c0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000001',null,'Blue Jar Pottery & Glass','7','Depression glass, crocks and Ball jars.','bluejar07'),
 ('c0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000001',null,'Spinning Back Records','31','Vinyl, 45s, turntables and concert posters.','records31'),
 ('c0000000-0000-4000-8000-000000000004','b0000000-0000-4000-8000-000000000002',null,'Courthouse Curiosities','4','Victorian oddities and old photographs.','curio004'),
 ('c0000000-0000-4000-8000-000000000005','b0000000-0000-4000-8000-000000000002',null,'Maple Leaf Furniture','18','Refinished dressers, chairs and tables.','maple018'),
 ('c0000000-0000-4000-8000-000000000006','b0000000-0000-4000-8000-000000000003',null,'Gorilla Garage Tools','9','Hand tools, wrenches and shop signs.','tools009'),
 ('c0000000-0000-4000-8000-000000000007','b0000000-0000-4000-8000-000000000004',null,'Route Sixty-Six Collectibles','22','Highway memorabilia and gas station signs.','rte66022'),
 ('c0000000-0000-4000-8000-000000000008','b0000000-0000-4000-8000-000000000005',null,'Lakeside Linens','3','Quilts, linens and handmade crafts.','linens03'),
 ('c0000000-0000-4000-8000-000000000009','b0000000-0000-4000-8000-000000000006',null,'Deco Daydream','41','Mid-century and Art Deco home decor.','deco0041'),
 ('c0000000-0000-4000-8000-000000000010','b0000000-0000-4000-8000-000000000006',null,'Threadbare Vintage Clothing','56','Denim, western shirts and band tees.','thread56'),
 ('c0000000-0000-4000-8000-000000000011','b0000000-0000-4000-8000-000000000007',null,'Ozark Toy Chest','88','Tin toys, board games and dolls.','toys0088'),
 ('c0000000-0000-4000-8000-000000000012','b0000000-0000-4000-8000-000000000007',null,'Silver Spur Jewelry','15','Turquoise, silver and costume jewelry.','spur0015'),
 ('c0000000-0000-4000-8000-000000000013','b0000000-0000-4000-8000-000000000008',null,'Hilltop Bookshelf','2','Used books, maps and magazines.','books002');

insert into public.storefront_private (storefront_id, first_name, last_name, email, phone)
values ('c0000000-0000-4000-8000-000000000001','Val','Vendor','vendor@treasureroute.demo','(417) 555-0199');

insert into public.storefront_categories (storefront_id, category_id)
select s.id, c.id from public.storefronts s join public.categories c on
  (s.name = 'Rusty Rooster Vintage' and c.name in ('Antiques','Home decor','Western & Americana','Outdoor & garden')) or
  (s.name = 'Blue Jar Pottery & Glass' and c.name in ('Glassware & kitchen','Antiques')) or
  (s.name = 'Spinning Back Records' and c.name in ('Records & music','Collectibles')) or
  (s.name = 'Courthouse Curiosities' and c.name in ('Antiques','Collectibles','Art & frames')) or
  (s.name = 'Maple Leaf Furniture' and c.name in ('Furniture')) or
  (s.name = 'Gorilla Garage Tools' and c.name in ('Tools','Western & Americana')) or
  (s.name = 'Route Sixty-Six Collectibles' and c.name in ('Collectibles','Western & Americana')) or
  (s.name = 'Lakeside Linens' and c.name in ('Handmade crafts','Home decor')) or
  (s.name = 'Deco Daydream' and c.name in ('Home decor','Furniture','Art & frames')) or
  (s.name = 'Threadbare Vintage Clothing' and c.name in ('Vintage clothing','Jewelry')) or
  (s.name = 'Ozark Toy Chest' and c.name in ('Toys & games','Collectibles')) or
  (s.name = 'Silver Spur Jewelry' and c.name in ('Jewelry','Western & Americana')) or
  (s.name = 'Hilltop Bookshelf' and c.name in ('Books & media'));

insert into public.products (storefront_id, title, description, price) values
 ('c0000000-0000-4000-8000-000000000001','Enamelware coffee pot','Speckled blue, 1950s, no rust through.',28),
 ('c0000000-0000-4000-8000-000000000001','Painted feed sack bench','Hand-painted pine bench, seats two.',145),
 ('c0000000-0000-4000-8000-000000000001','Vintage gas station sign','Porcelain, 24 inches, light wear.',220),
 ('c0000000-0000-4000-8000-000000000002','Green Depression glass bowl','Cameo pattern, excellent condition.',35),
 ('c0000000-0000-4000-8000-000000000002','Blue Ball jar set (4)','Quart size with zinc lids.',24),
 ('c0000000-0000-4000-8000-000000000003','Classic rock LP bundle','10 records, VG+ sleeves.',60),
 ('c0000000-0000-4000-8000-000000000005','Oak dresser','Refinished, six drawers.',380),
 ('c0000000-0000-4000-8000-000000000009','Atomic starburst clock','Working, battery movement.',95),
 ('c0000000-0000-4000-8000-000000000010','Pearl snap western shirt','Size M, 1970s.',32),
 ('c0000000-0000-4000-8000-000000000011','Tin wind-up robot','1960s, key included.',75);

insert into public.offers (storefront_id, kind, title, percent_off, terms, ends_on) values
 ('c0000000-0000-4000-8000-000000000001','sale','Saturday Sale: 20% off everything in Booth 12',20,'Excludes furniture over $200.', current_date + 30),
 ('c0000000-0000-4000-8000-000000000001','review_discount','10% off for leaving a review',10,'Any review counts, good or bad.', null),
 ('c0000000-0000-4000-8000-000000000001','signup_reward','15% off for joining our list',15,'One per shopper.', null);

-- ---------------------------------------------------------------- Stops Along the Way
insert into public.stops (name, kind, street, city, state, zip, lat, lng, phone, donation_plan) values
 ('Mother Road Coffee Co.','coffee','820 Main St','Joplin','MO','64801',37.0880,-94.5130,'(417) 555-0201','monthly'),
 ('Spring River Diner','restaurant','150 Grand Ave','Carthage','MO','64836',37.1790,-94.3140,'(417) 555-0202','quarterly'),
 ('Lakeview Bakery','bakery','60 Main St','Grove','OK','74344',36.5960,-94.7700,'(918) 555-0203','monthly'),
 ('Square One Cafe','coffee','110 W Central Ave','Bentonville','AR','72712',36.3729,-94.2088,'(479) 555-0204','monthly');

-- ---------------------------------------------------------------- a live Treasure Hunt for the demo
insert into public.games (id, game_type, game_date, status, window_start, window_end, prize_title, require_location)
values ('d0000000-0000-4000-8000-000000000001','treasure_hunt', current_date, 'live', now() - interval '1 hour',
        now() + interval '21 days', '$25 gift certificate from Route 66 Relics Market', false);
insert into app.game_secrets (game_id, winning_storefront_id)
values ('d0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002');
insert into public.game_hints (game_id, release_at, text) values
 ('d0000000-0000-4000-8000-000000000001', now() - interval '30 minutes', 'This week''s treasure hides where something old still holds something fresh.'),
 ('d0000000-0000-4000-8000-000000000001', now() - interval '10 minutes', 'Look for a booth where the light shines through.'),
 ('d0000000-0000-4000-8000-000000000001', now() + interval '2 days', 'Grandma kept her pickles in one of these.');

insert into public.notifications (user_id, title, body) values
 ('a0000000-0000-4000-8000-000000000004','Welcome to Treasure Route!','The Treasure Hunt is live. Scan QR codes at any participating Market for your chance to win.');
