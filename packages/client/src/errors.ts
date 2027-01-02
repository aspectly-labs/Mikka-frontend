import { i18n } from '@mikka/i18n'
import * as z from 'zod/mini'
import { ApiError, billingRefusalKey, isUpgradeRequired } from './error'
import { WORKSPACE_ERROR_MESSAGES } from './workspace-api'

const workerMessages = {
  workerSetupRequired: 'Set up the required worker before starting this task.',
  executionReviewDeviceMismatch:
    'A local reviewer can only check changes made on its own device. Check the implementer and reviewer settings.',
} as const

export function workerSetupMessage(code?: string | null) {
  return code === 'executionReviewDeviceMismatch' || code === 'workerSetupRequired'
    ? workerMessages[code]
    : undefined
}

const ERROR_MESSAGES = {
  ...workerMessages,
  dangerous_passthrough: 'This command cannot be sent to the agent. Remove it and try again.',
  terminal_only: 'This command only runs in the terminal.',
  host_owned: 'This command is handled by the app. Send a regular message instead.',
  threadReplaced: 'The thread has newer activity. Review it before continuing.',
  threadDeliveryUnavailable: 'Follow-up delivery is unavailable right now.',
  threadStopping: 'This thread is stopping.',
  referenceBroken: 'One or more referenced items are no longer available.',
  audioKeyRequired: 'Add an OpenAI API key in Model settings to use voice dictation.',
  tooLarge: 'File or recording exceeds the size limit.',
  imageTooLarge: 'Image exceeds the 20 MB size limit.',
  unsupported: 'This file type is not supported.',
  tooMany: 'Too many uploaded drafts. Remove unused files and try again.',
  runNotFound: 'Thread unavailable',
  threadMismatch: 'Thread ID mismatch. Reopen it from the thread list.',
  agentNoDevice: 'Device unavailable. Choose another device.',
  agentHarnessMissing: 'The selected agent is not installed on this device.',
  threadModelUnavailable: 'Selected model is unavailable.',
  executionAccountUnavailable: 'Execution account unavailable. Reconnect or select an account.',
  apiKeyNotFound: 'This API key is no longer available.',
  runNotActive: 'The thread has newer activity. Review it before continuing.',
  projectEnvironmentUnavailable: 'Environment unavailable. Choose another environment.',
  projectRepositoryDenied: 'You do not have access to this repository.',
  submissionConflict: 'Submission changed. Check the thread list.',
  scheduleVersionConflict: 'Automation changed. Review and try again.',
  billingNotConfigured: 'Billing is not enabled on this server.',
  billingPolicyChanged: 'Billing account changed. Refresh billing.',
  billingResourcePlanUnavailable: 'Selected plan is unavailable. Refresh billing.',
  billingCheckoutPending: 'Previous checkout is still pending. Refresh billing shortly.',
  billingProviderFailed: 'Billing service unavailable. Try again later.',
  botTransferBusy: 'Bot still has active work. Try again after it finishes.',
  botTransferNameConflict: 'You already have a Bot with this name. Rename it first.',
  botAliasTaken: 'Bot alias is already taken.',
  botDuplicateName: 'Bot name already exists.',
  botNotFound: 'Bot not found.',
  botEnvironmentUnavailable: 'Selected environment is unavailable.',
  botShareUnavailable: 'Personal workspaces do not support shared Bots.',
  botTargetUnavailable: 'Selected profile or target is unavailable.',
  workspacePersonal: 'Personal workspaces cannot invite members. Switch to a team workspace.',
  workspaceLastAdmin: 'A workspace must keep at least one administrator.',
  workspaceMemberNotFound: 'Member not found.',
  githubDisconnectTargetChanged: 'GitHub account status changed. Refresh and try again.',
  subscription_unavailable: 'Subscription connection service unavailable. Try again later.',
  backend_unavailable: 'Subscription connections are not enabled in this environment.',
  slackUnavailable: 'Slack integration unavailable. Try again later.',
  slackProviderUnavailable: 'Slack could not complete the request. Try again later.',
  skills_search_unavailable: 'Skill catalog unavailable. Try again later.',
  skills_search_identity_unavailable: 'Skill catalog access is not configured.',
  factoryHumanRequired: 'Sign in to a web session to confirm this action.',
  factoryStale: 'Task status changed. Refresh and try again.',
  factoryTransition: 'This action is unavailable in the current stage. Refresh to confirm.',
  factoryEvidenceRequired: 'Candidate is missing required verification evidence.',
  factory_visual_evidence_required: 'Visual verification evidence is required before delivery.',
  factory_public_evidence_required: 'PR is missing a reachable verification evidence link.',
  factoryQuestionExpired: 'This question has expired.',
  factoryQuestionStale: 'Question status changed. Refresh and try again.',
  factoryQuestionClosed: 'This question is closed.',
  factoryQuestionAnswerConflict: 'A different answer was already submitted.',
  factoryAcceptanceUnavailable: 'Acceptance confirmation is unavailable in this environment.',
  factoryStopped: 'This task has stopped.',
  factoryReplayMismatch: 'Request does not match the recorded action. Refresh and try again.',
  factoryRecoveryExecutorUnavailable:
    'The original Worker is unavailable. Check its device and account, then try again.',
  factoryRecoveryBudgetExceeded: 'Automatic recovery limit reached. Manual intervention required.',
  githubMergeAuthorizationRequired: 'Connect your GitHub account before merging.',
  githubMergeForbidden: 'You do not have GitHub merge permission for this repository.',
  githubMergeConflict: 'PR has merge conflicts. Resolve them first.',
  githubMergeBlocked: 'PR has not passed required merge checks.',
  githubMergeHeadMoved: 'PR has new commits. Refresh before confirming.',
  githubMergeClosed: 'PR is closed and cannot be merged.',
  githubUnavailable: 'GitHub service unavailable. Try again later.',
  composioNotConfigured: 'App store is not configured.',
  aliasTaken: 'Alias is already in use.',
  invalidCredentials: 'Credentials rejected. Check your input.',
  mcpConnectionChanged: 'MCP server changed. Refresh and try again.',
  mcpServerKeyTaken: 'Server key is already taken.',
  mcpLimitReached: 'MCP server limit reached.',
  mcpToolNotFound: 'MCP tool not found.',
  mcpOAuthNotSupported: 'OAuth is not supported for this server.',
  mcpConnectionModeUnavailable: 'Member mode requires OAuth.',
  service_identity_changed: 'Service identity changed. Refresh and try again.',
  service_identity_disabled: 'Service identity is disabled.',
  personal_workspace: 'Service keys require a team workspace.',
  apiKeyInvalid: 'API key rejected by provider.',
  apiKeyUnverifiable: 'Could not verify API key with provider.',
  apiKeyBaseUrlInvalid: 'Invalid provider base URL.',
  ...WORKSPACE_ERROR_MESSAGES,
} as const

export function isContractMismatch(error: unknown) {
  return error instanceof z.core.$ZodError
}

export function errorCodeMessage(code: string) {
  return Object.hasOwn(ERROR_MESSAGES, code)
    ? i18n.t(ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES])
    : undefined
}

export function describeError(error: unknown) {
  if (isUpgradeRequired(error)) return i18n.t('Refresh the page to update Mikka.')
  if (error instanceof ApiError) {
    const key = billingRefusalKey(error.sourceCode) ?? billingRefusalKey(error.code)
    if (key) return i18n.t(key, { ns: 'threads' })
    if (error.code === 'workspace_snapshot_outdated' || error.code === 'reviewNotSent')
      return i18n.t('Review not sent. Check the current changes before retrying.', { ns: 'inspector' })
    if (error.code === 'workspaceDraftPending')
      return i18n.t('Resolve your drafts in the current workspace first.', { ns: 'shell' })
    if (error.code === 'keyboardShortcutConflict')
      return i18n.t('This shortcut is already in use. Choose another key combination.', { ns: 'personal' })
    if (error.code === 'invitationNotFound')
      return i18n.t('This invitation has expired or does not exist.', { ns: 'auth' })
    if (error.code === 'inviteInvalid')
      return i18n.t('Invalid invitation. Check your sign-in email.', { ns: 'auth' })
    if (error.code === 'inviteExpired') return i18n.t('This invitation has expired.', { ns: 'auth' })
    if (error.code === 'billingOverageCapRequired')
      return i18n.t('Enter a monthly overage cap above $0.', { ns: 'settings' })
    const detail =
      error.code === 'governance_denied' && error.detail ? errorCodeMessage(error.detail) : undefined
    const message = detail ?? (error.code && errorCodeMessage(error.code))
    if (message) return message
    if (error.code === 'workspaceOperationFailed' && error.serverMessage) return error.serverMessage
    if (error.status === 401) return i18n.t('Your session expired. Sign in again.')
    if (error.status === 403 && error.code === 'governance_denied')
      return i18n.t('You do not have permission to perform this administrative action.')
    if (error.status === 403) return i18n.t('You do not have access to this workspace.')
    if (error.status === 429) return i18n.t('Too many requests. Try again later.')
    if (error.status === 422) return i18n.t('Unable to process the request. Check your configuration.')
    if (error.status === 409)
      return i18n.t('This action conflicts with the current state. Check and try again.')
    if (error.status === 400) return i18n.t('Request declined. Check your input and try again.')
  }
  if (isContractMismatch(error)) return i18n.t('Service version mismatch. Refresh the page.')
  return i18n.t('Connection failed. Try again.')
}
