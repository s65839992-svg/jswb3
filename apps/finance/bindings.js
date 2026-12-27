// Restrict the explicit inputs passed to the payment handlers. This does not
// provide process isolation from other functions running in the same Worker.
const networkKeys=["BEP20","TRC20"].flatMap(network=>
  ["RPC","TOKEN","ADDRESS","START_BLOCK"].map(field=>network+"_"+field));

export function paymentBindings(env){
  const scoped={DB:env.DB};
  for(const key of networkKeys)scoped[key]=env[key];
  return Object.freeze(scoped);
}
