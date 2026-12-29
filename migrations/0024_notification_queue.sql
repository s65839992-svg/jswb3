CREATE INDEX pending_order_mail ON order_mail(attempted_at,id) WHERE sent_at IS NULL;
CREATE INDEX pending_match_notifications ON match_notifications(attempted_at,id) WHERE sent_at IS NULL;
