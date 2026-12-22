'use client'

import { useCallback, useMemo, useState } from 'react'
import type {
  ApresentacaoMedicamento,
  CondutaPediatrica,
  DadosPediatricos,
  EsquemaPosologico,
  FontesPediatricas,
  OrigensDados,
  ResultadoCalculoDose,
  ResultadoBulario,
} from '@residencia-med/ai/clinico'
import { Button } from '@residencia-med/ui'
import { chaveReceitaPediatrica, EVENTO_RECEITA_PEDIATRICA } from './nota-atendimento'

/**
 * Painel Pediatria — fluxo: extrair dados → revisão médica (origem
 * transcrição × confirmado) → pesquisar conduta (fontes reais) → rascunho de
 * receita com cálculo auditável → orientações aos responsáveis.
 *
 * Regras de segurança implementadas aqui:
 * - Alterar peso/esquema/apresentação INVALIDA cálculo e aprovação da linha.
 * - Urgência bloqueante desabilita a finalização da receita ambulatorial.
 * - Linha sem fonte verificada é marcada como edição manual na receita.
 */

interface PediatriaPainelProps {
  consultaId: string
}

type RespostaApi<T> = ({ ok: true } & T) | { ok: false; erro: string }

interface LinhaReceita {
  dcb: string
  indicacao: string
  esquema: EsquemaPosologico
  apresentacao: ApresentacaoMedicamento
  fonteLabel: string
  fonteVerificada: boolean
  offLabel: boolean
  calculo: ResultadoCalculoDose | null
  calculadoComVersao: number | null
  aprovada: boolean
  bulario: ResultadoBulario | null
}

const CAMPOS_ROTULO: Record<string, string> = {
  idade: 'Idade',
  pesoKg: 'Peso (kg)',
  dataAfericaoPeso: 'Aferição do peso',
  alergias: 'Alergias',
  medicacoesEmUso: 'Medicações em uso',
  comorbidades: 'Comorbidades',
  duracaoSintomas: 'Duração dos sintomas',
  sinaisVitais: 'Sinais vitais',
  achadosExame: 'Achados do exame',
  prematuridade: 'Prematuridade',
}

export function PediatriaPainel({ consultaId }: PediatriaPainelProps) {
  const [dados, setDados] = useState<DadosPediatricos | null>(null)
  const [origens, setOrigens] = useState<OrigensDados>({})
  const [dadosVersao, setDadosVersao] = useState(0)
  const [fontes, setFontes] = useState<FontesPediatricas | null>(null)
  const [conduta, setConduta] = useState<CondutaPediatrica | null>(null)
  const [bloqueiaReceita, setBloqueiaReceita] = useState(false)
  const [linhas, setLinhas] = useState<LinhaReceita[]>([])
  const [orientacoes, setOrientacoes] = useState<string | null>(null)
  const [carregando, setCarregando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [confirmado, setConfirmado] = useState(false)
  const [copiadoReceita, setCopiadoReceita] = useState(false)

  const api = useCallback(
    async <T,>(corpo: Record<string, unknown>, rotulo: string): Promise<T | null> => {
      setErro(null)
      setCarregando(rotulo)
      try {
        const resp = await fetch(`/api/consultas/${consultaId}/pediatria`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(corpo),
        })
        const json = (await resp.json()) as RespostaApi<T>
        if (!json.ok) {
          setErro(json.erro)
          return null
        }
        return json as T
      } catch {
        setErro('Falha de conexão — tente novamente.')
        return null
      } finally {
        setCarregando(null)
      }
    },
    [consultaId],
  )

  // Qualquer edição de dados: marca origem MEDICO e invalida cálculos.
  function editarDados(campo: keyof DadosPediatricos, novo: Partial<DadosPediatricos>) {
    setDados((d) => (d ? { ...d, ...novo } : d))
    setOrigens((o) => ({ ...o, [campo]: 'MEDICO' }))
    setDadosVersao((v) => v + 1)
    setLinhas((ls) => ls.map((l) => ({ ...l, aprovada: false })))
    setConfirmado(false)
  }

  async function extrair() {
    const r = await api<{ dados: DadosPediatricos }>({ etapa: 'extrair' }, 'extrair')
    if (!r) return
    setDados(r.dados)
    const o: OrigensDados = {}
    for (const k of Object.keys(CAMPOS_ROTULO)) o[k as keyof DadosPediatricos] = 'TRANSCRICAO'
    setOrigens(o)
    setDadosVersao((v) => v + 1)
    setConduta(null)
    setLinhas([])
    setOrientacoes(null)
  }

  async function pesquisarConduta() {
    if (!dados) return
    const confirmados = Object.entries(origens)
      .filter(([, v]) => v === 'MEDICO')
      .map(([k]) => CAMPOS_ROTULO[k] ?? k)
    const rf = await api<{ fontes: FontesPediatricas }>({ etapa: 'preparar', dados }, 'fontes')
    if (!rf) return
    setFontes(rf.fontes)
    const rc = await api<{ conduta: CondutaPediatrica; bloqueiaReceitaAmbulatorial: boolean }>(
      { etapa: 'conduta', dados, fontes: rf.fontes, camposConfirmados: confirmados },
      'conduta',
    )
    if (!rc) return
    setConduta(rc.conduta)
    setBloqueiaReceita(rc.bloqueiaReceitaAmbulatorial)
    setLinhas([])
    setOrientacoes(null)
  }

  function gerarRascunhoReceita() {
    if (!conduta) return
    setLinhas(
      conduta.tratamentos.map((t) => ({
        dcb: t.dcb,
        indicacao: t.indicacao,
        esquema: t.esquema,
        apresentacao: {
          descricao: t.apresentacaoSugerida ?? '',
          forma: 'LIQUIDO',
          concentracaoMgPorMl: null,
          mgPorUnidade: null,
          componenteCalculo: null,
          confirmada: false,
        },
        fonteLabel: `${t.fonte.instituicao} — ${t.fonte.titulo}${t.fonte.anoOuVersao ? ` (${t.fonte.anoOuVersao})` : ''}${t.fonte.secao ? `, ${t.fonte.secao}` : ''}`,
        fonteVerificada: t.fonteVerificada,
        offLabel: t.offLabel.eh,
        calculo: null,
        calculadoComVersao: null,
        aprovada: false,
        bulario: null,
      })),
    )
    setConfirmado(false)
  }

  function editarLinha(i: number, patch: Partial<LinhaReceita>) {
    setLinhas((ls) =>
      ls.map((l, n) =>
        n === i ? { ...l, ...patch, calculo: null, calculadoComVersao: null, aprovada: false } : l,
      ),
    )
    setConfirmado(false)
  }

  async function calcularLinha(i: number) {
    const l = linhas[i]
    if (!l || !dados) return
    const r = await api<{ resultado: ResultadoCalculoDose }>(
      {
        etapa: 'calcular',
        calculo: { pesoKg: dados.pesoKg ?? null, esquema: l.esquema, apresentacao: l.apresentacao },
      },
      `calc-${i}`,
    )
    if (!r) return
    setLinhas((ls) =>
      ls.map((x, n) =>
        n === i
          ? { ...x, calculo: r.resultado, calculadoComVersao: dadosVersao, aprovada: false }
          : x,
      ),
    )
  }

  async function conferirBulario(i: number) {
    const l = linhas[i]
    if (!l) return
    const r = await api<{ bulario: ResultadoBulario }>(
      { etapa: 'bulario', termoBulario: l.dcb },
      `bul-${i}`,
    )
    if (!r) return
    setLinhas((ls) => ls.map((x, n) => (n === i ? { ...x, bulario: r.bulario } : x)))
  }

  function textoLinha(l: LinhaReceita): string {
    const c = l.calculo
    const partes = [
      `${l.dcb}${l.apresentacao.descricao ? ` — ${l.apresentacao.descricao}` : ''}`,
      c?.doseMgPorTomada != null
        ? `${String(c.doseMgPorTomada).replace('.', ',')} mg por tomada${c.volumeMlPorTomada != null ? ` (${String(c.volumeMlPorTomada).replace('.', ',')} mL)` : ''}`
        : null,
      `via ${l.esquema.via}, ${l.esquema.tomadasPorDia}x/dia por ${l.esquema.duracaoDias} dia(s)`,
      c?.quantidadeTotal ? `Quantidade: ${c.quantidadeTotal}` : null,
      l.fonteVerificada ? null : '[origem manual — fonte não verificada pelo sistema]',
    ].filter(Boolean)
    return partes.join(' · ')
  }

  const linhasAprovadas = linhas.filter((l) => l.aprovada)
  const receitaPronta =
    linhas.length > 0 &&
    linhas.every((l) => l.aprovada) &&
    !bloqueiaReceita &&
    linhas.every((l) => l.calculo?.ok && l.calculadoComVersao === dadosVersao)

  async function confirmarECopiar() {
    const texto = `RECEITUÁRIO (rascunho revisado)\n\n${linhasAprovadas
      .map((l, n) => `${n + 1}. ${textoLinha(l)}\n   Fonte: ${l.fonteLabel}`)
      .join('\n\n')}`
    await navigator.clipboard.writeText(texto)
    // Publica as linhas calculadas para a aba "Nota de atendimento" incluir
    // a prescrição auditável no documento único (sessionStorage: nunca persiste
    // no servidor; morre com a aba — LGPD).
    try {
      sessionStorage.setItem(
        chaveReceitaPediatrica(consultaId),
        JSON.stringify(linhasAprovadas.map(textoLinha)),
      )
      window.dispatchEvent(new Event(EVENTO_RECEITA_PEDIATRICA))
    } catch {
      // sessionStorage indisponível (modo restrito) — a nota segue sem a receita.
    }
    await api({ etapa: 'exportar' }, 'exportar')
    setCopiadoReceita(true)
    setTimeout(() => setCopiadoReceita(false), 2500)
  }

  async function gerarOrientacoes() {
    if (!dados || !conduta) return
    const r = await api<{ texto: string }>(
      {
        etapa: 'orientacoes',
        dados,
        conduta,
        itensReceita: linhasAprovadas.map(textoLinha),
      },
      'orientacoes',
    )
    if (r) setOrientacoes(r.texto)
  }

  const pendencias = useMemo(() => {
    if (!dados) return []
    const p: string[] = []
    if (dados.pesoKg == null) p.push('Peso não informado — necessário para calcular doses.')
    if (dados.alergias == null) p.push('Alergias NÃO INFORMADAS (diferente de "sem alergias").')
    if (dados.idade.dias == null && dados.idade.meses == null && dados.idade.anos == null) {
      p.push('Idade não identificada.')
    }
    return p
  }, [dados])

  return (
    <div className="space-y-5">
      {erro ? (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {erro}
        </div>
      ) : null}

      {!dados ? (
        <div className="space-y-2 rounded-lg border border-border p-4">
          <p className="text-sm text-muted-foreground">
            Extraia da transcrição os dados que mudam decisão em pediatria (idade, peso, alergias,
            sinais vitais…) e revise antes de qualquer sugestão.
          </p>
          <Button onClick={() => void extrair()} disabled={carregando !== null}>
            {carregando === 'extrair' ? 'Extraindo…' : 'Carregar dados pediátricos'}
          </Button>
        </div>
      ) : (
        <RevisaoDados dados={dados} origens={origens} onEditar={editarDados} />
      )}

      {pendencias.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-medium">Pendências</p>
          <ul className="mt-1 list-disc pl-5">
            {pendencias.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {dados ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void pesquisarConduta()} disabled={carregando !== null}>
            {carregando === 'fontes' || carregando === 'conduta'
              ? 'Pesquisando…'
              : 'Pesquisar conduta'}
          </Button>
          <Button
            variant="outline"
            onClick={gerarRascunhoReceita}
            disabled={!conduta || conduta.tratamentos.length === 0}
            title={!conduta ? 'Pesquise a conduta primeiro' : undefined}
          >
            Gerar rascunho de receita
          </Button>
          <Button
            variant="outline"
            onClick={() => void gerarOrientacoes()}
            disabled={!conduta || carregando !== null}
            title={!conduta ? 'Pesquise a conduta primeiro' : undefined}
          >
            {carregando === 'orientacoes' ? 'Gerando…' : 'Gerar orientações aos responsáveis'}
          </Button>
        </div>
      ) : null}

      {conduta ? <CondutaView conduta={conduta} fontes={fontes} /> : null}

      {bloqueiaReceita && linhas.length > 0 ? (
        <div className="rounded-lg border border-red-400 bg-red-50 p-3 text-sm font-medium text-red-800">
          ⛔ Encaminhamento prioritário indicado — a finalização da receita ambulatorial gerada pelo
          sistema está bloqueada. Pesquisa, registro clínico e orientações continuam disponíveis.
        </div>
      ) : null}

      {conduta && linhas.length === 0 && conduta.tratamentos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Conduta sem medicamento: suporte e observação. Gere as orientações aos responsáveis.
        </p>
      ) : null}

      {linhas.map((l, i) => (
        <LinhaReceitaView
          key={`${l.dcb}-${i}`}
          linha={l}
          indice={i}
          pesoKg={dados?.pesoKg ?? null}
          desatualizada={l.calculadoComVersao != null && l.calculadoComVersao !== dadosVersao}
          bloqueadaPorUrgencia={bloqueiaReceita}
          carregando={carregando}
          onEditar={editarLinha}
          onCalcular={(n) => void calcularLinha(n)}
          onBulario={(n) => void conferirBulario(n)}
          onAprovar={(n, v) =>
            setLinhas((ls) => ls.map((x, m) => (m === n ? { ...x, aprovada: v } : x)))
          }
        />
      ))}

      {linhas.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-border p-4">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmado}
              onChange={(e) => setConfirmado(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Revisei dados, doses, memória de cálculo e fontes, e confirmo este rascunho de
              receita.
            </span>
          </label>
          <Button
            onClick={() => void confirmarECopiar()}
            disabled={!receitaPronta || !confirmado}
            title={
              !receitaPronta
                ? 'Todas as linhas precisam estar calculadas (atualizadas), sem bloqueios e aprovadas.'
                : undefined
            }
          >
            {copiadoReceita ? '✓ Receita copiada' : 'Confirmar e copiar receita'}
          </Button>
        </div>
      ) : null}

      {orientacoes ? (
        <div className="space-y-2 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">Orientações aos responsáveis</h4>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigator.clipboard.writeText(orientacoes)}
            >
              Copiar
            </Button>
          </div>
          <pre className="whitespace-pre-wrap text-sm text-foreground">{orientacoes}</pre>
        </div>
      ) : null}
    </div>
  )
}

// ─── Revisão dos dados extraídos ───

function Badge({ origem }: { origem: 'TRANSCRICAO' | 'MEDICO' | undefined }) {
  if (origem === 'MEDICO') {
    return (
      <span className="rounded bg-emerald-100 px-1.5 text-[10px] text-emerald-700">confirmado</span>
    )
  }
  return <span className="rounded bg-slate-100 px-1.5 text-[10px] text-slate-600">transcrição</span>
}

function RevisaoDados({
  dados,
  origens,
  onEditar,
}: {
  dados: DadosPediatricos
  origens: OrigensDados
  onEditar: (campo: keyof DadosPediatricos, novo: Partial<DadosPediatricos>) => void
}) {
  const alergiasTexto =
    dados.alergias == null
      ? ''
      : dados.alergias
          .map((a) => (a.reacao ? `${a.substancia} — ${a.reacao}` : a.substancia))
          .join('\n')

  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <h4 className="text-sm font-semibold">Dados do caso — revise antes de usar</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoTexto
          rotulo="Idade (como dita)"
          origem={origens.idade}
          valor={dados.idade.texto ?? ''}
          onChange={(v) => onEditar('idade', { idade: { ...dados.idade, texto: v || null } })}
        />
        <div className="grid grid-cols-3 gap-2">
          <CampoNumero
            rotulo="Dias"
            valor={dados.idade.dias}
            onChange={(v) => onEditar('idade', { idade: { ...dados.idade, dias: v } })}
          />
          <CampoNumero
            rotulo="Meses"
            valor={dados.idade.meses}
            onChange={(v) => onEditar('idade', { idade: { ...dados.idade, meses: v } })}
          />
          <CampoNumero
            rotulo="Anos"
            valor={dados.idade.anos}
            onChange={(v) => onEditar('idade', { idade: { ...dados.idade, anos: v } })}
          />
        </div>
        <CampoNumero
          rotulo="Peso (kg)"
          origem={origens.pesoKg}
          valor={dados.pesoKg}
          passo="0.01"
          onChange={(v) => onEditar('pesoKg', { pesoKg: v })}
        />
        <CampoTexto
          rotulo="Peso aferido em"
          origem={origens.dataAfericaoPeso}
          valor={dados.dataAfericaoPeso ?? ''}
          onChange={(v) => onEditar('dataAfericaoPeso', { dataAfericaoPeso: v || null })}
        />
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          Alergias <Badge origem={origens.alergias} />
        </div>
        <div className="flex gap-3 text-xs">
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={dados.alergias == null}
              onChange={() => onEditar('alergias', { alergias: null })}
            />
            Não informadas
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={dados.alergias != null && dados.alergias.length === 0}
              onChange={() => onEditar('alergias', { alergias: [] })}
            />
            Confirmado: sem alergias
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={dados.alergias != null && dados.alergias.length > 0}
              onChange={() =>
                onEditar('alergias', {
                  alergias: dados.alergias?.length ? dados.alergias : [{ substancia: '' }],
                })
              }
            />
            Com alergias
          </label>
        </div>
        {dados.alergias != null && dados.alergias.length > 0 ? (
          <textarea
            className="min-h-16 w-full rounded-md border border-border bg-background p-2 text-sm"
            placeholder={'Uma por linha: substância — reação\nEx.: amoxicilina — urticária'}
            value={alergiasTexto}
            onChange={(e) =>
              onEditar('alergias', {
                alergias: e.target.value
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((l) => {
                    const [substancia, reacao] = l.split('—').map((s) => s.trim())
                    return { substancia: substancia ?? l, reacao: reacao || null }
                  }),
              })
            }
          />
        ) : null}
      </div>

      <CampoLista
        rotulo="Medicações em uso"
        origem={origens.medicacoesEmUso}
        itens={dados.medicacoesEmUso}
        onChange={(v) => onEditar('medicacoesEmUso', { medicacoesEmUso: v })}
      />
      <CampoLista
        rotulo="Comorbidades"
        origem={origens.comorbidades}
        itens={dados.comorbidades}
        onChange={(v) => onEditar('comorbidades', { comorbidades: v })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoTexto
          rotulo="Duração dos sintomas"
          origem={origens.duracaoSintomas}
          valor={dados.duracaoSintomas ?? ''}
          onChange={(v) => onEditar('duracaoSintomas', { duracaoSintomas: v || null })}
        />
        <CampoTexto
          rotulo="Sinais vitais"
          origem={origens.sinaisVitais}
          valor={dados.sinaisVitais ?? ''}
          onChange={(v) => onEditar('sinaisVitais', { sinaisVitais: v || null })}
        />
      </div>
      <CampoTexto
        rotulo="Achados do exame"
        origem={origens.achadosExame}
        valor={dados.achadosExame ?? ''}
        onChange={(v) => onEditar('achadosExame', { achadosExame: v || null })}
        area
      />
    </div>
  )
}

function CampoTexto({
  rotulo,
  valor,
  onChange,
  origem,
  area,
}: {
  rotulo: string
  valor: string
  onChange: (v: string) => void
  origem?: 'TRANSCRICAO' | 'MEDICO'
  area?: boolean
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {rotulo} {origem ? <Badge origem={origem} /> : null}
      </div>
      {area ? (
        <textarea
          className="min-h-16 w-full rounded-md border border-border bg-background p-2 text-sm"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  )
}

function CampoNumero({
  rotulo,
  valor,
  onChange,
  origem,
  passo,
}: {
  rotulo: string
  valor: number | null | undefined
  onChange: (v: number | null) => void
  origem?: 'TRANSCRICAO' | 'MEDICO'
  passo?: string
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {rotulo} {origem ? <Badge origem={origem} /> : null}
      </div>
      <input
        type="number"
        step={passo ?? '1'}
        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
        value={valor ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </div>
  )
}

function CampoLista({
  rotulo,
  itens,
  onChange,
  origem,
}: {
  rotulo: string
  itens: string[] | null | undefined
  onChange: (v: string[] | null) => void
  origem?: 'TRANSCRICAO' | 'MEDICO'
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {rotulo} {origem ? <Badge origem={origem} /> : null}
        {itens == null ? <span className="text-[10px] text-amber-700">não informado</span> : null}
      </div>
      <textarea
        className="min-h-12 w-full rounded-md border border-border bg-background p-2 text-sm"
        placeholder="Um item por linha (vazio = não informado)"
        value={(itens ?? []).join('\n')}
        onChange={(e) => {
          const ls = e.target.value
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
          onChange(ls.length > 0 ? ls : e.target.value.trim() === '' ? null : [])
        }}
      />
    </div>
  )
}

// ─── Conduta ───

function CondutaView({
  conduta,
  fontes,
}: {
  conduta: CondutaPediatrica
  fontes: FontesPediatricas | null
}) {
  const c = conduta
  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      {c.alertas.length > 0 ? (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">⚠️ Alertas</p>
          <ul className="mt-1 list-disc pl-5">
            {c.alertas.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Secao titulo="1. Resumo do caso">
        {c.resumoCaso.confirmados.length > 0 ? (
          <ul className="list-disc pl-5">
            {c.resumoCaso.confirmados.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : null}
        {c.resumoCaso.pendencias.length > 0 ? (
          <p className="mt-1 text-amber-700">Pendências: {c.resumoCaso.pendencias.join('; ')}</p>
        ) : null}
      </Secao>

      <Secao titulo="2. Hipótese e diferenciais">
        <p>
          <strong>{c.hipotese.principal.nome}</strong>
          {c.hipotese.principal.achados.length > 0
            ? ` — ${c.hipotese.principal.achados.join('; ')}`
            : ''}
        </p>
        {c.hipotese.diferenciais.map((d) => (
          <p key={d.nome} className="text-muted-foreground">
            {d.nome}: {d.mudaConduta}
            {d.achados.length > 0 ? ` (${d.achados.join('; ')})` : ''}
          </p>
        ))}
      </Secao>

      <Secao titulo="3. Conduta proposta">
        {c.conduta.urgencia.nivel !== 'AMBULATORIAL' ? (
          <p
            className={
              c.conduta.urgencia.nivel === 'URGENTE'
                ? 'font-semibold text-red-700'
                : 'text-amber-700'
            }
          >
            {c.conduta.urgencia.nivel === 'URGENTE' ? '🚨 URGENTE' : 'Atenção'}:{' '}
            {c.conduta.urgencia.motivo ?? ''}
          </p>
        ) : null}
        {c.conduta.encaminhamento ? <p>Encaminhamento: {c.conduta.encaminhamento}</p> : null}
        {c.conduta.medidasSuporte.length > 0 ? (
          <ul className="list-disc pl-5">
            {c.conduta.medidasSuporte.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        ) : null}
        {c.conduta.exames.map((e) => (
          <p key={e.nome} className="text-muted-foreground">
            Exame: {e.nome} — {e.justificativa}
          </p>
        ))}
      </Secao>

      {c.tratamentos.length > 0 ? (
        <Secao titulo="4. Tratamento sugerido (esquemas documentados — cálculo na receita)">
          {c.tratamentos.map((t) => (
            <div key={t.dcb} className="rounded border border-border p-2">
              <p>
                <strong>{t.dcb}</strong> — {t.indicacao}
                {t.offLabel.eh ? (
                  <span className="ml-2 rounded bg-purple-100 px-1.5 text-[10px] text-purple-700">
                    off-label{t.offLabel.evidencia ? ` — ${t.offLabel.evidencia}` : ''}
                  </span>
                ) : null}
              </p>
              <p className="text-muted-foreground">Esquema: {t.esquema.esquemaOriginal}</p>
              <p className="text-xs">
                Fonte: {t.fonte.instituicao} — {t.fonte.titulo}
                {t.fonte.anoOuVersao ? ` (${t.fonte.anoOuVersao})` : ''}
                {t.fonte.secao ? `, ${t.fonte.secao}` : ''}{' '}
                {t.fonte.indiceEvidencia != null &&
                fontes?.evidencias[t.fonte.indiceEvidencia - 1] ? (
                  <a
                    className="text-primary underline"
                    href={fontes.evidencias[t.fonte.indiceEvidencia - 1]?.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    link ↗
                  </a>
                ) : (
                  <span className="rounded bg-amber-100 px-1.5 text-[10px] text-amber-700">
                    fonte não verificada pelo sistema
                  </span>
                )}
              </p>
              {t.alternativas.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Alternativas: {t.alternativas.join('; ')}
                </p>
              ) : null}
            </div>
          ))}
        </Secao>
      ) : (
        <Secao titulo="4. Tratamento">
          <p className="text-muted-foreground">
            Sem medicamento indicado — conduta de suporte e observação.
          </p>
        </Secao>
      )}

      <Secao titulo="5. Reavaliação e sinais de alarme">
        <p>Reavaliar: {c.reavaliacao.prazo}</p>
        {c.reavaliacao.sinaisAlarme.length > 0 ? (
          <ul className="list-disc pl-5">
            {c.reavaliacao.sinaisAlarme.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        ) : null}
      </Secao>

      {c.divergencias.length > 0 ? (
        <Secao titulo="Divergências entre fontes — valide antes de aplicar">
          {c.divergencias.map((d) => (
            <div key={d.tema} className="rounded border border-amber-200 bg-amber-50 p-2">
              <p className="font-medium">{d.tema}</p>
              {d.opcoes.map((o) => (
                <p key={o.fonte} className="text-muted-foreground">
                  {o.fonte}: {o.recomendacao}
                </p>
              ))}
              {d.contexto ? <p className="text-xs">{d.contexto}</p> : null}
            </div>
          ))}
        </Secao>
      ) : null}

      {fontes ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">
            Fontes oficiais para esta busca ({fontes.fontesOficiais.length}) · evidências reais (
            {fontes.evidencias.length})
          </summary>
          <ul className="mt-1 space-y-0.5">
            {fontes.fontesOficiais.map((f) => (
              <li key={f.sigla}>
                <a className="text-primary underline" href={f.url} target="_blank" rel="noreferrer">
                  {f.sigla}
                </a>{' '}
                — {f.escopo}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 text-sm">
      <h5 className="font-semibold">{titulo}</h5>
      {children}
    </div>
  )
}

// ─── Linha da receita ───

function LinhaReceitaView({
  linha,
  indice,
  pesoKg,
  desatualizada,
  bloqueadaPorUrgencia,
  carregando,
  onEditar,
  onCalcular,
  onBulario,
  onAprovar,
}: {
  linha: LinhaReceita
  indice: number
  pesoKg: number | null
  desatualizada: boolean
  bloqueadaPorUrgencia: boolean
  carregando: string | null
  onEditar: (i: number, patch: Partial<LinhaReceita>) => void
  onCalcular: (i: number) => void
  onBulario: (i: number) => void
  onAprovar: (i: number, v: boolean) => void
}) {
  const l = linha
  const c = l.calculo
  const podeAprovar = c?.ok === true && !desatualizada && !bloqueadaPorUrgencia && pesoKg != null

  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">
          {indice + 1}. {l.dcb}{' '}
          <span className="font-normal text-muted-foreground">— {l.indicacao}</span>
        </h4>
        {!l.fonteVerificada ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700">
            fonte não verificada — origem manual
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Esquema da fonte: {l.esquema.esquemaOriginal} · {l.fonteLabel}
      </p>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs">
          Tipo
          <select
            className="mt-0.5 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
            value={l.esquema.tipo}
            onChange={(e) =>
              onEditar(indice, {
                esquema: { ...l.esquema, tipo: e.target.value as EsquemaPosologico['tipo'] },
              })
            }
          >
            <option value="MG_KG_DIA">mg/kg/DIA (divide pelas tomadas)</option>
            <option value="MG_KG_DOSE">mg/kg/DOSE (por tomada)</option>
            <option value="DOSE_FIXA">dose fixa (mg por tomada)</option>
          </select>
        </label>
        <NumLinha
          rotulo={l.esquema.tipo === 'DOSE_FIXA' ? 'mg por tomada' : 'mg/kg'}
          valor={l.esquema.valorMg}
          onChange={(v) => onEditar(indice, { esquema: { ...l.esquema, valorMg: v ?? 0 } })}
        />
        <NumLinha
          rotulo="Tomadas/dia"
          valor={l.esquema.tomadasPorDia}
          onChange={(v) => onEditar(indice, { esquema: { ...l.esquema, tomadasPorDia: v ?? 1 } })}
        />
        <NumLinha
          rotulo="Duração (dias)"
          valor={l.esquema.duracaoDias}
          onChange={(v) => onEditar(indice, { esquema: { ...l.esquema, duracaoDias: v ?? 1 } })}
        />
        <NumLinha
          rotulo="Máx/tomada (mg)"
          valor={l.esquema.doseMaxPorTomadaMg ?? null}
          onChange={(v) => onEditar(indice, { esquema: { ...l.esquema, doseMaxPorTomadaMg: v } })}
        />
        <NumLinha
          rotulo="Máx/dia (mg)"
          valor={l.esquema.doseMaxDiariaMg ?? null}
          onChange={(v) => onEditar(indice, { esquema: { ...l.esquema, doseMaxDiariaMg: v } })}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs sm:col-span-2">
          Apresentação (confirme no Bulário)
          <input
            className="mt-0.5 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
            value={l.apresentacao.descricao}
            placeholder="Ex.: Suspensão oral 250 mg/5 mL"
            onChange={(e) =>
              onEditar(indice, {
                apresentacao: { ...l.apresentacao, descricao: e.target.value, confirmada: false },
              })
            }
          />
        </label>
        <label className="text-xs">
          Forma
          <select
            className="mt-0.5 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
            value={l.apresentacao.forma}
            onChange={(e) =>
              onEditar(indice, {
                apresentacao: {
                  ...l.apresentacao,
                  forma: e.target.value as ApresentacaoMedicamento['forma'],
                },
              })
            }
          >
            <option value="LIQUIDO">Líquido</option>
            <option value="SOLIDO">Sólido</option>
            <option value="OUTRA">Outra</option>
          </select>
        </label>
        {l.apresentacao.forma === 'LIQUIDO' ? (
          <NumLinha
            rotulo="Concentração (mg/mL)"
            valor={l.apresentacao.concentracaoMgPorMl ?? null}
            passo="0.01"
            onChange={(v) =>
              onEditar(indice, { apresentacao: { ...l.apresentacao, concentracaoMgPorMl: v } })
            }
          />
        ) : (
          <NumLinha
            rotulo="mg por unidade"
            valor={l.apresentacao.mgPorUnidade ?? null}
            onChange={(v) =>
              onEditar(indice, { apresentacao: { ...l.apresentacao, mgPorUnidade: v } })
            }
          />
        )}
        <label className="text-xs sm:col-span-2">
          Componente do cálculo (apresentações combinadas)
          <input
            className="mt-0.5 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
            value={l.apresentacao.componenteCalculo ?? ''}
            placeholder="Ex.: amoxicilina (em amoxicilina + clavulanato)"
            onChange={(e) =>
              onEditar(indice, {
                apresentacao: { ...l.apresentacao, componenteCalculo: e.target.value || null },
              })
            }
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => onBulario(indice)}
          disabled={carregando !== null}
        >
          {carregando === `bul-${indice}` ? 'Consultando…' : 'Conferir no Bulário Anvisa'}
        </Button>
        <Button size="sm" onClick={() => onCalcular(indice)} disabled={carregando !== null}>
          {carregando === `calc-${indice}`
            ? 'Calculando…'
            : desatualizada
              ? 'Recalcular (dados mudaram)'
              : 'Calcular dose'}
        </Button>
      </div>

      {l.bulario ? (
        l.bulario.disponivel ? (
          <div className="rounded border border-border bg-muted/40 p-2 text-xs">
            <p className="font-medium">Bulário Anvisa — selecione a apresentação:</p>
            {l.bulario.apresentacoes.slice(0, 6).map((a) => (
              <button
                key={`${a.nomeProduto}-${a.numeroRegistro}`}
                type="button"
                className="mt-1 block w-full rounded border border-border bg-background p-1.5 text-left hover:border-primary"
                onClick={() =>
                  onEditar(indice, {
                    apresentacao: {
                      ...l.apresentacao,
                      descricao: `${a.nomeProduto}${a.apresentacao ? ` — ${a.apresentacao}` : ''}`,
                      confirmada: true,
                    },
                  })
                }
              >
                {a.nomeProduto}
                {a.apresentacao ? ` — ${a.apresentacao}` : ''}
                {a.empresa ? ` (${a.empresa})` : ''}
              </button>
            ))}
            {l.bulario.apresentacoes.length === 0 ? <p>Nenhum registro encontrado.</p> : null}
          </div>
        ) : (
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
            {l.bulario.motivoIndisponivel}
          </p>
        )
      ) : null}

      {pesoKg == null ? (
        <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
          Informe o peso na revisão de dados para calcular esta linha.
        </p>
      ) : null}

      {c ? (
        <div className="space-y-1 rounded border border-border bg-muted/40 p-2 text-xs">
          {desatualizada ? (
            <p className="font-medium text-amber-700">
              ⚠️ Dados alterados após o cálculo — recalcule antes de aprovar.
            </p>
          ) : null}
          <p className="font-medium">
            {c.doseMgPorTomada != null
              ? `${String(c.doseMgPorTomada).replace('.', ',')} mg/tomada`
              : '—'}
            {c.volumeMlPorTomada != null
              ? ` · ${String(c.volumeMlPorTomada).replace('.', ',')} mL/tomada`
              : ''}
            {c.doseMgDia != null ? ` · ${String(c.doseMgDia).replace('.', ',')} mg/dia` : ''}
            {c.quantidadeTotal ? ` · ${c.quantidadeTotal}` : ''}
          </p>
          <details>
            <summary className="cursor-pointer">Memória de cálculo</summary>
            <ol className="mt-1 list-decimal pl-5">
              {c.memoriaCalculo.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ol>
          </details>
          {c.avisos.map((a) => (
            <p key={a} className="text-amber-700">
              ⚠️ {a}
            </p>
          ))}
          {c.bloqueios.map((b) => (
            <p key={b} className="font-medium text-red-700">
              ⛔ {b}
            </p>
          ))}
        </div>
      ) : null}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={l.aprovada}
          disabled={!podeAprovar}
          onChange={(e) => onAprovar(indice, e.target.checked)}
        />
        <span className={podeAprovar ? '' : 'text-muted-foreground'}>
          Aprovar esta linha{' '}
          {bloqueadaPorUrgencia
            ? '(bloqueada: encaminhamento prioritário)'
            : !c
              ? '(calcule primeiro)'
              : !c.ok
                ? '(há bloqueios a resolver)'
                : desatualizada
                  ? '(recalcule)'
                  : ''}
        </span>
      </label>
    </div>
  )
}

function NumLinha({
  rotulo,
  valor,
  onChange,
  passo,
}: {
  rotulo: string
  valor: number | null
  onChange: (v: number | null) => void
  passo?: string
}) {
  return (
    <label className="text-xs">
      {rotulo}
      <input
        type="number"
        step={passo ?? '1'}
        className="mt-0.5 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
        value={valor ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  )
}
