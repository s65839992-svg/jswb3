// Shared by the console and the request guard. Stale grants cannot override ownership.
export const exclusive=["admins.manage","payments.correct"];
export function canAdmin(admin,permission){
  if(permission==="owner")return admin.owner===true;
  return admin.permissions.includes(permission)&&(!exclusive.includes(permission)||admin.owner===true)
    &&!(permission==="launch.review"&&admin.owner);
}
