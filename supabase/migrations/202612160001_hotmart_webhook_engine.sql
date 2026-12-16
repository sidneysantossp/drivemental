-- Reintroduce authenticated Hotmart payment processing without exposing webhook data to clients.
-- The HOTTOK remains a Supabase Function secret; only minimal purchase fields are stored.

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'hotmart' check (provider = 'hotmart'),
  provider_event_id text not null,
  event_type text not null,
  transaction_id text,
  product_id text,
  plan_code text references public.plan_catalog(plan_id) on update cascade,
  buyer_email text not null default '',
  user_id uuid references auth.users(id) on delete set null,
  external_order_id uuid references public.external_orders(id) on delete set null,
  processing_status text not null default 'received'
    check (processing_status in (
      'received', 'processed', 'ignored', 'unmatched_user',
      'review_required', 'duplicate_transaction'
    )),
  processing_error text,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);

create index if not exists payment_webhook_events_transaction_idx
  on public.payment_webhook_events (provider, transaction_id)
  where transaction_id is not null;

create index if not exists payment_webhook_events_unmatched_email_idx
  on public.payment_webhook_events (lower(buyer_email), received_at)
  where processing_status = 'unmatched_user';

alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from anon, authenticated;
grant all on public.payment_webhook_events to service_role;

alter table public.financial_transactions
  drop constraint if exists financial_transactions_status_check;
alter table public.financial_transactions
  add constraint financial_transactions_status_check
  check (status = any (array[
    'pending', 'confirmed', 'approved', 'paid', 'cancelled',
    'failed', 'refunded', 'chargeback'
  ]));

-- A buyer must still be able to delete their account after a purchase.
-- Preserve the financial transaction record while detaching the deleted actor.
alter table public.financial_transactions
  alter column created_by drop not null;
alter table public.financial_transactions
  drop constraint if exists financial_transactions_created_by_fkey;
alter table public.financial_transactions
  add constraint financial_transactions_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

create or replace function public.apply_hotmart_approved_purchase(
  p_event_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  event_row public.payment_webhook_events%rowtype;
  plan_row public.plan_catalog%rowtype;
  existing_order public.external_orders%rowtype;
  order_row public.external_orders%rowtype;
  subscription_row public.subscriptions%rowtype;
  inserted_subscription public.subscriptions%rowtype;
  inserted_grant public.access_grants%rowtype;
  cycle_row public.subscription_cycles%rowtype;
  is_renewal_value boolean := false;
  approved_at_value timestamptz := now();
  offer_amount_value integer;
  period_start_value timestamptz;
  period_end_value timestamptz;
  amount_value integer;
  currency_value text;
  subscriber_code_value text;
  transaction_value text;
begin
  select * into event_row
  from public.payment_webhook_events
  where id = p_event_id
  for update;

  if event_row.id is null then
    raise exception 'HOTMART_EVENT_NOT_FOUND';
  end if;

  if event_row.event_type <> 'PURCHASE_APPROVED' then
    raise exception 'HOTMART_EVENT_NOT_APPROVED';
  end if;

  if event_row.processing_status not in ('received', 'unmatched_user') then
    return jsonb_build_object(
      'status', event_row.processing_status,
      'duplicate', true
    );
  end if;

  if p_user_id is null or not exists (
    select 1 from auth.users
    where id = p_user_id
      and lower(coalesce(email, '')) = lower(event_row.buyer_email)
  ) then
    update public.payment_webhook_events
    set processing_status = 'unmatched_user',
        processing_error = 'BUYER_ACCOUNT_NOT_FOUND',
        processed_at = now()
    where id = p_event_id;
    return jsonb_build_object('status', 'unmatched_user');
  end if;

  select * into plan_row
  from public.plan_catalog
  where plan_id = event_row.plan_code
  for share;

  if plan_row.plan_id is null
     or plan_row.active is not true
     or plan_row.purchasable is not true
     or plan_row.checkout_active is not true then
    update public.payment_webhook_events
    set processing_status = 'review_required',
        processing_error = 'PLAN_CHECKOUT_NOT_ACTIVE',
        user_id = p_user_id,
        processed_at = now()
    where id = p_event_id;
    return jsonb_build_object('status', 'review_required', 'reason', 'PLAN_CHECKOUT_NOT_ACTIVE');
  end if;

  transaction_value := nullif(trim(event_row.transaction_id), '');
  if transaction_value is null then
    update public.payment_webhook_events
    set processing_status = 'review_required',
        processing_error = 'TRANSACTION_ID_MISSING',
        user_id = p_user_id,
        processed_at = now()
    where id = p_event_id;
    return jsonb_build_object('status', 'review_required', 'reason', 'TRANSACTION_ID_MISSING');
  end if;

  select * into existing_order
  from public.external_orders
  where lower(provider) = 'hotmart'
    and lower(external_transaction_code) = lower(transaction_value)
  limit 1
  for update;

  if existing_order.id is not null then
    update public.payment_webhook_events
    set processing_status = 'duplicate_transaction',
        processing_error = null,
        user_id = p_user_id,
        external_order_id = existing_order.id,
        processed_at = now()
    where id = p_event_id;
    return jsonb_build_object(
      'status', 'duplicate_transaction',
      'external_order_id', existing_order.id
    );
  end if;

  begin
    -- full_price is the total paid by the buyer (including fees/interest).
    amount_value := round(
      coalesce(
        nullif(event_row.payload #>> '{data,purchase,full_price,value}', '')::numeric,
        nullif(event_row.payload #>> '{data,purchase,price,value}', '')::numeric,
        nullif(event_row.payload #>> '{data,purchase,original_offer_price,value}', '')::numeric
      ) * 100
    )::integer;
    -- price is the offer value at the time of purchase, used to reconcile
    -- against the plan price; full_price may legitimately include checkout fees.
    offer_amount_value := round(
      coalesce(
        nullif(event_row.payload #>> '{data,purchase,price,value}', '')::numeric,
        nullif(event_row.payload #>> '{data,purchase,original_offer_price,value}', '')::numeric
      ) * 100
    )::integer;
  exception when others then
    amount_value := null;
    offer_amount_value := null;
  end;

  currency_value := upper(coalesce(
    nullif(event_row.payload #>> '{data,purchase,full_price,currency_value}', ''),
    nullif(event_row.payload #>> '{data,purchase,price,currency_value}', ''),
    nullif(event_row.payload #>> '{data,purchase,original_offer_price,currency_value}', ''),
    'BRL'
  ));

  if amount_value is null
     or amount_value <= 0
     or offer_amount_value is null
     or offer_amount_value <> plan_row.price_cents
     or currency_value <> upper(plan_row.currency) then
    update public.payment_webhook_events
    set processing_status = 'review_required',
        processing_error = 'AMOUNT_OR_CURRENCY_REQUIRES_REVIEW',
        user_id = p_user_id,
        processed_at = now()
    where id = p_event_id;
    return jsonb_build_object(
      'status', 'review_required',
      'reason', 'AMOUNT_OR_CURRENCY_REQUIRES_REVIEW'
    );
  end if;

  if coalesce(event_row.payload #>> '{data,purchase,approved_date}', '') ~ '^[0-9]+$' then
    approved_at_value := to_timestamp(
      ((event_row.payload #>> '{data,purchase,approved_date}')::numeric / 1000)::double precision
    );
  end if;

  subscriber_code_value := coalesce(
    nullif(event_row.payload #>> '{data,subscription,subscriber,code}', ''),
    nullif(event_row.payload #>> '{data,subscriber,code}', ''),
    transaction_value
  );

  insert into public.external_orders (
    user_id,
    plan_code,
    provider,
    external_transaction_code,
    buyer_email,
    platform_email,
    billing_type,
    currency,
    gross_amount_cents,
    discount_amount_cents,
    fee_amount_cents,
    net_amount_cents,
    purchase_date,
    approved_at,
    status,
    notes,
    metadata
  ) values (
    p_user_id,
    event_row.plan_code,
    'hotmart',
    transaction_value,
    lower(event_row.buyer_email),
    lower(event_row.buyer_email),
    case when event_row.plan_code = 'COMPLETE_30D' then 'monthly' else 'one_time' end,
    currency_value,
    amount_value,
    0,
    0,
    0,
    approved_at_value::date,
    approved_at_value,
    'paid',
    'Compra confirmada por webhook Hotmart V2. Valor líquido aguardando conciliação do extrato.',
    jsonb_build_object(
      'provider_event_id', event_row.provider_event_id,
      'product_id', event_row.product_id,
      'subscriber_code', subscriber_code_value,
      'net_amount_reconciled', false
    )
  )
  returning * into order_row;

  insert into public.financial_transactions (
    external_order_id,
    user_id,
    plan_code,
    provider,
    transaction_type,
    direction,
    status,
    amount_cents,
    currency,
    occurred_at,
    reason,
    notes,
    created_by
  ) values (
    order_row.id,
    p_user_id,
    event_row.plan_code,
    'hotmart',
    'purchase',
    'income',
    'confirmed',
    amount_value,
    currency_value,
    approved_at_value,
    'Compra Hotmart confirmada',
    'Valor bruto confirmado pelo webhook; valor líquido pendente de conciliação.',
    p_user_id
  );

  if event_row.plan_code = 'COMPLETE_30D' then
    select * into subscription_row
    from public.subscriptions
    where user_id = p_user_id
      and plan_code = 'COMPLETE_30D'
      and status in ('active', 'grace_period')
    order by created_at desc
    limit 1
    for update;

    is_renewal_value := subscription_row.id is not null;
    period_start_value := case
      when subscription_row.id is not null
        then greatest(approved_at_value, subscription_row.current_period_end)
      else approved_at_value
    end;
    period_end_value := period_start_value + interval '30 days';

    if subscription_row.id is not null then
      update public.subscriptions
      set status = 'active',
          starts_at = least(starts_at, period_start_value),
          current_period_start = period_start_value,
          current_period_end = period_end_value,
          cancel_at_period_end = false,
          cancelled_at = null,
          source = 'external_purchase',
          external_reference = subscriber_code_value
      where id = subscription_row.id
      returning * into inserted_subscription;
    else
      insert into public.subscriptions (
        user_id,
        plan_code,
        status,
        starts_at,
        current_period_start,
        current_period_end,
        source,
        external_reference
      ) values (
        p_user_id,
        'COMPLETE_30D',
        'active',
        period_start_value,
        period_start_value,
        period_end_value,
        'external_purchase',
        subscriber_code_value
      )
      returning * into inserted_subscription;
    end if;

    insert into public.subscription_cycles (
      subscription_id,
      external_order_id,
      user_id,
      plan_code,
      period_start,
      period_end,
      expected_amount_cents,
      received_amount_cents,
      currency,
      status,
      paid_at
    ) values (
      inserted_subscription.id,
      order_row.id,
      p_user_id,
      'COMPLETE_30D',
      period_start_value,
      period_end_value,
      plan_row.price_cents,
      amount_value,
      currency_value,
      'paid',
      approved_at_value
    )
    returning * into cycle_row;
  else
    period_start_value := approved_at_value;
    period_end_value := null;
  end if;

  update public.financial_transactions
  set transaction_type = case when is_renewal_value then 'renewal' else 'purchase' end,
      subscription_cycle_id = cycle_row.id
  where external_order_id = order_row.id;

  update public.access_grants
  set status = 'expired',
      ends_at = least(coalesce(ends_at, period_start_value), period_start_value),
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'superseded_by_order_id', order_row.id,
        'superseded_at', now()
      )
  where user_id = p_user_id
    and plan_code = event_row.plan_code
    and status in ('active', 'grace_period')
    and (ends_at is null or ends_at > period_start_value)
    and not is_renewal_value;

  insert into public.access_grants (
    user_id,
    plan_code,
    source,
    status,
    starts_at,
    ends_at,
    reason,
    external_order_id,
    metadata
  ) values (
    p_user_id,
    event_row.plan_code,
    'external_purchase',
    'active',
    period_start_value,
    period_end_value,
    'Compra Hotmart confirmada',
    order_row.id::text,
    jsonb_build_object(
      'provider', 'hotmart',
      'provider_event_id', event_row.provider_event_id,
      'transaction_id', transaction_value,
      'subscriber_code', subscriber_code_value
    )
  )
  returning * into inserted_grant;

  insert into public.user_access_plans (
    user_id,
    plan_id,
    status,
    source,
    starts_at,
    expires_at,
    notes,
    created_by
  ) values (
    p_user_id,
    event_row.plan_code,
    'active',
    'external_purchase',
    period_start_value,
    period_end_value,
    'Compra Hotmart ' || transaction_value,
    p_user_id
  )
  on conflict (user_id, plan_id) do update
  set status = 'active',
      source = 'external_purchase',
      starts_at = case
        when is_renewal_value then least(public.user_access_plans.starts_at, excluded.starts_at)
        else excluded.starts_at
      end,
      expires_at = excluded.expires_at,
      notes = excluded.notes,
      created_by = excluded.created_by;

  update public.payment_webhook_events
  set processing_status = 'processed',
      processing_error = null,
      user_id = p_user_id,
      external_order_id = order_row.id,
      processed_at = now()
  where id = p_event_id;

  return jsonb_build_object(
    'status', 'processed',
    'plan_code', event_row.plan_code,
    'external_order_id', order_row.id,
    'access_grant_id', inserted_grant.id,
    'period_start', period_start_value,
    'period_end', period_end_value
  );
end;
$function$;

create or replace function public.process_hotmart_webhook_event(
  p_event jsonb,
  p_essential_product_id text,
  p_complete_product_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  event_id_value text := nullif(trim(coalesce(p_event ->> 'id', '')), '');
  event_type_value text := upper(trim(coalesce(p_event ->> 'event', '')));
  data_value jsonb := coalesce(p_event -> 'data', '{}'::jsonb);
  product_id_value text := nullif(trim(coalesce(data_value #>> '{product,id}', '')), '');
  buyer_email_value text := lower(trim(coalesce(
    data_value #>> '{buyer,email}',
    data_value #>> '{subscriber,email}',
    ''
  )));
  transaction_value text := nullif(trim(coalesce(data_value #>> '{purchase,transaction}', '')), '');
  plan_code_value text;
  safe_payload jsonb;
  event_row_id uuid;
  user_id_value uuid;
  order_row public.external_orders%rowtype;
  current_grant_exists boolean := false;
  subscriber_code_value text;
  subscription_id_value uuid;
  previous_period_start_value timestamptz;
  previous_period_end_value timestamptz;
  restored_previous_cycle boolean := false;
  cancellation_end timestamptz;
  provider_cancellation_end timestamptz;
  current_period_end_value timestamptz;
  cancellation_date text;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED';
  end if;

  if event_id_value is null or event_type_value = '' then
    raise exception 'HOTMART_EVENT_ID_OR_TYPE_MISSING';
  end if;

  plan_code_value := case
    when product_id_value = nullif(p_essential_product_id, '') then 'ESSENTIAL_3D'
    when product_id_value = nullif(p_complete_product_id, '') then 'COMPLETE_30D'
    else null
  end;

  safe_payload := jsonb_build_object(
    'id', event_id_value,
    'event', event_type_value,
    'version', p_event -> 'version',
    'creation_date', p_event -> 'creation_date',
    'data', jsonb_build_object(
      'product', jsonb_build_object(
        'id', product_id_value,
        'name', data_value #>> '{product,name}'
      ),
      'buyer', jsonb_build_object('email', buyer_email_value),
      'subscriber', jsonb_build_object(
        'email', data_value #>> '{subscriber,email}',
        'code', data_value #>> '{subscriber,code}'
      ),
      'subscription', jsonb_build_object(
        'status', data_value #>> '{subscription,status}',
        'subscriber', jsonb_build_object(
          'code', data_value #>> '{subscription,subscriber,code}'
        )
      ),
      'date_next_charge', data_value -> 'date_next_charge',
      'purchase', jsonb_build_object(
        'transaction', transaction_value,
        'approved_date', data_value #> '{purchase,approved_date}',
        'order_date', data_value #> '{purchase,order_date}',
        'full_price', data_value #> '{purchase,full_price}',
        'price', data_value #> '{purchase,price}',
        'original_offer_price', data_value #> '{purchase,original_offer_price}'
      )
    )
  );

  insert into public.payment_webhook_events (
    provider,
    provider_event_id,
    event_type,
    transaction_id,
    product_id,
    plan_code,
    buyer_email,
    processing_status,
    payload
  ) values (
    'hotmart',
    event_id_value,
    event_type_value,
    transaction_value,
    product_id_value,
    plan_code_value,
    buyer_email_value,
    'received',
    safe_payload
  )
  on conflict (provider, provider_event_id) do nothing
  returning id into event_row_id;

  if event_row_id is null then
    return jsonb_build_object(
      'status', 'duplicate_event',
      'event_id', event_id_value
    );
  end if;

  if event_type_value = 'PURCHASE_APPROVED' then
    if plan_code_value is null then
      update public.payment_webhook_events
      set processing_status = 'review_required',
          processing_error = 'HOTMART_PRODUCT_NOT_MAPPED',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'review_required', 'reason', 'HOTMART_PRODUCT_NOT_MAPPED');
    end if;

    select id into user_id_value
    from auth.users
    where lower(coalesce(email, '')) = buyer_email_value
    limit 1;

    if user_id_value is null then
      update public.payment_webhook_events
      set processing_status = 'unmatched_user',
          processing_error = 'BUYER_ACCOUNT_NOT_FOUND',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'unmatched_user');
    end if;

    return public.apply_hotmart_approved_purchase(event_row_id, user_id_value);
  end if;

  if event_type_value = 'SUBSCRIPTION_CANCELLATION' then
    if plan_code_value <> 'COMPLETE_30D' or buyer_email_value = '' then
      update public.payment_webhook_events
      set processing_status = 'review_required',
          processing_error = 'SUBSCRIPTION_CANCELLATION_NOT_MAPPED',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'review_required');
    end if;

    select id into user_id_value
    from auth.users
    where lower(coalesce(email, '')) = buyer_email_value
    limit 1;

    if user_id_value is null then
      update public.payment_webhook_events
      set processing_status = 'unmatched_user',
          processing_error = 'SUBSCRIBER_ACCOUNT_NOT_FOUND',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'unmatched_user');
    end if;

    subscriber_code_value := nullif(trim(coalesce(data_value #>> '{subscriber,code}', '')), '');
    cancellation_date := coalesce(
      data_value ->> 'date_next_charge',
      data_value #>> '{purchase,date_next_charge}'
    );
    if coalesce(cancellation_date, '') ~ '^[0-9]+$' then
      provider_cancellation_end := to_timestamp((cancellation_date::numeric / 1000)::double precision);
    end if;

    select current_period_end into current_period_end_value
    from public.subscriptions
    where user_id = user_id_value
      and plan_code = 'COMPLETE_30D'
      and status in ('active', 'grace_period')
      and (subscriber_code_value is null or external_reference = subscriber_code_value)
    order by created_at desc
    limit 1
    for update;

    cancellation_end := coalesce(
      least(provider_cancellation_end, current_period_end_value),
      provider_cancellation_end,
      current_period_end_value
    );
    if cancellation_end is null or cancellation_end <= now() then
      cancellation_end := now();
    end if;

    update public.subscriptions
    set status = 'cancelled',
        cancel_at_period_end = true,
        cancelled_at = now(),
        current_period_end = least(current_period_end, cancellation_end)
    where user_id = user_id_value
      and plan_code = 'COMPLETE_30D'
      and status in ('active', 'grace_period')
      and (subscriber_code_value is null or external_reference = subscriber_code_value);

    update public.access_grants
    set ends_at = least(coalesce(ends_at, cancellation_end), cancellation_end)
    where user_id = user_id_value
      and plan_code = 'COMPLETE_30D'
      and status in ('active', 'grace_period')
      and (subscriber_code_value is null or metadata ->> 'subscriber_code' = subscriber_code_value)
      and (ends_at is null or ends_at > now());

    update public.user_access_plans
    set expires_at = least(coalesce(expires_at, cancellation_end), cancellation_end)
    where user_id = user_id_value
      and plan_id = 'COMPLETE_30D'
      and status = 'active'
      and (expires_at is null or expires_at > now());

    update public.payment_webhook_events
    set processing_status = 'processed',
        user_id = user_id_value,
        processed_at = now()
    where id = event_row_id;

    return jsonb_build_object(
      'status', 'processed',
      'action', 'subscription_cancelled_at_period_end',
      'access_until', cancellation_end
    );
  end if;

  if event_type_value in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK', 'PURCHASE_PROTEST') then
    if transaction_value is null then
      update public.payment_webhook_events
      set processing_status = 'review_required',
          processing_error = 'REFUND_TRANSACTION_MISSING',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'review_required', 'reason', 'REFUND_TRANSACTION_MISSING');
    end if;

    select * into order_row
    from public.external_orders
    where lower(provider) = 'hotmart'
      and lower(external_transaction_code) = lower(transaction_value)
    limit 1
    for update;

    if order_row.id is null then
      update public.payment_webhook_events
      set processing_status = 'review_required',
          processing_error = 'REFUND_ORDER_NOT_FOUND',
          processed_at = now()
      where id = event_row_id;
      return jsonb_build_object('status', 'review_required', 'reason', 'REFUND_ORDER_NOT_FOUND');
    end if;

    update public.external_orders
    set status = case
          when event_type_value = 'PURCHASE_REFUNDED' then 'refunded'
          else 'chargeback'
        end,
        notes = case
          when event_type_value = 'PURCHASE_REFUNDED' then 'Estorno confirmado pela Hotmart.'
          else 'Chargeback/protesto recebido da Hotmart.'
        end,
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'last_provider_event_id', event_id_value,
          'last_provider_event', event_type_value
        )
    where id = order_row.id;

    update public.financial_transactions
    set status = case
          when event_type_value = 'PURCHASE_REFUNDED' then 'refunded'
          else 'chargeback'
        end,
        reason = case
          when event_type_value = 'PURCHASE_REFUNDED' then 'Compra Hotmart estornada'
          else 'Compra Hotmart contestada/chargeback'
        end
    where external_order_id = order_row.id;

    select subscription_id into subscription_id_value
    from public.subscription_cycles
    where external_order_id = order_row.id
    order by created_at desc
    limit 1;

    update public.subscription_cycles
    set status = 'refunded'
    where external_order_id = order_row.id;

    select exists (
      select 1
      from public.access_grants
      where user_id = order_row.user_id
        and external_order_id = order_row.id::text
        and status in ('active', 'grace_period')
    ) into current_grant_exists;

    if current_grant_exists then
      update public.access_grants
      set status = 'refunded',
          ends_at = least(coalesce(ends_at, now()), now()),
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
            'revoked_by_provider_event', event_id_value,
            'revoked_at', now()
          )
      where user_id = order_row.user_id
        and external_order_id = order_row.id::text
        and status in ('active', 'grace_period');

      if subscription_id_value is not null then
        select period_start, period_end
        into previous_period_start_value, previous_period_end_value
        from public.subscription_cycles
        where subscription_id = subscription_id_value
          and external_order_id <> order_row.id
          and status = 'paid'
          and period_end > now()
        order by period_end desc
        limit 1;
      end if;

      if previous_period_end_value is not null then
        -- A refunded renewal must not erase a still-paid prior cycle.
        update public.subscriptions
        set status = 'active',
            starts_at = least(starts_at, previous_period_start_value),
            current_period_start = previous_period_start_value,
            current_period_end = previous_period_end_value,
            cancel_at_period_end = false,
            cancelled_at = null
        where id = subscription_id_value
          and user_id = order_row.user_id
          and plan_code = order_row.plan_code;

        update public.user_access_plans
        set status = 'active',
            starts_at = least(starts_at, previous_period_start_value),
            expires_at = previous_period_end_value,
            notes = 'Renovacao estornada; ciclo anterior pago preservado.'
        where user_id = order_row.user_id
          and plan_id = order_row.plan_code;
        restored_previous_cycle := true;
      else
        update public.user_access_plans
        set status = 'expired',
            expires_at = least(coalesce(expires_at, now()), now()),
            notes = 'Acesso encerrado após estorno/chargeback Hotmart.'
        where user_id = order_row.user_id
          and plan_id = order_row.plan_code
          and status in ('active', 'courtesy');

        update public.subscriptions
        set status = 'refunded',
            current_period_end = least(current_period_end, now()),
            cancel_at_period_end = false
        where id = subscription_id_value
          and user_id = order_row.user_id
          and plan_code = order_row.plan_code
          and status in ('active', 'grace_period');
      end if;
    end if;

    update public.payment_webhook_events
    set processing_status = 'processed',
        user_id = order_row.user_id,
        external_order_id = order_row.id,
        processed_at = now()
    where id = event_row_id;

    return jsonb_build_object(
      'status', 'processed',
      'action', 'purchase_revoked',
      'external_order_id', order_row.id,
      'current_access_revoked', current_grant_exists,
      'previous_paid_cycle_restored', restored_previous_cycle
    );
  end if;

  update public.payment_webhook_events
  set processing_status = 'ignored',
      processing_error = 'EVENT_RECORDED_NO_ACCESS_CHANGE',
      processed_at = now()
  where id = event_row_id;

  return jsonb_build_object('status', 'ignored', 'event', event_type_value);
end;
$function$;

create or replace function public.process_unmatched_hotmart_events_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  pending_event record;
begin
  if new.email is null or trim(new.email) = '' then
    return new;
  end if;

  for pending_event in
    select id
    from public.payment_webhook_events
    where processing_status = 'unmatched_user'
      and lower(buyer_email) = lower(new.email)
      and event_type = 'PURCHASE_APPROVED'
    order by received_at
    for update skip locked
  loop
    perform public.apply_hotmart_approved_purchase(pending_event.id, new.id);
  end loop;

  return new;
end;
$function$;

drop trigger if exists auth_user_process_pending_hotmart_events on auth.users;
create trigger auth_user_process_pending_hotmart_events
after insert or update of email on auth.users
for each row execute function public.process_unmatched_hotmart_events_for_new_user();

revoke all on function public.apply_hotmart_approved_purchase(uuid, uuid) from public, anon, authenticated;
revoke all on function public.process_hotmart_webhook_event(jsonb, text, text) from public, anon, authenticated;
revoke all on function public.process_unmatched_hotmart_events_for_new_user() from public, anon, authenticated;
grant execute on function public.process_hotmart_webhook_event(jsonb, text, text) to service_role;

comment on table public.payment_webhook_events is
  'Hotmart webhook event ledger. Stores only the minimum fields needed for idempotency, audit and delayed account matching; never exposes rows to clients.';
