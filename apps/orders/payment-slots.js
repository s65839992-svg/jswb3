// SQL fragments come only from fixed caller expressions. Keep the indexed
// expression in sync with 0019. Do not round pending sub-micro transfers.
export function observedPayment(network,token,address,candidate) {
  return `SELECT 1 FROM chain_events WHERE network=${network} AND token=${token} AND address=${address}
      AND coalesce(final_micros,CAST(substr(amount,1,length(amount)-(decimals-6)) AS INTEGER))=(${candidate})
      AND (final_micros IS NOT NULL OR (decimals IS NOT NULL AND length(amount)>decimals-6
        AND substr(amount,length(amount)-(decimals-6)+1)=substr('000000000000000000000000000000',1,decimals-6)))`;
}
