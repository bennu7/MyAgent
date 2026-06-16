import { describe, it, expect } from 'vitest'
import { fibonacci } from '../mathHelper'

describe('fibonacci', () => {
  it('fib(0) = 0', () => {
    expect(fibonacci(0)).toBe(0)
  })

  it('fib(1) = 1', () => {
    expect(fibonacci(1)).toBe(1)
  })

  it('fib(2) = 1', () => {
    expect(fibonacci(2)).toBe(1)
  })

  it('fib(5) = 5', () => {
    expect(fibonacci(5)).toBe(5)
  })

  it('fib(10) = 55', () => {
    expect(fibonacci(10)).toBe(55)
  })

  it('fib(20) = 6765', () => {
    expect(fibonacci(20)).toBe(6765)
  })

  it('throws an error when input is negative', () => {
    expect(() => fibonacci(-1)).toThrow('Input must be a non-negative integer')
  })

  it('throws an error when input is a non-integer', () => {
    expect(() => fibonacci(1.5)).toThrow('Input must be an integer')
    expect(() => fibonacci(3.14)).toThrow('Input must be an integer')
  })
})
