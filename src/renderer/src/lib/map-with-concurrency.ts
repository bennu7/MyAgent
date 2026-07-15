/**
 * Runs an async mapper over items with a fixed concurrency limit.
 */
export async function mapWithConcurrency<T>({
  items,
  concurrency,
  mapper
}: {
  items: T[]
  concurrency: number
  mapper: (item: T) => Promise<void>
}): Promise<void> {
  if (items.length === 0) return

  const queue = [...items]
  const workerCount = Math.min(Math.max(1, concurrency), queue.length)

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const item = queue.shift()
        if (item === undefined) return
        await mapper(item)
      }
    })
  )
}
