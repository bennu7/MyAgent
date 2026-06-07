# Rencana Implementasi Mermaid & Chart Preview

> Rencana teknis Rich Preview untuk diagram Mermaid dan visualisasi data
> Chart.js di MyAgent.
>
> **Status:** Planning
>
> **Tanggal:** 7 Juni 2026
>
> **Target awal:** Markdown chat renderer, kemudian integrasi Artifact Viewer
>
> **Prinsip UI:** tidak merusak Tailwind CSS v4, semantic theme tokens, atau
> komponen shadcn/ui yang sudah ada

---

## 1. Ringkasan Eksekutif

Fitur ini memungkinkan AI menghasilkan dua kategori visual:

1. **Diagram struktural berbasis teks menggunakan Mermaid**
   - flowchart;
   - sequence diagram;
   - class diagram;
   - state diagram;
   - entity relationship diagram;
   - Gantt;
   - timeline;
   - mindmap;
   - requirement diagram;
   - architecture/block diagram;
   - diagram Mermaid lain yang didukung versi dependency.

2. **Visualisasi data numerik menggunakan Chart.js**
   - doughnut/donut;
   - pie;
   - bar;
   - horizontal bar;
   - line;
   - area;
   - polar area;
   - radar.

Keputusan library:

| Kebutuhan                | Library                            | Alasan                                                                            |
| ------------------------ | ---------------------------------- | --------------------------------------------------------------------------------- |
| Diagram teks/arsitektur  | `mermaid`                          | Syntax deklaratif, output SVG, cocok untuk dokumentasi dan diagram engineering    |
| Chart numerik/interaktif | `chart.js`                         | Canvas performant, mendukung semua chart yang diminta, responsive, tree-shakeable |
| Integrasi React Chart.js | `react-chartjs-2`                  | Menjaga lifecycle canvas dan update React tetap aman dengan overhead tipis        |
| Runtime validation       | `zod` atau validator schema setara | Input berasal dari AI dan tidak boleh dipercaya langsung sebagai config Chart.js  |

Rekomendasi utama:

- gunakan Mermaid untuk **hubungan, alur, struktur, dan proses**;
- gunakan Chart.js untuk **angka, perbandingan, distribusi, tren, dan metrik**;
- jangan menggunakan Mermaid `pie`/`xychart` sebagai pengganti Chart.js untuk
  seluruh visualisasi numerik;
- jangan menerima raw executable Chart.js config dari AI;
- gunakan fenced block deklaratif:

````markdown
```mermaid
flowchart LR
  User --> MyAgent
  MyAgent --> Provider
```

```chart
{
  "version": 1,
  "type": "doughnut",
  "title": "Token Distribution",
  "labels": ["Input", "Output", "Cached"],
  "datasets": [
    {
      "label": "Tokens",
      "data": [12000, 3500, 8000]
    }
  ]
}
```
````

Renderer mendeteksi language fence, memvalidasi source, lalu lazy-load library
yang diperlukan. Jika rendering gagal, source asli tetap tersedia.

---

## 2. Tujuan

### 2.1 Tujuan Fungsional

Fitur harus memungkinkan:

1. Mermaid fenced block dirender sebagai SVG preview.
2. Chart fenced block dirender sebagai Canvas preview.
3. User dapat beralih antara `Preview` dan `Source`.
4. User dapat menyalin source.
5. User dapat melihat error syntax tanpa membuat seluruh response crash.
6. Chart mendukung doughnut, pie, bar, horizontal bar, line, area, polar area,
   dan radar.
7. Visual mengikuti theme light, dark, dan dim.
8. Visual responsive terhadap lebar chat, Artifact panel, dan resize panel.
9. Visual yang belum terlihat tidak langsung membebani main thread.
10. Data chart dapat ditampilkan sebagai tabel aksesibel.
11. Fitur dapat digunakan di chat sebelum Artifact System selesai.
12. Renderer yang sama dapat digunakan kembali oleh Artifact Preview.

### 2.2 Tujuan Non-Fungsional

- Tidak menggunakan `chart.js/auto`.
- Tidak memasukkan seluruh Mermaid dan Chart.js ke initial renderer bundle.
- Tidak menerima function/callback/plugin arbitrer dari AI.
- Tidak mengeksekusi raw HTML atau JavaScript.
- Tidak menambah global CSS reset.
- Tidak menimpa style shadcn/ui.
- Tidak menambahkan structural color classes seperti `bg-zinc-*`.
- Tidak memodifikasi CSS variable existing secara destruktif.
- Setiap chart instance dibersihkan saat unmount.
- Theme change tidak meninggalkan instance atau event listener lama.
- Error satu visual tidak memengaruhi visual lain.
- Dataset besar memiliki guard dan strategi decimation.

### 2.3 Non-Goals MVP

- dashboard builder drag-and-drop;
- spreadsheet editor;
- arbitrary Chart.js plugins;
- scriptable Chart.js callbacks;
- custom JavaScript formatters dari AI;
- chart editor WYSIWYG;
- animation timeline kompleks;
- real-time streaming data;
- 3D chart;
- WebGL chart;
- Vega/Vega-Lite grammar penuh;
- export PDF berkualitas cetak;
- executing code dari fenced block;
- OffscreenCanvas worker pada implementasi pertama.

---

## 3. Hasil Riset dan Pemilihan Library

### 3.1 Mermaid

Mermaid cocok untuk diagram dokumentasi karena:

- input berbentuk teks;
- output berupa SVG;
- dapat dirender dengan `mermaid.render(id, definition)`;
- mendukung custom theme melalui `theme: 'base'` dan `themeVariables`;
- `securityLevel: 'strict'` meng-encode HTML dan menonaktifkan click
  functionality;
- cocok disimpan sebagai source artifact `.mmd`;
- mudah di-review dalam git.

Mermaid tidak menjadi pilihan utama untuk semua chart numerik karena:

- chart interaktifnya lebih terbatas;
- kontrol axis, tooltip, dataset, dan performance tidak selengkap Chart.js;
- syntax diagram dan data visualization memiliki tujuan yang berbeda;
- output SVG dapat menjadi berat bila jumlah node/data sangat besar.

### 3.2 Chart.js

Chart.js cocok untuk chart numerik karena:

- memakai Canvas dan efisien untuk dataset yang lebih besar daripada pendekatan
  SVG/DOM;
- mendukung doughnut, pie, bar, line, polar area, dan radar secara native;
- responsive terhadap dedicated parent container;
- mendukung tree-shaking melalui manual component registration;
- mendukung data decimation untuk line chart;
- dapat menonaktifkan parsing, normalization, animation, dan point rendering
  untuk performa;
- memiliki API `update()` dan `destroy()` yang jelas;
- theme dapat dibangun dari semantic CSS variables.

### 3.3 Mengapa Bukan Recharts sebagai Default

`PRD.md` lama mencantumkan Recharts sebagai planned stack. Untuk kebutuhan ini,
Chart.js lebih sesuai karena:

- seluruh chart yang diminta tersedia langsung;
- Canvas lebih cocok untuk dataset besar dan mengurangi jumlah SVG/DOM node;
- tree-shaking dapat membatasi bundle ke controller/element/scale yang dipakai;
- konfigurasi dapat dikompilasi dari schema JSON yang ketat;
- resize di panel dapat ditangani oleh Chart.js menggunakan parent container.

Recharts tetap unggul jika prioritas utamanya:

- komposisi visual murni React;
- custom SVG element;
- integrasi CSS langsung terhadap setiap elemen chart;
- chart berukuran kecil dengan custom interaction yang sangat spesifik.

Namun MyAgent membutuhkan preview AI-generated yang generik dan aman. Chart.js
memberikan trade-off performa dan cakupan chart yang lebih baik.

### 3.4 Mengapa Menggunakan react-chartjs-2

Pilihan:

1. Direct Chart.js imperative.
2. `react-chartjs-2`.

Rekomendasi: gunakan `react-chartjs-2`.

Alasan:

- mengelola mount/update/unmount bersama React;
- mengurangi risiko canvas dipakai ulang sebelum instance lama dihancurkan;
- typed React component dan ref tersedia;
- tetap memungkinkan manual Chart.js registration;
- overhead wrapper tidak signifikan dibanding pekerjaan render Canvas;
- lebih mudah diuji dan digunakan ulang pada chat serta Artifact Viewer.

Gunakan direct Chart.js hanya bila benchmark nyata menunjukkan wrapper menjadi
bottleneck. Jangan mengoptimasi secara spekulatif.

---

## 4. Keputusan Arsitektur

### 4.1 Rich Preview Berdiri Sendiri

Fitur Mermaid/Chart tidak menunggu seluruh Artifact System.

Tahap awal:

```text
MarkdownResponse
└── fenced code dispatch
    ├── language=mermaid -> MermaidBlock
    ├── language=chart/chartjs -> ChartBlock
    └── language lain -> CodeBlock existing
```

Tahap Artifact:

```text
ArtifactRenderer
├── type=mermaid -> MermaidPreview
├── type=chart -> ChartPreview
└── type=markdown -> MarkdownRenderer
                         └── MermaidBlock / ChartBlock
```

Renderer core harus berada di feature module yang tidak bergantung pada chat.

### 4.2 Pemisahan Diagram dan Chart

```ts
type RichVisualKind = 'mermaid' | 'chart'

interface RichVisualSource {
  kind: RichVisualKind
  source: string
}
```

Mermaid menerima syntax Mermaid.

Chart menerima `ChartSpecV1`, bukan raw `ChartConfiguration`.

### 4.3 Source of Truth

Source fenced block adalah source of truth.

- Mermaid menyimpan source text.
- Chart menyimpan JSON spec.
- Config library diturunkan saat runtime.
- Hasil SVG/canvas bukan source persistence utama.
- Theme color tidak disimpan dalam source kecuali user sengaja override melalui
  schema yang diizinkan.

Keuntungan:

- source mudah diedit di masa depan;
- visual dapat mengikuti perubahan theme;
- tidak menyimpan SVG/canvas stale;
- schema dapat dimigrasikan;
- content tetap portable.

---

## 5. Format Input AI

### 5.1 Mermaid Fence

Format:

````markdown
```mermaid
sequenceDiagram
  participant User
  participant App
  User->>App: Generate report
  App-->>User: Render artifact
```
````

Aturan prompt:

- satu fence berisi satu diagram;
- tidak menyertakan HTML;
- tidak memakai click callback;
- judul dapat menggunakan Mermaid frontmatter bila lolos sanitasi;
- diagram besar sebaiknya dipecah menjadi beberapa diagram.

### 5.2 Chart Fence

Language yang diterima:

- `chart` sebagai canonical;
- `chartjs` sebagai alias kompatibilitas.

Format:

````markdown
```chart
{
  "version": 1,
  "type": "bar",
  "title": "Build Duration",
  "description": "Build duration per target in seconds.",
  "labels": ["Typecheck", "Tests", "Production build"],
  "datasets": [
    {
      "label": "Seconds",
      "data": [4.2, 9.8, 12.1]
    }
  ],
  "options": {
    "beginAtZero": true,
    "showLegend": false
  }
}
```
````

### 5.3 ChartSpecV1

```ts
export type SupportedChartType =
  | 'doughnut'
  | 'pie'
  | 'bar'
  | 'horizontalBar'
  | 'line'
  | 'area'
  | 'polarArea'
  | 'radar'

export interface ChartDatasetSpec {
  label: string
  data: Array<number | null>
  color?: ChartSemanticColor
  fill?: boolean
  tension?: number
  stack?: string
}

export type ChartSemanticColor =
  | 'accent'
  | 'primary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'muted'
  | 'auto'

export interface ChartOptionsSpec {
  showLegend?: boolean
  legendPosition?: 'top' | 'right' | 'bottom' | 'left'
  beginAtZero?: boolean
  stacked?: boolean
  showGrid?: boolean
  showPoints?: boolean
  animation?: boolean
  aspectRatio?: number
  min?: number
  max?: number
  indexAxis?: 'x' | 'y'
  percentage?: boolean
}

export interface ChartSpecV1 {
  version: 1
  type: SupportedChartType
  title?: string
  description?: string
  labels: string[]
  datasets: ChartDatasetSpec[]
  options?: ChartOptionsSpec
}
```

### 5.4 Mengapa Tidak Menerima Raw Chart.js Config

Raw Chart.js config dapat berisi:

- callback function;
- scriptable option;
- arbitrary plugin;
- formatter JavaScript;
- external adapter;
- warna yang tidak konsisten dengan theme;
- scale/config yang tidak didukung;
- object sangat besar atau recursive;
- behavior yang sulit divalidasi.

Karena input berasal dari model AI, raw config tidak boleh langsung diberikan
ke Chart.js.

Gunakan:

```text
AI JSON
  -> JSON.parse
  -> validate ChartSpecV1
  -> normalize
  -> compile safe Chart.js config
  -> render
```

---

## 6. Validation dan Normalization

### 6.1 Validator

Rekomendasi:

- tambahkan `zod` sesuai planned stack PRD; atau
- buat validator manual terisolasi bila tidak ingin dependency tambahan.

Jangan mengandalkan TypeScript type karena fenced JSON adalah runtime input.

Lokasi:

```text
src/renderer/src/lib/rich-preview/
├── chart-spec.ts
├── chart-schema.ts
├── chart-normalizer.ts
└── chart-compiler.ts
```

### 6.2 Guard Dasar

Default limit:

| Field             | Limit          |
| ----------------- | -------------- |
| Source JSON       | 256 KB         |
| Title             | 160 karakter   |
| Description       | 1.000 karakter |
| Labels            | 2.000          |
| Datasets          | 20             |
| Data points total | 20.000 default |
| Label length      | 120 karakter   |
| Dataset label     | 120 karakter   |

Limit berbeda per chart:

| Chart        | Recommended default                                        |
| ------------ | ---------------------------------------------------------- |
| Doughnut/Pie | maksimal 50 slice; warning di atas 20                      |
| Bar          | maksimal 2.000 bars total; warning di atas 200             |
| Line/Area    | maksimal 20.000 points sebelum explicit large-data mode    |
| Polar Area   | maksimal 100 segment; warning di atas 30                   |
| Radar        | maksimal 100 axes dan 20 datasets; warning di atas 20 axes |

### 6.3 Validation Rules

- `version` harus `1`.
- `type` harus allowlist.
- labels harus array string.
- dataset data harus number/null.
- `NaN`, `Infinity`, dan `-Infinity` ditolak.
- jumlah data dataset harus sama dengan labels untuk chart category/radial.
- doughnut/pie/polar data negatif ditolak.
- `min` tidak boleh lebih besar dari `max`.
- aspect ratio dibatasi, misalnya `0.5` sampai `4`.
- tension dibatasi `0` sampai `0.5`.
- stack name dibatasi panjangnya.
- key yang tidak dikenal ditolak atau di-strip secara eksplisit.
- prototype pollution keys seperti `__proto__`, `constructor`, dan `prototype`
  ditolak.

### 6.4 Normalization

Normalizer:

- mengubah `horizontalBar` menjadi `type: 'bar'` dan `indexAxis: 'y'`;
- mengubah `area` menjadi `type: 'line'` dan `fill: true`;
- memberi warna semantic otomatis;
- menentukan point radius berdasarkan jumlah data;
- menonaktifkan animation untuk dataset besar;
- menambahkan decimation untuk line jika memenuhi syarat;
- menentukan tinggi minimum berdasarkan chart type;
- membuat accessible table model.

---

## 7. Struktur File

```text
src/renderer/src/
├── components/
│   ├── markdown/
│   │   ├── MarkdownRenderer.tsx
│   │   ├── CodeBlock.tsx
│   │   └── RichFenceBlock.tsx
│   └── rich-preview/
│       ├── RichPreviewShell.tsx
│       ├── RichPreviewToolbar.tsx
│       ├── RichPreviewError.tsx
│       ├── MermaidPreview.tsx
│       ├── ChartPreview.tsx
│       ├── ChartDataTable.tsx
│       └── SourcePreview.tsx
├── lib/
│   ├── rich-preview/
│   │   ├── chart-spec.ts
│   │   ├── chart-schema.ts
│   │   ├── chart-normalizer.ts
│   │   ├── chart-compiler.ts
│   │   ├── chart-registry.ts
│   │   ├── rich-fence.ts
│   │   └── visual-limits.ts
│   └── theme/
│       ├── mermaid-theme.ts
│       └── chart-theme.ts
└── hooks/
    ├── useResolvedTheme.ts
    └── useElementVisibility.ts
```

`MarkdownResponse.tsx` menjadi compatibility wrapper sementara:

```tsx
export default function MarkdownResponse(props: MarkdownRendererProps) {
  return <MarkdownRenderer mode="chat" {...props} />
}
```

Jangan menambah seluruh visual logic ke file `MarkdownResponse.tsx`.

---

## 8. Shared RichPreviewShell

Semua visual menggunakan shell yang sama:

```text
+------------------------------------------------------+
| [Diagram/Chart] Title            [Preview|Source] ...|
+------------------------------------------------------+
|                                                      |
|                  Rendered content                    |
|                                                      |
+------------------------------------------------------+
| Description / validation warning / data count        |
+------------------------------------------------------+
```

Props:

```ts
interface RichPreviewShellProps {
  kind: 'mermaid' | 'chart'
  title?: string
  source: string
  error?: RichPreviewError
  warnings?: string[]
  defaultTab?: 'preview' | 'source'
  children: React.ReactNode
}
```

Gunakan shadcn/ui:

- `Tabs`: Preview/Source/Data;
- `Button`: copy, retry, expand;
- `Tooltip`: icon action;
- `DropdownMenu`: download/copy actions;
- `Collapsible`: warning/detail;
- `ScrollArea`: source dan data table;
- `Resizable`: hanya pada full-page/artifact layout, bukan di setiap chart.

Tidak perlu menambahkan Card component hanya untuk wrapper visual. Gunakan
semantic container:

```tsx
<section className="my-4 overflow-hidden rounded-xl border border-border bg-panel">
```

---

## 9. Mermaid Renderer

### 9.1 Dependency Loading

Gunakan dynamic import:

```ts
const mermaidModule = await import('mermaid')
const mermaid = mermaidModule.default
```

Jangan import Mermaid pada initial renderer bundle.

Cache Promise module:

```ts
let mermaidPromise: Promise<typeof import('mermaid')> | null = null
```

### 9.2 Initialization

Mermaid `initialize()` adalah site-level/global configuration. MyAgent memiliki
satu active theme untuk seluruh document, sehingga gunakan service tunggal:

```ts
interface InitializeMermaidInput {
  themeKey: ResolvedTheme
  theme: MermaidTheme
}
```

Config minimum:

```ts
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  themeVariables,
  suppressErrorRendering: true
})
```

Aturan:

- jangan gunakan `securityLevel: 'loose'`;
- jangan mengaktifkan click callback;
- jangan memakai `startOnLoad: true`;
- initialize ulang hanya saat resolved theme berubah;
- semua preview menggunakan theme global yang sama;
- serialize initialize/render bila diperlukan untuk mencegah race saat theme
  berubah.

### 9.3 Render Flow

```text
source
  -> size guard
  -> Mermaid parse
  -> unique render ID
  -> mermaid.render
  -> SVG result
  -> inject into isolated preview container
  -> add accessible title/description
```

ID:

```text
mermaid-<message-or-artifact-id>-<content-hash>-<theme>
```

Jangan hanya memakai array index karena ID dapat bertabrakan saat chat
di-reorder.

### 9.4 SVG Injection

Mermaid mengembalikan SVG string. Karena source tidak dipercaya:

- tetap gunakan `securityLevel: 'strict'`;
- jangan menerima raw SVG dari AI;
- hanya inject SVG yang dihasilkan instance Mermaid;
- container tidak memakai global selector yang luas;
- cleanup container pada source/theme change;
- jika render gagal, jangan mempertahankan SVG lama.

### 9.5 Theme

Existing `getMermaidTheme()` sudah membaca CSS semantic variables.

Perbaikan yang direncanakan:

- konversi warna ke format yang diterima Mermaid secara konsisten;
- theme Mermaid menggunakan `base`;
- tambah semantic variables untuk note, actor, activation, signal, dan label
  bila diperlukan;
- jangan menambahkan Mermaid stylesheet global yang menimpa `.node`, `.label`,
  `text`, atau `path` di aplikasi;
- scope optional CSS ke `[data-rich-preview='mermaid']`.

### 9.6 Resize

SVG wrapper:

```tsx
<div
  data-rich-preview="mermaid"
  className="min-h-48 w-full overflow-auto p-4"
>
```

Aturan:

- SVG `max-width: 100%`;
- height auto;
- diagram lebar boleh horizontal scroll;
- jangan memaksa semua diagram `width: 100%` jika teks menjadi terlalu kecil;
- sediakan `Fit`, `100%`, dan optional zoom setelah MVP.

### 9.7 Mermaid Error

Error UI:

```text
Diagram could not be rendered
Line 4: unexpected token

[Show source] [Copy source] [Retry]
```

Jangan:

- menampilkan stack trace internal ke user;
- menghapus source;
- membuat seluruh MarkdownResponse error boundary jatuh.

---

## 10. Chart.js Renderer

### 10.1 Dependency

Dependency:

```text
chart.js
react-chartjs-2
```

Optional validator:

```text
zod
```

### 10.2 Manual Registration

Jangan:

```ts
import 'chart.js/auto'
```

Register hanya komponen yang diperlukan:

```ts
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Decimation,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  PolarAreaController,
  RadarController,
  RadialLinearScale,
  Title,
  Tooltip
} from 'chart.js'

ChartJS.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Decimation,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  PolarAreaController,
  RadarController,
  RadialLinearScale,
  Title,
  Tooltip
)
```

Seluruh type yang diminta memang perlu tersedia. Manual registration tetap
menghindari komponen Chart.js lain yang tidak digunakan.

### 10.3 Dynamic Import

`ChartPreview` di-load secara dinamis:

```tsx
const ChartPreview = React.lazy(() => import('./ChartPreview'))
```

Module Chart.js baru masuk ketika terdapat chart fence yang perlu dirender.

### 10.4 Dedicated Parent Container

Dokumentasi Chart.js mensyaratkan parent container:

- dedicated untuk canvas;
- `position: relative`;
- ukuran container menggunakan CSS;
- canvas tidak diberi `width: 80vw` atau `height: 40vh` langsung;
- `maintainAspectRatio: false` bila container menentukan height.

Contoh:

```tsx
<div className="relative h-80 min-h-64 w-full">
  <Chart ... />
</div>
```

Untuk radial:

```tsx
<div className="relative mx-auto aspect-square w-full max-w-xl">
  <Chart ... />
</div>
```

### 10.5 Responsive Config

Base options:

```ts
const options = {
  responsive: true,
  maintainAspectRatio: false,
  resizeDelay: 100,
  animation: false
}
```

`resizeDelay` mengurangi render berulang ketika user menyeret
`ResizableHandle`.

### 10.6 Chart Dispatch

Gunakan generic `Chart` atau typed component di internal renderer. Public
component tetap menerima `ChartSpecV1`.

```ts
switch (normalized.type) {
  case 'doughnut':
    return <Doughnut data={data} options={options} />
  case 'pie':
    return <Pie data={data} options={options} />
  case 'bar':
    return <Bar data={data} options={options} />
  case 'line':
    return <Line data={data} options={options} />
  case 'polarArea':
    return <PolarArea data={data} options={options} />
  case 'radar':
    return <Radar data={data} options={options} />
}
```

`horizontalBar` dan `area` sudah dinormalisasi menjadi bar/line.

### 10.7 Lifecycle

`react-chartjs-2` mengelola instance utama, tetapi code harus tetap:

- memakai stable `data` dan `options` melalui `useMemo`;
- tidak mengubah object input store secara langsung;
- menggunakan key berbasis chart type bila type berubah;
- tidak memakai `redraw` kecuali ada bug update yang terbukti;
- membersihkan observer/listener tambahan;
- memastikan ref tidak dipakai setelah unmount.

Jika direct Chart.js digunakan di masa depan, `chart.destroy()` wajib dipanggil
sebelum canvas digunakan ulang.

---

## 11. Theme Integration

### 11.1 Tidak Mengubah Tailwind Config Secara Destruktif

Project menggunakan Tailwind CSS v4:

```css
@import 'tailwindcss';
@theme inline {
  --color-background: var(--background);
  ...
}
```

Fitur tidak perlu:

- menambahkan `tailwind.config.js`;
- mengganti `@theme inline`;
- mengubah semantic class existing;
- mengimpor CSS Chart.js global;
- mengimpor CSS Mermaid global.

### 11.2 Existing Semantic Tokens

Gunakan token yang sudah ada:

```text
--background
--foreground
--panel
--panel-foreground
--muted
--muted-foreground
--border
--accent
--primary
--success
--warning
--destructive
--artifact-background
--artifact-foreground
--artifact-border
```

Tidak perlu membuat warna per-chart sebagai Tailwind utility baru.

### 11.3 Chart Theme Adapter

Lokasi:

```text
src/renderer/src/lib/theme/chart-theme.ts
```

Contract:

```ts
export interface ChartTheme {
  text: string
  mutedText: string
  border: string
  grid: string
  tooltipBackground: string
  tooltipText: string
  palette: string[]
  translucentPalette: string[]
}

export function getChartTheme(): ChartTheme
```

Palette dibangun dari semantic tokens:

```text
accent
primary
success
warning
destructive
muted-foreground
```

Jika dataset lebih banyak dari palette:

- ulang palette dengan variasi opacity/border dash;
- jangan membuat warna random pada setiap render;
- mapping warna harus deterministik berdasarkan dataset index atau label hash.

### 11.4 Canvas Tidak Dapat Distyle Penuh dengan Tailwind

Chart.js memakai Canvas. Warna axis, legend, grid, tooltip, dan dataset harus
diberikan melalui Chart.js options.

Tailwind hanya mengatur:

- container;
- spacing;
- border;
- background;
- dimensions;
- toolbar;
- fallback UI.

Jangan mencoba menarget elemen internal chart melalui CSS selector karena
elemen tersebut digambar di canvas.

### 11.5 Theme Change

Gunakan resolved theme dari store/hook.

Saat theme berubah:

- Mermaid di-initialize dengan theme baru lalu dirender ulang;
- Chart data/options dibuat ulang dari `getChartTheme()`;
- update tanpa animation;
- jangan reload source;
- jangan menambah MutationObserver per chart.

Gunakan satu theme state React sebagai trigger. Existing terminal menggunakan
MutationObserver; rich preview sebaiknya memakai store/hook bila tersedia.

---

## 12. shadcn/ui Integration

### 12.1 Tabs

Tabs:

```text
Preview | Source | Data
```

- `Data` hanya untuk Chart;
- controlled state;
- source/data tidak dirender berat ketika tab tidak aktif.

### 12.2 Button dan Tooltip

Action:

- Copy source;
- Retry;
- Expand;
- Download image;
- Download source;
- Open as Artifact.

Semua icon-only button:

- memakai shadcn `Button`;
- memakai `Tooltip`;
- memiliki `aria-label`;
- memakai icon Lucide.

### 12.3 DropdownMenu

Secondary action:

```text
Copy source
Copy image
Download SVG/PNG
Download source
Open as Artifact
```

### 12.4 Collapsible

Gunakan untuk:

- validation warnings;
- render diagnostics;
- large data warning;
- accessible raw data fallback.

### 12.5 ScrollArea

Gunakan untuk:

- source;
- data table;
- large error detail.

Jangan bungkus canvas responsive langsung dengan ScrollArea kecuali user sedang
melihat full-size mode. Canvas utama mengikuti parent width.

### 12.6 Styling

Container:

```tsx
className="
  my-4 overflow-hidden rounded-xl
  border border-border
  bg-panel text-panel-foreground
"
```

Toolbar:

```tsx
className="
  flex items-center justify-between gap-2
  border-b border-border bg-muted/40 px-3 py-2
"
```

Jangan gunakan:

```text
bg-zinc-*
text-zinc-*
border-gray-*
hardcoded dark background
```

---

## 13. Markdown Renderer Refactor

### 13.1 Masalah Existing

`MarkdownResponse.tsx` saat ini:

- memuat seluruh code block logic dalam satu component;
- memakai style highlight `atom-one-dark` secara global;
- belum mendispatch Mermaid/Chart;
- memiliki local state/hook di renderer callback code;
- sulit digunakan ulang pada Artifact View.

### 13.2 Refactor

```text
MarkdownResponse compatibility wrapper
└── MarkdownRenderer
    ├── markdown-components
    └── CodeBlock
        ├── MermaidBlock
        ├── ChartBlock
        └── StandardCodeBlock
```

`CodeBlock` menjadi proper React component. State copy dan parsing tidak
ditanam langsung dalam inline callback.

### 13.3 Fence Detection

```ts
function resolveRichFence(language: string): RichFenceType {
  switch (language.toLowerCase()) {
    case 'mermaid':
      return 'mermaid'
    case 'chart':
    case 'chartjs':
      return 'chart'
    default:
      return 'code'
  }
}
```

Jangan mendeteksi Mermaid atau chart berdasarkan isi tanpa language fence pada
MVP. Explicit fence mengurangi false positive.

### 13.4 Progressive Enhancement

Sebelum dynamic module selesai:

```text
Loading diagram preview...
```

Jika module gagal:

```text
Preview unavailable
[Show source]
```

Source code selalu dapat dibaca.

---

## 14. Performance Strategy

### 14.1 Bundle

- dynamic import Mermaid;
- dynamic import Chart Preview;
- manual Chart.js registration;
- jangan import `chart.js/auto`;
- pisahkan chunk visual dari chat initial bundle;
- ukur hasil Vite bundle setelah implementasi.

### 14.2 Visibility-Based Rendering

Chat dapat memiliki banyak visual. Gunakan IntersectionObserver melalui satu
hook:

```ts
useElementVisibility({
  rootMargin: '300px',
  once: true
})
```

Behavior:

- source diketahui segera;
- library/render baru dimulai ketika preview mendekati viewport;
- visual tetap mounted setelah pernah terlihat;
- jangan membuat satu global observer baru untuk setiap rerender.

### 14.3 Animation

Default:

```ts
animation: false
```

Alasan:

- response chat dapat memiliki beberapa chart;
- panel resize tidak memicu animasi berulang;
- CPU Electron renderer lebih stabil;
- visual muncul lebih cepat.

Optional animation dapat diizinkan untuk dataset kecil melalui user setting,
bukan AI-controlled default.

### 14.4 Line Chart Large Data

Untuk line/area:

- `pointRadius: 0` jika points > 200;
- `animation: false`;
- `normalized: true` hanya jika normalizer menjamin data telah sorted/unique;
- `parsing: false` hanya jika compiler menghasilkan internal data format yang
  tepat;
- decimation `min-max` untuk menjaga peaks;
- decimation `lttb` untuk trend overview;
- tentukan threshold berdasarkan canvas width;
- dataset ekstrem dapat meminta user membuka full Artifact view.

Jangan mengaktifkan `parsing: false` secara buta untuk format
`labels + number[]`; gunakan hanya setelah compiler mengonversi data.

### 14.5 Resize

- dedicated relative parent;
- `maintainAspectRatio: false`;
- `resizeDelay: 100` atau hasil benchmark;
- jangan memanggil `chart.resize()` pada setiap pointer move;
- biarkan Chart.js mengamati parent;
- panel animation selesai dapat memicu satu resize final bila diperlukan.

### 14.6 Memoization

Memoize berdasarkan:

```text
sourceHash + resolvedTheme + containerMode
```

Memoize:

- parsed chart spec;
- normalized spec;
- compiled data/options;
- Mermaid source hash.

Jangan memoize Canvas/SVG DOM node lintas mount.

### 14.7 OffscreenCanvas

Chart.js mendukung OffscreenCanvas, tetapi jangan gunakan pada MVP.

Alasan penundaan:

- worker membutuhkan serialization config;
- function/plugin tidak transferable;
- resize harus manual;
- tooltip/DOM interaction terbatas;
- complexity belum sebanding dengan kebutuhan preview awal.

Pertimbangkan worker hanya jika profiling menunjukkan chart >20.000 points
secara rutin memblokir renderer.

---

## 15. Accessibility

Canvas tidak memberikan semantic data secara otomatis.

Setiap Chart preview harus memiliki:

- `<figure>`;
- `<figcaption>` dari title/description;
- `aria-label` ringkas;
- tab `Data` atau table fallback;
- warning bila label/data terlalu besar untuk table langsung.

Data table:

```text
Label | Dataset A | Dataset B
Jan   | 12        | 18
Feb   | 15        | 20
```

Mermaid:

- wrapper `<figure>`;
- title/description;
- source tab;
- SVG diberi accessible title jika memungkinkan;
- diagram bukan satu-satunya cara menyampaikan informasi penting.

Color:

- jangan hanya mengandalkan warna;
- gunakan label, tooltip, border dash, atau point style;
- palette harus memiliki contrast yang cukup pada light/dark/dim.

Keyboard:

- Tabs dapat dinavigasi keyboard melalui Radix;
- action toolbar dapat difokuskan;
- tooltip bukan satu-satunya accessible name;
- chart tooltip hover tidak menjadi satu-satunya sumber nilai, karena Data tab
  tersedia.

---

## 16. Security

### 16.1 Mermaid

- `securityLevel: 'strict'`;
- `startOnLoad: false`;
- tidak menerima raw SVG;
- tidak mengaktifkan click callback;
- tidak mengaktifkan arbitrary HTML label;
- size limit sebelum parse;
- timeout/abort guard secara logical bila render terlalu lama;
- error boundary per diagram.

### 16.2 Chart

- strict JSON only;
- tidak menerima JavaScript expression;
- tidak menerima callback;
- tidak menerima plugin;
- tidak menerima URL/data source eksternal;
- tidak melakukan fetch berdasarkan chart spec;
- key allowlist;
- numeric bounds;
- total point limit;
- prototype pollution guard;
- deterministic theme compiler.

### 16.3 Markdown

- `react-markdown` tetap `skipHtml={true}`;
- jangan menambahkan `rehype-raw`;
- link tetap `noopener noreferrer`;
- visual fence source diperlakukan sebagai data, bukan executable code.

---

## 17. Error Handling

### 17.1 Error Types

```ts
type RichPreviewErrorCode =
  | 'SOURCE_TOO_LARGE'
  | 'INVALID_JSON'
  | 'INVALID_CHART_SPEC'
  | 'UNSUPPORTED_CHART_TYPE'
  | 'DATASET_LIMIT_EXCEEDED'
  | 'MERMAID_PARSE_FAILED'
  | 'MERMAID_RENDER_FAILED'
  | 'CHART_RENDER_FAILED'
  | 'MODULE_LOAD_FAILED'
```

### 17.2 User-Facing Error

Error menyertakan:

- pesan singkat;
- line/field bila tersedia;
- Show Source;
- Copy Source;
- Retry.

Error tidak menyertakan:

- stack trace penuh;
- filesystem path;
- internal module chunk URL;
- source code aplikasi.

### 17.3 Error Boundary

Gunakan error boundary pada setiap visual preview atau pada shell visual.

Satu diagram invalid tidak boleh:

- menghilangkan seluruh assistant message;
- merusak scroll chat;
- merusak preview lain;
- membuat Artifact panel blank.

---

## 18. Integration dengan Artifact System

Fitur ini dapat berjalan sebelum Artifact System selesai.

Ketika Artifact tersedia, tambah type:

```ts
type ArtifactType = 'markdown' | 'mermaid' | 'chart' | 'plan' | 'patch' | 'review' | 'code' | 'text'
```

Extension:

```text
mermaid -> .mmd
chart   -> .chart.json
```

Artifact source:

- Mermaid: raw Mermaid text;
- Chart: canonical pretty-printed ChartSpec JSON;
- preview selalu dibuat ulang dari source dan theme aktif.

Action dari chat:

```text
[Open preview] [Save as Artifact]
```

Action dari Artifact:

```text
[Preview] [Source] [Data] [Copy] [Download] [Delete]
```

Jangan menyimpan base64 Canvas image ke SQLite. Export image hanya on-demand.

---

## 19. Output dan Export

### 19.1 MVP

- Copy source;
- Download source `.mmd` atau `.chart.json`;
- Preview.

### 19.2 Setelah MVP

Mermaid:

- Download SVG;
- Copy SVG;
- optional PNG conversion.

Chart:

- Download PNG menggunakan canvas `toBase64Image()`/data URL;
- copy PNG melalui Clipboard API jika didukung;
- export data CSV.

Export harus:

- terjadi hanya setelah user action;
- menggunakan nama file tersanitasi;
- tidak menulis ke project tanpa confirmation;
- tidak menyimpan base64 besar ke conversation.

---

## 20. Prompt Contract untuk Agent

Tambahkan instruksi ringkas ke system prompt:

```text
Use Mermaid fenced blocks for architecture, flow, sequence, state, class,
entity-relationship, timeline, and process diagrams.

Use chart fenced blocks with valid ChartSpecV1 JSON for quantitative data.
Supported chart types: doughnut, pie, bar, horizontalBar, line, area,
polarArea, and radar.

Do not place JavaScript functions, plugins, comments, or trailing commas in
chart JSON. Keep labels and datasets aligned. Prefer concise charts and
explain the key insight in normal text.
```

Agent guidelines:

- pilih chart berdasarkan data;
- jangan menghasilkan visual tanpa manfaat;
- tetap jelaskan insight utama dalam teks;
- hindari radar dengan terlalu banyak axis;
- hindari doughnut dengan terlalu banyak slice;
- line untuk trend;
- bar untuk comparison;
- doughnut/pie untuk composition sederhana;
- polar area untuk magnitude category radial;
- radar untuk membandingkan profile beberapa dimension.

---

## 21. Testing Strategy

### 21.1 Chart Schema Unit Test

- valid semua supported types;
- alias `chartjs`;
- invalid JSON;
- trailing comma;
- unknown type;
- unknown key;
- mismatched label/data count;
- negative doughnut value;
- `NaN`/Infinity representation;
- too many datasets;
- too many points;
- min > max;
- unsafe keys;
- horizontalBar normalization;
- area normalization.

### 21.2 Chart Compiler Unit Test

- semantic palette deterministic;
- light/dark/dim option generation;
- radial scale generation;
- stacked bar config;
- percentage tooltip config tanpa arbitrary callback dari source;
- large line point radius;
- animation disabled;
- decimation conditions;
- theme change generates new options.

### 21.3 Mermaid Unit Test

- valid flowchart;
- valid sequence;
- invalid syntax;
- duplicate render IDs prevented;
- strict security config;
- source size limit;
- theme initialization;
- theme rerender;
- stale SVG removed after failed update.

### 21.4 Markdown Dispatch Test

- mermaid fence -> MermaidBlock;
- chart fence -> ChartBlock;
- chartjs alias -> ChartBlock;
- ordinary json -> StandardCodeBlock;
- ordinary code unchanged;
- source fallback available;
- multiple visuals in one response.

### 21.5 Renderer Test

- Preview/Source/Data tabs;
- copy button;
- error state;
- loading state;
- lazy render near viewport;
- unmount cleanup;
- theme switch;
- chat resize;
- right panel resize;
- full-page Artifact resize;
- no visual overflow.

### 21.6 Accessibility Test

- figure caption;
- accessible button labels;
- keyboard tabs;
- data table;
- non-color identification;
- focus restoration;
- source available when canvas/SVG cannot be interpreted.

### 21.7 Performance Test

Benchmark:

- initial chat without visual;
- one Mermaid flowchart;
- five Mermaid diagrams;
- one doughnut;
- five mixed charts;
- line 1.000 points;
- line 10.000 points;
- line 20.000 points;
- resize right panel continuously;
- theme switch with multiple previews.

Measure:

- initial bundle delta;
- lazy chunk size;
- render duration;
- long task count;
- memory before/after unmount;
- main thread responsiveness;
- canvas instance leak.

### 21.8 Manual QA

Themes:

- light;
- dark;
- dim;
- system theme switching.

Surfaces:

- chat bubble;
- right Artifact panel;
- Artifact Library;
- narrow Sheet fallback.

Charts:

- doughnut;
- pie;
- vertical bar;
- horizontal bar;
- line;
- area;
- polar area;
- radar.

Mermaid:

- flowchart;
- sequence;
- class;
- state;
- ERD;
- Gantt;
- invalid diagram.

---

## 22. Rencana Implementasi Bertahap

### Phase 0 - Contract dan Baseline

- [ ] Tetapkan Mermaid fence dan ChartSpecV1.
- [ ] Tetapkan supported chart type.
- [ ] Tetapkan size/data limits.
- [ ] Tentukan validator (`zod` atau manual).
- [ ] Catat baseline Vite bundle.
- [ ] Tambahkan fixtures visual.

Exit:

- contract disetujui;
- tidak ada dependency runtime baru yang belum terukur.

### Phase 1 - Markdown Renderer Refactor

- [ ] Ekstrak `MarkdownRenderer`.
- [ ] Ekstrak `StandardCodeBlock`.
- [ ] Tambahkan `RichFenceBlock`.
- [ ] Pertahankan behavior code/copy existing.
- [ ] Tambahkan dispatch tests.
- [ ] Pastikan Tailwind/shadcn style tidak berubah.

Exit:

- semua Markdown existing tetap dirender sama;
- visual fence memiliki placeholder tanpa library.

### Phase 2 - Mermaid Preview

- [ ] Tambahkan dependency Mermaid.
- [ ] Implement dynamic loader.
- [ ] Implement strict initialization.
- [ ] Reuse/refine `getMermaidTheme()`.
- [ ] Implement parse/render/error.
- [ ] Implement Preview/Source shell.
- [ ] Implement lazy visibility rendering.
- [ ] Test theme dan invalid syntax.

Exit:

- Mermaid preview aman pada chat;
- source fallback selalu tersedia.

### Phase 3 - Chart Schema dan Compiler

- [ ] Tambahkan ChartSpecV1 types.
- [ ] Implement runtime validator.
- [ ] Implement normalizer.
- [ ] Implement semantic palette.
- [ ] Implement safe Chart.js config compiler.
- [ ] Tambahkan unit tests semua type.

Exit:

- raw AI JSON tidak pernah langsung masuk Chart.js;
- compiler menghasilkan config deterministic.

### Phase 4 - Chart Preview

- [ ] Tambahkan `chart.js`.
- [ ] Tambahkan `react-chartjs-2`.
- [ ] Register komponen secara manual.
- [ ] Implement ChartPreview dynamic chunk.
- [ ] Implement dedicated responsive container.
- [ ] Implement Preview/Source/Data.
- [ ] Implement cleanup/ref behavior.
- [ ] Test semua chart type.

Exit:

- semua chart yang diminta dirender;
- resize panel stabil;
- tidak ada canvas leak.

### Phase 5 - Performance Hardening

- [ ] Tambahkan point/data limits.
- [ ] Implement IntersectionObserver.
- [ ] Implement line decimation policy.
- [ ] Disable animation default.
- [ ] Add resize delay.
- [ ] Profiling mixed visuals.
- [ ] Audit lazy chunk size.

Exit:

- chat tanpa visual tidak membayar bundle/render cost besar;
- mixed visual response tetap responsif.

### Phase 6 - Artifact Integration

- [ ] Tambahkan artifact type `chart`.
- [ ] Reuse MermaidPreview/ChartPreview.
- [ ] Implement `.mmd` dan `.chart.json`.
- [ ] Implement Save as Artifact.
- [ ] Integrasikan full-page dan side panel.
- [ ] Tambahkan export source.

Exit:

- visual source persisten sebagai artifact;
- preview konsisten di chat dan Artifact.

### Phase 7 - Export dan Polish

- [ ] Mermaid SVG export.
- [ ] Chart PNG export.
- [ ] CSV export.
- [ ] Fullscreen/fit controls.
- [ ] Improve data table.
- [ ] Accessibility audit.
- [ ] Update PRD/ISSUES.

Exit:

- export user-triggered bekerja;
- seluruh theme dan surface lulus QA.

---

## 23. Urutan Commit yang Disarankan

1. `refactor: extract reusable markdown renderer`
2. `feat: render mermaid diagram previews`
3. `feat: validate structured chart specifications`
4. `feat: render chart previews with chartjs`
5. `perf: lazy load rich preview renderers`
6. `feat: save diagrams and charts as artifacts`
7. `feat: export rich previews`
8. `test: cover diagram and chart rendering`
9. `docs: update rich preview roadmap`

Commit harus:

- menggunakan Bahasa Inggris profesional;
- tidak menyertakan footer AI;
- tidak mencampur refactor Markdown dan Chart behavior besar dalam satu commit;
- menjalankan test, typecheck, dan build;
- mengukur bundle setelah dependency ditambahkan.

---

## 24. Acceptance Criteria

### Mermaid

- [ ] Mermaid fence dirender sebagai SVG.
- [ ] `securityLevel: 'strict'`.
- [ ] Theme light/dark/dim benar.
- [ ] Invalid syntax memiliki source fallback.
- [ ] Multiple diagram tidak memiliki ID collision.
- [ ] Diagram offscreen dirender secara lazy.

### Chart

- [ ] Doughnut/donut berfungsi.
- [ ] Pie berfungsi.
- [ ] Bar vertical/horizontal berfungsi.
- [ ] Line dan area berfungsi.
- [ ] Polar area berfungsi.
- [ ] Radar berfungsi.
- [ ] Chart spec divalidasi.
- [ ] Raw function/plugin ditolak.
- [ ] Data table tersedia.
- [ ] Resize panel tidak blur atau loop.

### UI

- [ ] Menggunakan semantic Tailwind classes.
- [ ] Menggunakan shadcn Button/Tabs/Tooltip/Dropdown/ScrollArea.
- [ ] Tidak ada global CSS yang menimpa component lain.
- [ ] Preview, Source, dan Data dapat dinavigasi keyboard.
- [ ] Error visual tidak merusak message bubble.
- [ ] Layout dapat digunakan di chat dan Artifact.

### Performance

- [ ] Mermaid dan Chart.js tidak masuk initial bundle.
- [ ] Tidak memakai `chart.js/auto`.
- [ ] Animation disabled default.
- [ ] Dataset limits diterapkan.
- [ ] Large line memakai optimization policy.
- [ ] Chart instance dibersihkan saat unmount.
- [ ] Tidak ada listener/observer leak.

### Verification

- [ ] `bun run typecheck`
- [ ] `bun run test:run`
- [ ] `bun run build`
- [ ] bundle size comparison
- [ ] manual QA light/dark/dim
- [ ] manual QA chat/side panel/full-page
- [ ] manual QA resize dan theme switch

---

## 25. Risiko dan Mitigasi

### Risiko 1: Bundle Membesar

Mitigasi:

- dynamic import;
- manual Chart.js registration;
- lazy visibility rendering;
- bundle analysis.

### Risiko 2: Chart AI Tidak Valid

Mitigasi:

- ChartSpec sempit;
- runtime validation;
- source fallback;
- prompt examples;
- tidak menerima raw config.

### Risiko 3: Main Thread Lag

Mitigasi:

- animation off;
- data limits;
- decimation;
- point radius policy;
- visibility rendering;
- worker hanya jika profiling membuktikan perlu.

### Risiko 4: Theme Tidak Konsisten

Mitigasi:

- satu adapter semantic token;
- deterministic palette;
- rerender berdasarkan resolved theme;
- visual QA seluruh theme.

### Risiko 5: Tailwind/shadcn Rusak

Mitigasi:

- tidak menambah CSS reset;
- tidak menarget tag generik seperti `svg`, `canvas`, `text`, atau `path`;
- scope CSS ke `data-rich-preview`;
- gunakan semantic utility;
- wrapper shadcn tetap tidak dimodifikasi untuk kebutuhan khusus chart.

### Risiko 6: Mermaid XSS

Mitigasi:

- strict security;
- no raw SVG;
- no raw HTML;
- no click callback;
- size guard.

### Risiko 7: Canvas Accessibility

Mitigasi:

- figure caption;
- Data tab;
- table fallback;
- explanation text tetap diwajibkan.

### Risiko 8: Resize Loop

Mitigasi:

- dedicated parent;
- maintainAspectRatio false;
- resizeDelay;
- tidak resize per pointer event;
- benchmark nested resizable layout.

---

## 26. Open Decisions

1. Apakah validator memakai `zod` sesuai PRD atau manual validator?
2. Apakah pie masuk MVP walaupun user hanya meminta donut?
3. Apakah ChartSpec menerima user color override atau semantic color saja?
4. Berapa point limit final untuk chat dan Artifact?
5. Apakah Data tab selalu tampil atau hanya untuk chart?
6. Apakah source Mermaid frontmatter diperbolehkan?
7. Apakah visual auto-render di chat atau memerlukan klik Preview untuk source
   sangat besar?
8. Apakah chart image export masuk MVP atau tahap berikutnya?

Rekomendasi:

- gunakan `zod`;
- sertakan pie karena controller sama dengan doughnut;
- semantic color saja pada MVP;
- limit chat lebih rendah daripada Artifact full-page;
- Data tab hanya chart;
- Mermaid frontmatter dibatasi dan secure config tidak dapat dioverride;
- auto-render source kecil, click-to-render untuk source besar;
- export setelah renderer stabil.

---

## 27. Definition of Done

Fitur dianggap selesai ketika:

1. AI dapat menghasilkan Mermaid dan ChartSpec yang terdokumentasi.
2. Markdown renderer mendeteksi fence secara deterministik.
3. Mermaid dirender aman sebagai SVG.
4. Doughnut, pie, bar, line, area, polar area, dan radar dirender melalui
   Chart.js.
5. Theme mengikuti semantic token tanpa merusak Tailwind/shadcn.
6. Preview memiliki Source dan accessible Data fallback.
7. Module visual lazy-loaded.
8. Dataset besar tidak membekukan UI pada batas yang didukung.
9. Visual dapat digunakan ulang oleh Artifact System.
10. Seluruh test, typecheck, build, performance check, dan manual QA berhasil.

---

## 28. Referensi

### Repository

- `src/renderer/src/components/MarkdownResponse.tsx`
- `src/renderer/src/lib/theme/mermaid-theme.ts`
- `src/renderer/src/lib/theme/theme-types.ts`
- `src/renderer/src/index.css`
- `src/renderer/src/styles/themes.css`
- `PLAN-ARTIFACT.md`
- `PRD.md` bagian Planned Stack dan Rich Renderer
- `ISSUES.md` ISSUE-040

### Dokumentasi Resmi

- Chart.js: <https://www.chartjs.org/docs/latest/>
- Chart.js Performance:
  <https://www.chartjs.org/docs/latest/general/performance.html>
- Chart.js Responsive:
  <https://www.chartjs.org/docs/latest/configuration/responsive.html>
- Chart.js Data Decimation:
  <https://www.chartjs.org/docs/latest/configuration/decimation.html>
- Chart.js Doughnut:
  <https://www.chartjs.org/docs/latest/charts/doughnut.html>
- Chart.js Bar: <https://www.chartjs.org/docs/latest/charts/bar.html>
- Chart.js Line: <https://www.chartjs.org/docs/latest/charts/line.html>
- Chart.js Radar: <https://www.chartjs.org/docs/latest/charts/radar.html>
- Mermaid Usage: <https://mermaid.js.org/config/usage>
- Mermaid Configuration: <https://mermaid.js.org/config/configuration.html>
- Mermaid Theming: <https://mermaid.js.org/config/theming>
- Mermaid Security Level:
  <https://mermaid.js.org/config/schema-docs/config-properties-securitylevel.html>
- react-chartjs-2: <https://react-chartjs-2.js.org/>

### Context7

- `/mermaid-js/mermaid`
- `/chartjs/chart.js`
- `/reactchartjs/react-chartjs-2`

---

## 29. Keputusan Akhir yang Direkomendasikan

Implementasikan Mermaid dan Chart sebagai satu Rich Preview subsystem, tetapi
gunakan renderer berbeda:

```text
Rich Preview
├── Mermaid: structural diagrams -> SVG
└── Chart.js: quantitative charts -> Canvas
```

Gunakan `react-chartjs-2` dengan manual Chart.js registration, dynamic import,
strict ChartSpecV1, semantic theme adapter, animation disabled, dan
visibility-based rendering.

Jangan menggunakan satu library untuk memaksa seluruh use case:

- Mermaid bukan engine utama chart numerik;
- Chart.js bukan engine diagram arsitektur;
- Recharts tidak diperlukan untuk MVP ini.

Urutan implementasi terbaik:

```text
Markdown renderer refactor
    -> Mermaid preview
    -> Chart schema/compiler
    -> Chart preview
    -> performance hardening
    -> Artifact integration
```

Pendekatan ini dapat mulai lebih cepat daripada Artifact System penuh, tetap
dapat digunakan ulang ketika Artifact selesai, dan tidak memerlukan perubahan
destruktif pada Tailwind CSS v4 atau shadcn/ui.
