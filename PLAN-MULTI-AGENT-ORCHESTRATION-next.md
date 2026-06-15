# Operational Policies for Multi-Agent Orchestration

> Status: **Operational policies IMPLEMENTED (dual-perspective, budget, escalation).**

---

## Tambahan Improvement: Dual-Perspective Execution Review

Sebelum worker/executor menjalankan tool call atau mengubah project, tambahkan tahap ringan bernama **Dual-Perspective Execution Review**.

Tujuannya adalah agar model executor, terutama model cepat seperti Gemini Flash, tidak langsung mengeksekusi satu rencana mentah. Model harus terlebih dahulu melihat task dari dua sudut pandang yang saling melengkapi:

### Perspective A — Speed & Minimal Patch

Fokus pada:

- perubahan paling kecil yang menyelesaikan masalah
- tool call seminimal mungkin
- tidak mengulang analisa yang sudah cukup
- tidak melakukan scan ulang project jika tidak perlu
- langsung menuju file/area yang paling relevan
- menghindari over-engineering

Pertanyaan utama:

> “Apa cara tercepat dan paling minimal untuk menyelesaikan task ini tanpa merusak behavior existing?”

### Perspective B — Safety & Regression Prevention

Fokus pada:

- risiko regression
- dependency antar komponen
- dampak terhadap state/session/provider/tool call
- apakah perubahan bisa membuat behavior lain rusak
- apakah validasi diperlukan sebelum/ setelah patch
- apakah task ini butuh model lebih kuat atau cukup executor cepat

Pertanyaan utama:

> “Apa risiko dari patch minimal ini, dan guard apa yang perlu ditambahkan agar tidak membuat bug baru?”

### Final Synthesis

Setelah Perspective A dan B dibuat, executor harus menggabungkannya menjadi rencana final:

- ambil pendekatan paling minimal dari Perspective A
- tambahkan guard penting dari Perspective B
- buang langkah yang terlalu spekulatif
- batasi tool call observasi
- tentukan validasi paling relevan
- baru setelah itu eksekusi

Output final sebelum eksekusi harus singkat, misalnya:

```txt
Execution Plan:
1. Patch area yang relevan secara minimal.
2. Hindari rewrite besar dan tidak scan ulang project.
3. Validasi dengan pengecekan paling relevan setelah perubahan.
```

Tahap ini tidak boleh menjadi reasoning panjang yang memboroskan token. Maksimal 3–5 poin per perspective, lalu final plan maksimal 3 poin.

---

## Execution Mode Improvement

Tambahkan aturan bahwa agent harus membedakan antara **analysis mode** dan **execution mode** berdasarkan intent user, bukan berdasarkan satu frasa tertentu.

Execution mode aktif ketika user secara konteks meminta:

- lanjutkan
- perbaiki
- apply
- optimasi
- update
- patch
- benarkan
- eksekusi
- ubah bagian tersebut
- atau instruksi lain yang berarti user ingin perubahan dilakukan berdasarkan konteks sebelumnya

Saat execution mode aktif:

- jangan mulai analisa dari nol
- jangan scan ulang seluruh project
- jangan melakukan tool call observasi berulang tanpa alasan kuat
- gunakan hasil analisa sebelumnya
- baca ulang hanya area yang benar-benar diperlukan
- patch secara kecil dan spesifik
- validasi secukupnya
- laporkan hasil dengan ringkas

Tujuan:

> Approval atau instruksi lanjutan dari user harus membuat agent bergerak ke eksekusi efisien, bukan kembali ke eksplorasi penuh.

---

## Tool Call Budget Policy

Tambahkan budget policy agar agent tidak boros tool call.

Rekomendasi:

| Task Type        |                  Target Tool Calls |
| ---------------- | ---------------------------------: |
| Perubahan kecil  |                                3–6 |
| Perubahan sedang |                               6–12 |
| Debug kompleks   |                              12–20 |
| Refactor besar   | boleh lebih, tapi harus ada alasan |

Jika agent melewati budget, agent harus punya alasan jelas, misalnya:

- file target belum diketahui
- hasil validasi gagal
- ada error baru
- konteks sebelumnya tidak cukup
- perubahan menyentuh banyak area

Agent tidak boleh melakukan tool call tambahan hanya untuk “meyakinkan ulang” hal yang sudah diketahui.

---

## Capability-Based Routing

Tambahkan routing berdasarkan kemampuan, bukan hanya nama model.

Setiap model/provider sebaiknya punya capability profile:

```txt
- text reasoning
- code editing
- tool calling
- vision/image input
- image generation
- long context
- cheap execution
- strong reasoning
```

Dengan ini, MyAgent bisa memilih strategi:

- kalau model utama support image, image bisa langsung dikirim
- kalau model utama tidak support image, gunakan vision/OCR/table extraction fallback
- kalau provider vision bermasalah, fallback ke OCR lokal atau minta user memberi deskripsi tambahan
- kalau image generation diminta, gunakan image generation provider/tool, bukan memaksa text-only model

Prinsip:

> Model utama tidak harus bisa semua hal. MyAgent yang bertugas memilih tool/provider yang sesuai.

---

## Fallback Chain

Untuk menghindari satu provider menjadi single point of failure, setiap capability penting perlu fallback chain.

Contoh konsep:

```txt
Image Understanding:
1. selected model vision, jika support
2. configured vision provider
3. OCR/table extraction lokal
4. minta user menjelaskan gambar jika semua gagal

Image Generation:
1. image provider utama
2. image provider alternatif
3. generate prompt image saja jika provider tidak tersedia

Code Execution:
1. worker cepat
2. model standard jika worker gagal
3. model kuat jika task butuh reasoning berat
```

Tujuannya:

> Jika provider tidak support, down, limit habis, atau billing bermasalah, MyAgent tetap bisa downgrade secara elegan.

---

## Worker Result Contract

Setiap worker sebaiknya mengembalikan hasil dalam format terstruktur, bukan narasi bebas.

Minimal isi result:

```txt
success: true/false
summary: apa yang dilakukan
changed: area yang berubah secara umum
validation: validasi yang dijalankan
risk: risiko atau catatan
needsEscalation: true/false
```

Jika worker gagal, hasilnya harus menjelaskan:

- apa yang dicoba
- kenapa gagal
- apakah perlu retry
- apakah perlu model lebih kuat
- apakah butuh approval user

Ini membuat orchestrator lebih mudah memutuskan apakah lanjut, retry, rollback, atau eskalasi.

---

## Escalation Rule

Worker kecil tidak boleh memaksakan diri untuk task yang terlalu berat.

Eskalasi ke model lebih kuat jika:

- worker tidak yakin dengan rencana patch
- perubahan menyentuh banyak area
- validasi gagal berulang
- ada konflik antar state/session/provider
- task membutuhkan desain arsitektur
- worker mulai melakukan terlalu banyak tool call tanpa progress

Prinsip:

> Model kecil boleh cepat, tapi harus tahu kapan harus berhenti dan meminta bantuan model lebih kuat.

---

## Context Compression

Sebelum task diberikan ke worker, orchestrator sebaiknya tidak mengirim full conversation history.

Gunakan context ringkas berisi:

- goal user
- keputusan analisa sebelumnya
- area relevan
- constraints
- acceptance criteria
- tool yang boleh dipakai
- hal yang tidak boleh diubah

Tujuan:

> Worker tidak tenggelam dalam history besar dan tidak membuang token untuk membaca konteks yang tidak relevan.

---

## Recommended Additional Principle

Tambahkan prinsip utama berikut ke plan:

```txt
The orchestrator should optimize for correct delegation, not doing all work itself.
Workers should optimize for minimal, safe execution, not re-analysis.
Every execution should balance speed and safety through a lightweight dual-perspective review before tool calls.
```

Dengan ini, MyAgent tidak hanya menjadi multi-agent, tapi juga punya kontrol kualitas sebelum eksekusi.
