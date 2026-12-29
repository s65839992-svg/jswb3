// Presentation and early request rejection. D1 still enforces membership and limits atomically.
export function capabilities(row){
  const stops=new Set(JSON.parse(row.stopped));
  const trading=["sandbox","S2"].includes(row.stage);
  const accounts=row.stage==="sandbox";
  const orders=trading&&!stops.has("order");
  return {...row,accounts,orders,matches:trading&&!stops.has("match"),
    quotes:trading&&!stops.has("quote"),withdraw:trading&&!stops.has("withdraw"),
    publish:(trading||row.stage==="S1")&&!stops.has("publish"),
    networks:["BEP20","TRC20"].filter(n=>orders&&!stops.has(n)&&(n==="BEP20"||accounts||row.trc===1))};
}

export const actions=new Map([
  ["/api/matches/start","matches"],["/api/matches/quote","quotes"],["/api/matches/confirm","quotes"],
  ["/api/orders/invite","orders"],["/api/orders/accept","orders"],["/api/orders/resume","orders"],
  ["/api/orders/reserve","orders"],["/api/withdrawals","withdraw"],["/api/listings","publish"]
]);
