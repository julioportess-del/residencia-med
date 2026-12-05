import { describe, expect, test } from 'vitest'
import { calcularDosePediatrica } from '../pediatria/calculo-dose'
import { avaliarUrgenciaPediatrica, extrairTemperaturaC, idadeEmDias } from '../pediatria/urgencia'
import { dadosPediatricosSchema } from '../pediatria/tipos'
import type { ApresentacaoMedicamento, EsquemaPosologico } from '../pediatria/tipos'

const esquemaBase: EsquemaPosologico = {
  tipo: 'MG_KG_DIA',
  valorMg: 50,
  tomadasPorDia: 3,
  duracaoDias: 7,
  via: 'oral',
  doseMaxPorTomadaMg: 1000,
  doseMaxDiariaMg: 3000,
  esquemaOriginal: '50 mg/kg/dia divididos a cada 8 h por 7 dias',
}

const suspensao250: ApresentacaoMedicamento = {
  descricao: 'Suspensão oral 250 mg/5 mL',
  forma: 'LIQUIDO',
  concentracaoMgPorMl: 50,
  confirmada: true,
}

describe('calcularDosePediatrica — mg/kg/dia vs mg/kg/dose', () => {
  test('mg/kg/DIA divide o total diário pelo número de tomadas', () => {
    // Arrange: 12 kg, 50 mg/kg/dia em 3 tomadas → 600 mg/dia, 200 mg/tomada.
    const r = calcularDosePediatrica({
      pesoKg: 12,
      esquema: esquemaBase,
      apresentacao: suspensao250,
    })
    // Assert
    expect(r.ok).toBe(true)
    expect(r.doseMgDia).toBe(600)
    expect(r.doseMgPorTomada).toBe(200)
    expect(r.volumeMlPorTomada).toBe(4) // 200 ÷ 50 mg/mL
    expect(r.memoriaCalculo.join(' ')).toContain('mg/kg/DIA')
  })

  test('mg/kg/DOSE calcula por tomada e multiplica para o dia', () => {
    const r = calcularDosePediatrica({
      pesoKg: 10,
      esquema: { ...esquemaBase, tipo: 'MG_KG_DOSE', valorMg: 15, tomadasPorDia: 4 },
      apresentacao: suspensao250,
    })
    expect(r.ok).toBe(true)
    expect(r.doseMgPorTomada).toBe(150)
    expect(r.doseMgDia).toBe(600)
    expect(r.volumeMlPorTomada).toBe(3)
    expect(r.memoriaCalculo.join(' ')).toContain('mg/kg/DOSE')
  })

  test('confusão dia/dose geraria valores distintos — os dois caminhos divergem', () => {
    const dia = calcularDosePediatrica({
      pesoKg: 10,
      esquema: esquemaBase,
      apresentacao: suspensao250,
    })
    const dose = calcularDosePediatrica({
      pesoKg: 10,
      esquema: { ...esquemaBase, tipo: 'MG_KG_DOSE' },
      apresentacao: suspensao250,
    })
    expect(dia.doseMgPorTomada).not.toBe(dose.doseMgPorTomada)
    expect(dose.doseMgDia).toBe((dia.doseMgDia as number) * 3)
  })
})

describe('calcularDosePediatrica — bloqueios de segurança', () => {
  test('peso ausente bloqueia esquema por peso', () => {
    const r = calcularDosePediatrica({
      pesoKg: null,
      esquema: esquemaBase,
      apresentacao: suspensao250,
    })
    expect(r.ok).toBe(false)
    expect(r.bloqueios.join(' ')).toContain('Peso não informado')
  })

  test('concentração desconhecida em líquido bloqueia a linha', () => {
    const r = calcularDosePediatrica({
      pesoKg: 12,
      esquema: esquemaBase,
      apresentacao: { ...suspensao250, concentracaoMgPorMl: null },
    })
    expect(r.ok).toBe(false)
    expect(r.bloqueios.join(' ')).toContain('Concentração')
  })

  test('limite diário excedido bloqueia (sem cap silencioso)', () => {
    const r = calcularDosePediatrica({
      pesoKg: 80,
      esquema: esquemaBase, // 80 × 50 = 4000 > 3000 mg/dia
      apresentacao: suspensao250,
    })
    expect(r.ok).toBe(false)
    expect(r.bloqueios.join(' ')).toContain('EXCEDE o máximo do esquema')
  })

  test('troca de concentração muda o volume (exige novo cálculo)', () => {
    const c250 = calcularDosePediatrica({
      pesoKg: 12,
      esquema: esquemaBase,
      apresentacao: suspensao250,
    })
    const c400 = calcularDosePediatrica({
      pesoKg: 12,
      esquema: esquemaBase,
      apresentacao: {
        ...suspensao250,
        descricao: 'Suspensão 400 mg/5 mL',
        concentracaoMgPorMl: 80,
      },
    })
    expect(c250.volumeMlPorTomada).not.toBe(c400.volumeMlPorTomada)
    expect(c400.volumeMlPorTomada).toBe(2.5)
  })

  test('volume muito pequeno gera aviso de medição', () => {
    const r = calcularDosePediatrica({
      pesoKg: 3,
      esquema: { ...esquemaBase, tipo: 'MG_KG_DOSE', valorMg: 5, tomadasPorDia: 2 },
      apresentacao: { ...suspensao250, concentracaoMgPorMl: 100 }, // 15 mg → 0,2 mL
    })
    expect(r.ok).toBe(true)
    expect(r.avisos.join(' ')).toContain('difícil de medir')
  })

  test('valor de esquema inválido (unidade ambígua) bloqueia', () => {
    const r = calcularDosePediatrica({
      pesoKg: 12,
      esquema: { ...esquemaBase, valorMg: 0 },
      apresentacao: suspensao250,
    })
    expect(r.ok).toBe(false)
    expect(r.bloqueios.join(' ')).toContain('unidade ambígua')
  })

  test('apresentação combinada registra o componente de cálculo na memória', () => {
    const r = calcularDosePediatrica({
      pesoKg: 12,
      esquema: esquemaBase,
      apresentacao: { ...suspensao250, componenteCalculo: 'amoxicilina' },
    })
    expect(r.memoriaCalculo.join(' ')).toContain('componente: amoxicilina')
  })
})

describe('avaliarUrgenciaPediatrica — febre em lactente jovem', () => {
  test('febre 38,5 °C em lactente de 2 meses → URGENTE e bloqueia receita', () => {
    const dados = dadosPediatricosSchema.parse({
      idade: { meses: 2 },
      sinaisVitais: 'Tax 38,5 °C, FC 150',
    })
    const r = avaliarUrgenciaPediatrica(dados)
    expect(r.nivel).toBe('URGENTE')
    expect(r.bloqueiaReceitaAmbulatorial).toBe(true)
  })

  test('febre em RN de 20 dias → URGENTE', () => {
    const dados = dadosPediatricosSchema.parse({ idade: { dias: 20 }, sinaisVitais: 'T 39' })
    expect(avaliarUrgenciaPediatrica(dados).nivel).toBe('URGENTE')
  })

  test('febre em criança de 5 anos NÃO bloqueia pela idade', () => {
    const dados = dadosPediatricosSchema.parse({ idade: { anos: 5 }, sinaisVitais: 'Tax 39,2' })
    const r = avaliarUrgenciaPediatrica(dados)
    expect(r.bloqueiaReceitaAmbulatorial).toBe(false)
  })

  test('lactente jovem SEM temperatura registrada não dispara urgência automática', () => {
    const dados = dadosPediatricosSchema.parse({ idade: { meses: 1 } })
    expect(avaliarUrgenciaPediatrica(dados).bloqueiaReceitaAmbulatorial).toBe(false)
  })

  test('RN sem IG informada gera atenção (pedir IG quando protocolo exigir)', () => {
    const dados = dadosPediatricosSchema.parse({ idade: { dias: 10 } })
    const r = avaliarUrgenciaPediatrica(dados)
    expect(r.nivel).toBe('ATENCAO')
    expect(r.motivos.join(' ')).toContain('idade gestacional')
  })
})

describe('helpers de urgência', () => {
  test('extrairTemperaturaC entende vírgula, ponto e prefixos', () => {
    expect(extrairTemperaturaC('Tax: 38,7')).toBe(38.7)
    expect(extrairTemperaturaC('temp 39.1 C')).toBe(39.1)
    expect(extrairTemperaturaC('afebril, FC 120')).toBeNull()
  })
  test('idadeEmDias prioriza dias > meses > anos', () => {
    expect(idadeEmDias(dadosPediatricosSchema.parse({ idade: { dias: 45, anos: 3 } }))).toBe(45)
    expect(idadeEmDias(dadosPediatricosSchema.parse({ idade: { meses: 2 } }))).toBe(61)
    expect(idadeEmDias(dadosPediatricosSchema.parse({}))).toBeNull()
  })
})

describe('dadosPediatricosSchema — desconhecido vs negativo', () => {
  test('null em alergias significa NÃO INFORMADO; [] significa confirmado sem alergias', () => {
    const naoInformado = dadosPediatricosSchema.parse({ alergias: null })
    const confirmadoSem = dadosPediatricosSchema.parse({ alergias: [] })
    expect(naoInformado.alergias).toBeNull()
    expect(confirmadoSem.alergias).toEqual([])
  })
})
