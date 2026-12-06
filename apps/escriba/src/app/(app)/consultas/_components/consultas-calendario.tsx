'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CalendarDays, ChevronLeft, ChevronRight, FileAudio } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { StatusBadge } from '@/components/status-badge'
import { TIPO_CONSULTA_LABEL } from '@/lib/rotulos'
import { ExcluirConsultaBotao } from '@/components/excluir-consulta-botao'

export interface ConsultaResumo {
  id: string
  pacienteIniciais: string
  tipoConsulta: string
  status: string
  /** ISO string (serializado no servidor). */
  criadoEm: string
}

interface ConsultasCalendarioProps {
  consultas: ConsultaResumo[]
}

const DIAS_SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

function chaveDia(data: Date): string {
  return format(data, 'yyyy-MM-dd')
}

/**
 * Visão de agenda: mini-calendário à esquerda (dias com atendimento marcados)
 * e lista de consultas do dia selecionado à direita.
 */
export function ConsultasCalendario({ consultas }: ConsultasCalendarioProps) {
  const hoje = useMemo(() => new Date(), [])

  const porDia = useMemo(() => {
    const mapa = new Map<string, ConsultaResumo[]>()
    for (const c of consultas) {
      const chave = chaveDia(parseISO(c.criadoEm))
      const lista = mapa.get(chave)
      if (lista) {
        lista.push(c)
      } else {
        mapa.set(chave, [c])
      }
    }
    // Dentro do dia, mais cedo primeiro (a API devolve mais recente primeiro).
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
    }
    return mapa
  }, [consultas])

  const diaInicial = useMemo(() => {
    if (porDia.has(chaveDia(hoje)) || porDia.size === 0) return hoje
    // Sem atendimento hoje: abre no dia mais recente com consultas.
    const ultimaChave = [...porDia.keys()].sort().at(-1)
    return ultimaChave ? parseISO(ultimaChave) : hoje
  }, [porDia, hoje])

  const [diaSelecionado, setDiaSelecionado] = useState<Date>(diaInicial)
  const [mesVisivel, setMesVisivel] = useState<Date>(startOfMonth(diaInicial))

  const diasDoGrid = useMemo(
    () =>
      eachDayOfInterval({
        start: startOfWeek(startOfMonth(mesVisivel)),
        end: endOfWeek(endOfMonth(mesVisivel)),
      }),
    [mesVisivel],
  )

  const consultasDoDia = porDia.get(chaveDia(diaSelecionado)) ?? []

  const totalDoMes = useMemo(() => {
    let total = 0
    for (const [chave, lista] of porDia) {
      if (isSameMonth(parseISO(chave), mesVisivel)) total += lista.length
    }
    return total
  }, [porDia, mesVisivel])

  function selecionarDia(dia: Date) {
    setDiaSelecionado(dia)
    if (!isSameMonth(dia, mesVisivel)) setMesVisivel(startOfMonth(dia))
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* Calendário */}
      <div className="space-y-4">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setMesVisivel((m) => addMonths(m, -1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label="Mês anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <p className="text-sm font-semibold capitalize">
              {format(mesVisivel, 'MMMM yyyy', { locale: ptBR })}
            </p>
            <button
              type="button"
              onClick={() => setMesVisivel((m) => addMonths(m, 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label="Próximo mês"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] font-medium uppercase text-muted-foreground">
            {DIAS_SEMANA.map((d, i) => (
              <span key={i} className="py-1">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {diasDoGrid.map((dia) => {
              const doMes = isSameMonth(dia, mesVisivel)
              const selecionado = isSameDay(dia, diaSelecionado)
              const quantidade = porDia.get(chaveDia(dia))?.length ?? 0

              return (
                <button
                  key={dia.toISOString()}
                  type="button"
                  onClick={() => selecionarDia(dia)}
                  className={[
                    'relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-lg text-sm transition-colors',
                    selecionado
                      ? 'bg-primary font-semibold text-primary-foreground shadow-sm'
                      : isToday(dia)
                        ? 'font-semibold text-primary ring-1 ring-inset ring-primary/40 hover:bg-accent'
                        : doMes
                          ? 'text-foreground hover:bg-accent'
                          : 'text-muted-foreground/40 hover:bg-accent/50',
                  ].join(' ')}
                  aria-label={format(dia, "d 'de' MMMM", { locale: ptBR })}
                  aria-pressed={selecionado}
                >
                  <span className="leading-none">{format(dia, 'd')}</span>
                  {quantidade > 0 && (
                    <span
                      className={[
                        'absolute bottom-1 h-1 rounded-full',
                        quantidade >= 3 ? 'w-4' : quantidade === 2 ? 'w-3' : 'w-1.5',
                        selecionado ? 'bg-primary-foreground/80' : 'bg-primary',
                      ].join(' ')}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </Card>

        <Card className="flex items-center justify-between p-4 text-sm">
          <span className="text-muted-foreground">
            Consultas em {format(mesVisivel, 'MMMM', { locale: ptBR })}
          </span>
          <span className="font-semibold">{totalDoMes}</span>
        </Card>

        {!isSameDay(diaSelecionado, hoje) && (
          <button
            type="button"
            onClick={() => selecionarDia(hoje)}
            className="w-full rounded-lg border border-dashed px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            Voltar para hoje
          </button>
        )}
      </div>

      {/* Agenda do dia */}
      <div className="min-w-0 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold capitalize">
            {format(diaSelecionado, "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR })}
          </h2>
          {consultasDoDia.length > 0 && (
            <span className="ml-auto rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
              {consultasDoDia.length} {consultasDoDia.length === 1 ? 'atendimento' : 'atendimentos'}
            </span>
          )}
        </div>

        {consultasDoDia.length === 0 ? (
          <Card className="flex flex-col items-center justify-center gap-3 border-dashed py-14 text-center">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileAudio className="h-5 w-5" />
            </span>
            <div>
              <p className="font-medium">Nenhum atendimento neste dia</p>
              <p className="text-sm text-muted-foreground">
                Selecione um dia marcado no calendário para ver as consultas.
              </p>
            </div>
          </Card>
        ) : (
          <ul className="space-y-2">
            {consultasDoDia.map((c) => (
              <li key={c.id}>
                <Card className="flex items-center gap-3 p-3 transition-colors hover:bg-accent/50">
                  <span className="inline-flex h-9 min-w-[3.5rem] items-center justify-center rounded-lg bg-primary/10 px-2 text-sm font-semibold tabular-nums text-primary">
                    {format(parseISO(c.criadoEm), 'HH:mm')}
                  </span>
                  <Link
                    href={`/consultas/${c.id}`}
                    className="flex min-w-0 flex-1 items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{c.pacienteIniciais}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {TIPO_CONSULTA_LABEL[c.tipoConsulta] ?? c.tipoConsulta}
                      </p>
                    </div>
                    <StatusBadge status={c.status} />
                  </Link>
                  <ExcluirConsultaBotao consultaId={c.id} rotulo={c.pacienteIniciais} />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
