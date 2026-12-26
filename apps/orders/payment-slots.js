// Fixed SQL fragments only. Both arms use the expression index from 0019.
export function observedPayment(network,token,address,candidate) {
  const source=`SELECT 1 FROM chain_events WHERE network=${network} AND token=${token} AND address=${address}
    AND coalesce(final_micros,CAST(substr(amount,1,length(amount)-(decimals-6)) AS INTEGER))`;
  const digits=`CAST(CAST((${candidate}) AS INTEGER) AS TEXT)`;
  const zeros="'000000000000000000000000000000'";
  // A pre-precision event cannot be credited by inference. Exclude candidates
  // that could exactly equal the raw units at any supported scale (6..36).
  return `${source}=(${candidate})
      AND (final_micros IS NOT NULL OR (decimals IS NOT NULL AND length(amount)>decimals-6
        AND substr(amount,length(amount)-(decimals-6)+1)=substr(${zeros},1,decimals-6)))
    UNION ALL
    ${source} IS NULL AND decimals IS NULL AND final_micros IS NULL
      AND length(amount)-length(${digits}) BETWEEN 0 AND 30
      AND amount=${digits}||substr(${zeros},1,length(amount)-length(${digits}))`;
}
