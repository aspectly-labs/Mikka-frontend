import { ApiError, type Detail, type Models } from '@mikka/client'

type Option = Models['groups'][number]['options'][number]
type Choice = NonNullable<Detail['foreman']>['choice']
const unavailable = 'The previous model account is unavailable. Choose another account.'
const exhausted = 'This account has reached its usage limit. Wait for a reset or choose another account.'
const reasons = {
  not_connected: unavailable,
  signed_out: 'Sign in to your model account again or choose another account.',
  key_rejected: 'The API key was rejected. Replace it or choose another account.',
  turned_off: 'This account is turned off. Enable it or choose another account.',
  out_of_usage: exhausted,
} as const

export function modelRejected(error: unknown) {
  return (
    error instanceof ApiError &&
    [
      'executionModelUnknown',
      'threadModelUnavailable',
      'executionAccountUnavailable',
      'executionPlaceInvalid',
      'account_unavailable',
      'quota_exhausted',
    ].includes(error.code)
  )
}

export function blocked(option: Option) {
  return !!option.unavailable || option.available === false || option.availability === 'exhausted'
}

function selectionProblem(data: Models, selected: Option | undefined, choice: Choice) {
  if (!selected) {
    if (choice !== undefined) return unavailable
    if (data.unavailableSelection) return reasons[data.unavailableSelection.reason]
    if ('chosen' in data.current && data.current.chosen) return unavailable
    return
  }
  const reason = selected.unavailable?.reason
  if (reason === 'points') return 'No credits left. Add credits or choose another account.' as const
  if (reason === 'quota' || selected.availability === 'exhausted') return exhausted
  if (reason === 'gatewayNotConfigured')
    return 'The model gateway is not configured. Choose a subscription or contact your administrator.' as const
  if (selected.route?.source !== 'device' && blocked(selected)) return unavailable
  if (choice?.effort && !selected.capabilities?.efforts.includes(choice.effort))
    return 'Choose an available reasoning effort.' as const
}

// Another Bot can rotate a binding UUID. A subscription entry identifies
// both the same connection and model, even when the UUID changes.
function boundOption(options: Option[], choice: NonNullable<Choice>) {
  const exact = options.find((option) => option.id === choice.id)
  if (!choice.entryId) return exact
  const same = (option: Option) =>
    option.route?.source === 'subscription' && option.entryId === choice.entryId
  if (exact) return same(exact) ? exact : undefined
  return options.find(same)
}

// Only a new selection may use the server's default. A thread with a missing
// binding (null) cannot infer an account from a matching model name.
export function foremanSelection(data?: Models, choice?: Choice, pinnedDevice?: string) {
  const current = data && 'name' in data.current ? data.current : undefined
  const all = data?.groups.flatMap((group) => group.options) ?? []
  const matches = (item: Option) =>
    !pinnedDevice || item.route?.source !== 'device' || item.route.connectionId === pinnedDevice
  const options = all.filter(matches)
  if (choice === undefined && current && !matches(current)) choice = null
  const offered = choice && boundOption(options, choice)
  const selected =
    choice === undefined
      ? current
      : offered && current?.id === offered.id && blocked(current)
        ? current
        : offered || undefined
  const device = selected?.route?.source === 'device' ? selected.route : undefined
  const local = !!device || all.some((item) => item.route?.source === 'device')
  const problem = data && selectionProblem(data, selected, choice)
  const available = !!selected && !problem && !blocked(selected) && (!local || !!device)
  const effort = data?.chat?.effort
  const picked = selected && {
    id: selected.id,
    effort: choice
      ? choice.effort
      : !device && !data?.chat?.modes?.pro && effort && selected.capabilities?.efforts.includes(effort)
        ? effort
        : undefined,
  }
  return { options, selected, device, local, available, picked: available ? picked : undefined, problem }
}
