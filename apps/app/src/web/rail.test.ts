import { describe, expect, it } from 'vitest'
import { moveBefore, railOrder } from './rail.ts'

const IDS = ['home', 'people', 'activity', 'settings'] as const

describe('rail order', () => {
  it('starts in the default order', () => {
    expect(railOrder(IDS, null)).toEqual(IDS)
  })
  it('keeps a saved order, drops gone areas and adds new ones at the end', () => {
    expect(railOrder(IDS, 'settings,gone,home,home')).toEqual([
      'settings',
      'home',
      'people',
      'activity',
    ])
  })
  it('moves an area before another', () => {
    expect(moveBefore([...IDS], 'settings', 'people')).toEqual([
      'home',
      'settings',
      'people',
      'activity',
    ])
    expect(moveBefore([...IDS], 'home', 'home')).toEqual(IDS)
  })
})
