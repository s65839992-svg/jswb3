// ?1 always comes from the authenticated session, never from URL parameters.
// An initial S1 installation has no S2 revision and therefore no recovery mode.
export const fallback=`(EXISTS(SELECT 1 FROM launch_current WHERE stage='S1')
  AND EXISTS(SELECT 1 FROM launch_history WHERE stage='S2')
  AND EXISTS(SELECT 1 FROM users WHERE id=?1 AND frozen=0)
  AND (EXISTS(SELECT 1 FROM orders WHERE ?1 IN (buyer,seller))
    OR EXISTS(SELECT 1 FROM s2_entries WHERE account=?1)))`;
export const statementFallback=`(${fallback} AND EXISTS(
  SELECT 1 FROM json_each((SELECT members FROM launch_history WHERE stage='S2' ORDER BY revision DESC LIMIT 1))
  WHERE type='integer' AND value=?1))`;
export const supportStage=`(EXISTS(SELECT 1 FROM launch_current WHERE stage='S2') OR ${fallback})`;
