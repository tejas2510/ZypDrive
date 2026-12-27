-- Lovable added this column through drizzle/, so it was missing from this folder.
ALTER TABLE public.kyc_verifications ADD COLUMN IF NOT EXISTS reason text;
