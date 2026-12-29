// Combine with requireAdmin. Recheck the original session and current role
// in the same SQLite statement as the mutation, including after RPC calls.
export function financeAuthority(permission, slot, {actor=2, reviewerOnly=false}={}) {
  const role = permission==="owner" || permission==="walletOwner" ? "a.role_id=1" :
    permission==="withdrawals.review" || permission==="withdrawals.manage" ?
      `EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='${permission}')` : "0";
  return `EXISTS(SELECT 1 FROM sessions s JOIN admins a ON a.id=s.actor
    JOIN admin_roles r ON r.id=a.role_id
    WHERE s.digest=?${slot} AND s.kind='admin' AND s.actor=?${actor} AND s.expires_at>unixepoch()
      AND a.enabled=1 AND ${role} ${reviewerOnly?"AND a.role_id<>1":""}
      ${permission==="walletOwner"?"":"AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')"})`;
}
