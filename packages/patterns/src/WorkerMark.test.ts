import { describe, expect, it } from 'vitest'
import { WorkerMark, workerMarkForRole } from './WorkerMark'

describe('Worker identities', () => {
  it('distinguishes the four workers and repairs at rest, including internal stage aliases', () => {
    const roles = [
      ['triager', 'clarify', 'classifier'],
      ['planner', 'spec', 'analyst'],
      ['implementer', 'implement', 'execute'],
      ['reviewer', 'review', 'verify'],
      ['fixer', 'repair', 'fix'],
    ]
    const icons = roles.map(([a, b, c]) => {
      const identity = workerMarkForRole(a)
      expect(workerMarkForRole(b)).toEqual(identity)
      expect(workerMarkForRole(c)).toEqual(identity)
      const { props } = WorkerMark({ role: a })
      expect(props['data-icon']).toBe(identity.icon)
      expect(props['data-motion']).toBeUndefined()
      expect(props['aria-hidden']).toBe('true')
      return identity.icon
    })
    expect(new Set(icons).size).toEqual(roles.length)
  })

  it('respects the selected mark, separates preview from activity and draws distinct pixel bands', () => {
    const mark = { icon: 'lens', color: 'pink' } as const
    const { props } = WorkerMark({ role: 'implementer', mark, working: true })
    expect(props['data-icon']).toBe('lens')
    expect(props['data-color']).toBe('pink')
    expect(props['data-motion']).toBe('working')
    expect(props.children.length).toBeGreaterThan(2)
    expect(WorkerMark({ mark, preview: true }).props['data-motion']).toBe('preview')
  })
})
