/**
 * Menghitung bilangan Fibonacci ke-n menggunakan pendekatan iteratif.
 *
 * @param n - indeks bilangan Fibonacci (non-negative integer)
 * @returns bilangan Fibonacci ke-n, di mana fib(0)=0, fib(1)=1
 * @throws Error jika n bernilai negatif atau bukan bilangan bulat
 *
 * @example
 * ```ts
 * fibonacci(0) // → 0
 * fibonacci(1) // → 1
 * fibonacci(2) // → 1
 * fibonacci(6) // → 8
 * ```
 */
export function fibonacci(n: number): number {
  if (n < 0) {
    throw new Error('Input must be a non-negative integer')
  }

  if (!Number.isInteger(n)) {
    throw new Error('Input must be an integer')
  }

  if (n === 0) return 0
  if (n === 1) return 1

  let prev = 0
  let curr = 1

  for (let i = 2; i <= n; i++) {
    const next = prev + curr
    prev = curr
    curr = next
  }

  return curr
}
