import type { Account, Bot, Environment, Schedule } from '@mikka/client'
import type { OpenView } from './controls'
import type { AutomationTemplateId } from './AutomationTemplates'
import { AutomationEditorCreate } from './AutomationEditorCreate'
import { AutomationEditorEdit } from './AutomationEditorEdit'
import type { useScheduleActions } from './schedule'

export function AutomationEditorView(p: {
  mode: 'create' | 'edit'
  scope: string
  account: Account
  factory?: Bot
  bots: Bot[]
  environments: Environment[]
  scheduleId?: string
  templateId?: AutomationTemplateId
  open: OpenView
  change: ReturnType<typeof useScheduleActions>
  onBack: () => void
  onCreated: (schedule: Schedule, botId: string) => void
}) {
  if (p.mode === 'create') {
    return (
      <AutomationEditorCreate
        scope={p.scope}
        workspace={p.account.workspace.id}
        factory={p.factory}
        bots={p.bots}
        environments={p.environments}
        templateId={p.templateId}
        onBack={p.onBack}
        onCreated={p.onCreated}
      />
    )
  }
  return (
    <AutomationEditorEdit
      scope={p.scope}
      account={p.account}
      bots={p.bots}
      environments={p.environments}
      scheduleId={p.scheduleId ?? ''}
      open={p.open}
      change={p.change}
      onBack={p.onBack}
    />
  )
}
