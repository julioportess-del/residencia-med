import { z } from 'zod'

/**
 * Tipos do módulo pediátrico (apoio à decisão + prescrição).
 *
 * Princípios invioláveis:
 * - Dado ausente é DESCONHECIDO, nunca "negativo": `alergias: null` significa
 *   "não informado"; `alergias: []` significa "médico confirmou que não há".
 * - A IA identifica o esquema documentado; a MATEMÁTICA é sempre do serviço
 *   determinístico (calculo-dose.ts), revisável pela memória de cálculo.
 * - Tudo é rascunho: nada vira receita sem confirmação médica explícita.
 */

// ─── Dados clínicos pediátricos extraídos/confirmados ───

export const alergiaPediatricaSchema = z.object({
  substancia: z.string(),
  /** Tipo de reação relatada (ex.: urticária, anafilaxia). Null = não dito. */
  reacao: z.string().nullable().optional(),
})

export const idadePediatricaSchema = z.object({
  /** Como foi dita na consulta (ex.: "2 meses e meio"). */
  texto: z.string().nullable().optional(),
  /** Idade em DIAS quando a faixa muda a decisão (lactentes jovens, RN). */
  dias: z.number().int().min(0).max(45_000).nullable().optional(),
  meses: z.number().min(0).max(1_440).nullable().optional(),
  anos: z.number().min(0).max(120).nullable().optional(),
})

export const prematuridadeSchema = z.object({
  ehPrematuro: z.boolean().nullable().optional(),
  idadeGestacionalSemanas: z.number().min(20).max(44).nullable().optional(),
  /** IG + idade cronológica — exigida por protocolos neonatais. */
  idadePosMenstrualSemanas: z.number().min(20).max(80).nullable().optional(),
})

export const dadosPediatricosSchema = z.object({
  idade: idadePediatricaSchema.default({}),
  prematuridade: prematuridadeSchema.default({}),
  /** Peso em kg. Null = não aferido/não dito — bloqueia cálculo de dose. */
  pesoKg: z.number().min(0.3).max(200).nullable().optional(),
  /** Quando o peso foi aferido (texto como dito: "hoje", "semana passada"). */
  dataAfericaoPeso: z.string().nullable().optional(),
  /** null = alergias NÃO INFORMADAS; [] = confirmado sem alergias. */
  alergias: z.array(alergiaPediatricaSchema).nullable().optional(),
  /** null = não informado; [] = confirmado sem medicações. */
  medicacoesEmUso: z.array(z.string()).nullable().optional(),
  comorbidades: z.array(z.string()).nullable().optional(),
  duracaoSintomas: z.string().nullable().optional(),
  sinaisVitais: z.string().nullable().optional(),
  achadosExame: z.string().nullable().optional(),
})

export type DadosPediatricos = z.infer<typeof dadosPediatricosSchema>
export type AlergiaPediatrica = z.infer<typeof alergiaPediatricaSchema>

/** Origem de cada campo: veio da transcrição ou foi confirmado/editado. */
export type OrigemDado = 'TRANSCRICAO' | 'MEDICO'
export type OrigensDados = Partial<Record<keyof DadosPediatricos, OrigemDado>>

// ─── Esquema posológico e apresentação (entrada do cálculo) ───

export const TIPOS_ESQUEMA = ['MG_KG_DIA', 'MG_KG_DOSE', 'DOSE_FIXA'] as const
export type TipoEsquema = (typeof TIPOS_ESQUEMA)[number]

export const esquemaPosologicoSchema = z.object({
  /** Distinção crítica: mg/kg/DIA divide pelo nº de tomadas; mg/kg/DOSE não. */
  tipo: z.enum(TIPOS_ESQUEMA),
  /** mg/kg (nos tipos por peso) ou mg por tomada (DOSE_FIXA). */
  valorMg: z.number().positive(),
  tomadasPorDia: z.number().int().min(1).max(12),
  duracaoDias: z.number().int().min(1).max(90),
  via: z.string(),
  doseMaxPorTomadaMg: z.number().positive().nullable().optional(),
  doseMaxDiariaMg: z.number().positive().nullable().optional(),
  /** Texto do esquema COMO CONSTA NA FONTE (auditabilidade). */
  esquemaOriginal: z.string(),
})

export const apresentacaoSchema = z.object({
  /** Ex.: "Suspensão oral 250 mg/5 mL — frasco 150 mL". */
  descricao: z.string(),
  forma: z.enum(['LIQUIDO', 'SOLIDO', 'OUTRA']),
  /** Obrigatória para líquidos — sem ela a linha é BLOQUEADA. */
  concentracaoMgPorMl: z.number().positive().nullable().optional(),
  /** Sólidos: mg por comprimido/cápsula, p/ quantidade total. */
  mgPorUnidade: z.number().positive().nullable().optional(),
  /** Apresentações combinadas: qual componente orienta o cálculo. */
  componenteCalculo: z.string().nullable().optional(),
  /** true = conferida no Bulário Anvisa ou confirmada pelo médico. */
  confirmada: z.boolean().default(false),
})

export type EsquemaPosologico = z.infer<typeof esquemaPosologicoSchema>
export type ApresentacaoMedicamento = z.infer<typeof apresentacaoSchema>

// ─── Resultado do cálculo determinístico ───

export interface ResultadoCalculoDose {
  /** false = linha BLOQUEADA para finalização (ver `bloqueios`). */
  ok: boolean
  doseMgPorTomada: number | null
  doseMgDia: number | null
  volumeMlPorTomada: number | null
  quantidadeTotal: string | null
  /** Passo a passo auditável, exibido ao médico. */
  memoriaCalculo: string[]
  /** Não bloqueiam, mas exigem atenção (ex.: volume difícil de medir). */
  avisos: string[]
  /** Impedem finalizar a linha (limite excedido, concentração ausente...). */
  bloqueios: string[]
}

// ─── Resposta clínica estruturada (conduta) ───

export const fonteCitadaSchema = z.object({
  instituicao: z.string(),
  titulo: z.string(),
  anoOuVersao: z.string().nullable().optional(),
  secao: z.string().nullable().optional(),
  /** Índice [n] na lista de evidências reais fornecida, ou null se for
   *  diretriz citada por conhecimento (sem link verificado). */
  indiceEvidencia: z.number().int().min(1).nullable().optional(),
})

export const tratamentoSugeridoSchema = z.object({
  /** Princípio ativo pela DCB. */
  dcb: z.string(),
  indicacao: z.string(),
  esquema: esquemaPosologicoSchema,
  /** Apresentação proposta — o médico confirma (ou corrige via Bulário). */
  apresentacaoSugerida: z.string().nullable().optional(),
  justificativa: z.string(),
  fonte: fonteCitadaSchema,
  /** true quando a fonte NÃO está na lista verificada → linha vira manual. */
  fonteVerificada: z.boolean(),
  offLabel: z
    .object({ eh: z.boolean(), evidencia: z.string().nullable().optional() })
    .default({ eh: false }),
  alternativas: z.array(z.string()).default([]),
})

export const condutaPediatricaSchema = z.object({
  /** Alertas aparecem PRIMEIRO na interface. */
  alertas: z.array(z.string()).default([]),
  resumoCaso: z.object({
    confirmados: z.array(z.string()).default([]),
    pendencias: z.array(z.string()).default([]),
  }),
  hipotese: z.object({
    principal: z.object({ nome: z.string(), achados: z.array(z.string()).default([]) }),
    diferenciais: z
      .array(
        z.object({
          nome: z.string(),
          achados: z.array(z.string()).default([]),
          mudaConduta: z.string(),
        }),
      )
      .default([]),
  }),
  conduta: z.object({
    medidasSuporte: z.array(z.string()).default([]),
    exames: z.array(z.object({ nome: z.string(), justificativa: z.string() })).default([]),
    encaminhamento: z.string().nullable().optional(),
    urgencia: z.object({
      nivel: z.enum(['URGENTE', 'ATENCAO', 'AMBULATORIAL']),
      motivo: z.string().nullable().optional(),
    }),
  }),
  /** Vazio quando a conduta é suporte e observação (sem medicamento). */
  tratamentos: z.array(tratamentoSugeridoSchema).default([]),
  reavaliacao: z.object({
    prazo: z.string(),
    sinaisAlarme: z.array(z.string()).default([]),
  }),
  /** Divergências entre fontes, lado a lado, p/ validação médica. */
  divergencias: z
    .array(
      z.object({
        tema: z.string(),
        opcoes: z.array(z.object({ fonte: z.string(), recomendacao: z.string() })),
        contexto: z.string().nullable().optional(),
      }),
    )
    .default([]),
})

export type CondutaPediatrica = z.infer<typeof condutaPediatricaSchema>
export type TratamentoSugerido = z.infer<typeof tratamentoSugeridoSchema>
export type FonteCitada = z.infer<typeof fonteCitadaSchema>
