import React from 'react'

interface Props {
  isOpen: boolean
  agentId: string
  command: string
  cwd: string
  riskLevel: 'safe' | 'caution' | 'destructive'
  onResolve: (approved: boolean) => void
}

export default function ApprovalModal({
  isOpen,
  agentId,
  command,
  cwd,
  riskLevel,
  onResolve
}: Props): React.JSX.Element | null {
  if (!isOpen) return null

  // Map agentId to readable name
  const agentName =
    agentId === 'planner-agent' ? 'Planner' : agentId === 'executor-agent' ? 'Executor' : 'Reviewer'

  // Map risk levels to visual elements
  const riskConfig = {
    safe: {
      title: 'Aman',
      colorClass: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
      icon: '🛡️'
    },
    caution: {
      title: 'Peringatan',
      colorClass: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
      icon: '⚠️'
    },
    destructive: {
      title: 'Berbahaya',
      colorClass: 'text-red-500 bg-red-500/10 border-red-500/20',
      icon: '🔥'
    }
  }[riskLevel] || {
    title: 'Peringatan',
    colorClass: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
    icon: '⚠️'
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm"
      onClick={() => onResolve(false)}
    >
      <div
        className="w-[480px] max-w-[90vw] bg-panel border border-border rounded-2xl p-6 shadow-2xl flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="text-xl">🤖</span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Persetujuan Perintah</h2>
              <p className="text-xs text-muted-foreground">
                Agen {agentName} meminta izin eksekusi
              </p>
            </div>
          </div>
          <span
            className={`text-[10px] uppercase font-bold px-2 py-1 rounded-md border ${riskConfig.colorClass}`}
          >
            {riskConfig.icon} {riskConfig.title}
          </span>
        </div>

        {/* Cwd / Project Info */}
        <div className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Direktori Kerja:</span>
          <code className="px-2 py-1 bg-background border border-border rounded text-foreground font-mono truncate select-all">
            {cwd}
          </code>
        </div>

        {/* Command Box */}
        <div className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Perintah Shell:</span>
          <div className="p-3 bg-code border border-code-border rounded-lg text-code-foreground font-mono text-xs overflow-x-auto whitespace-pre max-h-[160px] select-all">
            {command}
          </div>
        </div>

        {/* Warning messages */}
        {riskLevel === 'destructive' && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs flex gap-2 items-start">
            <span className="text-sm">⚠️</span>
            <div>
              <strong className="block font-semibold">Tindakan Destruktif Terdeteksi</strong>
              Perintah ini dapat menghapus data, menimpa file, atau melakukan modifikasi berbahaya
              permanen.
            </div>
          </div>
        )}

        {riskLevel === 'caution' && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500 text-xs flex gap-2 items-start">
            <span className="text-sm">💡</span>
            <div>
              <strong className="block font-semibold">Tindakan Memerlukan Verifikasi</strong>
              Pastikan perintah di atas sesuai dengan tugas yang sedang dikerjakan.
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex justify-end gap-2 mt-2 pt-3 border-t border-border">
          <button
            onClick={() => onResolve(false)}
            className="px-4 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors font-medium"
          >
            Tolak
          </button>
          <button
            onClick={() => onResolve(true)}
            className="px-5 py-2 rounded-lg text-sm bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md shadow-accent/20 hover:shadow-accent/30 transition-all active:scale-95"
          >
            Izinkan Eksekusi
          </button>
        </div>
      </div>
    </div>
  )
}
