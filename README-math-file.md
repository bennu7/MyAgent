# Math Helper — Berkas Terkait 'math' di Folder `src`

## Berkas yang Ditemukan

### 1. `src/utils/mathHelper.ts` — Modul Utilitas Matematika

File ini berisi **fungsi `fibonacci()`** yang menghitung bilangan Fibonacci ke-n menggunakan pendekatan **iteratif**.

**Spesifikasi:**

| Item | Detail |
|------|--------|
| Fungsi | `fibonacci(n: number): number` |
| Algoritma | Iteratif (bukan rekursif) |
| Basis | `fib(0) = 0`, `fib(1) = 1` |
| Input valid | Bilangan bulat non-negatif (`≥ 0`) |
| Error | Melempar `Error` jika input negatif atau bukan integer |

**Contoh pemanggilan:**
```ts
import { fibonacci } from './utils/mathHelper'

fibonacci(0)   // → 0
fibonacci(1)   // → 1
fibonacci(6)   // → 8
fibonacci(10)  // → 55
```

---

### 2. `src/utils/__tests__/mathHelper.test.ts` — Unit Test

File ini berisi **unit test** untuk fungsi `fibonacci()` menggunakan framework **Vitest**.

**Cakupan test:**

| Test Case | Keterangan |
|-----------|------------|
| `fib(0) = 0` | Basis pertama |
| `fib(1) = 1` | Basis kedua |
| `fib(2) = 1` | Kasus awal |
| `fib(5) = 5` | Kasus menengah |
| `fib(10) = 55` | Kasus menengah |
| `fib(20) = 6765` | Kasus besar |
| **Error: negatif** | Input `-1` harus melempar error |
| **Error: non-integer** | Input `1.5`, `3.14` harus melempar error |

**Menjalankan test:**
```bash
npx vitest run src/utils/__tests__/mathHelper.test.ts
```
