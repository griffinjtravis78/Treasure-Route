-- Tidy number formatting in electric charge notes ("240 kWh ... at 14.5¢").
do $$
declare def text;
begin
  select pg_get_functiondef('app.post_utilities'::regproc) into def;
  if position($a$trim(to_char(v_kwh, 'FM999,990.##'))$a$ in def) = 0 or position($a$trim(to_char(v_rate, 'FM990.0##'))$a$ in def) = 0 then raise exception 'Text not found'; end if;
  def := replace(def, $a$trim(to_char(v_kwh, 'FM999,990.##'))$a$, $b$rtrim(to_char(v_kwh, 'FM999,990.99'), '.')$b$);
  def := replace(def, $a$trim(to_char(v_rate, 'FM990.0##'))$a$, $b$rtrim(to_char(v_rate, 'FM990.999'), '.')$b$);
  execute def;
end $$;
