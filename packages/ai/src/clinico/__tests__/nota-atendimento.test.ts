import { describe, expect, test } from 'vitest'
import { renderizarNotaAtendimento } from '../render'
import type { EstruturaClinica } from '../tipos'

function estruturaCompleta(): EstruturaClinica {
  return {
    subjetivo: {
      queixaPrincipal: 'Febre há 2 dias',
      historiaDoencaAtual: 'Criança com febre de 38,5°C, tosse seca e coriza.',
      antecedentesPessoais: ['Nascido a termo'],
      antecedentesFamiliares: [],
      medicacoesEmUso: ['Dipirona se febre'],
      alergias: [],
      habitosVida: [],
    },
    objetivo: {
      sinaisVitais: 'Tax 38,2°C, FC 110',
      exameFisico: 'Orofaringe hiperemiada, sem exsudato.',
      sugestoesExameFisico: ['Otoscopia'],
      examesComplementares: [],
    },
    avaliacao: {
      hipotesesDiagnosticas: ['IVAS viral'],
      cidSugerido: [{ codigo: 'J06.9', descricao: 'Infecção aguda das vias aéreas superiores' }],
      raciocinioClinico: 'Quadro viral autolimitado.',
    },
    plano: {
      conduta: 'Sintomáticos e observação domiciliar.',
      prescricoes: ['Dipirona gotas conforme dito na consulta'],
      examesSolicitados: [],
      orientacoes: ['Hidratação', 'Retornar se piora'],
      encaminhamentos: [],
      retorno: 'Retorno em 48h se persistir febre',
      sinaisDeAlerta: ['Dispneia', 'Prostração importante'],
    },
  }
}

describe('renderizarNotaAtendimento', () => {
  // Arrange/Act comum
  const nota = renderizarNotaAtendimento(estruturaCompleta())

  test('reúne anamnese, HD, conduta, prescrição e orientações num documento único', () => {
    expect(nota).toContain('QUEIXA PRINCIPAL\nFebre há 2 dias')
    expect(nota).toContain('HISTORIA DA DOENCA ATUAL')
    expect(nota).toContain('HIPOTESE DIAGNOSTICA\n- IVAS viral')
    expect(nota).toContain('J06.9')
    expect(nota).toContain('CONDUTA\nSintomáticos e observação domiciliar.')
    expect(nota).toContain('PRESCRICAO\n- Dipirona gotas conforme dito na consulta')
    expect(nota).toContain('ORIENTACOES\n- Hidratação')
    expect(nota).toContain('RETORNO\nRetorno em 48h se persistir febre')
    expect(nota).toContain('SINAIS DE ALERTA')
  })

  test('ordena HD antes de CONDUTA e CONDUTA antes de PRESCRICAO (fluxo de prontuário)', () => {
    const iHd = nota.indexOf('HIPOTESE DIAGNOSTICA')
    const iConduta = nota.indexOf('CONDUTA')
    const iPrescricao = nota.indexOf('PRESCRICAO')
    expect(iHd).toBeGreaterThan(-1)
    expect(iConduta).toBeGreaterThan(iHd)
    expect(iPrescricao).toBeGreaterThan(iConduta)
  })

  test('omite seções vazias, mas mantém EXAME FISICO sempre presente', () => {
    const minima: EstruturaClinica = {
      subjetivo: {},
      objetivo: {},
      avaliacao: {},
      plano: {},
    }
    const notaMinima = renderizarNotaAtendimento(minima)
    expect(notaMinima).toContain('EXAME FISICO')
    expect(notaMinima).toContain('Nenhum achado de exame fisico foi registrado')
    expect(notaMinima).not.toContain('ANTECEDENTES')
    expect(notaMinima).not.toContain('PRESCRICAO')
    expect(notaMinima).not.toContain('HIPOTESE DIAGNOSTICA')
  })

  test('sugestões de exame físico da IA nunca entram na nota', () => {
    expect(nota).not.toContain('Otoscopia')
  })

  test('prescrição pediátrica calculada substitui a prescrição ditada', () => {
    const comPed = renderizarNotaAtendimento(estruturaCompleta(), {
      prescricaoPediatrica: [
        'Amoxicilina 250 mg/5 mL — 7,5 mL 8/8h por 10 dias (50 mg/kg/dia, 12 kg)',
      ],
    })
    expect(comPed).toContain('PRESCRICAO (doses calculadas e confirmadas na aba Pediatria)')
    expect(comPed).toContain('Amoxicilina 250 mg/5 mL — 7,5 mL 8/8h')
    expect(comPed).not.toContain('Dipirona gotas conforme dito na consulta')
  })

  test('linhas pediátricas vazias são ignoradas (volta à prescrição ditada)', () => {
    const semPed = renderizarNotaAtendimento(estruturaCompleta(), {
      prescricaoPediatrica: ['   '],
    })
    expect(semPed).toContain('PRESCRICAO\n- Dipirona gotas conforme dito na consulta')
  })
})
