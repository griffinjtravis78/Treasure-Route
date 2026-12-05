-- Markets say whether they are wheelchair accessible; the app shows an icon and lets shoppers filter on it.
alter table public.markets
  add column wheelchair_accessible boolean,          -- null = the Market has not said
  add column accessibility_notes text check (char_length(accessibility_notes) <= 300);
grant insert (wheelchair_accessible, accessibility_notes), update (wheelchair_accessible, accessibility_notes) on public.markets to authenticated;
update public.markets set wheelchair_accessible = true, accessibility_notes = 'Ramp at the front door; wide aisles; accessible restroom.'
  where id = 'b0000000-0000-4000-8000-000000000001';
