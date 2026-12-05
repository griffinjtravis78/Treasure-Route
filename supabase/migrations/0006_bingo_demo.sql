-- Demo: give Route 66 Relics Market enough booths for a 3x3 Booth Bingo card, and start a live demo game there.
insert into public.storefronts (id, market_id, name, booth_number, description, qr_code) values
 ('c0000000-0000-4000-8000-000000000101','b0000000-0000-4000-8000-000000000001','Mother Road Militaria','3','Patches, medals and old uniforms.','militaria03'),
 ('c0000000-0000-4000-8000-000000000102','b0000000-0000-4000-8000-000000000001','Tin Can Toys','5','Tin toys, Hot Wheels and lunchboxes.','tincan05'),
 ('c0000000-0000-4000-8000-000000000103','b0000000-0000-4000-8000-000000000001','Granny''s Linen Closet','9','Quilts, doilies and feed-sack fabric.','linens09'),
 ('c0000000-0000-4000-8000-000000000104','b0000000-0000-4000-8000-000000000001','Lead Belt Rocks & Minerals','14','Galena, geodes and Tri-State mining relics.','galena14'),
 ('c0000000-0000-4000-8000-000000000105','b0000000-0000-4000-8000-000000000001','Neon & Chrome','22','Diner signs, gas pumps and car parts.','neon22'),
 ('c0000000-0000-4000-8000-000000000106','b0000000-0000-4000-8000-000000000001','Paperback Junction','27','Used books, comics and old maps.','books27')
on conflict (id) do nothing;

insert into public.games (game_type, game_date, status, window_start, window_end, prize_title, require_location, market_id, pattern, claim_minutes)
values ('booth_bingo', current_date, 'live', now() - interval '1 hour', now() + interval '30 days',
        '$20 gift certificate from Route 66 Relics Market', false, 'b0000000-0000-4000-8000-000000000001', 'line', 15);
