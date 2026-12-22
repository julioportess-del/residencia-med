'use client'

import { useEffect, useMemo, useState } from 'react'
import { Baby, Check, ClipboardCopy } from 'lucide-react'
import { Button } from '@residencia-med/ui'
import { renderizarNotaAtendimento } from '@residencia-med/ai/clinico/render'
import type { EstruturaClinica } from '@residencia-med/ai/clinico'

/**
 * Chave do sessionStorage onde a aba Pediatria publica a receita CALCULADA
 * e confirmada pelo médico. A Nota injeta essas linhas no lugar da
 * prescrição ditada — dose auditável vence dose de fala.
 */
export function chaveReceitaPediatrica(consultaId: string): string {
  return `escriba:receita-ped:${consultaId}`
}

export const EVENTO_RECEITA_PEDIATRICA = 'escriba:receita-ped'

function lerReceitaPediatrica(consultaId: string): string[] {
  try {
    const bruto = sessionStorage.getItem(chaveReceitaPediatrica(consultaId))
    if (!bruto) return []
    const parsed: unknown = JSON.parse(bruto)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
  } catch {
    return []
  }
}

interface NotaAtendimentoProps {
  consultaId: string
  estrutura: EstruturaClinica
}

/**
 * Nota de Atendimento — o documento único da consulta, pronto para copiar
 * e colar no prontuário do sistema que o médico usa (UBS, Amil, Feegow…).
 */
export function NotaAtendimento({ consultaId, estrutura }: NotaAtendimentoProps) {
  const [receitaPed, setReceitaPed] = useState<string[]>([])
  const [copiado, setCopiado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    setReceitaPed(lerReceitaPediatrica(consultaId))
    const atualizar = () => setReceitaPed(lerReceitaPediatrica(consultaId))
    window.addEventListener(EVENTO_RECEITA_PEDIATRICA, atualizar)
    return () => window.removeEventListener(EVENTO_RECEITA_PEDIATRICA, atualizar)
  }, [consultaId])

  const nota = useMemo(
    () =>
      renderizarNotaAtendimento(estrutura, {
        prescricaoPediatrica: receitaPed.length ? receitaPed : undefined,
      }),
    [estrutura, receitaPed],
  )

  async function copiar() {
    try {
      await navigator.clipboard.writeText(nota)
      setCopiado(true)
      setErro(null)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      setErro('Não foi possível copiar. Selecione e copie manualmente.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={copiar}>
          {copiado ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
          {copiado ? 'Copiado' : 'Copiar atendimento completo'}
        </Button>
        {receitaPed.length ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Baby className="h-3.5 w-3.5" />
            Prescrição pediátrica calculada incluída
          </span>
        ) : null}
      </div>

      <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-4 font-sans text-sm leading-relaxed text-foreground">
        {nota}
      </pre>

      {erro ? (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Documento gerado por IA a partir da transcrição — revise antes de colar no prontuário.
        Hipóteses, CID e condutas são sugestões; a prescrição pediátrica calculada vem da aba
        Pediatria já revisada por você.
      </p>
    </div>
  )
}
