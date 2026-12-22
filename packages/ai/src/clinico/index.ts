/**
 * Modulo de IA clinica do Escriba. Desacoplado do Prisma da plataforma de
 * estudos: importa apenas helpers DB-free (clients, cache). A auditoria de
 * uso e feita pelo proprio app via clinico.LogAcesso, nao por registrarLLMCall.
 */
export { estruturarConsulta, EstruturacaoInvalidaError } from './estruturar-consulta'
export { transcreverAudio, TranscricaoVaziaError } from './transcrever-audio'
export {
  renderizarEvolucoes,
  renderizarModelo,
  renderizarSoap,
  renderizarCorrida,
  renderizarUbs,
  renderizarNotaAtendimento,
  type EvolucoesRenderizadas,
  type OpcoesNotaAtendimento,
} from './render'
export {
  estruturaClinicaSchema,
  type EstruturaClinica,
  type CidSugerido,
  type ModeloEvolucaoTexto,
} from './tipos'
export {
  renderizarDocumento,
  documentosDisponiveis,
  TIPO_DOCUMENTO_LABEL,
  type TipoDocumento,
  type ContextoDocumento,
  type OpcoesAtestado,
} from './documentos'
export { VERSAO_PROMPT_ESTRUTURAR } from './prompt-estruturar'
export {
  ajustarInstrucoesModelo,
  AjusteModeloInvalidoError,
  type AjustarModeloInput,
} from './ajustar-modelo'
export {
  assistenteClinico,
  AssistenteEntradaInvalidaError,
  type MensagemChat,
  type PapelChat,
} from './assistente'
export {
  analisarAnexosClinicos,
  AnaliseAnexosInvalidaError,
  type AnexoParaAnalise,
  type EntradaAnaliseAnexos,
} from './analisar-anexos'
export {
  revisarConsulta,
  RevisaoInvalidaError,
  VERSAO_PROMPT_REVISAR,
  type RevisaoConsulta,
  type ApontamentoRevisao,
} from './revisar-consulta'
export {
  organizarDialogo,
  montarTextoDialogo,
  coberturaDialogo,
  dialogoOrganizadoSchema,
  DialogoInvalidoError,
  VERSAO_PROMPT_DIALOGO,
  type DialogoOrganizado,
  type TurnoDialogo,
} from './dialogo'
export {
  buscarEvidencias,
  formatarEvidenciasParaPrompt,
  type Evidencia,
  type ConectorEvidencia,
} from './evidencias'
export {
  analisarConsultaClinica,
  analiseClinicaSchema,
  AnaliseInvalidaError,
  VERSAO_PROMPT_ANALISE,
  type AnaliseClinica,
  type ResultadoAnalise,
  type EntradaAnalise,
} from './analisar-consulta'
export { extrairTermosBuscaClinica } from './analisar-consulta'
export {
  conectorClinicalTrials,
  classificarNivelEvidencia,
  NIVEL_EVIDENCIA_LABEL,
  type NivelEvidencia,
} from './evidencias'
export {
  verificarSegurancaClinica,
  type AlertaSeguranca,
  type EntradaSeguranca,
  type TipoAlertaSeguranca,
} from './seguranca'
export { prepararEvidenciasAnalise } from './analisar-consulta'
export {
  gerarParteAnalise,
  parteRaciocinioSchema,
  parteCondutaSchema,
  type ParteAnalise,
  type ParteRaciocinio,
  type ParteConduta,
  type EntradaParteAnalise,
} from './analisar-consulta'
export { calcularDosePediatrica, type EntradaCalculoDose } from './pediatria/calculo-dose'
export {
  avaliarUrgenciaPediatrica,
  extrairTemperaturaC,
  idadeEmDias,
  type ResultadoUrgencia,
} from './pediatria/urgencia'
export {
  consultarBularioAnvisa,
  linksFontesOficiais,
  FONTES_OFICIAIS_PEDIATRICAS,
  type ResultadoBulario,
  type ApresentacaoBulario,
} from './pediatria/fontes'
export {
  extrairDadosPediatricos,
  prepararFontesPediatricas,
  gerarCondutaPediatrica,
  gerarOrientacoesResponsaveis,
  PediatriaInvalidaError,
  VERSAO_PROMPT_PEDIATRIA,
  type FontesPediatricas,
  type EntradaConduta,
  type ResultadoConduta,
  type EntradaOrientacoes,
} from './pediatria/conduta'
export {
  dadosPediatricosSchema,
  condutaPediatricaSchema,
  esquemaPosologicoSchema,
  apresentacaoSchema,
  type DadosPediatricos,
  type OrigensDados,
  type OrigemDado,
  type CondutaPediatrica,
  type TratamentoSugerido,
  type EsquemaPosologico,
  type ApresentacaoMedicamento,
  type ResultadoCalculoDose,
} from './pediatria/tipos'
