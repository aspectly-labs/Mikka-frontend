import { useTranslation } from 'react-i18next'
import type { Account, InboxItem } from '@mikka/client'
import { Modal } from '@mikka/ui'
import { Notice, type OpenView } from './controls'
import { InboxDetailPane } from './InboxDetailPane'
import { InboxListPane, InboxSuggestions } from './InboxListPane'
import { InboxThreadPanel } from './InboxThreadPanel'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { useInboxController } from './useInboxController'

type Props = {
  scope: string
  workspace: string
  account: Account
  open: OpenView
  suggestions: boolean
  botId?: string
}

function InboxThreadPanelSlot({
  scope,
  item,
  controller: c,
}: {
  scope: string
  item: InboxItem
  controller: ReturnType<typeof useInboxController>
}) {
  const { t } = useTranslation(['factory', 'shell'])
  const { flow, threadQuery, approval, thread } = c.context
  const runId = item.completion
    ? item.completion.runId
    : item.source === 'foreman'
      ? null
      : (item.runId ?? thread?.thread.latestRunId ?? null)
  const evidenceKey = JSON.stringify([
    scope,
    c.tab,
    c.decisionKey,
    runId,
    flow?.review?.candidateId,
    flow?.acceptance?.candidateId,
    flow?.acceptance?.runId,
    flow?.acceptance?.artifactId,
    flow?.acceptance?.version,
  ])
  const panel = (
    <InboxThreadPanel
      key={evidenceKey}
      scope={scope}
      item={item}
      runId={runId}
      tab={c.tab}
      threadData={thread}
      threadError={threadQuery.error}
      retryThread={() => void threadQuery.refetch()}
      flowData={flow}
      approval={approval}
      inline={!c.compactPanel}
      onClosePanel={c.compactPanel ? undefined : c.closePanel}
      onOpenThread={(target) => {
        if (c.compactPanel) c.closePanel()
        c.mutations.act(target, 'open')
      }}
    />
  )
  if (!c.compactPanel) return panel
  return (
    <Modal
      side="right"
      closeLabel={t('Close', { ns: 'shell' })}
      title={item.title || t('Thread details')}
      close={c.closePanel}
    >
      {panel}
    </Modal>
  )
}

function InboxMasterDetail({ scope, workspace, account, open, botId }: Omit<Props, 'suggestions'>) {
  const c = useInboxController(scope, workspace, open, botId)
  const { list, items, selectedItem, activeKey, openCount } = c.data
  const { flowQuery, threadQuery, questionsQuery, activeQuestion } = c.context
  const { act, error, retryError, onReviewed, onQuestionAnswered, refreshThread } = c.mutations
  const panelVisible =
    Boolean(selectedItem) && ((!c.compactPanel && c.panelOpen) || (c.compactPanel && c.drawerOpen))

  return (
    <div data-slot="inbox-layout" className="inbox-shell flex h-full min-h-0 overflow-hidden bg-background">
      {(!c.narrow || !c.mobileDetail || !selectedItem) && (
        <InboxListPane
          narrow={c.narrow}
          tab={c.tab}
          kindFilter={c.kindFilter}
          openCount={openCount}
          items={items}
          optionCount={activeQuestion?.options.length ?? 0}
          activeKey={activeKey}
          readKeys={c.readKeys}
          sendingKey={c.busy && activeKey ? activeKey : null}
          error={list.error}
          isPending={list.isPending}
          isSuccess={list.isSuccess}
          isFetching={list.isFetching}
          hasNextPage={Boolean(list.hasNextPage)}
          onRefetch={() => void list.refetch()}
          onFetchNext={() => void list.fetchNextPage()}
          onTabChange={c.changeTab}
          onFilterChange={c.changeFilter}
          onSelect={c.selectRow}
          onOpenSuggestions={() => void open('suggestions')}
        />
      )}
      {(!c.narrow || (c.mobileDetail && Boolean(selectedItem))) && (
        <InboxDetailPane
          decision={c.decision}
          account={account}
          tab={c.tab}
          item={selectedItem}
          itemKey={c.decisionKey}
          empty={list.isSuccess && !items.length && !list.hasNextPage}
          narrow={c.narrow}
          showPanelToggle={c.compactPanel || !c.panelOpen}
          busy={c.busy || flowQuery.isRefetching || questionsQuery.isRefetching || threadQuery.isRefetching}
          confirmation={c.confirmation}
          error={error}
          retryError={retryError}
          flowData={c.context.flow}
          flowError={flowQuery.error}
          retryFlow={() => void flowQuery.refetch()}
          threadData={c.context.thread}
          threadError={panelVisible ? null : threadQuery.error}
          retryThread={() => void threadQuery.refetch()}
          activeQuestion={activeQuestion}
          questionsLoading={questionsQuery.isLoading || flowQuery.isLoading}
          questionsError={questionsQuery.isEnabled ? questionsQuery.error : null}
          retryQuestions={() => void Promise.all([flowQuery.refetch(), questionsQuery.refetch()])}
          onBack={c.backToList}
          onOpenPanel={c.openPanel}
          onOpenThreads={open}
          onAction={act}
          onReviewed={onReviewed}
          onQuestionAnswered={onQuestionAnswered}
          refreshThread={refreshThread}
        />
      )}
      {panelVisible && selectedItem && (
        <InboxThreadPanelSlot scope={scope} item={selectedItem} controller={c} />
      )}
      {c.task && <Notice error={c.states.error} retry={c.states.refetch} />}
      {c.task && c.states.isSuccess && (
        <TaskDetailDrawer
          key={c.task}
          scope={scope}
          workspace={workspace}
          id={c.task}
          botId={botId}
          states={c.states.data}
          open={open}
          close={() => c.selectTask(undefined)}
        />
      )}
    </div>
  )
}

export default function Inbox(props: Props) {
  if (props.suggestions) return <InboxSuggestions scope={props.scope} />
  return (
    <InboxMasterDetail
      key={props.botId ?? 'all'}
      botId={props.botId}
      scope={props.scope}
      workspace={props.workspace}
      account={props.account}
      open={props.open}
    />
  )
}
