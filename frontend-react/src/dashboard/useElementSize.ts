import { useCallback, useEffect, useState } from 'react'

/**
 * An element's content size, kept current with a `ResizeObserver`: the charts draw in
 * pixels, so their text stays 12 px whatever the item's size (ECharts resizes the same way).
 */
export function useElementSize<T extends HTMLElement>() {
  const [element, setElement] = useState<T | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const ref = useCallback((node: T | null) => setElement(node), [])

  useEffect(() => {
    if (!element) return
    const read = () => {
      const box = element.getBoundingClientRect()
      setSize((last) =>
        Math.round(box.width) === last.width && Math.round(box.height) === last.height
          ? last
          : { width: Math.round(box.width), height: Math.round(box.height) },
      )
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  return [ref, size] as const
}
