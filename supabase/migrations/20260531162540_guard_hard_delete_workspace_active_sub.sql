CREATE OR REPLACE FUNCTION public.hard_delete_workspace(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_legal_hold boolean;
begin
  select legal_hold
    into v_legal_hold
  from public.workspaces
  where id = p_workspace_id
    and owner_id = auth.uid();

  if not found then
    raise exception 'Permission denied: only the workspace owner can permanently delete';
  end if;

  if v_legal_hold then
    raise exception 'Cannot permanently delete: workspace is under legal hold. Disable legal hold first.';
  end if;

  -- Billing guard: refuse if a live Stripe subscription would keep charging the
  -- card after the workspace row is gone. The user must cancel via the Stripe
  -- Customer Portal (Settings -> Billing -> Manage Subscription) first; the
  -- billing webhook flips status to 'canceled', after which deletion is allowed.
  if exists (
    select 1 from public.subscriptions s
    where s.workspace_id = p_workspace_id
      and s.stripe_subscription_id is not null
      and s.status in ('active','trialing','past_due','unpaid')
  ) then
    raise exception 'Cannot delete: this organization has an active subscription. Cancel your plan first (Settings -> Billing -> Manage Subscription), then delete.'
      using errcode = 'check_violation',
            hint = 'Cancel the Stripe subscription via the Customer Portal before deleting.';
  end if;

  delete from public.workspaces
  where id = p_workspace_id;
end;
$function$;