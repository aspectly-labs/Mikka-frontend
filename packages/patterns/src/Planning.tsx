import { useTranslation } from 'react-i18next'
import type { Account, Bot, Environment } from '@mikka/client'
import type { OpenView } from './controls'
import { TasksPage } from './TasksPage'
import { AutomationsPage } from './AutomationsPage'
import type { useScheduleActions } from './schedule'

export {
  AUTOMATION_STATUS_FILTER_OPTIONS,
  AUTOMATION_STATUS_LABELS,
  TASK_PRIORITY_ITEMS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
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

type PlanningProps = {
  factory?: Bot
  bots: Bot[]
  scope: string
  account: Account
  environments: Environment[]
  open: OpenView
  automation?: ReturnType<typeof useScheduleActions>
}

export function Planning({ factory, bots, automation, scope, account, environments, open }: PlanningProps) {
  const { t } = useTranslation('threads')
  if (automation)
    return (
      <AutomationsPage
        key={factory?.id}
        factory={factory}
        scope={scope}
        account={account}
        bots={bots}
        environments={environments}
        change={automation}
        open={open}
      />
    )
  return (
    <div data-slot="tasks-page" className="capy-scroll h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-xl font-semibold">{t('Tasks')}</h1>
        <TasksPage
          key={factory?.id}
          botId={factory?.id}
          scope={scope}
          workspace={account.workspace.id}
          open={open}
        />
      </div>
    </div>
  )
}
