import { i18n, loadI18nNamespace } from '@mikka/i18n'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import SignupChallenge from './SignupChallenge'

const setSource = vi.fn()
let failed = false
// These tests invoke components directly outside a React renderer.
vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({ t: i18n.getFixedT('zh-CN', ns), i18n }),
}))

vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useCallback: (callback: unknown) => callback,
  useRef: () => ({ current: {} }),
  useState: (initial: unknown) => [failed ? null : initial, setSource],
}))

beforeAll(() => loadI18nNamespace('auth'))

afterEach(() => {
  failed = false
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('renders nothing without an injected site key', () => {
  expect(SignupChallenge({ siteKey: '', onToken: vi.fn() })).toBeNull()
})

it('shares a React async script across mounts, releases the widget and ignores detached callbacks', () => {
  const script = new EventTarget()
  const render = vi.fn().mockReturnValue('widget')
  const remove = vi.fn()
  vi.stubGlobal('window', {})
  const onToken = vi.fn()
  const [, asset] = SignupChallenge({ siteKey: 'public-key', onToken })!.props.children
  expect(asset.type).toBe('script')
  expect(asset.props.async).toBe(true)
  expect(asset.props.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
  expect(asset.props.onLoad).toBeUndefined()
  const mount = asset.props.ref
  mount(script)()
  const cleanup = mount(script)
  Object.assign(window, { turnstile: { render, remove } })
  script.dispatchEvent(new Event('load'))
  expect(render).toHaveBeenCalledOnce()
  const options = render.mock.calls[0][1]
  expect(options).toMatchObject({ sitekey: 'public-key', 'response-field': false })
  options.callback('sample')
  expect(onToken).toHaveBeenLastCalledWith('sample')
  options['expired-callback']()
  expect(onToken).toHaveBeenLastCalledWith(null)
  options['error-callback']()
  expect(setSource).toHaveBeenCalledWith(null)
  cleanup()
  expect(remove).toHaveBeenCalledWith('widget')
  options.callback('detached')
  expect(onToken).toHaveBeenLastCalledWith(null)
  mount(script)()
  expect(render).toHaveBeenCalledTimes(2)
})

it('retries a failed load with a new React resource URL', () => {
  vi.stubGlobal('window', {})
  const props = { siteKey: 'public-key', onToken: vi.fn() }
  const [, asset] = SignupChallenge(props)!.props.children
  const script = new EventTarget()
  const cleanup = asset.props.ref(script)
  script.dispatchEvent(new Event('error'))
  expect(setSource).toHaveBeenCalledWith(null)
  expect(props.onToken).toHaveBeenLastCalledWith(null)
  cleanup()
  failed = true
  const alert = SignupChallenge(props)
  expect(alert?.props.role).toBe('alert')
  expect(alert?.props.children[0]).toBe('验证不可用，请重试。')
  alert?.props.children[1].props.onClick()
  expect(setSource).toHaveBeenCalledWith(expect.stringContaining(asset.props.src + '&retry='))
})
