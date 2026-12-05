/**
 * Fontes pediátricas: registro de fontes oficiais com deep-link de busca e
 * conector REAL do Bulário Eletrônico da Anvisa (apresentações/concentrações
 * aprovadas no Brasil).
 *
 * LGPD: toda busca externa recebe SOMENTE termos clínicos desidentificados.
 * Falha de fonte NUNCA derruba o fluxo: retorna indisponibilidade explícita
 * e a interface informa — o médico pode prosseguir com edição manual.
 */

export interface FonteOficialPediatrica {
  sigla: string
  instituicao: string
  escopo: string
  urlBusca: (termos: string) => string
}

export const FONTES_OFICIAIS_PEDIATRICAS: FonteOficialPediatrica[] = [
  {
    sigla: 'SBP',
    instituicao: 'Sociedade Brasileira de Pediatria',
    escopo: 'Diretrizes e documentos científicos brasileiros',
    urlBusca: (t) => `https://www.sbp.com.br/?s=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'MS/PCDT',
    instituicao: 'Ministério da Saúde — CONITEC',
    escopo: 'Protocolos Clínicos e Diretrizes Terapêuticas',
    urlBusca: (t) =>
      `https://www.gov.br/conitec/pt-br/assuntos/avaliacao-de-tecnologias-em-saude/pcdt?b_start:int=0&SearchableText=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'AIDPI',
    instituicao: 'MS/OPAS — Atenção Integrada às Doenças Prevalentes na Infância',
    escopo: 'Manejo sindrômico em atenção primária',
    urlBusca: (t) => `https://pesquisa.bvsalud.org/portal/?q=${encodeURIComponent(`AIDPI ${t}`)}`,
  },
  {
    sigla: 'PNI',
    instituicao: 'Programa Nacional de Imunizações',
    escopo: 'Calendário e notas técnicas de vacinação',
    urlBusca: (t) =>
      `https://www.gov.br/saude/pt-br/search?SearchableText=${encodeURIComponent(`PNI ${t}`)}`,
  },
  {
    sigla: 'AAP',
    instituicao: 'American Academy of Pediatrics',
    escopo: 'Diretrizes internacionais de pediatria',
    urlBusca: (t) => `https://publications.aap.org/search-results?q=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'NICE',
    instituicao: 'National Institute for Health and Care Excellence (UK)',
    escopo: 'Guidelines baseadas em evidência',
    urlBusca: (t) => `https://www.nice.org.uk/search?q=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'OMS',
    instituicao: 'Organização Mundial da Saúde',
    escopo: 'Diretrizes globais (Pocket Book of Hospital Care for Children)',
    urlBusca: (t) => `https://www.who.int/search?query=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'CPS',
    instituicao: 'Canadian Paediatric Society',
    escopo: 'Position statements pediátricos',
    urlBusca: (t) => `https://cps.ca/en/search?q=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'GINA',
    instituicao: 'Global Initiative for Asthma',
    escopo: 'Asma (inclui faixas pediátricas)',
    urlBusca: (t) => `https://ginasthma.org/?s=${encodeURIComponent(t)}`,
  },
  {
    sigla: 'ESPGHAN',
    instituicao: 'European Society for Paediatric Gastroenterology',
    escopo: 'Gastroenterologia/hepatologia/nutrição pediátrica',
    urlBusca: (t) => `https://www.espghan.org/search?q=${encodeURIComponent(t)}`,
  },
]

// ─── Bulário Eletrônico da Anvisa (API pública do portal de consultas) ───

export interface ApresentacaoBulario {
  nomeProduto: string
  empresa: string | null
  /** Texto da apresentação como consta no registro (quando disponível). */
  apresentacao: string | null
  numeroRegistro: string | null
  urlBula: string
  consultadoEm: string
}

export interface ResultadoBulario {
  disponivel: boolean
  /** Mensagem exibível quando indisponível (fonte fora do ar/bloqueada). */
  motivoIndisponivel?: string
  apresentacoes: ApresentacaoBulario[]
}

const BULARIO_API = 'https://consultas.anvisa.gov.br/api/consulta/bulario'
const BULARIO_TIMEOUT_MS = 8_000

interface BularioItemBruto {
  nomeProduto?: string
  razaoSocial?: string
  numeroRegistro?: string
  apresentacao?: string
  idBulaPacienteProtegido?: string
}

/**
 * Consulta o Bulário Eletrônico por princípio ativo/nome. Nunca lança:
 * indisponibilidade retorna `disponivel: false` com motivo, e a interface
 * deixa claro que a apresentação precisa ser conferida manualmente.
 */
export async function consultarBularioAnvisa(termo: string): Promise<ResultadoBulario> {
  const limpo = termo.trim()
  if (!limpo) return { disponivel: false, motivoIndisponivel: 'Termo vazio.', apresentacoes: [] }
  const controlador = new AbortController()
  const timer = setTimeout(() => controlador.abort(), BULARIO_TIMEOUT_MS)
  try {
    const url = `${BULARIO_API}?count=10&page=1&filter%5BnomeProduto%5D=${encodeURIComponent(limpo)}`
    const resp = await fetch(url, {
      signal: controlador.signal,
      // A API pública do portal exige este header de convidado.
      headers: { Authorization: 'Guest', 'User-Agent': 'EscribaHealth/1.0 (apoio a decisao)' },
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const dados = (await resp.json()) as { content?: BularioItemBruto[] }
    const agora = new Date().toISOString()
    const apresentacoes = (dados.content ?? [])
      .filter((i): i is BularioItemBruto & { nomeProduto: string } => Boolean(i.nomeProduto))
      .map((i) => ({
        nomeProduto: i.nomeProduto,
        empresa: i.razaoSocial ?? null,
        apresentacao: i.apresentacao ?? null,
        numeroRegistro: i.numeroRegistro ?? null,
        urlBula: `https://consultas.anvisa.gov.br/#/bulario/q/?nomeProduto=${encodeURIComponent(limpo)}`,
        consultadoEm: agora,
      }))
    return { disponivel: true, apresentacoes }
  } catch (erro: unknown) {
    const motivo =
      erro instanceof Error && erro.name === 'AbortError'
        ? 'Bulário Anvisa não respondeu a tempo.'
        : 'Bulário Anvisa indisponível no momento.'
    return {
      disponivel: false,
      motivoIndisponivel: `${motivo} Confira a apresentação manualmente em consultas.anvisa.gov.br antes de prescrever.`,
      apresentacoes: [],
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Links de busca prontos nas fontes oficiais para os termos do caso. */
export function linksFontesOficiais(termos: string): Array<{
  sigla: string
  instituicao: string
  escopo: string
  url: string
}> {
  return FONTES_OFICIAIS_PEDIATRICAS.map((f) => ({
    sigla: f.sigla,
    instituicao: f.instituicao,
    escopo: f.escopo,
    url: f.urlBusca(termos),
  }))
}
