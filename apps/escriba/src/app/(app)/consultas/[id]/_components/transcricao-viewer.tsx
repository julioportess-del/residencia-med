'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Loader2, MessagesSquare } from 'lucide-react'

interface TurnoDialogo {
  falante: 'MEDICO' | 'PACIENTE' | 'OUTRO'
  texto: string
}

interface DialogoOrganizado {
  turnos: TurnoDialogo[]
  aviso?: string | null
}

const ROTULO_FALANTE: Record<TurnoDialogo['falante'], string> = {
  MEDICO: 'Médico',
  PACIENTE: 'Paciente',
  OUTRO: 'Outro',
}

const ESTILO_FALANTE: Record<TurnoDialogo['falante'], { badge: string; borda: string }> = {
  MEDICO: { badge: 'bg-primary/10 text-primary', borda: 'border-primary/30' },
  PACIENTE: { badge: 'bg-amber-500/10 text-amber-700', borda: 'border-amber-500/30' },
  OUTRO: { badge: 'bg-muted text-muted-foreground', borda: 'border-border' },
}

/**
 * Transcrição da consulta com RASTREABILIDADE: ao clicar em "Ver origem"
 * numa seção do prontuário, localiza o trecho da transcrição que melhor
 * corresponde ao achado (similaridade de termos, client-side, sem IA) e o
 * destaca. É correspondência APROXIMADA — apoio à conferência, não prova.
 */

export const EVENTO_LOCALIZAR_TRECHO = 'escriba:localizar-trecho'

function normalizar(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function tokens(s: string): Set<string> {
  return new Set(
    normalizar(s)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 5),
  )
}

/** Divide a transcrição em janelas de ~2 frases para pontuar. */
function janelas(texto: string): string[] {
  const frases = texto.split(/(?<=[.!?])\s+/)
  const resultado: string[] = []
  for (let i = 0; i < frases.length; i += 1) {
    resultado.push(frases.slice(i, i + 2).join(' '))
  }
  return resultado.filter((j) => j.trim().length > 20)
}

interface TranscricaoViewerProps {
  texto: string
  consultaId: string
  /** Diálogo já persistido (Transcricao.dialogo), se houver. */
  dialogoSalvo?: DialogoOrganizado | null
}

export function TranscricaoViewer({ texto, consultaId, dialogoSalvo }: TranscricaoViewerProps) {
  const [aberto, setAberto] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [trechoDestacado, setTrechoDestacado] = useState<string | null>(null)
  const [dialogo, setDialogo] = useState<DialogoOrganizado | null>(dialogoSalvo ?? null)
  const [visao, setVisao] = useState<'corrido' | 'falantes'>(dialogoSalvo ? 'falantes' : 'corrido')
  const [separando, setSeparando] = useState(false)
  const [erroDialogo, setErroDialogo] = useState<string | null>(null)
  const preRef = useRef<HTMLDivElement>(null)

  async function copiarTranscricao() {
    const conteudo =
      visao === 'falantes' && dialogo
        ? dialogo.turnos.map((t) => `${ROTULO_FALANTE[t.falante]}: ${t.texto}`).join('\n\n')
        : texto
    try {
      await navigator.clipboard.writeText(conteudo)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      // Clipboard indisponível: o texto segue visível para cópia manual.
    }
  }

  async function separarFalas() {
    if (dialogo) {
      setVisao('falantes')
      return
    }
    setSeparando(true)
    setErroDialogo(null)
    try {
      const res = await fetch(`/api/consultas/${consultaId}/dialogo`, { method: 'POST' })
      const json = (await res.json()) as {
        ok: boolean
        erro?: string
        dialogo?: DialogoOrganizado
      }
      if (!json.ok || !json.dialogo) {
        setErroDialogo(json.erro ?? 'Não foi possível separar as falas agora.')
        return
      }
      setDialogo(json.dialogo)
      setVisao('falantes')
      setAberto(true)
    } catch {
      setErroDialogo('Falha de rede ao separar as falas. Tente novamente.')
    } finally {
      setSeparando(false)
    }
  }

  useEffect(() => {
    function aoLocalizar(e: Event) {
      const alvo = (e as CustomEvent<{ texto: string }>).detail?.texto
      if (!alvo) return
      const alvoTokens = tokens(alvo)
      if (alvoTokens.size === 0) return

      let melhor: { janela: string; pontos: number } | null = null
      for (const j of janelas(texto)) {
        const jt = tokens(j)
        let pontos = 0
        for (const t of alvoTokens) if (jt.has(t)) pontos++
        if (!melhor || pontos > melhor.pontos) melhor = { janela: j, pontos }
      }
      setAberto(true)
      setVisao('corrido') // o destaque aproximado vive no texto corrido (fonte fiel)
      setTrechoDestacado(melhor && melhor.pontos > 0 ? melhor.janela : null)
      setTimeout(() => {
        preRef.current?.querySelector('mark')?.scrollIntoView({ block: 'center' })
        preRef.current?.closest('details')?.scrollIntoView({ block: 'nearest' })
      }, 80)
    }
    window.addEventListener(EVENTO_LOCALIZAR_TRECHO, aoLocalizar)
    return () => window.removeEventListener(EVENTO_LOCALIZAR_TRECHO, aoLocalizar)
  }, [texto])

  const partes =
    trechoDestacado && texto.includes(trechoDestacado) ? texto.split(trechoDestacado) : null

  return (
    <details open={aberto} onToggle={(e) => setAberto((e.target as HTMLDetailsElement).open)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className={`text-[10px] transition-transform ${aberto ? 'rotate-90' : ''}`}
        >
          ▶
        </span>
        <span>Ver transcrição da consulta ({texto.length.toLocaleString('pt-BR')} caracteres)</span>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void separarFalas()
          }}
          disabled={separando}
          className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
          aria-label="Separar falas de médico e paciente"
        >
          {separando ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Separando…
            </>
          ) : (
            <>
              <MessagesSquare className="h-3.5 w-3.5" />
              Separar falas
            </>
          )}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void copiarTranscricao()
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Copiar transcrição na íntegra"
        >
          {copiado ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              Copiado
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copiar
            </>
          )}
        </button>
      </summary>
      {erroDialogo ? <p className="mt-2 text-xs text-destructive">{erroDialogo}</p> : null}
      {trechoDestacado ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Trecho destacado por correspondência aproximada de termos — confira o contexto completo.
        </p>
      ) : null}

      {dialogo ? (
        <div className="mt-3 inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setVisao('falantes')}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              visao === 'falantes'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Por falante
          </button>
          <button
            type="button"
            onClick={() => setVisao('corrido')}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              visao === 'corrido'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Texto corrido
          </button>
        </div>
      ) : null}

      {visao === 'falantes' && dialogo ? (
        <div className="mt-3 max-h-96 space-y-2 overflow-y-auto rounded-lg bg-muted/50 p-3">
          <p className="text-[11px] text-muted-foreground">
            Separação aproximada por IA a partir do conteúdo — o texto corrido é a fonte fiel.
            {dialogo.aviso ? ` ${dialogo.aviso}` : ''}
          </p>
          {dialogo.turnos.map((t, i) => (
            <div
              key={i}
              className={`rounded-lg border-l-2 bg-card p-2.5 ${ESTILO_FALANTE[t.falante].borda}`}
            >
              <span
                className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ESTILO_FALANTE[t.falante].badge}`}
              >
                {ROTULO_FALANTE[t.falante]}
              </span>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/80">
                {t.texto}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div
          ref={preRef}
          className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground"
        >
          {partes ? (
            <>
              {partes[0]}
              <mark className="rounded bg-primary/25 px-0.5 text-foreground">
                {trechoDestacado}
              </mark>
              {partes.slice(1).join(trechoDestacado ?? '')}
            </>
          ) : (
            texto
          )}
        </div>
      )}
    </details>
  )
}
