import { anthropic } from '../clients'
import { chaveCacheLLM, getCache, setCache } from '../cache'
import { estruturaClinicaSchema, type EstruturaClinica } from './tipos'
import {
  SYSTEM_ESTRUTURAR,
  VERSAO_PROMPT_ESTRUTURAR,
  montarMensagemUsuario,
} from './prompt-estruturar'

// 8192: consultas longas + extração exaustiva + narrativa + sugestões de
// exame físico não cabem em 4096 — saída truncada virava "JSON incompleto".
const MAX_TOKENS = 8192
// Modelo da estruturação. Haiku por padrão: ~2-3x mais rápido que Sonnet, cabe
// no limite de 60s do Vercel Hobby mesmo em consultas longas, e mais barato. A
// saída passa por revisão médica obrigatória (RASCUNHO). Override por env p/
// voltar ao Sonnet (ex.: ESTRUTURAR_MODEL=claude-sonnet-4-6) num plano Pro.
const MODELO_ESTRUTURAR = process.env.ESTRUTURAR_MODEL ?? 'claude-haiku-4-5-20251001'
// Timeout da chamada, abaixo do maxDuration da rota (60s no Hobby): garante que a
// rota SEMPRE conclui dentro da janela e nunca deixa a consulta presa em ESTRUTURANDO.
const TIMEOUT_MS = Number(process.env.ESTRUTURAR_TIMEOUT_MS ?? 50_000)

export class EstruturacaoInvalidaError extends Error {
  constructor(detalhe: string) {
    super(`Nao foi possivel estruturar a consulta: ${detalhe}`)
    this.name = 'EstruturacaoInvalidaError'
  }
}

/**
 * Extrai o primeiro objeto JSON balanceado de um texto. Resiliente a
 * eventuais cercas de codigo ou texto extra que o modelo possa emitir,
 * apesar das instrucoes.
 */
function extrairJson(texto: string): string {
  const inicio = texto.indexOf('{')
  if (inicio === -1) throw new EstruturacaoInvalidaError('resposta sem JSON')

  let profundidade = 0
  let emString = false
  let escapado = false

  for (let i = inicio; i < texto.length; i++) {
    const ch = texto[i]
    if (emString) {
      if (escapado) escapado = false
      else if (ch === '\\') escapado = true
      else if (ch === '"') emString = false
      continue
    }
    if (ch === '"') emString = true
    else if (ch === '{') profundidade++
    else if (ch === '}') {
      profundidade--
      if (profundidade === 0) return texto.slice(inicio, i + 1)
    }
  }
  throw new EstruturacaoInvalidaError('JSON incompleto na resposta')
}

/**
 * Estrutura a transcricao crua de uma consulta em EstruturaClinica (SOAP).
 * Filtra ruido social e mantem so o relevante. Resultado e cacheado por
 * hash da transcricao + versao do prompt.
 *
 * Saida e SUGESTAO de IA — exige revisao medica antes de virar prontuario.
 */
export interface ContextoEstruturacao {
  tipoConsulta?: string
  especialidade?: string
  instrucoesMedico?: string
  /** Contexto clínico prévio digitado pelo médico antes da consulta. */
  contextoPaciente?: string
}

export async function estruturarConsulta(
  transcricao: string,
  contexto?: ContextoEstruturacao,
): Promise<EstruturaClinica> {
  const textoLimpo = transcricao.trim()
  if (!textoLimpo) {
    throw new EstruturacaoInvalidaError('transcricao vazia')
  }

  const chave = chaveCacheLLM({
    funcao: 'estruturarConsulta',
    args: {
      transcricao: textoLimpo,
      tipoConsulta: contexto?.tipoConsulta ?? null,
      especialidade: contexto?.especialidade ?? null,
      instrucoesMedico: contexto?.instrucoesMedico ?? null,
      contextoPaciente: contexto?.contextoPaciente ?? null,
    },
    modelo: MODELO_ESTRUTURAR,
    versaoPrompt: VERSAO_PROMPT_ESTRUTURAR,
  })

  const cacheado = await getCache<EstruturaClinica>(chave)
  if (cacheado) return cacheado

  const resposta = await anthropic.messages.create(
    {
      model: MODELO_ESTRUTURAR,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_ESTRUTURAR,
      // Sem prefill de assistant: modelos novos (Claude 4+) nao aceitam prefill;
      // o SYSTEM_ESTRUTURAR ja instrui saida JSON e extrairJson isola o objeto.
      messages: [{ role: 'user', content: montarMensagemUsuario(textoLimpo, contexto) }],
    },
    // Timeout abaixo do limite serverless + sem retries (cada retry custaria outra
    // janela inteira). Em estouro, lanca e a rota trata como falha recuperavel.
    { timeout: TIMEOUT_MS, maxRetries: 0 },
  )

  // Saída cortada pelo limite de tokens: erro claro (em vez de "JSON
  // incompleto"), para diagnóstico direto na UI.
  if (resposta.stop_reason === 'max_tokens') {
    throw new EstruturacaoInvalidaError(
      'A evolução gerada excedeu o limite de tamanho (consulta muito longa). Tente novamente; se persistir, avise o suporte.',
    )
  }

  const bruto = resposta.content.map((bloco) => (bloco.type === 'text' ? bloco.text : '')).join('')

  // Modelo retorna o JSON (eventualmente com texto ao redor); extrai o objeto.
  const jsonTexto = extrairJson(bruto)

  let parseado: unknown
  try {
    parseado = JSON.parse(jsonTexto)
  } catch {
    throw new EstruturacaoInvalidaError('JSON malformado')
  }

  const validado = estruturaClinicaSchema.safeParse(parseado)
  if (!validado.success) {
    throw new EstruturacaoInvalidaError(validado.error.issues[0]?.message ?? 'schema invalido')
  }

  await setCache(chave, validado.data)
  return validado.data
}
