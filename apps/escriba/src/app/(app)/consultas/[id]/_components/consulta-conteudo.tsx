'use client'

import { useState } from 'react'
import { Baby, ClipboardCheck, FileText, LayoutList, Sparkles, Stethoscope } from 'lucide-react'
import type { EstruturaClinica, TipoDocumento } from '@residencia-med/ai/clinico'
import { NotaAtendimento } from './nota-atendimento'
import { EvolucoesViewer, type EvolucaoItem } from './evolucoes-viewer'
import { DocumentosPanel } from './documentos-panel'
import { SecoesViewer } from './secoes-viewer'
import { RevisaoIA } from './revisao-ia'
import { ExameFisicoEditor } from './exame-fisico-editor'
import { AssistenteChatCaso } from '@/components/assistente-consulta'
import { PediatriaPainel } from './pediatria-painel'

type Aba = 'nota' | 'prontuario' | 'secoes' | 'documentos' | 'assistente' | 'pediatria'

interface ConsultaConteudoProps {
  consultaId: string
  evolucoes: EvolucaoItem[]
  revisado: boolean
  documentosDisponiveis: TipoDocumento[]
  estrutura: EstruturaClinica | null
}

const ESTILO_ATIVO =
  '-mb-px flex items-center gap-1.5 border-b-2 border-primary px-1 pb-2.5 text-sm font-medium'
const ESTILO_INATIVO =
  '-mb-px flex items-center gap-1.5 border-b-2 border-transparent px-1 pb-2.5 text-sm text-muted-foreground hover:text-foreground'

export function ConsultaConteudo({
  consultaId,
  evolucoes,
  revisado,
  documentosDisponiveis,
  estrutura,
}: ConsultaConteudoProps) {
  const [aba, setAba] = useState<Aba>(estrutura ? 'nota' : 'prontuario')

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-x-4 gap-y-1 border-b border-border">
        {estrutura ? (
          <button
            type="button"
            onClick={() => setAba('nota')}
            className={aba === 'nota' ? ESTILO_ATIVO : ESTILO_INATIVO}
          >
            <ClipboardCheck className="h-4 w-4" />
            Nota de atendimento
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setAba('prontuario')}
          className={aba === 'prontuario' ? ESTILO_ATIVO : ESTILO_INATIVO}
        >
          <Stethoscope className="h-4 w-4" />
          Prontuário
        </button>
        {estrutura ? (
          <button
            type="button"
            onClick={() => setAba('secoes')}
            className={aba === 'secoes' ? ESTILO_ATIVO : ESTILO_INATIVO}
          >
            <LayoutList className="h-4 w-4" />
            Seções
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setAba('documentos')}
          className={aba === 'documentos' ? ESTILO_ATIVO : ESTILO_INATIVO}
        >
          <FileText className="h-4 w-4" />
          Documentos
        </button>
        <button
          type="button"
          onClick={() => setAba('assistente')}
          className={aba === 'assistente' ? ESTILO_ATIVO : ESTILO_INATIVO}
        >
          <Sparkles className="h-4 w-4" />
          Assistente
        </button>
        <button
          type="button"
          onClick={() => setAba('pediatria')}
          className={aba === 'pediatria' ? ESTILO_ATIVO : ESTILO_INATIVO}
        >
          <Baby className="h-4 w-4" />
          Pediatria
        </button>
      </nav>

      {aba === 'nota' && estrutura ? (
        <NotaAtendimento consultaId={consultaId} estrutura={estrutura} />
      ) : aba === 'prontuario' ? (
        <>
          <EvolucoesViewer consultaId={consultaId} evolucoes={evolucoes} revisado={revisado} />
          {estrutura ? (
            <ExameFisicoEditor
              consultaId={consultaId}
              inicial={estrutura.objetivo.exameFisico ?? ''}
              sugestoes={(estrutura.objetivo.sugestoesExameFisico ?? []).filter((s) => s.trim())}
            />
          ) : null}
          {estrutura ? (
            <div className="border-t border-border pt-4">
              <RevisaoIA consultaId={consultaId} />
            </div>
          ) : null}
        </>
      ) : aba === 'secoes' && estrutura ? (
        <SecoesViewer estrutura={estrutura} />
      ) : aba === 'assistente' ? (
        <AssistenteChatCaso consultaId={consultaId} />
      ) : aba === 'pediatria' ? (
        <PediatriaPainel consultaId={consultaId} />
      ) : (
        <DocumentosPanel consultaId={consultaId} disponiveis={documentosDisponiveis} />
      )}
    </div>
  )
}
