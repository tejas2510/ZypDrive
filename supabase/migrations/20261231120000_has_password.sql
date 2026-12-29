-- Whether the signed-in person has a password. Someone who joined with Google may have set one later, and their login
-- details do not show it.
CREATE FUNCTION public.has_password()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT u.encrypted_password <> '' FROM auth.users u WHERE u.id = (SELECT auth.uid())), false);
$$;
REVOKE ALL ON FUNCTION public.has_password() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_password() TO authenticated;
