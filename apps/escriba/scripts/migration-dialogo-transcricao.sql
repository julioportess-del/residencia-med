-- Migração: coluna "dialogo" na Transcricao — turnos MÉDICO × PACIENTE
-- separados por IA (JSON {turnos:[{falante,texto}],aviso}). Cache persistente
-- da separação; o campo "texto" segue sendo a fonte fiel.
-- Rodar UMA vez no SQL Editor do Supabase. Re-executável (guardas).

ALTER TABLE "clinico"."Transcricao"
  ADD COLUMN IF NOT EXISTS "dialogo" JSONB;

SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema='clinico' AND table_name='Transcricao' AND column_name='dialogo'
) AS migracao_ok;
