import * as z from 'zod/mini'
import { ApiError, isUpgradeRequired } from './error'
import { WORKSPACE_ERROR_MESSAGES } from './workspace-api'

const ERROR_MESSAGES: Record<string, string> = {
  invitationNotFound: '邀请已失效或不存在',
  inviteInvalid: '邀请无效，请核对登录邮箱',
  inviteExpired: '邀请已过期',
  dangerous_passthrough: '此命令不能转发给 Agent，请移除命令后重新发送',
  terminal_only: '此命令仅限终端使用，请在终端中执行',
  host_owned: '此命令由应用处理，请改用普通消息描述需求',
  threadReplaced: '线程有新的执行，请确认后再停止',
  missingThreadId: '未找到线程编号，请联系管理员检查数据迁移',
  threadMismatch: '线程编号不匹配，请从线程列表重新打开',
  agentNoDevice: '设备不可用，请重新选择',
  agentHarnessMissing: '设备缺少所选 Agent',
  threadModelUnavailable: '所选模型不可用',
  executionAccountUnavailable: '执行账号不可用',
  projectEnvironmentUnavailable: '环境不可用，请重新选择',
  projectRepositoryDenied: '没有此仓库的访问权限',
  submissionConflict: '提交内容已变更，请核对线程列表',
  scheduleVersionConflict: '自动化已变更，请核对后重试',
  keyboardShortcutConflict: '快捷键与现有绑定冲突，请更换组合键',
  billingNotConfigured: '当前服务器未启用付款',
  billingPolicyChanged: '付款账户已变更，请刷新账单',
  billingResourcePlanUnavailable: '所选方案已不可用，请刷新账单',
  billingCheckoutPending: '上次结算尚未确认，请稍后刷新账单',
  billingProviderFailed: '付款服务暂不可用，请稍后重试',
  botTransferBusy: 'Bot 仍有任务在运行，请在任务结束后重试',
  botTransferNameConflict: '你已有同名 Bot，请先为它改名',
  botAliasTaken: '该 Bot 别名已被占用',
  botDuplicateName: 'Bot 名称已存在',
  botNotFound: '未找到该 Bot',
  botEnvironmentUnavailable: '所选环境不可用',
  botShareUnavailable: '个人工作区不支持共享 Bot',
  botTargetUnavailable: '所选配置档或执行目标不可用',
  workspacePersonal: '个人工作区不支持邀请成员，请切换到团队工作区',
  workspaceLastAdmin: '工作区至少需要保留一位管理员',
  workspaceMemberNotFound: '未找到该成员',
  githubDisconnectTargetChanged: 'GitHub 账号状态已变更，请刷新后重试',
  subscription_unavailable: '订阅连接服务暂不可用，请稍后重试',
  backend_unavailable: '当前环境未启用订阅连接',
  slackUnavailable: 'Slack 集成服务暂不可用，请稍后重试',
  slackProviderUnavailable: 'Slack 服务暂时无法完成操作，请稍后重试',
  skills_search_unavailable: '技能目录暂不可用，请稍后重试',
  skills_search_identity_unavailable: '技能目录未配置访问凭证',
  factoryHumanRequired: '需要登录网页会话后才能确认操作',
  factoryStale: '任务状态已更新，请刷新后重试',
  factoryTransition: '当前阶段不支持此操作，请刷新确认',
  factoryEvidenceRequired: '当前候选版本缺少所需验证证据',
  factory_visual_evidence_required: '缺少运行截图或录屏证据，暂不能交付',
  factory_public_evidence_required: 'PR 缺少可访问的验证证据链接',
  factoryQuestionExpired: '该问题已过期，无法继续提交',
  factoryQuestionStale: '问题状态已变更，请刷新后重试',
  factoryQuestionClosed: '该问题已关闭',
  factoryQuestionAnswerConflict: '回答已被重复提交且内容冲突',
  factoryAcceptanceUnavailable: '当前环境暂不支持确认验收',
  factoryStopped: '该任务已停止，无法继续操作',
  factoryReplayMismatch: '操作请求与已记录内容不一致，请刷新后重试',
  factoryRecoveryBudgetExceeded: '自动修复次数已达上限，请人工处理',
  githubMergeAuthorizationRequired: '请先连接 GitHub 账号后再合并',
  githubMergeForbidden: '没有该仓库的 GitHub 合并权限',
  githubMergeConflict: 'PR 存在合并冲突，请先解决冲突',
  githubMergeBlocked: 'PR 尚未满足合并检查要求',
  githubMergeHeadMoved: 'PR 已有新提交，请刷新后再确认',
  githubMergeClosed: 'PR 已关闭，无法合并',
  githubUnavailable: 'GitHub 服务暂不可用，请稍后重试',
  ...WORKSPACE_ERROR_MESSAGES,
}

export function describeError(error: unknown) {
  if (isUpgradeRequired(error)) return '请刷新页面以更新客户端'
  if (error instanceof ApiError) {
    if (error.code && Object.hasOwn(ERROR_MESSAGES, error.code)) return ERROR_MESSAGES[error.code]
    if (error.code === 'workspaceOperationFailed' && error.serverMessage) return error.serverMessage
    if (error.status === 401) return '登录已过期，请重新登录'
    if (error.status === 403 && error.code === 'governance_denied') return '没有执行此管理操作的权限'
    if (error.status === 403) return '没有此工作区的访问权限'
    if (error.status === 429) return '请求过于频繁，请稍后重试'
    if (error.status === 422) return '请求内容无法处理，请检查配置'
    if (error.status === 409) return '操作与当前状态冲突，请核对后重试'
    if (error.status === 400) return '操作未被接受，请检查输入后重试'
  }
  if (error instanceof z.core.$ZodError) return '服务版本不匹配，请刷新页面'
  return '连接失败，请重试'
}
