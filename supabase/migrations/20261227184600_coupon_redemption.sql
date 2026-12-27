-- Item 6 settings backend: coupon redemption (hourly 2026-12-27).
-- Before this, coupons existed for admins but there was no way for a user
-- to redeem one, and coupons_select_policy let every authenticated user
-- read every active code. Redemption is one atomic SECURITY DEFINER call:
-- validate, one redemption per user per code, increment the counter,
-- credit the profile and write the ledger row together, or nothing.

CREATE TABLE IF NOT EXISTS public.coupon_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id UUID NOT NULL REFERENCES public.coupons(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (coupon_id, user_id)
);

ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "coupon_redemptions_own_select" ON public.coupon_redemptions;
CREATE POLICY "coupon_redemptions_own_select"
  ON public.coupon_redemptions FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

REVOKE ALL ON public.coupon_redemptions FROM anon, public;
REVOKE INSERT, UPDATE, DELETE ON public.coupon_redemptions FROM authenticated;
GRANT SELECT ON public.coupon_redemptions TO authenticated;
GRANT ALL ON public.coupon_redemptions TO service_role;

-- Codes are secrets: only admins may list them. Users redeem through the
-- function below, which never reveals whether another code exists beyond
-- the one they typed.
DROP POLICY IF EXISTS "coupons_select_policy" ON public.coupons;
CREATE POLICY "coupons_select_policy"
  ON public.coupons FOR SELECT
  TO authenticated
  USING (public.is_admin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.redeem_coupon(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid := auth.uid();
  coupon_row public.coupons%ROWTYPE;
  new_balance integer;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'not_signed_in';
  END IF;
  IF p_code IS NULL OR length(btrim(p_code)) = 0 OR length(p_code) > 64 THEN
    RAISE EXCEPTION 'invalid_code';
  END IF;

  SELECT * INTO coupon_row
  FROM public.coupons
  WHERE upper(code) = upper(btrim(p_code))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_code';
  END IF;
  IF NOT coupon_row.active THEN
    RAISE EXCEPTION 'inactive_code';
  END IF;
  IF coupon_row.expires_at IS NOT NULL AND coupon_row.expires_at <= now() THEN
    RAISE EXCEPTION 'expired_code';
  END IF;
  IF coupon_row.redeemed_count >= coupon_row.max_redemptions THEN
    RAISE EXCEPTION 'exhausted_code';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.coupon_redemptions
    WHERE coupon_id = coupon_row.id AND user_id = caller_id
  ) THEN
    RAISE EXCEPTION 'already_redeemed';
  END IF;

  INSERT INTO public.coupon_redemptions (coupon_id, user_id, amount)
  VALUES (coupon_row.id, caller_id, coupon_row.amount);

  UPDATE public.coupons
  SET redeemed_count = redeemed_count + 1
  WHERE id = coupon_row.id;

  UPDATE public.profiles
  SET credit_balance = credit_balance + coupon_row.amount,
      updated_at = timezone('utc'::text, now())
  WHERE id = caller_id
  RETURNING credit_balance INTO new_balance;

  IF new_balance IS NULL THEN
    RAISE EXCEPTION 'profile_not_found';
  END IF;

  INSERT INTO public.credit_ledger (user_id, admin_id, delta, reason)
  VALUES (caller_id, NULL, coupon_row.amount, 'Coupon redemption');

  RETURN jsonb_build_object(
    'amount', coupon_row.amount,
    'credit_balance', new_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_coupon(text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.redeem_coupon(text) TO authenticated, service_role;
