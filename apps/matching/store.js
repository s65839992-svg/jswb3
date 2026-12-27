import { orderWhere, tradePageSize } from "../orders/filters.js";

const quoteWindow = 45 * 60;

export function matchListing(db, listingId, matcherId, now, contact,revision) {
  return db.prepare(`
    INSERT INTO listing_matches (listing_id, matcher_id, created_at, quote_deadline, matcher_contact)
    SELECT id, ?1, ?2, CASE WHEN kind IN ('buy-app', 'buy-account') THEN ?2 + ?3 END, ?5
    FROM listings WHERE id = ?4 AND status = 'open' AND owner_id <> ?1 AND EXISTS(SELECT 1 FROM system_parameters WHERE revision=?6)
      AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND frozen = 0 AND email IS NOT NULL)
    RETURNING id, quote_deadline
  `).bind(matcherId, now, quoteWindow, listingId, contact,revision).first();
}

export function submitQuote(db, matchId, buyerId, cents, now) {
  return db.prepare(`
    UPDATE listing_matches
    SET quote_usdt = NULL, quote_cents = ?1, quote_revision = quote_revision + 1
    WHERE id = ?2 AND quote_deadline > ?3 AND confirmed_at IS NULL AND expired_at IS NULL AND cancelled_at IS NULL
      AND listing_id IN (SELECT id FROM listings WHERE owner_id = ?4)
      AND EXISTS (SELECT 1 FROM users WHERE id = ?4 AND frozen = 0)
    RETURNING quote_cents, quote_revision, quote_deadline
  `).bind(cents, matchId, now, buyerId).first();
}

export function confirmQuote(db, matchId, sellerId, revision, now) {
  return db.prepare(`
    UPDATE listing_matches SET confirmed_at = ?1
    WHERE id = ?2 AND matcher_id = ?3 AND quote_revision = ?4 AND coalesce(quote_cents,quote_usdt) IS NOT NULL
      AND quote_deadline > ?1 AND confirmed_at IS NULL AND expired_at IS NULL AND cancelled_at IS NULL
      AND EXISTS (SELECT 1 FROM users WHERE id = ?3 AND frozen = 0)
    RETURNING id, confirmed_at
  `).bind(now, matchId, sellerId, revision).first();
}

export function expireQuotes(db, now) {
  return db.prepare(`
    UPDATE listing_matches SET expired_at = ?1
    WHERE quote_deadline <= ?1 AND confirmed_at IS NULL AND expired_at IS NULL AND cancelled_at IS NULL
  `).bind(now).run();
}

export function cancelMatch(db, matchId, buyerId, now) {
  return db.prepare(`
    UPDATE listing_matches SET cancelled_at = ?1
    WHERE id = ?2 AND quote_deadline IS NOT NULL AND expired_at IS NULL
      AND cancelled_at IS NULL AND paid_at IS NULL AND payment_evidence_at IS NULL
      AND (confirmed_at IS NOT NULL OR quote_deadline > ?1)
      AND listing_id IN (SELECT id FROM listings WHERE owner_id = ?3 AND status = 'matched')
      AND EXISTS (SELECT 1 FROM users WHERE id = ?3 AND frozen = 0)
    RETURNING id
  `).bind(now, matchId, buyerId).first();
}

export function participantMatches(db, userId, before, {role="",status="",q=""}={}, matchId=null) {
  return db.prepare(`
    SELECT count(*) OVER() AS filtered_total, m.*, o.id AS order_id, o.created_at AS ordered_at, o.deadline, o.state AS order_state,
      EXISTS(SELECT 1 FROM chain_events e WHERE e.order_id=o.id AND e.status='manual') AS manual_receipt,o.result,o.hold,o.submitted,o.cycle, l.details, l.kind, l.title, l.owner_id, l.created_at AS published_at,
      CASE WHEN l.owner_id = ?1 THEN matcher.email ELSE l.owner_email END AS contact_email,
      CASE WHEN l.owner_id <> ?1 THEN l.channel WHEN m.matcher_contact IS NULL THEN 'Email' ELSE '' END AS contact_channel,
      CASE WHEN l.owner_id <> ?1 THEN l.contact ELSE coalesce(m.matcher_contact,matcher.email) END AS contact
    FROM listing_matches m JOIN listings l ON l.id = m.listing_id
    LEFT JOIN fulfillment o ON o.match_id=m.id
    JOIN users matcher ON matcher.id = m.matcher_id
    WHERE (l.owner_id = ?1 OR m.matcher_id = ?1)
    ${orderWhere(false)} AND (?6 IS NULL OR m.id=?6)
    ORDER BY max(m.created_at*1000,coalesce(m.confirmed_at,m.expired_at,m.cancelled_at,0)*1000,
      coalesce(m.paid_at,0)*1000,coalesce(m.cancelled_at,0)*1000,
      coalesce((SELECT changed FROM trade_activity WHERE source='match' AND ref=m.id),0),
      coalesce((SELECT changed FROM trade_activity WHERE source='order' AND ref=o.id),0)) DESC,m.id DESC
    LIMIT ${tradePageSize} OFFSET coalesce(?2,0)
  `).bind(userId, before,role,status,q,matchId).all();
}
