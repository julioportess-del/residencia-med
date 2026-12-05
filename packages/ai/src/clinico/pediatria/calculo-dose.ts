import type { ApresentacaoMedicamento, EsquemaPosologico, ResultadoCalculoDose } from './tipos'

/**
 * Cálculo pediátrico de dose — 100% DETERMINÍSTICO (sem IA).
 *
 * O modelo identifica o esquema documentado na fonte; este serviço aplica a
 * matemática, valida unidades/limites e devolve a memória de cálculo para
 * revisão médica. Qualquer condição insegura vira BLOQUEIO: a linha não pode
 * ser finalizada até o médico corrigir o dado ou editar manualmente.
 */

const PESO_MIN_KG = 0.3
const PESO_MAX_KG = 200
/** Menor volume medível com seringa/copo dosador comum. */
const VOLUME_MINIMO_MEDIVEL_ML = 0.5
const CASAS_VOLUME = 1 // arredonda volume a 0,1 mL

function arred(n: number, casas: number): number {
  const f = 10 ** casas
  return Math.round(n * f) / f
}

function fmt(n: number): string {
  return String(arred(n, 2)).replace('.', ',')
}

export interface EntradaCalculoDose {
  /** null = peso desconhecido → bloqueio (exceto DOSE_FIXA). */
  pesoKg: number | null
  esquema: EsquemaPosologico
  apresentacao: ApresentacaoMedicamento
}

export function calcularDosePediatrica(entrada: EntradaCalculoDose): ResultadoCalculoDose {
  const { pesoKg, esquema, apresentacao } = entrada
  const memoria: string[] = []
  const avisos: string[] = []
  const bloqueios: string[] = []

  // ── validações de entrada (unidade/dado ambíguo = bloqueio) ──
  if (!Number.isFinite(esquema.valorMg) || esquema.valorMg <= 0) {
    bloqueios.push('Esquema com valor inválido ou unidade ambígua — confirme a fonte.')
  }
  const precisaPeso = esquema.tipo !== 'DOSE_FIXA'
  if (precisaPeso) {
    if (pesoKg == null) {
      bloqueios.push('Peso não informado — informe o peso em kg para calcular a dose.')
    } else if (pesoKg < PESO_MIN_KG || pesoKg > PESO_MAX_KG) {
      bloqueios.push(`Peso fora do intervalo plausível (${fmt(pesoKg)} kg) — confira a aferição.`)
    }
  }
  if (apresentacao.forma === 'LIQUIDO' && !apresentacao.concentracaoMgPorMl) {
    bloqueios.push(
      'Concentração da apresentação líquida desconhecida — confirme no Bulário antes de prescrever.',
    )
  }
  if (bloqueios.length > 0) {
    return {
      ok: false,
      doseMgPorTomada: null,
      doseMgDia: null,
      volumeMlPorTomada: null,
      quantidadeTotal: null,
      memoriaCalculo: memoria,
      avisos,
      bloqueios,
    }
  }

  if (apresentacao.componenteCalculo) {
    memoria.push(
      `Apresentação combinada — cálculo orientado pelo componente: ${apresentacao.componenteCalculo}.`,
    )
  }

  // ── dose em mg (distinção mg/kg/DIA × mg/kg/DOSE × dose fixa) ──
  let doseMgPorTomada: number
  let doseMgDia: number
  if (esquema.tipo === 'MG_KG_DIA') {
    const peso = pesoKg as number
    doseMgDia = peso * esquema.valorMg
    doseMgPorTomada = doseMgDia / esquema.tomadasPorDia
    memoria.push(
      `Esquema mg/kg/DIA: ${fmt(esquema.valorMg)} mg/kg/dia × ${fmt(peso)} kg = ${fmt(doseMgDia)} mg/dia.`,
      `Dividido em ${esquema.tomadasPorDia} tomada(s): ${fmt(doseMgDia)} ÷ ${esquema.tomadasPorDia} = ${fmt(doseMgPorTomada)} mg por tomada.`,
    )
  } else if (esquema.tipo === 'MG_KG_DOSE') {
    const peso = pesoKg as number
    doseMgPorTomada = peso * esquema.valorMg
    doseMgDia = doseMgPorTomada * esquema.tomadasPorDia
    memoria.push(
      `Esquema mg/kg/DOSE: ${fmt(esquema.valorMg)} mg/kg/dose × ${fmt(peso)} kg = ${fmt(doseMgPorTomada)} mg por tomada.`,
      `Total diário: ${fmt(doseMgPorTomada)} × ${esquema.tomadasPorDia} tomada(s) = ${fmt(doseMgDia)} mg/dia.`,
    )
  } else {
    doseMgPorTomada = esquema.valorMg
    doseMgDia = doseMgPorTomada * esquema.tomadasPorDia
    memoria.push(
      `Dose fixa: ${fmt(doseMgPorTomada)} mg por tomada × ${esquema.tomadasPorDia} tomada(s) = ${fmt(doseMgDia)} mg/dia.`,
    )
  }

  // ── limites do esquema de referência (excedido = BLOQUEIO, sem cap) ──
  if (esquema.doseMaxPorTomadaMg != null && doseMgPorTomada > esquema.doseMaxPorTomadaMg + 1e-9) {
    bloqueios.push(
      `Dose por tomada (${fmt(doseMgPorTomada)} mg) EXCEDE o máximo do esquema (${fmt(esquema.doseMaxPorTomadaMg)} mg) — revise o esquema ou ajuste manualmente.`,
    )
  }
  if (esquema.doseMaxDiariaMg != null && doseMgDia > esquema.doseMaxDiariaMg + 1e-9) {
    bloqueios.push(
      `Dose diária (${fmt(doseMgDia)} mg/dia) EXCEDE o máximo do esquema (${fmt(esquema.doseMaxDiariaMg)} mg/dia) — revise o esquema ou ajuste manualmente.`,
    )
  }

  // ── conversão para mL (líquidos) + revalidação pós-arredondamento ──
  let volumeMlPorTomada: number | null = null
  if (apresentacao.forma === 'LIQUIDO' && apresentacao.concentracaoMgPorMl) {
    const conc = apresentacao.concentracaoMgPorMl
    const volExato = doseMgPorTomada / conc
    volumeMlPorTomada = arred(volExato, CASAS_VOLUME)
    memoria.push(
      `Volume: ${fmt(doseMgPorTomada)} mg ÷ ${fmt(conc)} mg/mL = ${fmt(volExato)} mL → arredondado para ${fmt(volumeMlPorTomada)} mL por tomada.`,
    )
    // Revalida o resultado FINAL (mg reais administrados após arredondar).
    const mgReais = volumeMlPorTomada * conc
    const mgReaisDia = mgReais * esquema.tomadasPorDia
    memoria.push(
      `Conferência pós-arredondamento: ${fmt(volumeMlPorTomada)} mL × ${fmt(conc)} mg/mL = ${fmt(mgReais)} mg por tomada (${fmt(mgReaisDia)} mg/dia).`,
    )
    if (
      esquema.doseMaxPorTomadaMg != null &&
      mgReais > esquema.doseMaxPorTomadaMg + 1e-9 &&
      doseMgPorTomada <= esquema.doseMaxPorTomadaMg + 1e-9
    ) {
      bloqueios.push(
        `Após o arredondamento, a dose real (${fmt(mgReais)} mg) excede o máximo por tomada — arredonde para baixo ou ajuste.`,
      )
    }
    if (
      esquema.doseMaxDiariaMg != null &&
      mgReaisDia > esquema.doseMaxDiariaMg + 1e-9 &&
      doseMgDia <= esquema.doseMaxDiariaMg + 1e-9
    ) {
      bloqueios.push(
        `Após o arredondamento, a dose diária real (${fmt(mgReaisDia)} mg/dia) excede o máximo — arredonde para baixo ou ajuste.`,
      )
    }
    const desvio = doseMgPorTomada > 0 ? Math.abs(mgReais - doseMgPorTomada) / doseMgPorTomada : 0
    if (desvio > 0.1) {
      avisos.push(
        `O arredondamento altera a dose em ${fmt(desvio * 100)}% — considere outra apresentação/concentração.`,
      )
    }
    if (volumeMlPorTomada < VOLUME_MINIMO_MEDIVEL_ML) {
      avisos.push(
        `Volume de ${fmt(volumeMlPorTomada)} mL é difícil de medir com precisão — considere apresentação mais diluída ou seringa graduada.`,
      )
    }
    if (volumeMlPorTomada <= 0) {
      bloqueios.push('Volume calculado nulo — confira esquema e concentração.')
    }
  }

  // ── quantidade total do tratamento ──
  let quantidadeTotal: string | null = null
  if (volumeMlPorTomada != null && volumeMlPorTomada > 0) {
    const totalMl = arred(volumeMlPorTomada * esquema.tomadasPorDia * esquema.duracaoDias, 0)
    quantidadeTotal = `~${totalMl} mL no total (${esquema.duracaoDias} dia(s)) — frascos conforme a apresentação`
    memoria.push(
      `Quantidade total: ${fmt(volumeMlPorTomada)} mL × ${esquema.tomadasPorDia} tomada(s) × ${esquema.duracaoDias} dia(s) ≈ ${totalMl} mL.`,
    )
  } else if (apresentacao.forma === 'SOLIDO') {
    if (apresentacao.mgPorUnidade) {
      const unidadesPorTomada = doseMgPorTomada / apresentacao.mgPorUnidade
      const unidadesArred = arred(unidadesPorTomada, 1)
      const total = Math.ceil(unidadesArred * esquema.tomadasPorDia * esquema.duracaoDias)
      quantidadeTotal = `${total} unidade(s) (${fmt(unidadesArred)} por tomada)`
      memoria.push(
        `Unidades: ${fmt(doseMgPorTomada)} mg ÷ ${fmt(apresentacao.mgPorUnidade)} mg/unid = ${fmt(unidadesPorTomada)} por tomada.`,
      )
      if (Math.abs(unidadesArred - Math.round(unidadesArred * 2) / 2) > 1e-9) {
        avisos.push(
          'Fração de comprimido não divisível em metades — confirme se a apresentação permite a partição.',
        )
      }
    } else {
      avisos.push('mg por unidade não informado — quantidade total não calculada.')
    }
  }

  return {
    ok: bloqueios.length === 0,
    doseMgPorTomada: arred(doseMgPorTomada, 2),
    doseMgDia: arred(doseMgDia, 2),
    volumeMlPorTomada,
    quantidadeTotal,
    memoriaCalculo: memoria,
    avisos,
    bloqueios,
  }
}
