import { describe, expect, it } from 'vitest'
import { History } from '../../src/core/history'

function filled(...states: string[]): History<string> {
  const history = new History('0', 'başlangıç')
  states.forEach((state) => history.push(state, state))
  return history
}

describe('History', () => {
  it('geri alır ve yineler, uçlarda durur', () => {
    const history = filled('a', 'b')
    expect(history.redo()).toBe(false)
    expect([history.undo(), history.undo(), history.undo()]).toEqual([true, true, false])
    expect(history.current.state).toBe('0')
    history.redo()
    expect(history.current.state).toBe('a')
  })

  it('geri alıp yeni bir şey yapınca eski dal kaybolmaz', () => {
    const history = filled('a', 'b')
    const oldBranch = history.current.id
    history.undo()
    history.push('c', 'c')
    expect(history.goTo(oldBranch)).toBe(true)
    expect(history.current.state).toBe('b')
  })

  it('yinele, son bulunulan daldan ilerler', () => {
    const history = filled('a', 'b')
    const oldBranch = history.current.id
    history.undo()
    history.push('c', 'c')
    history.undo()
    history.redo()
    expect(history.current.state).toBe('c')

    history.goTo(oldBranch)
    history.undo()
    history.redo()
    expect(history.current.state).toBe('b')
  })

  it('sınır aşılınca önce eski dalı, sonra en eski adımı unutur', () => {
    const history = new History('0', 'başlangıç', 4)
    history.push('a', 'a')
    history.push('eski dal', 'eski dal')
    history.undo()
    history.push('b', 'b')
    history.push('c', 'c')
    expect(history.size).toBe(4)
    expect(history.root.children[0].children.map((node) => node.state)).toEqual(['b'])

    history.push('d', 'd')
    expect(history.size).toBe(4)
    expect(history.root.state).toBe('a')
    while (history.undo());
    expect(history.current.state).toBe('a')
  })

  it('olmayan adıma atlamaz', () => {
    const history = filled('a')
    expect(history.goTo(99)).toBe(false)
    expect(history.current.state).toBe('a')
  })
})
