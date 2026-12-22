import type { EstruturaClinica, ModeloEvolucaoTexto } from './tipos'

/** Junta um array em linhas com bullet, ou null se vazio. */
function lista(itens?: string[]): string | null {
  if (!itens || itens.length === 0) return null
  return itens.map((i) => `- ${i}`).join('\n')
}

/** Acrescenta "Rotulo: valor" a um buffer se valor existir. */
function linha(rotulo: string, valor?: string | null): string | null {
  const v = valor?.trim()
  return v ? `${rotulo}: ${v}` : null
}

function blocosSubjetivo(e: EstruturaClinica): string[] {
  const s = e.subjetivo
  return [
    linha('Queixa principal', s.queixaPrincipal),
    linha('HDA', s.historiaDoencaAtual),
    s.antecedentesPessoais?.length
      ? `Antecedentes pessoais:\n${lista(s.antecedentesPessoais)}`
      : null,
    s.antecedentesFamiliares?.length
      ? `Antecedentes familiares:\n${lista(s.antecedentesFamiliares)}`
      : null,
    s.medicacoesEmUso?.length ? `Medicacoes em uso:\n${lista(s.medicacoesEmUso)}` : null,
    s.alergias?.length ? `Alergias:\n${lista(s.alergias)}` : null,
    s.habitosVida?.length ? `Habitos de vida:\n${lista(s.habitosVida)}` : null,
  ].filter((x): x is string => x !== null)
}

function blocosObjetivo(e: EstruturaClinica): string[] {
  const o = e.objetivo
  // Exame fisico NAO entra aqui: tem secao propria obrigatoria ao final
  // (secaoExameFisico), separada da historia/avaliacao/conduta.
  return [
    linha('Sinais vitais', o.sinaisVitais),
    o.examesComplementares?.length
      ? `Exames complementares:\n${lista(o.examesComplementares)}`
      : null,
  ].filter((x): x is string => x !== null)
}

/**
 * Secao EXAME FISICO — obrigatoria ao final de toda evolucao.
 * Regra critica: traz SOMENTE o que o medico verbalizou na consulta ou
 * escreveu depois no campo de exame fisico. Nada e preenchido como
 * "normal"; as sugestoes da IA sao dica de UI e NUNCA entram neste texto.
 */
export function secaoExameFisico(e: EstruturaClinica): string {
  const achados = e.objetivo.exameFisico?.trim()
  return `EXAME FISICO\n${
    achados ?? 'Nenhum achado de exame fisico foi registrado durante a consulta.'
  }`
}

function blocosAvaliacao(e: EstruturaClinica): string[] {
  const a = e.avaliacao
  const cid = a.cidSugerido?.length
    ? `CID sugerido (revisar):\n${a.cidSugerido.map((c) => `- ${c.codigo} — ${c.descricao}`).join('\n')}`
    : null
  return [
    a.hipotesesDiagnosticas?.length
      ? `Hipoteses diagnosticas:\n${lista(a.hipotesesDiagnosticas)}`
      : null,
    cid,
    linha('Raciocinio clinico', a.raciocinioClinico),
  ].filter((x): x is string => x !== null)
}

function blocosPlano(e: EstruturaClinica): string[] {
  const p = e.plano
  return [
    linha('Conduta', p.conduta),
    p.prescricoes?.length ? `Prescricoes:\n${lista(p.prescricoes)}` : null,
    p.examesSolicitados?.length ? `Exames solicitados:\n${lista(p.examesSolicitados)}` : null,
    p.orientacoes?.length ? `Orientacoes:\n${lista(p.orientacoes)}` : null,
    p.encaminhamentos?.length ? `Encaminhamentos:\n${lista(p.encaminhamentos)}` : null,
    linha('Retorno', p.retorno),
    p.sinaisDeAlerta?.length ? `Sinais de alerta:\n${lista(p.sinaisDeAlerta)}` : null,
  ].filter((x): x is string => x !== null)
}

function secao(titulo: string, blocos: string[]): string | null {
  if (blocos.length === 0) return null
  return `${titulo}\n${blocos.join('\n')}`
}

/** Evolucao SOAP: secoes S / O / A / P rotuladas. */
export function renderizarSoap(e: EstruturaClinica): string {
  const secoes = [
    secao('# S — Subjetivo', blocosSubjetivo(e)),
    secao('# O — Objetivo', blocosObjetivo(e)),
    secao('# A — Avaliacao', blocosAvaliacao(e)),
    secao('# P — Plano', blocosPlano(e)),
    `# ${secaoExameFisico(e)}`,
  ].filter((x): x is string => x !== null)
  return secoes.join('\n\n').trim()
}

/** Evolucao corrida: narrativa em prosa; fallback monta a partir dos blocos. */
export function renderizarCorrida(e: EstruturaClinica): string {
  const narrativa = e.narrativaCorrida?.trim()
  if (narrativa) return `${narrativa}\n\n${secaoExameFisico(e)}`
  // Fallback: concatena os blocos em texto continuo.
  const todos = [
    ...blocosSubjetivo(e),
    ...blocosObjetivo(e),
    ...blocosAvaliacao(e),
    ...blocosPlano(e),
  ]
  const corpo = todos.join(' ').replace(/\n+/g, ' ').trim()
  return `${corpo}\n\n${secaoExameFisico(e)}`.trim()
}

/** Evolucao UBS: formato enxuto p/ atencao primaria (queixa, exame, conduta). */
export function renderizarUbs(e: EstruturaClinica): string {
  const s = e.subjetivo
  const a = e.avaliacao
  const queixa = [s.queixaPrincipal, s.historiaDoencaAtual].filter(Boolean).join('. ')
  const blocos = [
    queixa ? `Subjetivo: ${queixa}` : null,
    secao('Objetivo:', blocosObjetivo(e)),
    a.hipotesesDiagnosticas?.length ? `Avaliacao: ${a.hipotesesDiagnosticas.join('; ')}` : null,
    secao('Plano:', blocosPlano(e)),
    secaoExameFisico(e),
  ].filter((x): x is string => x !== null)
  return blocos.join('\n\n').trim()
}

export interface EvolucoesRenderizadas {
  soap: string
  corrida: string
  ubs: string
}

/** Renderiza os tres formatos de evolucao a partir da estrutura clinica. */
export function renderizarEvolucoes(e: EstruturaClinica): EvolucoesRenderizadas {
  return {
    soap: renderizarSoap(e),
    corrida: renderizarCorrida(e),
    ubs: renderizarUbs(e),
  }
}

export interface OpcoesNotaAtendimento {
  /**
   * Linhas de prescrição CALCULADAS e confirmadas pelo médico na aba
   * Pediatria (motor determinístico). Quando presentes, substituem as
   * prescrições extraídas da fala — a dose auditável vence a dose ditada.
   */
  prescricaoPediatrica?: string[]
}

/**
 * Nota de Atendimento — documento ÚNICO, pronto para copiar e colar no
 * prontuário do sistema que o médico usa (UBS, Amil, Feegow etc.).
 * Reúne anamnese, exame, hipótese diagnóstica, conduta, prescrição e
 * orientações em seções rotuladas; seções sem conteúdo são omitidas
 * (exceto EXAME FISICO, obrigatório por regra do produto).
 */
export function renderizarNotaAtendimento(
  e: EstruturaClinica,
  opcoes?: OpcoesNotaAtendimento,
): string {
  const s = e.subjetivo
  const o = e.objetivo
  const a = e.avaliacao
  const p = e.plano

  const bloco = (titulo: string, corpo?: string | null): string | null => {
    const v = corpo?.trim()
    return v ? `${titulo}\n${v}` : null
  }
  const blocoLista = (titulo: string, itens?: string[]): string | null =>
    itens?.length ? `${titulo}\n${lista(itens)}` : null

  const prescricaoPed = opcoes?.prescricaoPediatrica?.filter((l) => l.trim())
  const prescricao = prescricaoPed?.length
    ? `PRESCRICAO (doses calculadas e confirmadas na aba Pediatria)\n${lista(prescricaoPed)}`
    : blocoLista('PRESCRICAO', p.prescricoes)

  const hd = [
    a.hipotesesDiagnosticas?.length ? lista(a.hipotesesDiagnosticas) : null,
    a.cidSugerido?.length
      ? `CID sugerido (revisar):\n${a.cidSugerido.map((c) => `- ${c.codigo} — ${c.descricao}`).join('\n')}`
      : null,
    a.raciocinioClinico?.trim() ? `Raciocinio: ${a.raciocinioClinico.trim()}` : null,
  ].filter((x): x is string => x !== null)

  const secoes = [
    bloco('QUEIXA PRINCIPAL', s.queixaPrincipal),
    bloco('HISTORIA DA DOENCA ATUAL', s.historiaDoencaAtual),
    blocoLista('ANTECEDENTES PESSOAIS', s.antecedentesPessoais),
    blocoLista('ANTECEDENTES FAMILIARES', s.antecedentesFamiliares),
    blocoLista('MEDICACOES EM USO', s.medicacoesEmUso),
    blocoLista('ALERGIAS', s.alergias),
    blocoLista('HABITOS DE VIDA', s.habitosVida),
    bloco('SINAIS VITAIS', o.sinaisVitais),
    secaoExameFisico(e),
    blocoLista('EXAMES COMPLEMENTARES (trazidos/relatados)', o.examesComplementares),
    hd.length ? `HIPOTESE DIAGNOSTICA\n${hd.join('\n')}` : null,
    bloco('CONDUTA', p.conduta),
    prescricao,
    blocoLista('EXAMES SOLICITADOS', p.examesSolicitados),
    blocoLista('ORIENTACOES', p.orientacoes),
    blocoLista('ENCAMINHAMENTOS', p.encaminhamentos),
    bloco('RETORNO', p.retorno),
    blocoLista('SINAIS DE ALERTA', p.sinaisDeAlerta),
  ].filter((x): x is string => x !== null)

  return secoes.join('\n\n').trim()
}

export function renderizarModelo(e: EstruturaClinica, modelo: ModeloEvolucaoTexto): string {
  if (modelo === 'CORRIDA') return renderizarCorrida(e)
  if (modelo === 'UBS') return renderizarUbs(e)
  return renderizarSoap(e)
}
