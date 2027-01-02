import type { ChatStatus, FileUIPart } from 'ai'
export type { ChatStatus, FileUIPart }
export { readPosition, savePosition } from './readingPosition'
import { artifactsApi } from './artifacts-api'
import { inboxApi } from './inbox'
export type { InboxItem, InboxCommand, InboxTab } from './inbox'
import { coreApi } from './core-api'
import { factoryApi } from './factory-api'
import { pullDetailApi } from './pull-detail'
export { apiScopes } from './settings-api'
import { settingsApi } from './settings-api'
import { organizationApi } from './organizations'
import { workspaceApi } from './workspace-api'

export { type ServerInfo, type ServerState, type ServerProbe, type ServerControls } from './servers'
export {
  serverControls,
  localDeviceSetup,
  onSessionChanged,
  onDesktopThreadClick,
  requireDesktopUpdate,
  updateDesktopTray,
  isDesktop,
  isElectron,
  serverLink,
  openDesktopIntegration,
  browserLogin,
  browserSignIn,
  markSamlLogoutPending,
  type DesktopMenuCommand,
  type Provider,
} from './desktop'
export const loadDesktopShell = () => import('./desktop-shell')
export const loadThreadTelemetry = () => import('./thread-telemetry')
export type {
  DesktopEditorId,
  DesktopLocalDeviceStatus,
  DesktopOpenInEditorInput,
  DesktopOpenPathInput,
  DesktopShellErrorCode,
  DesktopShellResult,
} from './desktop-shell'
export type {
  ContextSegmentKey,
  DeviceRepositories,
  DeviceRepository,
  ThreadContextUsage,
  ThreadCostByModel,
  ThreadCostTotals,
  ThreadModelCost,
  ThreadStreamUsage,
  ThreadSummary,
} from './thread-telemetry'
export { selectedWebServer, connectedAssets, isSiteLink } from './servers'
export { deviceAuthorization } from './device-authorization'
export { recoverPassword } from './password-recovery'
export { oauthConsent } from './oauth-consent'
export { readSharedThread } from './shared-thread'
export { isSafeGitHubFileUrl } from './workspace'
export {
  artifactDownloadUrl,
  artifactFrameUrl,
  artifactWindowLink,
  artifactShareToken,
} from './artifacts-api'
export type {
  ArtifactDetail,
  ArtifactListItem,
  ArtifactShareVisibility,
  ArtifactVersionInfo,
  CreatedArtifactShare,
} from './artifacts-api'
export type {
  PullCheck,
  PullDetail,
  PullIssueComment,
  PullLifecycleAction,
  PullMergeMethod,
  PullRepositoryMergeSettings,
  PullReview,
  PullReviewEvent,
  PullReviewThread,
} from './pull-detail'
export type * from './plan'
export type * from './workspace'
export type {
  GitCheckpointEntry,
  GitCheckpointList,
  GitCheckpointReason,
  GitCheckpointRestored,
  GitCheckpointRestorePreview,
  GitRestoreAction,
  GitRestoreConflict,
  GitRevertApplied,
  GitRevertPreview,
  GitUndone,
  WorkingDiffFile,
  WorkspaceFileLinesResult,
  WorkspaceWorkingDiffResult,
} from './workspace-git'
export const loadWorkspaceGit = () => import('./workspace-git')
export type { BranchThreadInput, BranchThreadResult } from './thread-branch'
export const loadThreadBranch = () => import('./thread-branch')
export type { ReviewTarget, ReviewReference, ReviewFile, ReviewLine } from './task-review'
export const loadTaskReview = () => import('./task-review')
export type * from './genui'
export type * from './mcp-app-protocol'
export const loadGenUi = () => import('./genui')
export type {
  BlueprintGate,
  BlueprintGateKind,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageCounts,
  BlueprintStageRun,
  BlueprintTransition,
  BlueprintTransitionRule,
  FactoryActivityData,
  FactoryApprovalEvidence,
  FactoryBinding,
  FactoryBlueprint,
  FactoryBlueprintsData,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  FactoryPendingQuestion,
  FactoryPublicStage,
  FactoryReviewSummary,
  FactoryWorker,
  FactoryWorkerArchiveResponse,
  FactoryWorkerCreateInput,
  FactoryWorkersData,
  FactoryWorkerUpdateInput,
  IssueStatus,
  ReviewCheckCounts,
  ReviewVerdict,
  TaskPresentationView,
  ThreadFileStatus,
  ThreadFilesData,
  ThreadMachineData,
  ThreadMachineState,
  UserWorkStatus,
  WorkerCapabilityRole,
  WorkerIcon,
  WorkerColor,
  WorkerMarkInput,
  WorkerConversationMode,
  WorkerEffort,
  WorkerHarness,
  WorkerKind,
  WorkerPlace,
  WorkerRouting,
} from './factory'
export { isTrustedSubscriptionUrl } from './settings'
export type {
  ArchivedBot,
  BillingDailyPoint,
  BillingUsageSummary,
  BillingView,
  BotDetail,
  BotEffort,
  BotUpdate,
  CreditBilling,
  ExecutionAccountKind,
  GitHubConnection,
  InstalledSkill,
  LinearStatus,
  McpServer,
  MemberRole,
  OveragePolicy,
  PersonalSettingsPatch,
  SkillSearchResult,
  SlackConnection,
  SubscriptionActionInput,
  SubscriptionAttempt,
  SubscriptionConnection,
  SubscriptionProvider,
  SubscriptionsView,
  WorkspaceDetail,
  WorkspaceUsage,
} from './settings'
export {
  prepend,
  type Detail,
  type ForkThreadInput,
  type ForkThreadResult,
  type ModelChoice,
  type Position,
  type Cursor,
  type Pull,
  type ThreadRow,
  type ReportedDelivery,
} from './thread'
export type { ThreadPlanItem } from './thread-plan'
export { nativeAnswer, type NativeQuestion, type NativeAnswer } from './native-question'
export { projectRunParts, threadMessages, type ThreadBranchAnchor } from './thread-messages'
export type * from './contracts'
export { EMPTY_STREAM, send, follow, pendingTurn, type StreamSnapshot, type Submission } from './stream'
export { ApiError, billingRefusalKey, isUpgradeRequired } from './error'
export { describeError, errorCodeMessage, isContractMismatch, workerSetupMessage } from './errors'
export { watchWorkspace, type Connection } from './live'
export { isValidHeadSha } from './core-api'

export { apiKeyPresets, apiKeyProtocols, isSafeHttpsUrl } from './plugins-shared'
export const loadPluginsApi = () => import('./plugins-api')
export const loadDeveloperApi = () => import('./developer-api')
export const loadModelKeysApi = () => import('./model-keys-api')
export type {
  ComposioAccount,
  ComposioAccountPatch,
  ComposioAccounts,
  ComposioAppDetail,
  ComposioAppTool,
  ComposioCatalog,
  ComposioCategory,
  ComposioConnectKind,
  ComposioCredentialField,
  ComposioCredentialForm,
  ComposioCredentialScheme,
  ComposioStoreApp,
  CreatePersonalMcpInput,
  CreateWorkspaceMcpInput,
  McpAuthHeader,
  McpCatalogEntry,
  McpCatalogRemote,
  McpCatalogResponse,
  McpConnectionDetails,
  McpConnectionStatus,
  McpDeviceCheck,
  McpImportSummary,
  McpOAuthStartResult,
  McpToolView,
  ParseMcpServersResult,
  TelegramConnectLink,
  TelegramStatus,
  UpdatePersonalMcpInput,
  UpdateWorkspaceMcpInput,
  WorkspaceMcpListFull,
  WorkspaceMcpServerDetail,
  WorkspaceMcpServerFull,
} from './plugins'
export type {
  DeveloperEndpointDoc,
  McpClientKind,
  OpenApiSpec,
  ServiceCredentialRotated,
  ServiceCredentialState,
  ServiceIdentitiesPage,
  ServiceIdentity,
} from './developer-api'
export type {
  ApiKeyPreset,
  ApiKeyProtocol,
  ApiKeyProvider,
  ApiKeyView,
  ApiKeysPage,
  CreateApiKeyInput,
  DetectProtocolResult,
  GatewayFeatures,
  ManagedApiKey,
  SharedApiKey,
  TestApiKeyInput,
  TestApiKeyResult,
  UpdateApiKeyInput,
} from './model-keys-api'

export const loadAutomationsApi = () => import('./automations-api')
export type {
  ComposioTriggerCatalog,
  ComposioTriggerItem,
  LinearTeam,
  LinearTeamsResult,
  WebhookBatch,
  WebhookBatchActionInput,
  WebhookBatchClosure,
  WebhookBatchListInput,
  WebhookBatchPage,
  WebhookBatchStatus,
} from './automations-api'
export const loadComposerApi = () => import('./composer-api')
export {
  personMessageFiles,
  formatTextWithMentions,
  withChatFiles,
  CHAT_FILE_BUFFERED_MAX_BYTES,
  CHAT_FILE_MAX_COUNT,
  CHAT_IMAGE_MAX_BYTES,
  MAX_DICTATION_AUDIO_BYTES,
  type ChatFile,
  type ChatFileScope,
  type FileMentionTarget,
  type MentionSearchItem,
  type MentionSearchType,
  type ReferencedFile,
  type RepoFileMentionItem,
  type StructuredMention,
  type StructuredMentionKind,
} from './composer-shared'

export const api = {
  ...coreApi,
  ...inboxApi,
  ...settingsApi,
  ...organizationApi,
  ...factoryApi,
  ...pullDetailApi,
  ...artifactsApi,
  ...workspaceApi,
}
