import { NextResponse } from 'next/server'
import { prismaClinico } from '@residencia-med/db-clinico'
import { transcreverAudio, TranscricaoVaziaError } from '@residencia-med/ai/clinico'
import { usuarioDaRequisicao } from '@/lib/auth-extensao'

export const dynamic = 'force-dynamic'
// Cada chunk é curto (~90 s de áudio) → transcrição rápida, dentro do limite Hobby.
export const maxDuration = 60
// iad1: desde dez/2026 a OpenAI recusa conexões vindas de gru1 ("Connection
// error." em todo chunk). Só esta rota roda nos EUA; o resto do app fica em gru1.
export const preferredRegion = 'iad1'

const TAMANHO_MAXIMO_BYTES = 25 * 1024 * 1024

type Contexto = { params: Promise<{ id: string }> }

function erroJson(mensagem: string, status: number) {
  return NextResponse.json({ ok: false, erro: mensagem }, { status })
}

/**
 * Transcreve UM trecho (chunk) de áudio. O navegador corta o áudio completo em
 * vários chunks e chama este endpoint para cada um — assim consultas de qualquer
 * duração cabem no limite de tempo/tamanho da função serverless (plano grátis).
 * Áudio nunca persistido (LGPD): vive só em memória durante a transcrição.
 */
export async function POST(req: Request, { params }: Contexto) {
  const { id } = await params

  const user = await usuarioDaRequisicao(req)
  if (!user) return erroJson('Não autenticado.', 401)

  // Multi-tenant: só a consulta do próprio médico, ainda em gravação.
  const consulta = await prismaClinico.consulta.findFirst({
    where: { id, usuarioAuthId: user.id, excluidoEm: null },
    select: { id: true, status: true },
  })
  if (!consulta) return erroJson('Consulta não encontrada.', 404)
  if (consulta.status === 'REVISADO') {
    return erroJson('Esta consulta já foi finalizada.', 409)
  }

  const form = await req.formData()
  const arquivo = form.get('audio')
  if (!(arquivo instanceof File)) return erroJson('Áudio ausente no envio.', 400)
  if (arquivo.size === 0) return erroJson('Trecho de áudio vazio.', 400)
  if (arquivo.size > TAMANHO_MAXIMO_BYTES) {
    return erroJson('Trecho de áudio grande demais.', 413)
  }

  const bytes = Buffer.from(await arquivo.arrayBuffer())

  try {
    const texto = await transcreverAudio(bytes, arquivo.name || 'chunk.wav')
    return NextResponse.json({ ok: true, texto })
  } catch (erro: unknown) {
    const causa = erro instanceof Error && erro.cause instanceof Error ? erro.cause.message : ''
    console.error(
      '[transcrever-chunk] falha:',
      erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro),
      causa ? `| causa: ${causa}` : '',
    )
    if (erro instanceof TranscricaoVaziaError) {
      // Trecho sem fala (silêncio) — devolve vazio, não é erro fatal.
      return NextResponse.json({ ok: true, texto: '' })
    }
    if (erro instanceof Error && erro.name === 'IAIndisponivelError') {
      return erroJson(erro.message, 500)
    }
    // Erro da API da OpenAI: dizer a CAUSA ao médico em vez de mensagem
    // genérica — chave revogada e crédito esgotado têm conserto diferente.
    const statusOpenAI = (erro as { status?: unknown }).status
    if (statusOpenAI === 401) {
      return erroJson(
        'Transcrição indisponível: a chave da OpenAI foi recusada (inválida ou revogada). Atualize OPENAI_API_KEY nas variáveis da Vercel.',
        502,
      )
    }
    if (statusOpenAI === 429) {
      return erroJson(
        'Transcrição indisponível: limite ou créditos da OpenAI esgotados. Confira o billing em platform.openai.com.',
        502,
      )
    }
    if (statusOpenAI === 404) {
      return erroJson(
        'Transcrição indisponível: modelo de transcrição não encontrado. Confira OPENAI_TRANSCRIBE_MODEL nas variáveis da Vercel.',
        502,
      )
    }
    const nome = erro instanceof Error ? erro.name : 'Erro'
    return erroJson(`Falha ao transcrever um trecho (${nome}). Tente novamente.`, 500)
  }
}
