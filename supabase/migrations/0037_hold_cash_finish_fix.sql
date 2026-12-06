-- Finishing a hold paid all in cash: tell checkout the cash already collected, so the change comes out to zero.
do $$
declare def text;
begin
  select pg_get_functiondef('app.hold_complete'::regproc) into def;
  if position($a$null, initcap(h.kind)$a$ in def) = 0 then raise exception 'Text not found in app.hold_complete'; end if;
  execute replace(def, $a$null, initcap(h.kind)$a$, $b$v_paid, initcap(h.kind)$b$);
end $$;
