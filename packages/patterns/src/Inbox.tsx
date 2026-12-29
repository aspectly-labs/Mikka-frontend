import { useTranslation } from 'react-i18next'
import type { Account } from '@mikka/client'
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
  controller: c,
}: {
  scope: string
  controller: ReturnType<typeof useInboxController>
}) {
  const { t } = useTranslation(['factory', 'shell'])
  const { selectedItem, activeKey } = c.data
  const { threadQuery } = c.context
  if (!c.compactPanel && c.panelOpen) {
    return (
      <InboxThreadPanel
        key={activeKey ?? 'empty'}
        scope={scope}
        item={selectedItem}
        tab={c.tab}
        threadData={threadQuery.error ? null : threadQuery.data}
        threadError={threadQuery.error}
        retryThread={() => void threadQuery.refetch()}
        flowData={c.context.flow}
        inline
        onClosePanel={c.closePanel}
        onOpenThread={(item) => c.mutations.act(item, 'open')}
      />
    )
  }
  if (!c.compactPanel || !c.drawerOpen) return null
  return (
    <Modal
      side="right"
      closeLabel={t('Close', { ns: 'shell' })}
      title={selectedItem?.title || t('Thread details')}
      close={c.closePanel}
    >
      <InboxThreadPanel
        key={activeKey ?? 'empty'}
        scope={scope}
        item={selectedItem}
        tab={c.tab}
        threadData={threadQuery.error ? null : threadQuery.data}
        threadError={threadQuery.error}
        retryThread={() => void threadQuery.refetch()}
        flowData={c.context.flow}
        onOpenThread={(item) => {
          c.closePanel()
          c.mutations.act(item, 'open')
        }}
      />
    </Modal>
  )
}

function InboxMasterDetail({ scope, workspace, account, open, botId }: Omit<Props, 'suggestions'>) {
  const c = useInboxController(scope, workspace, open, botId)
  const { list, items, selectedItem, activeKey, openCount } = c.data
  const { flowQuery, threadQuery, questionsQuery, activeQuestion } = c.context
  const { act, error, retryError, onReviewed, onQuestionAnswered, onThreadReplied } = c.mutations
  const panelVisible = (!c.compactPanel && c.panelOpen) || (c.compactPanel && c.drawerOpen)

  return (
    <div data-slot="inbox-layout" className="inbox-shell">
      {(!c.narrow || !c.mobileDetail || !selectedItem) && (
        <InboxListPane
          narrow={c.narrow}
          tab={c.tab}
          kindFilter={c.kindFilter}
          openCount={openCount}
          items={items}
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
          hasItems={items.length > 0}
          loading={list.isPending}
          narrow={c.narrow}
          showPanelToggle={c.compactPanel || !c.panelOpen}
          busy={c.busy || flowQuery.isRefetching || questionsQuery.isRefetching}
          confirmation={c.confirmation}
          error={error}
          retryError={retryError}
          flowData={c.context.flow}
          flowError={flowQuery.error}
          retryFlow={() => void flowQuery.refetch()}
          threadData={threadQuery.error ? null : threadQuery.data}
          threadError={panelVisible ? null : threadQuery.error}
          retryThread={() => void threadQuery.refetch()}
          activeQuestion={activeQuestion}
          questionsLoading={questionsQuery.isLoading || flowQuery.isLoading}
          questionsError={questionsQuery.isEnabled ? questionsQuery.error : null}
          retryQuestions={() => void Promise.all([flowQuery.refetch(), questionsQuery.refetch()])}
          replyRef={c.replyRef}
          noteContainerRef={c.noteContainerRef}
          questionControlRef={c.questionControlRef}
          onBack={() => c.setMobileDetail(false)}
          onOpenPanel={c.openPanel}
          onOpenThreads={open}
          onAction={act}
          onReviewed={onReviewed}
          onQuestionAnswered={onQuestionAnswered}
          onThreadReplied={onThreadReplied}
        />
      )}
      <InboxThreadPanelSlot scope={scope} controller={c} />
      {c.task && <Notice error={c.states.error} retry={c.states.refetch} />}
      {c.task && c.states.isSuccess && (
        <TaskDetailDrawer
          key={c.task}
          scope={scope}
          workspace={workspace}
          id={c.task}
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
