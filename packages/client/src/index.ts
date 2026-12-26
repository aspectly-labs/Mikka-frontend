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
  updateDesktopTray,
  isDesktop,
  serverLink,
  openDesktopIntegration,
  browserLogin,
  browserSignIn,
  type Provider,
} from './desktop'
export { selectedWebServer, connectedAssets, isSiteLink } from './servers'
export { deviceAuthorization } from './device-authorization'
export { recoverPassword } from './password-recovery'
export { oauthConsent } from './oauth-consent'
export { readSharedThread } from './shared-thread'
export { plainTextToTaskDocument } from './plan'
export { isSafeGitHubFileUrl } from './workspace'
export {
  artifactDownloadUrl,
  artifactFrameUrl,
  artifactWindowLink,
  artifactShareToken,
  artifactsApi,
} from './artifacts-api'
export type {
  ArtifactDetail,
  ArtifactKind,
  ArtifactListItem,
  ArtifactMedia,
  ArtifactShareVisibility,
  ArtifactVersionInfo,
  CreatedArtifactShare,
  SaveArtifactVersionInput,
  SavedArtifactVersion,
} from './artifacts-api'
export { pullDetailApi } from './pull-detail'
export type {
  PullCheck,
  PullDetail,
  PullIssueComment,
  PullIssueCommentInput,
  PullIssueCommentResult,
  PullLifecycleAction,
  PullLifecycleInput,
  PullLifecycleResult,
  PullMergeInput,
  PullMergeMethod,
  PullMergeResult,
  PullRepositoryMergeSettings,
  PullReview,
  PullReviewEvent,
  PullReviewInlineComment,
  PullReviewInput,
  PullReviewResult,
  PullReviewThread,
  PullThreadComment,
  PullThreadReplyInput,
  PullThreadReplyResult,
  PullThreadResolveInput,
  PullThreadResolveResult,
} from './pull-detail'
export type * from './plan'
export type * from './workspace'
export type {
  FactoryAcceptanceMedia,
  FactoryActivityAgent,
  FactoryActivityArtifact,
  FactoryActivityAttempt,
  FactoryActivityData,
  FactoryActivityWait,
  FactoryApprovalEvidence,
  FactoryApprovalInput,
  FactoryApprovalInputMap,
  FactoryApprovalOperation,
  FactoryApprovalResult,
  FactoryAttemptRole,
  FactoryBinding,
  FactoryCandidateKind,
  FactoryCompletion,
  FactoryComputerSession,
  FactoryEvidenceArtifact,
  FactoryEvidenceKind,
  FactoryEvidenceRef,
  FactoryFlowAcceptance,
  FactoryFlowApproval,
  FactoryFlowCandidate,
  FactoryFlowData,
  FactoryFlowPullRequest,
  FactoryFlowQuestion,
  FactoryFlowReview,
  FactoryFlowSpec,
  FactoryNeedsYou,
  FactoryNeedsYouKind,
  FactoryPendingQuestion,
  FactoryPendingQuestions,
  FactoryPublicationAction,
  FactoryPublicStage,
  FactoryQuestionAnswerBody,
  FactoryQuestionAnswerResult,
  FactoryQuestionDetail,
  FactoryQuestionKind,
  FactoryQuestionReference,
  FactoryQuestionStatus,
  FactoryReviewSummary,
  FactoryRevisionBinding,
  FactorySpecApprovalInput,
  FactorySpecApprovalResult,
  FactoryTaskEvent,
  FactoryTaskStatus,
  IssueStatus,
  ReviewCheckCounts,
  ReviewVerdict,
  TaskBlockedReason,
  TaskGroup,
  TaskNeedsAction,
  TaskPresentationView,
  TaskReason,
  TaskState,
  ThreadFileStatus,
  ThreadFilesData,
  ThreadIssueLookup,
  ThreadMachineActionBody,
  ThreadMachineActionKind,
  ThreadMachineActionResult,
  ThreadMachineData,
  ThreadMachineKind,
  ThreadMachineMetrics,
  ThreadMachineSandbox,
  ThreadMachineSetup,
  ThreadMachineSnapshot,
  ThreadMachineState,
  ThreadTouchedFile,
  UserWorkStatus,
} from './factory'
export { isTrustedSubscriptionUrl } from './settings'
export type {
  AgentProfile,
  ArchivedBot,
  BillingView,
  BotDetail,
  BotEffort,
  BotUpdate,
  CreditBilling,
  ExecutionAccountKind,
  GitHubConnection,
  InstalledSkill,
  InvitationResult,
  LinearStatus,
  McpConnectionSearchItem,
  McpServer,
  MemberRole,
  PersonalSettings,
  PersonalSettingsPatch,
  SettingValue,
  SkillSearchResult,
  SlackActionInput,
  SlackConnection,
  SubscriptionActionInput,
  SubscriptionAttempt,
  SubscriptionConnection,
  SubscriptionFlow,
  SubscriptionProvider,
  SubscriptionsView,
  WorkspaceDetail,
  WorkspaceMcpList,
  WorkspaceMcpServer,
  WorkspaceUsage,
} from './settings'
export {
  prepend,
  threadMessages,
  type Detail,
  type Position,
  type Cursor,
  type Pull,
  type ThreadRow,
} from './thread'
export type * from './contracts'
export { send, follow, pendingTurn, type Submission } from './stream'
export { ApiError, isUpgradeRequired } from './error'
export { describeError } from './errors'
export { watchWorkspace, type Connection } from './live'
export { isValidHeadSha, reconcile, threadModels } from './core-api'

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
