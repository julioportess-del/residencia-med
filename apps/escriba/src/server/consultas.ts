import { prismaClinico } from '@residencia-med/db-clinico'

/** Lista as consultas nao-excluidas do medico, mais recentes primeiro. */
export async function listarConsultas(usuarioAuthId: string) {
  return prismaClinico.consulta.findMany({
    where: { usuarioAuthId, excluidoEm: null },
    orderBy: { criadoEm: 'desc' },
    // select explícito (não include): deploy-safe quando o client conhece
    // coluna que ainda não migrou no banco.
    select: {
      id: true,
      pacienteIniciais: true,
      tipoConsulta: true,
      status: true,
      criadoEm: true,
      evolucoes: { select: { revisadoPeloMedico: true }, take: 1, orderBy: { criadoEm: 'desc' } },
    },
  })
}
