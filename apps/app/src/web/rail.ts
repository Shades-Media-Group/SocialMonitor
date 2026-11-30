import { useEffect, useRef, useState } from 'preact/hooks'

const PIN_KEY = 'sm-rail-pinned'
const ORDER_KEY = 'sm-rail-order'

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode: lasts until the page closes.
  }
}

/** The saved order, with areas added since then at the end and gone ones dropped. */
export function railOrder<Id extends string>(ids: readonly Id[], saved: string | null): Id[] {
  const kept = (saved ?? '').split(',').filter((x): x is Id => ids.includes(x as Id))
  return [...new Set(kept), ...ids.filter((x) => !kept.includes(x))]
}

/** Moves `id` to just before `before`. */
export function moveBefore<Id>(order: Id[], id: Id, before: Id): Id[] {
  if (id === before) return order
  const next = order.filter((x) => x !== id)
  next.splice(next.indexOf(before), 0, id)
  return next
}

/**
 * The rail's behaviour: resting the pointer on it for a moment widens it over the panel with
 * every area's name; the pin keeps it wide. Areas can be dragged into the order each person
 * likes; the order and the pin are remembered on this device.
 */
export function useRail<Id extends string>(ids: readonly Id[]) {
  const [pinned, setPinned] = useState(() => read(PIN_KEY) === '1')
  const [hovered, setHovered] = useState(false)
  const [order, setOrder] = useState<Id[]>(() => railOrder(ids, read(ORDER_KEY)))
  const [dragging, setDragging] = useState<Id | null>(null)
  const [over, setOver] = useState<Id | null>(null)
  const timer = useRef<number>()
  useEffect(() => () => clearTimeout(timer.current), [])

  const togglePin = () => {
    const next = !pinned
    setPinned(next)
    write(PIN_KEY, next ? '1' : '0')
    if (!next) setHovered(false)
  }

  return {
    expanded: pinned || hovered,
    pinned,
    togglePin,
    order,
    /** Narrow the widened rail again (after picking an area). */
    collapse: () => {
      clearTimeout(timer.current)
      setHovered(false)
    },
    /** On the rail itself: widen after a pause, narrow when the pointer leaves. */
    railProps: {
      onMouseEnter: () => {
        clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setHovered(true), 400)
      },
      onMouseLeave: () => {
        clearTimeout(timer.current)
        if (!dragging) setHovered(false)
      },
    },
    /** On an area: drag to reorder. */
    dragProps: (id: Id) => ({
      draggable: true,
      'data-drag': dragging === id ? 'self' : over === id && dragging ? 'target' : undefined,
      onDragStart: (e: DragEvent) => {
        setDragging(id)
        e.dataTransfer?.setData('text/plain', id)
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      },
      onDragOver: (e: DragEvent) => {
        if (!dragging) return
        e.preventDefault()
        setOver(id)
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        if (dragging) {
          const next = moveBefore(order, dragging, id)
          setOrder(next)
          write(ORDER_KEY, next.join(','))
        }
        setDragging(null)
        setOver(null)
      },
      onDragEnd: () => {
        setDragging(null)
        setOver(null)
      },
    }),
  }
}
