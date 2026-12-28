// Etiquetas y tono de cada estado de flow.py. Tonos: idle, active, review, wait, ok, alert.
import { t } from './ui.svelte.js'

const S = {
  feature: {
    triage: ['Triage', 'idle'],
    drafting_prd: ['Redactando PRD', 'active'],
    prd_ready: ['PRD listo', 'wait'],
    in_progress: ['En curso', 'active'],
    done: ['Terminado', 'ok'],
  },
  phase: {
    pending: ['Pendiente', 'idle'],
    specifying: ['Specs', 'active'],
    reviewing: ['Revisión del arquitecto', 'review'],
    implementing: ['Implementando', 'active'],
    testing: ['Tests', 'active'],
    code_review: ['Revisión de código', 'review'],
    awaiting_commit: ['Esperando commit', 'wait'],
    completed: ['Completada', 'ok'],
    blocked: ['Te necesita', 'alert'],
    escalated: ['Escalada', 'alert'],
  },
  task: {
    pending: ['Pendiente', 'idle'],
    spec_drafted: ['Spec redactado', 'active'],
    spec_approved: ['Spec con VoBo', 'review'],
    implementing: ['Implementando', 'active'],
    integrated: ['Integrada', 'active'],
    done: ['Hecha', 'ok'],
    parked: ['Estacionada', 'alert'],
  },
}

export const FEATURE_STEPS = Object.keys(S.feature)
export const label = (kind, state) => (S[kind]?.[state] ? t(S[kind][state][0]) : state)
export const tone = (kind, state) => S[kind]?.[state]?.[1] ?? 'idle'

/** Lo que espera una acción tuya, o null. Es lo que la lista de features resalta. */
export function needsYou(feature) {
  const phase = feature.phases.find((p) => ['blocked', 'escalated', 'awaiting_commit'].includes(p.state))
  if (phase) return `Phase ${phase.id}: ${label('phase', phase.state).toLowerCase()}`
  if (feature.state === 'prd_ready') return t('PRD listo para revisar')
  return null
}

export const openNotes = (feature, scope) =>
  feature.notes.filter((n) => n.state === 'abierta' && (scope === undefined || n.scope === scope))
