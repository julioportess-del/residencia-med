import { z } from 'zod'
import { anthropic } from '../clients'
import { chaveCacheLLM, getCache, setCache } from '../cache'

/**
 * Separação de falantes (diarização textual) da transcrição: o modelo de
 * transcrição devolve texto corrido, sem marcar quem fala. Aqui a IA divide
 * o diálogo em turnos MÉDICO × PACIENTE copiando o texto LITERALMENTE —
 * nunca resume nem reescreve. É separação APROXIMADA por conteúdo: apoio à
 * leitura e à cópia, não registro fiel de autoria de fala.
 */

const MAX_TOKENS = 8192
const MODELO_DIALOGO = process.env.DIALOGO_MODEL ?? 'claude-haiku-4-5-20251001'
const TIMEOUT_MS = Number(process.env.ESTRUTURAR_TIMEOUT_MS ?? 50_000)
export const VERSAO_PROMPT_DIALOGO = 'dialogo-v1'

export const turnoDialogoSchema = z.object({
  falante: z.enum(['MEDICO', 'PACIENTE', 'OUTRO']),
  texto: z.string().min(1),
})

export const dialogoOrganizadoSchema = z.object({
  turnos: z.array(turnoDialogoSchema).min(1),
  /** Preenchido quando a separação pode ter perdido/alterado trechos. */
  aviso: z.string().nullish(),
})

export type TurnoDialogo = z.infer<typeof turnoDialogoSchema>
export type DialogoOrganizado = z.infer<typeof dialogoOrganizadoSchema>

export class DialogoInvalidoError extends Error {
  constructor(detalhe: string) {
    super(`Não foi possível separar as falas: ${detalhe}`)
    this.name = 'DialogoInvalidoError'
  }
}

const SYSTEM_DIALOGO = `Você separa a transcrição de uma consulta médica brasileira em turnos de fala, identificando quem fala pelo CONTEÚDO (o médico orienta, examina, prescreve; o paciente relata queixas, responde, pergunta sobre si).

REGRAS INVIOLÁVEIS:
1. COPIE o texto LITERALMENTE, palavra por palavra, na ordem original. NUNCA resuma, corrija, omita ou acrescente nada. A concatenação de todos os turnos deve reproduzir a transcrição inteira.
2. Cada turno é um trecho CONTÍGUO da transcrição. Troque de turno apenas quando o falante muda.
3. falante: "MEDICO", "PACIENTE" ou "OUTRO" (acompanhante, equipe, trecho impossível de atribuir).
4. Interjeições curtas do interlocutor misturadas na mesma frase (ex.: "Uhum.", "Sim, sim.") podem virar turno próprio quando claramente de outro falante.
5. Na dúvida sobre quem fala, use "OUTRO" — não chute.

FORMATO DA RESPOSTA — APENAS este JSON, sem texto extra:
{"turnos":[{"falante":"MEDICO|PACIENTE|OUTRO","texto":"..."}]}`

function extrairJson(texto: string): string {
  const inicio = texto.indexOf('{')
  if (inicio === -1) throw new DialogoInvalidoError('resposta sem JSON')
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
  throw new DialogoInvalidoError('JSON incompleto na resposta')
}

function normalizarParaComparacao(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

/**
 * Mede quanto da transcrição original os turnos cobrem (0–1), comparando o
 * texto normalizado. Serve para detectar perda/reescrita pelo modelo.
 */
export function coberturaDialogo(original: string, turnos: TurnoDialogo[]): number {
  const base = normalizarParaComparacao(original)
  if (base.length === 0) return 1
  const junto = normalizarParaComparacao(turnos.map((t) => t.texto).join(' '))
  return Math.min(junto.length / base.length, junto.length === 0 ? 0 : 2)
}

const ROTULO_FALANTE: Record<TurnoDialogo['falante'], string> = {
  MEDICO: 'Médico',
  PACIENTE: 'Paciente',
  OUTRO: 'Outro',
}

/** Monta o texto rotulado para copiar/colar (um turno por bloco). */
export function montarTextoDialogo(turnos: TurnoDialogo[]): string {
  return turnos.map((t) => `${ROTULO_FALANTE[t.falante]}: ${t.texto}`).join('\n\n')
}

/**
 * Separa a transcrição em turnos MÉDICO × PACIENTE via IA (Haiku).
 * Cacheada por hash (transcrição + versão do prompt). Cobertura < 85% do
 * texto original gera `aviso` — o texto corrido continua sendo a fonte fiel.
 */
export async function organizarDialogo(entrada: {
  transcricao: string
}): Promise<DialogoOrganizado> {
  const transcricao = entrada.transcricao.trim().slice(0, 60_000)
  if (transcricao.length < 40) {
    throw new DialogoInvalidoError('transcrição curta demais para separar falas')
  }

  const chave = chaveCacheLLM({
    funcao: 'organizar-dialogo',
    args: { transcricao },
    modelo: MODELO_DIALOGO,
    versaoPrompt: VERSAO_PROMPT_DIALOGO,
  })
  const cacheado = await getCache<DialogoOrganizado>(chave)
  if (cacheado) return cacheado

  const resposta = await anthropic.messages.create(
    {
      model: MODELO_DIALOGO,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_DIALOGO,
      messages: [{ role: 'user', content: `TRANSCRIÇÃO:\n${transcricao}` }],
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 },
  )

  const texto = resposta.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim()

  if (resposta.stop_reason === 'max_tokens') {
    throw new DialogoInvalidoError('transcrição longa demais — use o texto corrido')
  }

  let bruto: unknown
  try {
    bruto = JSON.parse(extrairJson(texto))
  } catch (e) {
    if (e instanceof DialogoInvalidoError) throw e
    throw new DialogoInvalidoError('JSON malformado na resposta')
  }

  const parse = dialogoOrganizadoSchema.safeParse(bruto)
  if (!parse.success) {
    throw new DialogoInvalidoError('estrutura inesperada na resposta')
  }

  const cobertura = coberturaDialogo(transcricao, parse.data.turnos)
  const resultado: DialogoOrganizado = {
    turnos: parse.data.turnos,
    aviso:
      cobertura < 0.85
        ? 'A separação pode ter perdido trechos — confira no texto corrido, que é a fonte fiel.'
        : null,
  }

  await setCache(chave, resultado)
  return resultado
}
