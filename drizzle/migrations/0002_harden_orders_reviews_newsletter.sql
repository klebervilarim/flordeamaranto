CREATE OR REPLACE FUNCTION public.enforce_customer_order_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.status := 'pending';
    NEW.payment_status := 'pending';
    NEW.payment_id := NULL; NEW.payment_provider := NULL; NEW.tracking_code := NULL;
    NEW.pix_qr_code := NULL; NEW.pix_qr_code_base64 := NULL; NEW.pix_ticket_url := NULL; NEW.pix_expires_at := NULL;
    NEW.pix_email_sent_at := NULL; NEW.payment_email_sent_at := NULL; NEW.payment_whatsapp_sent_at := NULL;
    NEW.shipped_whatsapp_sent_at := NULL; NEW.admin_new_order_email_sent_at := NULL; NEW.stock_deducted_at := NULL;
    NEW.coupon_applied_at := NULL; NEW.shipped_email_sent_at := NULL; NEW.commercial_email_sent_at := NULL;
    IF NEW.discount < 0 THEN NEW.discount := 0; END IF;
    IF NEW.shipping < 0 THEN NEW.shipping := 0; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_customer_order_insert ON public.orders;
CREATE TRIGGER enforce_customer_order_insert BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_customer_order_insert();

CREATE OR REPLACE FUNCTION public.enforce_customer_order_item_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; o record;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    SELECT user_id, payment_status INTO o FROM public.orders WHERE id = NEW.order_id;
    IF o IS NULL OR o.user_id <> auth.uid() OR o.payment_status <> 'pending' THEN
      RAISE EXCEPTION 'Pedido inválido';
    END IF;
    IF NEW.product_id IS NULL THEN RAISE EXCEPTION 'Produto inválido'; END IF;
    SELECT name, price, sale_price, image_url, status INTO p FROM public.products WHERE id = NEW.product_id;
    IF p IS NULL OR p.status <> 'active' THEN RAISE EXCEPTION 'Produto indisponível'; END IF;
    IF NEW.quantity < 1 OR NEW.quantity > 99 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
    NEW.unit_price := COALESCE(p.sale_price, p.price);
    NEW.product_name := p.name;
    NEW.total := NEW.unit_price * NEW.quantity;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_customer_order_item_insert ON public.order_items;
CREATE TRIGGER enforce_customer_order_item_insert BEFORE INSERT ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.enforce_customer_order_item_insert();

CREATE OR REPLACE FUNCTION public.enforce_review_moderation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.approved := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_review_moderation ON public.reviews;
CREATE TRIGGER enforce_review_moderation BEFORE INSERT OR UPDATE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.enforce_review_moderation();

REVOKE EXECUTE ON FUNCTION public.enforce_customer_order_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_customer_order_item_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_review_moderation() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "newsletter insert" ON public.newsletter_subscribers;
CREATE POLICY "newsletter insert" ON public.newsletter_subscribers FOR INSERT TO anon, authenticated
WITH CHECK (length(email) <= 255 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');