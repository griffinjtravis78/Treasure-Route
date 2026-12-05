-- Ticket numbers say who opened them: M-00001 for a Market, S-00001 for a Storefront, each with its own count.
create sequence if not exists app.ticket_seq_market start 1;
create sequence if not exists app.ticket_seq_storefront start 1;
do $f$ declare src text; begin
  src := pg_get_functiondef('app.open_ticket(text,uuid,text,text,text)'::regprocedure);
  src := replace(src, $q$v_no := 'TR-T-' || lpad(nextval('app.ticket_seq')::text, 5, '0');$q$,
    $q$v_no := case when p_type = 'market' then 'M-' || lpad(nextval('app.ticket_seq_market')::text, 5, '0')
                    else 'S-' || lpad(nextval('app.ticket_seq_storefront')::text, 5, '0') end;$q$);
  execute src;
end $f$;
drop sequence if exists app.ticket_seq;
