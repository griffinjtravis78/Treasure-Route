-- Admin → Training lists courses and completion counts by reading these tables directly. Row-level security
-- already limits both to admins; the table grant was missing, so the list showed "No trainings yet".
grant select on public.tr_trainings, public.tr_training_progress to authenticated;
