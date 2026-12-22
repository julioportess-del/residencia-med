import { anthropic } from '../clients'
import { chaveCacheLLM, getCache, setCache } from '../cache'

const VERSAO_PROMPT_AJUSTAR_MODELO = 'ajustar-modelo-v1'
const MODELO = process.env.AJUSTAR_MODELO_MODEL ?? 'claude-haiku-4-5-20251001'
const MAX_TOKENS = 2048
const TIMEOUT_MS = 30_000
const TAMANHO_MAXIMO_INSTRUCOES = 8_000
const TAMANHO_MAXIMO_PEDIDO = 1_000

export class AjusteModeloInvalidoError extends Error {
  constructor(detalhe: string) {
    super(`Não foi possível ajustar o modelo: ${detalhe}`)
    this.name = 'AjusteModeloInvalidoError'
  }
}

const SYSTEM_AJUSTAR = `Voce edita INSTRUCOES DE MODELO DE DOCUMENTO clinico de um app de scribe medico brasileiro. As instrucoes dizem a IA de estruturacao como montar a evolucao/prontuario (quais secoes, ordem, formato, estilo).

Receba as instrucoes atuais e um pedido de ajuste do medico, e devolva as instrucoes COMPLETAS ja ajustadas.

REGRAS:
- Preserve tudo que o pedido nao mandou mudar.
- Instrucoes descrevem ESTRUTURA e ESTILO do documento; nunca inclua conteudo clinico inventado, nomes de pacientes ou dados de casos.
- Nao adicione regras que contradigam seguranca clinica (ex.: nunca instruir a presumir exame fisico normal).
- Portugues brasileiro, texto claro e direto, sem markdown decorativo.
- No maximo 1900 caracteres no texto final (limite do campo no app).
- Responda SOMENTE com o texto final das instrucoes, sem preambulo, sem cercas de codigo, sem comentarios.`

export interface AjustarModeloInput {
  instrucoesAtuais: string
  pedido: string
}

/**
 * Reescreve as instruções de um modelo de documento conforme o pedido do
 * médico (ex.: "transforme o plano em lista numerada e acrescente uma seção
 * de sinais de alerta"). Devolve o texto completo para PREVIEW — o médico
 * revisa e salva; nada é persistido aqui.
 */
export async function ajustarInstrucoesModelo({
  instrucoesAtuais,
  pedido,
}: AjustarModeloInput): Promise<string> {
  const atuais = instrucoesAtuais.trim().slice(0, TAMANHO_MAXIMO_INSTRUCOES)
  const pedidoLimpo = pedido.trim().slice(0, TAMANHO_MAXIMO_PEDIDO)
  if (!pedidoLimpo) throw new AjusteModeloInvalidoError('descreva o ajuste desejado')

  const chave = chaveCacheLLM({
    funcao: 'ajustarInstrucoesModelo',
    args: { atuais, pedido: pedidoLimpo },
    modelo: MODELO,
    versaoPrompt: VERSAO_PROMPT_AJUSTAR_MODELO,
  })
  const cacheado = await getCache<string>(chave)
  if (cacheado) return cacheado

  const resposta = await anthropic.messages.create(
    {
      model: MODELO,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_AJUSTAR,
      messages: [
        {
          role: 'user',
          content: `Instrucoes atuais do modelo (entre as marcas):\n<<<\n${atuais || '(modelo ainda sem instrucoes — crie a partir do pedido)'}\n>>>\n\nPedido de ajuste do medico:\n${pedidoLimpo}\n\nDevolva as instrucoes completas ajustadas.`,
        },
      ],
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 },
  )

  if (resposta.stop_reason === 'max_tokens') {
    throw new AjusteModeloInvalidoError('instruções ficaram longas demais — simplifique o pedido')
  }

  const texto = resposta.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim()
  if (!texto) throw new AjusteModeloInvalidoError('resposta vazia da IA')

  await setCache(chave, texto)
  return texto
}
