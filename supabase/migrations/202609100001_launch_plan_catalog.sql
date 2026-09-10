-- Align the founder beta catalog with the two monthly offers shown by the app.
-- Existing checkout URLs are preserved when already configured.

insert into public.plan_catalog (
  plan_id, display_name, badge, price_label, billing_label, description,
  cta_text, checkout_url, is_visible, sort_order, features
)
values
  (
    'essential', 'Drive Mental Essencial', 'ESSENCIAL', '9,90', 'mensal',
    'Uma area principal, jornada de 30 dias, historico e protocolos pessoais.',
    'INICIAR A MINHA JORNADA', '', true, 20,
    '["Uma area principal", "Jornada de 30 dias", "Historico e protocolos"]'::jsonb
  ),
  (
    'premium', 'Drive Mental Completo', 'COMPLETO', '29,90', 'mensal',
    'Todas as areas, jornada de 30 dias, historico comparativo e recursos recorrentes.',
    'INICIAR A MINHA JORNADA', '', true, 30,
    '["Todas as areas", "Jornada de 30 dias", "Historico comparativo"]'::jsonb
  )
on conflict (plan_id) do update
set
  display_name = excluded.display_name,
  badge = excluded.badge,
  price_label = excluded.price_label,
  billing_label = excluded.billing_label,
  description = excluded.description,
  cta_text = excluded.cta_text,
  checkout_url = case
    when public.plan_catalog.checkout_url = '' then excluded.checkout_url
    else public.plan_catalog.checkout_url
  end,
  is_visible = excluded.is_visible,
  sort_order = excluded.sort_order,
  features = excluded.features;

update public.plan_catalog set is_visible = false where plan_id = 'mentor';
