import { ApiError, billingRefusalKey, type Detail, type Models } from '@mikka/client'
import { pickerLabels } from './accountLabels'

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
  if (!(error instanceof ApiError)) return false
  return (
    !!billingRefusalKey(error.sourceCode || error.code) ||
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

export function foremanLabels(options: Option[], selected?: Option) {
  return pickerLabels(
    // A saved route may still resolve outside the advertised catalogue.
    selected ? [...options, selected] : options,
    ({ name, route }) => [name, route?.label].filter(Boolean).join(' · '),
    ({ id, entryId, route, modelId }) => {
      if (route?.source === 'device') return route.connectionId
      const key = entryId ?? id
      // Subscription and API key entries end in the model, not the account ID.
      const account = route?.source === 'subscription' || route?.source === 'byok'
      return account && key.endsWith(':' + modelId) ? key.slice(0, -modelId.length - 1) : key
    },
  )
}

function selectionProblem(data: Models, selected: Option | undefined, choice: Choice) {
  if (!selected) {
    if (choice !== undefined) return unavailable
    if (data.unavailableSelection) return reasons[data.unavailableSelection.reason]
    if ('chosen' in data.current && data.current.chosen) return unavailable
    return
  }
  const reason = selected.unavailable?.reason
  const billing = billingRefusalKey(reason === 'points' ? 'points_exhausted' : reason)
  if (billing) return billing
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
export function foremanSelection(data?: Models, choice?: Choice, expectedUnavailableDeviceId?: string) {
  const current = data && 'name' in data.current ? data.current : undefined
  const unavailableDeviceId = data && 'kind' in data.current ? data.current.unavailableDeviceId : undefined
  // Only a deliberate New chat model pick can replace this exact saved device.
  // Clear the displayed value on mismatch so the same account can be selected again.
  const deviceChanged = unavailableDeviceId !== expectedUnavailableDeviceId
  if (deviceChanged) choice = null
  const options = data?.groups.flatMap((group) => group.options) ?? []
  const listed = current && options.find((item) => item.id === current.id)
  // The server can resolve a saved subscription separately from its catalogue.
  // Keep a blocked route visible, but never infer permission from its name.
  const saved =
    current && !listed && current.route?.source !== 'device' && (current.available || blocked(current))
  if (choice === undefined && current && !listed && !saved) choice = null
  const offered = choice && boundOption(saved ? [...options, current] : options, choice)
  const initial = listed && blocked(listed) ? listed : current
  const selected =
    choice === undefined
      ? initial
      : offered && current?.id === offered.id && blocked(current)
        ? current
        : offered || undefined
  const device = selected?.route?.source === 'device' ? selected.route : undefined
  const local = !!device || options.some((item) => item.route?.source === 'device')
  const problem =
    data &&
    (deviceChanged
      ? unavailableDeviceId
        ? ('The default device is unavailable. Choose a model to continue.' as const)
        : ('The default device changed. Choose a model again.' as const)
      : selectionProblem(data, selected, choice))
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
  const canPick = (option: Option) => !blocked(option) && (selected?.id !== option.id || !blocked(selected))
  return {
    options,
    canPick,
    selected,
    device,
    unavailableDeviceId,
    deviceChanged,
    local,
    available,
    picked: available ? picked : undefined,
    problem,
  }
}
