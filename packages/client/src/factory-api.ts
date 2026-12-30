import * as fac from './factory'
import { requestImage, rest, restOrNull, rpc } from './transport'

const workersPath = (workspaceId: string) => 'factory/workers?workspaceId=' + encodeURIComponent(workspaceId)
const workerPath = (workspaceId: string, workerId: string) =>
  'factory/workers/' + encodeURIComponent(workerId) + '?workspaceId=' + encodeURIComponent(workspaceId)

export const factoryApi = {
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
    restOrNull(fac.factoryFlowData, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', {
      signal,
    }),
  factoryActivity: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryActivityData, 'factory/tasks/' + encodeURIComponent(taskId) + '/activity', {
      signal,
    }),
  factoryTaskImage: (taskId: string, captureId: string, signal: AbortSignal) =>
    requestImage(
      'factory/tasks/' + encodeURIComponent(taskId) + '/media/' + encodeURIComponent(captureId),
      signal,
    ),
  factoryApprovalEvidence: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryApprovalEvidence, 'factory/tasks/' + encodeURIComponent(taskId) + '/approval', {
      signal,
    }),
  factorySubmitPlan: (taskId: string, input: fac.FactoryPlanInput, idempotencyKey?: string) =>
    rest(fac.factorySpecApprovalResult, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', {
      body: { operation: 'feedback' in input ? 'revise_spec' : 'approve_spec', input },
      idempotencyKey: idempotencyKey ?? input.eventId,
    }),
  factorySubmitApproval: <Op extends fac.FactoryApprovalOperation>(
    taskId: string,
    operation: Op,
    input: fac.FactoryApprovalInput<Op>,
    idempotencyKey?: string,
  ): Promise<fac.FactoryApprovalResult<Op>> =>
    rest<fac.FactoryApprovalResult<Op>>(
      fac.factoryApprovalResults[operation],
      'factory/tasks/' + encodeURIComponent(taskId) + '/approval',
      {
        body: { operation, input },
        idempotencyKey: idempotencyKey ?? input.eventId,
      },
    ),
  factoryPendingQuestions: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryPendingQuestions, 'factory/questions?taskId=' + encodeURIComponent(taskId), {
      signal,
    }),
  factoryAnswerQuestion: (questionId: string, body: fac.FactoryQuestionAnswerBody, idempotencyKey?: string) =>
    rest(fac.factoryQuestionAnswerResult, 'factory/questions/' + encodeURIComponent(questionId), {
      body,
      idempotencyKey: idempotencyKey ?? body.answerId,
    }),
  threadFiles: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadFilesData, 'threads/' + encodeURIComponent(runId) + '/files', {
      signal,
      timeoutMs: 60_000,
    }),
  threadMachine: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadMachineData, 'threads/' + encodeURIComponent(runId) + '/machine', {
      signal,
    }),
  threadMachineAction: (runId: string, body: fac.ThreadMachineActionBody, idempotencyKey?: string) =>
    rest(fac.threadMachineActionResult, 'threads/' + encodeURIComponent(runId) + '/machine', {
      body,
      idempotencyKey,
      timeoutMs: 300_000,
    }),
  factoryBlueprints: (workspaceId: string, signal?: AbortSignal, botId?: string) => {
    const query = new URLSearchParams({ workspaceId })
    if (botId) query.set('botId', botId)
    return rest(fac.factoryBlueprintsData, 'factory/blueprints?' + query, { signal })
  },
  factoryWorkers: (workspaceId: string, signal?: AbortSignal) =>
    rest(fac.factoryWorkersData, workersPath(workspaceId), { signal }),
  createFactoryWorker: (workspaceId: string, body: fac.FactoryWorkerCreateInput, idempotencyKey?: string) =>
    rest(fac.factoryWorkerResponse, workersPath(workspaceId), { body, idempotencyKey }),
  updateFactoryWorker: (
    workspaceId: string,
    workerId: string,
    body: fac.FactoryWorkerUpdateInput,
    idempotencyKey?: string,
  ) =>
    rest(fac.factoryWorkerResponse, workerPath(workspaceId, workerId), {
      method: 'PATCH',
      body,
      idempotencyKey,
    }),
  archiveFactoryWorker: (workspaceId: string, workerId: string, idempotencyKey?: string, version?: number) =>
    rest(fac.factoryWorkerArchiveResponse, workerPath(workspaceId, workerId), {
      method: 'DELETE',
      body: version !== undefined ? { version } : undefined,
      idempotencyKey,
    }),
}
