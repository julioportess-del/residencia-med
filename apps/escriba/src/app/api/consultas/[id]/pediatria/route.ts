import { prismaClinico } from '@residencia-med/db-clinico'
import {
  apresentacaoSchema,
  calcularDosePediatrica,
  condutaPediatricaSchema,
  consultarBularioAnvisa,
  dadosPediatricosSchema,
  esquemaPosologicoSchema,
  extrairDadosPediatricos,
  gerarCondutaPediatrica,
  gerarOrientacoesResponsaveis,
  PediatriaInvalidaError,
  prepararFontesPediatricas,
  type FontesPediatricas,
} from '@residencia-med/ai/clinico'
import { z } from 'zod'
import { usuarioDaRequisicao } from '@/lib/auth-extensao'
import { mensagemFalhaIA } from '@/lib/erros-ia'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

interface Contexto {
  params: Promise<{ id: string }>
}

function erroJson(erro: string, status: number) {
  return Response.json({ ok: false, erro }, { status })
}

/**
 * Módulo pediátrico — apoio à decisão e prescrição.
 *
 * Etapas (uma chamada curta por requisição, como no /analisar):
 * - extrair     → dados pediátricos da transcrição, para revisão médica
 * - preparar    → termos desidentificados + evidências reais + fontes oficiais
 * - conduta     → resposta clínica estruturada (urgência determinística aplicada)
 * - calcular    → cálculo de dose DETERMINÍSTICO de um item (auditável)
 * - bulario     → apresentações/concentrações no Bulário Anvisa
 * - orientacoes → versão em linguagem simples para os responsáveis
 * - exportar    → auditoria da confirmação médica (nenhum dado clínico no log)
 *
 * LGPD: buscas externas recebem só termos clínicos desidentificados; logs
 * técnicos não carregam dados do paciente.
 */

const corpoSchema = z.object({
  etapa: z.enum([
    'extrair',
    'preparar',
    'conduta',
    'calcular',
    'bulario',
    'orientacoes',
    'exportar',
  ]),
  dados: dadosPediatricosSchema.optional(),
  camposConfirmados: z.array(z.string()).optional(),
  fontes: z.custom<FontesPediatricas>().optional(),
  conduta: condutaPediatricaSchema.optional(),
  calculo: z
    .object({
      pesoKg: z.number().nullable(),
      esquema: esquemaPosologicoSchema,
      apresentacao: apresentacaoSchema,
    })
    .optional(),
  termoBulario: z.string().max(120).optional(),
  itensReceita: z.array(z.string()).optional(),
})

export async function POST(req: Request, { params }: Contexto) {
  const { id } = await params
  const user = await usuarioDaRequisicao(req)
  if (!user) return erroJson('Não autenticado.', 401)

  const consulta = await prismaClinico.consulta.findFirst({
    where: { id, usuarioAuthId: user.id, excluidoEm: null },
    select: {
      id: true,
      transcricao: { select: { texto: true } },
      paciente: {
        select: {
          alergias: true,
          medicamentos: true,
          condicoesCronicas: true,
          dataNascimento: true,
        },
      },
    },
  })
  if (!consulta) return erroJson('Consulta não encontrada.', 404)

  const parseCorpo = corpoSchema.safeParse(await req.json().catch(() => ({})))
  if (!parseCorpo.success) return erroJson('Requisição inválida.', 400)
  const corpo = parseCorpo.data

  const transcricao = consulta.transcricao?.texto?.trim()
  const t0 = Date.now()

  try {
    switch (corpo.etapa) {
      case 'extrair': {
        if (!transcricao) {
          return erroJson(
            'Esta consulta ainda não tem transcrição — grave a consulta primeiro.',
            422,
          )
        }
        const p = consulta.paciente
        const contexto = p
          ? [
              p.alergias.length ? `Alergias no cadastro: ${p.alergias.join('; ')}` : null,
              p.medicamentos.length ? `Medicações no cadastro: ${p.medicamentos.join('; ')}` : null,
              p.condicoesCronicas.length
                ? `Condições crônicas no cadastro: ${p.condicoesCronicas.join('; ')}`
                : null,
            ]
              .filter(Boolean)
              .join('\n')
          : undefined
        const dados = await extrairDadosPediatricos(transcricao, contexto)
        console.info(`[pediatria] etapa=extrair ms=${Date.now() - t0}`)
        return Response.json({ ok: true, dados })
      }

      case 'preparar': {
        if (!transcricao) return erroJson('Sem transcrição.', 422)
        if (!corpo.dados) return erroJson('Envie os dados revisados.', 400)
        const fontes = await prepararFontesPediatricas(transcricao, corpo.dados)
        console.info(
          `[pediatria] etapa=preparar ms=${Date.now() - t0} evidencias=${fontes.evidencias.length}`,
        )
        return Response.json({ ok: true, fontes })
      }

      case 'conduta': {
        if (!transcricao) return erroJson('Sem transcrição.', 422)
        if (!corpo.dados || !corpo.fontes) return erroJson('Envie dados e fontes.', 400)
        const resultado = await gerarCondutaPediatrica({
          transcricao,
          dados: corpo.dados,
          camposConfirmadosPeloMedico: corpo.camposConfirmados ?? [],
          fontes: corpo.fontes,
        })
        await prismaClinico.logAcesso.create({
          data: { usuarioAuthId: user.id, acao: 'PEDIATRIA_CONDUTA_IA', consultaId: consulta.id },
        })
        console.info(`[pediatria] etapa=conduta ms=${Date.now() - t0}`)
        return Response.json({ ok: true, ...resultado })
      }

      case 'calcular': {
        if (!corpo.calculo) return erroJson('Envie peso, esquema e apresentação.', 400)
        const resultado = calcularDosePediatrica(corpo.calculo)
        return Response.json({ ok: true, resultado })
      }

      case 'bulario': {
        if (!corpo.termoBulario?.trim()) return erroJson('Informe o princípio ativo.', 400)
        // Termo é nome de medicamento — nunca dado do paciente.
        const bulario = await consultarBularioAnvisa(corpo.termoBulario)
        console.info(
          `[pediatria] etapa=bulario ms=${Date.now() - t0} disponivel=${bulario.disponivel}`,
        )
        return Response.json({ ok: true, bulario })
      }

      case 'orientacoes': {
        if (!corpo.dados || !corpo.conduta) return erroJson('Envie dados e conduta.', 400)
        const texto = await gerarOrientacoesResponsaveis({
          dados: corpo.dados,
          conduta: corpo.conduta,
          itensReceita: corpo.itensReceita ?? [],
        })
        console.info(`[pediatria] etapa=orientacoes ms=${Date.now() - t0}`)
        return Response.json({ ok: true, texto })
      }

      case 'exportar': {
        // Auditoria: quem revisou/confirmou o rascunho — sem dados clínicos.
        await prismaClinico.logAcesso.create({
          data: {
            usuarioAuthId: user.id,
            acao: 'PEDIATRIA_RECEITA_CONFIRMADA',
            consultaId: consulta.id,
          },
        })
        return Response.json({ ok: true })
      }
    }
  } catch (erro: unknown) {
    console.error(
      `[pediatria] falha etapa=${corpo.etapa} ms=${Date.now() - t0}:`,
      erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro),
    )
    if (erro instanceof PediatriaInvalidaError) return erroJson(erro.message, 422)
    const falha = mensagemFalhaIA(erro)
    return erroJson(falha.mensagem, falha.status)
  }
}
