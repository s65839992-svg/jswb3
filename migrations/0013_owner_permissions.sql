-- Preserve the two capabilities previously implicit in role 1.
UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','admins.manage','$[#]','payments.correct') WHERE id=1;
INSERT INTO app_metadata(key,value) VALUES ('owner_permissions_version','13');
