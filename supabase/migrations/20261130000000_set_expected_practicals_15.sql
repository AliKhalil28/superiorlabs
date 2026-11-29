-- ==============================================================================
-- Update institutional expected practicals limit per subject from 10 to 15
-- ==============================================================================

ALTER TABLE public.subjects
    ALTER COLUMN expected_practicals SET DEFAULT 15;

UPDATE public.subjects
SET expected_practicals = 15,
    updated_at = now()
WHERE expected_practicals = 10;
