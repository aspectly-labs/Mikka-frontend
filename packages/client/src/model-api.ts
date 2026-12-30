import { modelMenu, modelOrder } from './contracts'
import { mutateRpc, rpc } from './transport'

// Existing threads use their own execution location. New chats use the Bot preference.
export const modelApi = {
  modelOrder: (workspace: string, signal: AbortSignal) =>
    rpc(modelOrder, 'model-order.getModelOrder', [workspace], signal),
  models: (id: string, workspaceId: string, threadId?: string, signal?: AbortSignal) =>
    rpc(
      modelMenu,
      'execution-settings.getBotModelMenu',
      threadId ? [id, workspaceId, threadId] : [id, workspaceId],
      signal,
    ),
  chooseEffort: (id: string, effort: string | null, idempotencyKey?: string) =>
    mutateRpc(modelMenu, 'execution-settings.setChatModelOptions', [id, { effort }], idempotencyKey),
  chooseModel: (id: string, option: string, idempotencyKey?: string) =>
    mutateRpc(modelMenu, 'execution-settings.chooseBotModel', [id, option], idempotencyKey),
}
