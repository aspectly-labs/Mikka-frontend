import * as fac from './factory'
import { rest, restOrNull, rpc } from './transport'

// Wave 3 — Live Warp Factory, Execution Questions, Thread Files & Thread Machine
export const factoryApi = {
  async threadIssue(threadId: string, signal?: AbortSignal): Promise<string | null> {
    const result = await rpc(fac.threadIssueLookup, 'agents.findThreadIssue', [threadId], signal)
    return result?.issueId ?? null
  },
  async taskPresentationForIssue(
    workspaceId: string,
    issueId: string,
    signal?: AbortSignal,
  ): Promise<fac.TaskPresentationView | null> {
    const batch = await rpc(
      fac.taskPresentationsBatch(workspaceId),
      'task-domain.getTaskPresentations',
      [{ workspaceId, issueIds: [issueId], includeFactoryIdentity: true }],
      signal,
    )
    return batch.items[issueId] ?? batch.items[issueId.toLowerCase()] ?? null
  },
  factoryFlow: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryFlowData, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', [404], {
      signal,
    }),
  factoryActivity: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryActivityData, 'factory/tasks/' + encodeURIComponent(taskId) + '/activity', [404], {
      signal,
    }),
  factoryApprovalEvidence: (taskId: string, signal?: AbortSignal) =>
    restOrNull(
      fac.factoryApprovalEvidence,
      'factory/tasks/' + encodeURIComponent(taskId) + '/approval',
      [404],
      { signal },
    ),
  factoryApproveSpec: (taskId: string, input: fac.FactorySpecApprovalInput, idempotencyKey?: string) =>
    rest(fac.factorySpecApprovalResult, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', {
      method: 'POST',
      body: { operation: 'approve_spec', input },
      idempotencyKey: idempotencyKey ?? input.eventId,
    }),
  factorySubmitApproval: <Op extends fac.FactoryApprovalOperation>(
    taskId: string,
    operation: Op,
    input: fac.FactoryApprovalInput<Op>,
    idempotencyKey?: string,
  ) =>
    rest(fac.factoryApprovalResult, 'factory/tasks/' + encodeURIComponent(taskId) + '/approval', {
      method: 'POST',
      body: { operation, input },
      idempotencyKey: idempotencyKey ?? input.eventId,
    }),
  factoryPendingQuestions: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryPendingQuestions, 'factory/questions?taskId=' + encodeURIComponent(taskId), [404], {
      signal,
    }),
  factoryQuestion: (questionId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryQuestionDetail, 'factory/questions/' + encodeURIComponent(questionId), [404], {
      signal,
    }),
  factoryAnswerQuestion: (questionId: string, body: fac.FactoryQuestionAnswerBody, idempotencyKey?: string) =>
    rest(fac.factoryQuestionAnswerResult, 'factory/questions/' + encodeURIComponent(questionId), {
      method: 'POST',
      body,
      idempotencyKey: idempotencyKey ?? body.answerId,
    }),
  threadFiles: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadFilesData, 'threads/' + encodeURIComponent(runId) + '/files', [404], {
      signal,
      timeoutMs: 60_000,
    }),
  threadMachine: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadMachineData, 'threads/' + encodeURIComponent(runId) + '/machine', [404], {
      signal,
    }),
  threadMachineAction: (runId: string, body: fac.ThreadMachineActionBody, idempotencyKey?: string) =>
    rest(fac.threadMachineActionResult, 'threads/' + encodeURIComponent(runId) + '/machine', {
      method: 'POST',
      body,
      idempotencyKey,
      timeoutMs: 300_000,
    }),
}
