// One snapshot across all five shortcuts. Count before pagination and never sum amounts.
export async function accountCounts(db,id) {
  const sources={
    listings:"SELECT status='open' active FROM listings WHERE owner_id=?1",
    balance:`SELECT status NOT IN ('paid','released') active FROM withdrawals WHERE applicant=?1
      UNION ALL SELECT 0 FROM settlements WHERE beneficiary=?1
      UNION ALL SELECT 0 FROM staging_credits WHERE user_id=?1`,
    // A match becomes an order in place. Unaccepted invitations are not trades.
    orders:`SELECT state NOT IN ('closed','cancelled') AND result IS NULL active
        FROM fulfillment WHERE buyer=?1 OR seller=?1
      UNION ALL SELECT m.expired_at IS NULL AND m.cancelled_at IS NULL
        AND (m.quote_deadline IS NULL OR m.quote_deadline>unixepoch())
        FROM listing_matches m JOIN listings l ON l.id=m.listing_id
        WHERE (l.owner_id=?1 OR m.matcher_id=?1) AND NOT EXISTS(SELECT 1 FROM orders WHERE match_id=m.id)`,
    invitations:`SELECT accepted_at IS NULL AND created_at+3600>unixepoch() active
      FROM invitations WHERE creator=?1 OR recipient=?1`,
    cases:`SELECT d.decision IS NULL active FROM disputes d JOIN orders o ON o.id=d.order_id
      WHERE o.buyer=?1 OR o.seller=?1`
  };
  const keys=Object.keys(sources);
  const rows=await db.batch(keys.map(key=>db.prepare(
    "SELECT count(*) FILTER (WHERE active) pending,count(*) total FROM ("+sources[key]+")"
  ).bind(id)));
  return Object.fromEntries(rows.map(({results:[row]},i)=>[keys[i],row.pending+"/"+row.total]));
}
