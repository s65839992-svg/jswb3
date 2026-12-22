// SQL fragments are fixed by the callers. Compare raw integer strings before
// finality too, without converting a 256-bit token amount to a floating point.
// The uncorrelated set is built once per statement, not once per candidate.
export function observedAmounts(network,token,address) {
  return `SELECT coalesce(final_micros,CAST(substr(amount,1,length(amount)-(decimals-6)) AS INTEGER))
    FROM chain_events WHERE network=${network} AND token=${token} AND address=${address}
      AND (final_micros IS NOT NULL OR (decimals IS NOT NULL AND length(amount)>decimals-6
        AND substr(amount,length(amount)-(decimals-6)+1)=substr('000000000000000000000000000000',1,decimals-6)))`;
}
