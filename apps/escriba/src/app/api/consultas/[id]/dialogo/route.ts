import { NextResponse } from 'next/server'
import { prismaClinico } from '@residencia-med/db-clinico'
import {
  organizarDialogo,
  dialogoOrganizadoSchema,
  DialogoInvalidoError,
  type DialogoOrganizado,
} from '@residencia-med/ai/clinico'
import { usuarioAtual } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Contexto = { params: Promise<{ id: string }> }

function erroJson(mensagem: string, status: number) {
  return NextResponse.json({ ok: false, erro: mensagem }, { status })
}

/**
 * Separa a transcrição em turnos MÉDICO × PACIENTE via IA (aproximado).
 * Resultado persiste em Transcricao.dialogo para não repagar a IA; se a
 * coluna ainda não existir (migração pendente), a feature segue funcionando
 * sem persistência. Multi-tenant.
 */
export async function POST(_req: Request, { params }: Contexto) {
  const { id } = await params
  const inicio = Date.now()

  const { user } = await usuarioAtual()
  if (!user) return erroJson('Não autenticado.', 401)

  const consulta = await prismaClinico.consulta.findFirst({
    where: { id, usuarioAuthId: user.id, excluidoEm: null },
    select: { id: true, transcricao: { select: { id: true, texto: true } } },
  })
  if (!consulta) return erroJson('Consulta não encontrada.', 404)
  if (!consulta.transcricao?.texto) {
    return erroJson('Esta consulta ainda não tem transcrição.', 422)
  }

  // Cache persistente: coluna pode não existir antes da migração — tolerar.
  try {
    const salvo = await prismaClinico.transcricao.findUnique({
      where: { id: consulta.transcricao.id },
      select: { dialogo: true },
    })
    const parse = dialogoOrganizadoSchema.safeParse(salvo?.dialogo)
    if (parse.success) {
      return NextResponse.json({ ok: true, dialogo: parse.data, origem: 'cache' })
    }
  } catch {
    // Coluna "dialogo" ausente (migração pendente): segue para gerar.
  }

  let dialogo: DialogoOrganizado
  try {
    dialogo = await organizarDialogo({ transcricao: consulta.transcricao.texto })
  } catch (erro: unknown) {
    if (erro instanceof DialogoInvalidoError) return erroJson(erro.message, 422)
    const msg = erro instanceof Error && erro.message ? erro.message : 'Falha ao separar as falas.'
    console.error(`[dialogo] consulta=${consulta.id} erro=${msg}`)
    return erroJson('Não foi possível separar as falas agora. Tente novamente.', 502)
  }

  try {
    await prismaClinico.transcricao.update({
      where: { id: consulta.transcricao.id },
      data: { dialogo },
    })
  } catch {
    // Sem persistência (migração pendente) — resultado ainda é devolvido.
  }

  await prismaClinico.logAcesso.create({
    data: { usuarioAuthId: user.id, acao: 'DIALOGO_TRANSCRICAO_IA', consultaId: consulta.id },
  })
  console.info(`[dialogo] consulta=${consulta.id} ms=${Date.now() - inicio}`)
  return NextResponse.json({ ok: true, dialogo, origem: 'ia' })
}
