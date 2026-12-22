-- Contexto clinico previo da consulta (digitado pelo medico antes de gravar).
-- Idempotente: rodar no SQL Editor do Supabase (projeto flosgpmsofhmsduzwtsg).

ALTER TABLE "clinico"."Consulta"
  ADD COLUMN IF NOT EXISTS "contextoPaciente" TEXT;

-- Confirmacao
SELECT EXISTS (
  SELECT 1
  FROM information_schema.columns
  WHERE table_schema = 'clinico'
    AND table_name = 'Consulta'
    AND column_name = 'contextoPaciente'
) AS coluna_criada;
