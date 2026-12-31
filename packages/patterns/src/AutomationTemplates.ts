import { createDefaultTriggerDraft, createEventDraft, type TriggerDraft } from './AutomationTriggerModel'

export type AutomationTemplateId =
  | 'pr_review'
  | 'ci_fixer'
  | 'linear_to_pr'
  | 'slack_triage'
  | 'webhook_triage'
  | 'daily_digest'

export function templateDraftPreset(
  id: AutomationTemplateId,
  locale: 'en' | 'zh-CN',
): {
  title: string
  prompt: string
  triggers: TriggerDraft
} {
  const zh = locale === 'zh-CN'
  const base = createDefaultTriggerDraft()
  if (id === 'pr_review')
    return {
      title: zh ? 'PR 审查' : 'PR review',
      prompt: zh
        ? '审查新打开的 PR，检查逻辑缺陷、测试覆盖与安全边界，并汇总审查意见。'
        : 'Review the opened pull request for logic bugs, test coverage, and security boundaries, then summarize findings.',
      triggers: { ...base, events: [{ ...createEventDraft('github'), event: 'pull_request_opened' }] },
    }
  if (id === 'ci_fixer')
    return {
      title: zh ? 'CI 失败修复' : 'CI failure fixer',
      prompt: zh
        ? '分析失败的检查日志，在本地复现根因并提交最小可验证修复 PR。'
        : 'Inspect the failing check logs, reproduce the root cause, and open a minimal verified fix PR.',
      triggers: { ...base, events: [{ ...createEventDraft('github'), event: 'checks_failed' }] },
    }
  if (id === 'linear_to_pr')
    return {
      title: zh ? 'Linear 任务转 PR' : 'Linear issue to PR',
      prompt: zh
        ? '阅读指派的 Linear 任务与验收条件，完成代码改动、运行测试并关联 PR。'
        : 'Read the assigned Linear issue and acceptance criteria, implement the fix, run checks, and link the PR.',
      triggers: { ...base, events: [{ ...createEventDraft('linear'), event: 'issue_assigned' }] },
    }
  if (id === 'slack_triage')
    return {
      title: zh ? 'Slack 分诊' : 'Slack triage',
      prompt: zh
        ? '结合代码仓库排查 Slack 提及的问题，整理根因和建议回复。'
        : 'Investigate the Slack mention against the repository and draft a concise root-cause reply.',
      triggers: { ...base, events: [{ ...createEventDraft('slack'), event: 'mention' }] },
    }
  if (id === 'webhook_triage')
    return {
      title: zh ? 'Webhook 告警分诊' : 'Incident triage',
      prompt: zh
        ? '归并同批 Webhook 告警，定位受影响服务并输出根因与处置建议。'
        : 'Group incoming webhook alerts, identify the affected service, and summarize root cause and next steps.',
      triggers: { ...base, webhook: { enabled: true, batchMinutes: '5', runWhen: '' } },
    }
  return {
    title: zh ? '每日摘要' : 'Daily digest',
    prompt: zh
      ? '汇总过去 24 小时已合并 PR、待处理审查和失败检查。'
      : 'Summarize pull requests merged in the last 24 hours, pending reviews, and failing checks.',
    triggers: { ...base, timingKind: 'daily', time: '09:00' },
  }
}
