import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import type { Bot } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Plus } from 'lucide-react'
import type { StartProps } from './NewThreadPickers'
import { TaskDispatch } from './TaskDispatch'
import { CreateTaskModal, TasksPage } from './TasksPage'
import { AutomationsPage, CreateAutomationModal } from './AutomationsPage'
import type { useScheduleActions } from './schedule'

export {
  AUTOMATION_STATUS_FILTER_OPTIONS,
  AUTOMATION_STATUS_LABELS,
  TASK_PRIORITY_ITEMS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  automationRowSubtitle,
  canSaveTaskTitle,
  describeTaskFactoryStage,
  filterAutomations,
  isTaskTitleDirty,
  normalizeTaskPriority,
  occurrenceStatusMeta,
  resolveTaskState,
  summarizeIssueThread,
  type AutomationStatusFilter,
  type SemanticTone,
  type StateOption,
  type TaskListRow,
} from './schedule'
export {
  TASK_PRIORITY_FILTER_OPTIONS,
  TASK_STATUS_FILTER_OPTIONS,
  filterTasks,
  priorityFilterLabel,
  taskPriorityLabel,
  type TaskPriorityFilter,
  type TaskStatusFilter,
} from './TasksPage'
export {
  AutomationStatusBadge,
  OccurrenceStatusBadge,
  TaskFactoryStageBadge,
  TaskPriorityBadge,
} from './PlanningBadges'

type PlanningProps = StartProps & {
  bots: Bot[]
  bot?: Bot
  automation?: ReturnType<typeof useScheduleActions>
}

export function Planning({ bots, bot, automation, scope, account, environments, editor }: PlanningProps) {
  const { t } = useTranslation('threads')
  const [dispatch, setDispatch] = useState(!!editor.draft.text || !!editor.draft.taskDispatch)
  const [create, setCreate] = useState(false)
  return (
    <div
      data-slot={automation ? 'automations-page' : 'tasks-page'}
      className="capy-scroll h-full overflow-y-auto"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{automation ? t('Automations') : t('Tasks')}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {!automation && (
              <Button variant="outline" aria-expanded={dispatch} onClick={() => setDispatch(!dispatch)}>
                {t('Create and dispatch')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setCreate(true)}>
              <Plus aria-hidden="true" />
              {automation ? t('New automation') : t('New task')}
            </Button>
          </div>
        </div>
        {!automation && dispatch && (
          <TaskDispatch
            scope={scope}
            account={account}
            environments={environments}
            editor={editor}
            bot={bot}
          />
        )}
        {automation ? (
          <AutomationsPage
            scope={scope}
            account={account}
            bots={bots}
            environments={environments}
            change={automation}
          />
        ) : (
          <TasksPage scope={scope} workspace={account.workspace.id} open={editor.open} />
        )}
        {create &&
          (automation ? (
            <CreateAutomationModal
              scope={scope}
              workspace={account.workspace.id}
              bots={bots}
              environments={environments}
              close={() => setCreate(false)}
            />
          ) : (
            <CreateTaskModal
              scope={scope}
              workspace={account.workspace.id}
              bots={bots}
              close={() => setCreate(false)}
            />
          ))}
      </div>
    </div>
  )
}
