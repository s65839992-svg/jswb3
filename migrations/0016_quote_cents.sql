ALTER TABLE listing_matches ADD COLUMN quote_cents INTEGER
  CHECK (quote_cents IS NULL OR (quote_usdt IS NULL AND typeof(quote_cents)='integer'
    AND quote_cents BETWEEN 1 AND 99999999999));

DROP VIEW match_terms;
CREATE VIEW match_terms AS
SELECT m.id AS match_id,
  CASE WHEN m.quote_deadline IS NULL THEN m.matcher_id ELSE l.owner_id END AS buyer,
  CASE WHEN m.quote_deadline IS NULL THEN l.owner_id ELSE m.matcher_id END AS seller,
  json_object('title',l.title,'kind',l.kind,'details',json(l.details),'contact',l.contact,
    'channel',l.channel,'published',l.created_at) AS terms,
  CASE WHEN m.quote_deadline IS NULL THEN
    CAST(json_extract(l.details,'$.price') AS INTEGER)*1000000 +
    CASE WHEN instr(json_extract(l.details,'$.price'),'.')>0 THEN
      CAST(substr(json_extract(l.details,'$.price')||'00',instr(json_extract(l.details,'$.price'),'.')+1,2) AS INTEGER)*10000
    ELSE 0 END
    ELSE coalesce(m.quote_cents*10000,m.quote_usdt*1000000) END AS principal,
  json_extract(l.details,'$.payer') AS payer
FROM listing_matches m JOIN listings l ON l.id=m.listing_id
WHERE m.expired_at IS NULL AND m.cancelled_at IS NULL AND m.paid_at IS NULL
  AND (m.quote_deadline IS NULL OR m.confirmed_at IS NOT NULL);
INSERT INTO app_metadata(key,value) VALUES ('quote_version','16');
