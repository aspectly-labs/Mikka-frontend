import { useState } from 'react'
import type { Account, Bot, Environment } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Plus } from 'lucide-react'
import type { OpenView } from './controls'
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

type PlanningProps = {
  scope: string
  account: Account
  bots: Bot[]
  environments: Environment[]
  open?: OpenView
}

export function Planning({
  scope,
  account,
  bots,
  environments,
  automation,
  open,
}: PlanningProps & { automation?: ReturnType<typeof useScheduleActions> }) {
  const [create, setCreate] = useState(false)
  return (
    <div
      data-slot={automation ? 'automations-page' : 'tasks-page'}
      className="capy-scroll h-full overflow-y-auto"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{automation ? '自动化' : '任务'}</h1>
          <Button variant="outline" onClick={() => setCreate(true)}>
            <Plus aria-hidden="true" />
            {automation ? '新建自动化' : '新建任务'}
          </Button>
        </div>
        {automation ? (
          <AutomationsPage
            scope={scope}
            account={account}
            bots={bots}
            environments={environments}
            change={automation}
          />
        ) : (
          <TasksPage scope={scope} workspace={account.workspace.id} open={open} />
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
