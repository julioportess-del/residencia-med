import { describe, expect, test } from 'vitest'
import { coberturaDialogo, montarTextoDialogo, type TurnoDialogo } from '../dialogo'

describe('coberturaDialogo', () => {
  test('cobertura total quando os turnos reproduzem o texto', () => {
    const original = 'Como você está? Estou com dor de cabeça há dois dias.'
    const turnos: TurnoDialogo[] = [
      { falante: 'MEDICO', texto: 'Como você está?' },
      { falante: 'PACIENTE', texto: 'Estou com dor de cabeça há dois dias.' },
    ]
    expect(coberturaDialogo(original, turnos)).toBeGreaterThanOrEqual(0.99)
  })

  test('cobertura baixa quando o modelo resume/perde trechos', () => {
    const original =
      'Como você está se sentindo hoje? Estou com dor de cabeça há dois dias, começou depois do trabalho e piora à noite quando deito.'
    const turnos: TurnoDialogo[] = [{ falante: 'PACIENTE', texto: 'Dor de cabeça.' }]
    expect(coberturaDialogo(original, turnos)).toBeLessThan(0.85)
  })

  test('ignora diferenças de acentuação e pontuação', () => {
    const original = 'Tá com febre? Não, não tô.'
    const turnos: TurnoDialogo[] = [
      { falante: 'MEDICO', texto: 'Ta com febre' },
      { falante: 'PACIENTE', texto: 'nao nao to' },
    ]
    expect(coberturaDialogo(original, turnos)).toBeGreaterThanOrEqual(0.99)
  })
})

describe('montarTextoDialogo', () => {
  test('rotula cada turno e separa por linha em branco', () => {
    const turnos: TurnoDialogo[] = [
      { falante: 'MEDICO', texto: 'Como você está?' },
      { falante: 'PACIENTE', texto: 'Melhor, doutor.' },
      { falante: 'OUTRO', texto: 'Ela dormiu bem.' },
    ]
    expect(montarTextoDialogo(turnos)).toBe(
      'Médico: Como você está?\n\nPaciente: Melhor, doutor.\n\nOutro: Ela dormiu bem.',
    )
  })
})
