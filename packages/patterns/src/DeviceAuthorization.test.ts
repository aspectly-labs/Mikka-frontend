import { expect, it, vi } from 'vitest'
import { Button, Input } from '@mikka/ui'
import { DeviceReview } from './DeviceAuthorization'

function controls(linked: boolean, confirmed: boolean, pending: 'approve' | 'deny' | null = null) {
  const decide = vi.fn()
  const confirm = vi.fn()
  const review = DeviceReview({
    device: {
      client_id: 'mikka-daemon',
      user_code: 'ABCD-EFGH',
      status: 'pending',
      device_name: 'build-box',
      device_platform: 'linux',
      device_arch: 'arm64',
      client_version: '0.9.1',
      expires_at: null,
    },
    linked,
    confirmed,
    pending,
    decide,
    confirm,
  })
  const [description, , code, label, approve, deny] = review.props.children
  expect(description.props.children).toBe('build-box · Linux · daemon 0.9.1')
  expect(code.props.children).toBe('ABCD-EFGH')
  expect(approve.type).toBe(Button)
  expect(deny.type).toBe(Button)
  expect(decide).not.toHaveBeenCalled()
  return { checkbox: label && label.props.children[0].props.children, approve, deny, decide, confirm }
}

it('requires matching the linked code while allowing immediate rejection', () => {
  const { checkbox, approve, deny, decide, confirm } = controls(true, false)
  expect(checkbox.type).toBe(Input)
  expect(checkbox.props.type).toBe('checkbox')
  expect(approve.props.disabled).toBe(true)
  expect(deny.props.disabled).toBe(false)
  checkbox.props.onChange({ currentTarget: { checked: true } })
  expect(confirm).toHaveBeenCalledWith(true)
  expect(decide).not.toHaveBeenCalled()
  deny.props.onClick()
  expect(decide).toHaveBeenCalledWith('deny')
})

it.each([true, false])('still needs an explicit approval after confirming a code (linked %s)', (linked) => {
  const { checkbox, approve, decide } = controls(linked, true)
  expect(Boolean(checkbox)).toBe(linked)
  expect(approve.props.disabled).toBe(false)
  approve.props.onClick()
  expect(decide).toHaveBeenCalledWith('approve')
})

it.each(['approve', 'deny'] as const)('locks both actions while awaiting %s', (action) => {
  const { checkbox, approve, deny } = controls(true, true, action)
  expect(checkbox.props.disabled).toBe(true)
  expect(approve.props.disabled).toBe(true)
  expect(deny.props.disabled).toBe(true)
})
