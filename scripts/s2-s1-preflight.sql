-- Read-only S1 inventory before migration review. Counts only. No release authorization.
SELECT
  (SELECT count(*) FROM app_metadata WHERE key='environment' AND value='production') AS production_marker,
  (SELECT count(*) FROM launch_current WHERE stage='S1' AND trc=0 AND json_array_length(members)=0) AS closed_s1,
  (SELECT count(*) FROM sqlite_schema WHERE type='trigger' AND name IN
    ('production_stage_guard','production_review_guard','production_credit_guard','production_correction_guard')) AS guard_names,
  (SELECT count(*) FROM sqlite_schema WHERE lower(name) GLOB 's2_*') AS existing_s2_objects,
  (SELECT count(*) FROM launch_waiting) AS pending_stage_requests,
  (SELECT count(*) FROM staging_credits) AS test_credits,
  (SELECT count(*) FROM orders) AS orders_to_review,
  (SELECT count(*) FROM chain_events) AS chain_events_to_review,
  (SELECT count(*) FROM withdrawals) AS withdrawals_to_review,
  (SELECT count(*) FROM funds WHERE available<>0 OR reserved<>0 OR withdrawn<>0 OR fees<>0) AS balances_to_review;
