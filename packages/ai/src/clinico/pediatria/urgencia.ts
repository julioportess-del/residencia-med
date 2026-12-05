import type { DadosPediatricos } from './tipos'

/**
 * Triagem de urgência pediátrica DETERMINÍSTICA por faixa etária.
 *
 * Regra clássica implementada em código (não depende da IA): febre em
 * lactente jovem exige avaliação presencial/protocolo de sepse antes de
 * qualquer conduta ambulatorial. A IA pode ADICIONAR urgência (nunca
 * remover a deste serviço). Urgência URGENTE bloqueia a finalização da
 * receita ambulatorial gerada pelo sistema.
 */

export interface ResultadoUrgencia {
  nivel: 'URGENTE' | 'ATENCAO' | 'AMBULATORIAL'
  motivos: string[]
  bloqueiaReceitaAmbulatorial: boolean
}

const FEBRE_LIMIAR_C = 38
/** Lactente jovem: < 90 dias (protocolos de febre sem sinais localizatórios). */
const LACTENTE_JOVEM_DIAS = 90
const RN_DIAS = 28

/** Extrai a temperatura (°C) de um texto de sinais vitais, se presente. */
export function extrairTemperaturaC(texto: string | null | undefined): number | null {
  if (!texto) return null
  // "38,5", "38.5", "T 39", "Tax: 38", evitando pegar FC/FR/SatO2.
  const m = /(?:t(?:ax|emp)?\.?\s*:?\s*)?(3[5-9]|4[0-2])[.,]?(\d)?\s*(?:°|graus|º|c\b)?/i.exec(
    texto,
  )
  if (!m) return null
  const inteiro = Number(m[1])
  const decimal = m[2] ? Number(m[2]) / 10 : 0
  const t = inteiro + decimal
  return t >= 34 && t <= 43 ? t : null
}

/** Idade em dias a partir do que foi informado (dias > meses > anos). */
export function idadeEmDias(d: DadosPediatricos): number | null {
  const i = d.idade
  if (i.dias != null) return i.dias
  if (i.meses != null) return Math.round(i.meses * 30.44)
  if (i.anos != null) return Math.round(i.anos * 365.25)
  return null
}

export function avaliarUrgenciaPediatrica(dados: DadosPediatricos): ResultadoUrgencia {
  const motivos: string[] = []
  const dias = idadeEmDias(dados)
  const temp = extrairTemperaturaC(dados.sinaisVitais)

  if (dias != null && dias < LACTENTE_JOVEM_DIAS && temp != null && temp >= FEBRE_LIMIAR_C) {
    const faixa = dias < RN_DIAS ? 'recém-nascido' : 'lactente jovem (< 3 meses)'
    motivos.push(
      `Febre (${String(temp).replace('.', ',')} °C) em ${faixa}: avaliação presencial prioritária conforme protocolo de febre sem sinais localizatórios — NÃO finalizar conduta ambulatorial pelo sistema.`,
    )
  }
  if (dias != null && dias < RN_DIAS) {
    const semIG =
      dados.prematuridade.ehPrematuro == null && dados.prematuridade.idadeGestacionalSemanas == null
    if (semIG) {
      motivos.push(
        'Recém-nascido sem idade gestacional informada — confirme IG/idade pós-menstrual quando o protocolo exigir.',
      )
    }
  }

  const urgente = motivos.some((m) => m.includes('presencial prioritária'))
  return {
    nivel: urgente ? 'URGENTE' : motivos.length > 0 ? 'ATENCAO' : 'AMBULATORIAL',
    motivos,
    bloqueiaReceitaAmbulatorial: urgente,
  }
}
