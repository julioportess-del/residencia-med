import { anthropic } from '../../clients'
import { chaveCacheLLM, getCache, setCache } from '../../cache'
import { buscarEvidencias, formatarEvidenciasParaPrompt, type Evidencia } from '../evidencias'
import { extrairTermosBuscaClinica } from '../analisar-consulta'
import { linksFontesOficiais } from './fontes'
import { avaliarUrgenciaPediatrica, idadeEmDias, type ResultadoUrgencia } from './urgencia'
import {
  condutaPediatricaSchema,
  dadosPediatricosSchema,
  type CondutaPediatrica,
  type DadosPediatricos,
} from './tipos'

/**
 * Orquestração de IA do módulo pediátrico. O modelo extrai dados e identifica
 * esquemas DOCUMENTADOS nas fontes; a matemática fica no calculo-dose.ts e a
 * triagem de urgência determinística em urgencia.ts (a IA pode somar urgência,
 * nunca reduzir a determinística).
 */

export const VERSAO_PROMPT_PEDIATRIA = '2026-12-05.1'

const MODELO = process.env.ANALISE_MODEL ?? process.env.MODELO_ANTHROPIC ?? 'claude-sonnet-4-6'
const MODELO_EXTRACAO = process.env.ESTRUTURAR_MODEL ?? 'claude-haiku-4-5-20251001'
const TIMEOUT_MS = 45_000
const MAX_CHARS_TRANSCRICAO = 14_000

export class PediatriaInvalidaError extends Error {
  constructor(detalhe: string) {
    super(detalhe)
    this.name = 'PediatriaInvalidaError'
  }
}

function extrairJson(texto: string): string {
  const inicio = texto.indexOf('{')
  if (inicio === -1) throw new PediatriaInvalidaError('resposta sem JSON')
  let prof = 0
  let emStr = false
  let esc = false
  for (let i = inicio; i < texto.length; i++) {
    const ch = texto[i]
    if (emStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') emStr = false
      continue
    }
    if (ch === '"') emStr = true
    else if (ch === '{') prof++
    else if (ch === '}') {
      prof--
      if (prof === 0) return texto.slice(inicio, i + 1)
    }
  }
  throw new PediatriaInvalidaError('JSON incompleto na resposta')
}

function textoDaResposta(resposta: { content: Array<{ type: string; text?: string }> }): string {
  return resposta.content.map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join('')
}

function limitarTranscricao(t: string): string {
  if (t.length <= MAX_CHARS_TRANSCRICAO) return t
  const metade = Math.floor(MAX_CHARS_TRANSCRICAO / 2)
  return `${t.slice(0, metade)}\n\n[... trecho intermediário omitido ...]\n\n${t.slice(-metade)}`
}

// ─── 1. Extração de dados pediátricos para revisão médica ───

const SYSTEM_EXTRACAO = `Você extrai dados clínicos pediátricos de uma transcrição de consulta no Brasil, para REVISÃO MÉDICA.

REGRAS CRÍTICAS:
- Extraia SOMENTE o que foi dito. Dado não mencionado = null (desconhecido). NUNCA presuma "sem alergias" ou "sem comorbidades": ausência de menção é null, não [].
- Use [] apenas quando a negativa foi EXPLÍCITA na conversa (ex.: "não tem alergia a nada").
- Idade: preencha texto como dito e converta para dias/meses/anos nos campos numéricos quando a fala permitir. Em menores de 2 anos, priorize meses; em menores de 3 meses, priorize dias.
- Recém-nascido/prematuro: capture idade gestacional e pós-menstrual SE ditas.
- Peso: apenas se dito, em kg; capture quando foi aferido (dataAfericaoPeso) se mencionado.
- Não invente valores de sinais vitais nem achados de exame.

Responda APENAS com JSON válido no formato:
{"idade":{"texto":str|null,"dias":num|null,"meses":num|null,"anos":num|null},"prematuridade":{"ehPrematuro":bool|null,"idadeGestacionalSemanas":num|null,"idadePosMenstrualSemanas":num|null},"pesoKg":num|null,"dataAfericaoPeso":str|null,"alergias":[{"substancia":str,"reacao":str|null}]|null,"medicacoesEmUso":[str]|null,"comorbidades":[str]|null,"duracaoSintomas":str|null,"sinaisVitais":str|null,"achadosExame":str|null}`

export async function extrairDadosPediatricos(
  transcricao: string,
  contextoClinico?: string,
): Promise<DadosPediatricos> {
  const entrada = limitarTranscricao(transcricao.trim())
  if (!entrada) throw new PediatriaInvalidaError('Transcrição vazia.')

  const chave = chaveCacheLLM({
    funcao: 'extrairDadosPediatricos',
    args: { transcricao: entrada, contextoClinico: contextoClinico ?? '' },
    modelo: MODELO_EXTRACAO,
    versaoPrompt: VERSAO_PROMPT_PEDIATRIA,
  })
  const cacheado = await getCache<DadosPediatricos>(chave)
  if (cacheado) return cacheado

  const resposta = await anthropic.messages.create(
    {
      model: MODELO_EXTRACAO,
      max_tokens: 1200,
      system: SYSTEM_EXTRACAO,
      messages: [
        {
          role: 'user',
          content: `${contextoClinico ? `CONTEXTO DO CADASTRO (pode complementar, não substitui a fala):\n${contextoClinico}\n\n` : ''}TRANSCRIÇÃO:\n${entrada}`,
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  )
  const parse = dadosPediatricosSchema.safeParse(JSON.parse(extrairJson(textoDaResposta(resposta))))
  if (!parse.success) {
    throw new PediatriaInvalidaError('Extração pediátrica em formato inesperado — tente de novo.')
  }
  await setCache(chave, parse.data)
  return parse.data
}

// ─── 2. Preparo de fontes (busca REAL + links oficiais) ───

export interface FontesPediatricas {
  termosBusca: string
  evidencias: Evidencia[]
  fontesOficiais: ReturnType<typeof linksFontesOficiais>
}

export async function prepararFontesPediatricas(
  transcricao: string,
  dados: DadosPediatricos,
): Promise<FontesPediatricas> {
  // Termos SEMPRE desidentificados (LGPD) — reutiliza o extrator do Copilot.
  // A faixa etária entra na busca (filtra fontes por idade), nunca o paciente.
  const termosBase = await extrairTermosBuscaClinica(limitarTranscricao(transcricao))
  const dias = idadeEmDias(dados)
  const faixa =
    dias == null
      ? 'pediatric'
      : dias < 28
        ? 'neonate'
        : dias < 365
          ? 'infant'
          : dias < 4_380
            ? 'child'
            : 'adolescent'
  const termosBusca = `${termosBase} ${faixa}`.trim()
  const evidencias = await buscarEvidencias(termosBusca, 4)
  return { termosBusca, evidencias, fontesOficiais: linksFontesOficiais(termosBusca) }
}

// ─── 3. Conduta pediátrica estruturada ───

const SYSTEM_CONDUTA = `Você é apoio à decisão clínica PEDIÁTRICA para médicos no Brasil, estritamente baseado em evidências.

HIERARQUIA DE FONTES: diretrizes brasileiras (SBP, Ministério da Saúde/PCDT, AIDPI, PNI) > internacionais (AAP, NICE, OMS, CPS; GINA p/ asma, ESPGHAN p/ gastro) > revisões sistemáticas/Cochrane > estudos primários. Filtre por idade, gravidade e aplicabilidade no Brasil.

REGRAS INVIOLÁVEIS:
1. DADO AUSENTE É DESCONHECIDO. "alergias": null significa NÃO INFORMADO — escreva "alergias não informadas" nas pendências e NUNCA "sem alergias". Se faltar dado que muda indicação, dose ou segurança (ex.: peso), liste em pendencias e NÃO proponha esquema dependente dele.
2. VOCÊ NÃO CALCULA DOSE. Você identifica o ESQUEMA DOCUMENTADO na fonte (mg/kg/dia OU mg/kg/dose — distinga explicitamente no campo tipo), tomadas/dia, duração, via e limites máximos. A matemática é de um serviço determinístico.
3. REFERÊNCIAS: quando usar uma evidência da lista numerada fornecida, aponte indiceEvidencia=[n] e fonteVerificada=true. Diretriz que você conhece com segurança mas NÃO está na lista: cite instituição/título/ano, indiceEvidencia=null e fonteVerificada=false (a interface marcará como pendente de verificação). NUNCA invente título, DOI, página ou trecho. Abstract/título isolado NÃO sustenta dose.
4. Se não houver evidência verificável para um esquema, NÃO o proponha como validado: registre em alertas que não há fonte verificável e deixe tratamentos sem esse item (o médico edita manualmente).
5. Urgência conforme faixa etária e protocolo (ex.: febre em < 3 meses, sinais de toxemia, desidratação grave) → nivel URGENTE com motivo, encaminhamento ANTES de receita.
6. Preveja condutas de SUPORTE E OBSERVAÇÃO sem medicamento quando for o indicado (tratamentos: []).
7. Off-label: marque eh=true e aponte a evidência que o sustenta.
8. Divergência relevante entre fontes: liste em divergencias com as recomendações lado a lado e o contexto da diferença quando identificável.
9. Idade em dias/meses quando a faixa muda a decisão; em RN/prematuro considere idade gestacional/pós-menstrual se fornecida.

Responda APENAS com JSON válido no formato (chaves exatamente assim):
{"alertas":[str],"resumoCaso":{"confirmados":[str],"pendencias":[str]},"hipotese":{"principal":{"nome":str,"achados":[str]},"diferenciais":[{"nome":str,"achados":[str],"mudaConduta":str}]},"conduta":{"medidasSuporte":[str],"exames":[{"nome":str,"justificativa":str}],"encaminhamento":str|null,"urgencia":{"nivel":"URGENTE"|"ATENCAO"|"AMBULATORIAL","motivo":str|null}},"tratamentos":[{"dcb":str,"indicacao":str,"esquema":{"tipo":"MG_KG_DIA"|"MG_KG_DOSE"|"DOSE_FIXA","valorMg":num,"tomadasPorDia":int,"duracaoDias":int,"via":str,"doseMaxPorTomadaMg":num|null,"doseMaxDiariaMg":num|null,"esquemaOriginal":str},"apresentacaoSugerida":str|null,"justificativa":str,"fonte":{"instituicao":str,"titulo":str,"anoOuVersao":str|null,"secao":str|null,"indiceEvidencia":int|null},"fonteVerificada":bool,"offLabel":{"eh":bool,"evidencia":str|null},"alternativas":[str]}],"reavaliacao":{"prazo":str,"sinaisAlarme":[str]},"divergencias":[{"tema":str,"opcoes":[{"fonte":str,"recomendacao":str}],"contexto":str|null}]}`

export interface EntradaConduta {
  transcricao: string
  dados: DadosPediatricos
  /** Campos que o médico confirmou/editou (para o resumo do caso). */
  camposConfirmadosPeloMedico: string[]
  fontes: FontesPediatricas
}

export interface ResultadoConduta {
  conduta: CondutaPediatrica
  /** Triagem determinística — prevalece sobre a IA quando mais grave. */
  urgenciaDeterministica: ResultadoUrgencia
  bloqueiaReceitaAmbulatorial: boolean
}

export async function gerarCondutaPediatrica(entrada: EntradaConduta): Promise<ResultadoConduta> {
  const { dados, fontes } = entrada
  const blocoEvidencias = formatarEvidenciasParaPrompt(fontes.evidencias)

  const resumoDados = JSON.stringify(dados)
  const confirmados =
    entrada.camposConfirmadosPeloMedico.length > 0
      ? `Campos CONFIRMADOS pelo médico: ${entrada.camposConfirmadosPeloMedico.join(', ')}. Os demais vieram só da transcrição.`
      : 'Nenhum campo foi confirmado pelo médico ainda — trate tudo como vindo da transcrição.'

  const resposta = await anthropic.messages.create(
    {
      model: MODELO,
      max_tokens: 3000,
      system: SYSTEM_CONDUTA,
      messages: [
        {
          role: 'user',
          content: `DADOS PEDIÁTRICOS (null = NÃO INFORMADO):\n${resumoDados}\n\n${confirmados}\n\nTRANSCRIÇÃO (recorte):\n${limitarTranscricao(entrada.transcricao)}\n\n${blocoEvidencias ? `EVIDÊNCIAS DISPONÍVEIS (reais, verificadas — cite por índice):\n${blocoEvidencias}` : 'SEM evidências recuperadas nas bases — declare a limitação e não valide esquemas sem fonte.'}`,
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  )
  if (resposta.stop_reason === 'max_tokens') {
    throw new PediatriaInvalidaError('Resposta excedeu o limite — tente novamente.')
  }
  const parse = condutaPediatricaSchema.safeParse(
    JSON.parse(extrairJson(textoDaResposta(resposta))),
  )
  if (!parse.success) {
    throw new PediatriaInvalidaError('Conduta em formato inesperado — tente novamente.')
  }

  // Urgência determinística NUNCA é rebaixada pela IA.
  const det = avaliarUrgenciaPediatrica(dados)
  const conduta = parse.data
  const bloqueia = det.bloqueiaReceitaAmbulatorial || conduta.conduta.urgencia.nivel === 'URGENTE'
  if (det.nivel === 'URGENTE' && conduta.conduta.urgencia.nivel !== 'URGENTE') {
    conduta.conduta.urgencia = {
      nivel: 'URGENTE',
      motivo: det.motivos.join(' ') || conduta.conduta.urgencia.motivo || null,
    }
    conduta.alertas = [...det.motivos, ...conduta.alertas]
  }
  return { conduta, urgenciaDeterministica: det, bloqueiaReceitaAmbulatorial: bloqueia }
}

// ─── 4. Orientações aos responsáveis (linguagem simples) ───

const SYSTEM_ORIENTACOES = `Você escreve orientações PARA OS RESPONSÁVEIS de um paciente pediátrico, em português simples do Brasil (sem jargão), a partir da conduta médica revisada.

Inclua, quando aplicável:
- Como dar cada medicamento: horários ou intervalos claros ("de 8 em 8 horas"), medida em mL com seringa/copo dosador, por quantos dias, e terminar o tratamento.
- Cuidados de suporte em casa (hidratação, temperatura, conforto).
- Quando reavaliar/retornar e, em destaque, os SINAIS DE ALARME que exigem procurar atendimento imediato.
Não adicione medicamentos nem doses que não estejam na lista fornecida. Não use markdown complexo: títulos curtos em maiúsculas e listas com "-".`

export interface EntradaOrientacoes {
  dados: DadosPediatricos
  conduta: CondutaPediatrica
  /** Linhas da receita JÁ REVISADAS pelo médico (texto final por item). */
  itensReceita: string[]
}

export async function gerarOrientacoesResponsaveis(e: EntradaOrientacoes): Promise<string> {
  const resposta = await anthropic.messages.create(
    {
      model: MODELO_EXTRACAO,
      max_tokens: 1200,
      system: SYSTEM_ORIENTACOES,
      messages: [
        {
          role: 'user',
          content: `CONDUTA (suporte): ${e.conduta.conduta.medidasSuporte.join('; ') || 'nenhuma'}\nREAVALIAÇÃO: ${e.conduta.reavaliacao.prazo}\nSINAIS DE ALARME: ${e.conduta.reavaliacao.sinaisAlarme.join('; ')}\nMEDICAMENTOS REVISADOS:\n${e.itensReceita.length > 0 ? e.itensReceita.map((i, n) => `${n + 1}. ${i}`).join('\n') : '(nenhum medicamento — conduta de suporte e observação)'}`,
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  )
  const texto = textoDaResposta(resposta).trim()
  if (!texto) throw new PediatriaInvalidaError('Orientações vazias — tente novamente.')
  return texto
}
