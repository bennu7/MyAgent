import React from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet'
import { Button } from './ui/button'
import { Terminal, Shield, AlertTriangle, Flame } from 'lucide-react'

interface Props {
  isOpen: boolean
  agentId: string
  command: string
  cwd: string
  riskLevel: 'safe' | 'caution' | 'destructive'
  onResolve: (approved: boolean, alwaysAllow?: boolean) => void
}

export default function ApprovalSheet({
  isOpen,
  agentId,
  command,
  cwd,
  riskLevel,
  onResolve
}: Props): React.JSX.Element {
  // Map agentId to readable name
  const agentName =
    agentId === 'planner-agent' ? 'Planner' : agentId === 'executor-agent' ? 'Executor' : 'Reviewer'

  // Map risk levels to visual elements
  const riskConfig = {
    safe: {
      title: 'Aman',
      colorClass: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
      icon: <Shield className="w-4 h-4 text-emerald-500" />
    },
    caution: {
      title: 'Peringatan',
      colorClass: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
      icon: <AlertTriangle className="w-4 h-4 text-amber-500" />
    },
    destructive: {
      title: 'Berbahaya',
      colorClass: 'text-red-500 bg-red-500/10 border-red-500/20',
      icon: <Flame className="w-4 h-4 text-red-500" />
    }
  }[riskLevel] || {
    title: 'Peringatan',
    colorClass: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
    icon: <AlertTriangle className="w-4 h-4 text-amber-500" />
  }

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onResolve(false)}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-[480px] max-w-[90vw] border-l border-border bg-panel text-foreground flex flex-col h-full p-6 shadow-2xl justify-between"
      >
        <div className="flex flex-col gap-5 overflow-y-auto pr-1">
          {/* Header */}
          <SheetHeader className="p-0 border-b border-border pb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xl">🤖</span>
                <div className="text-left">
                  <SheetTitle className="text-sm font-semibold text-foreground">
                    Persetujuan Perintah
                  </SheetTitle>
                  <SheetDescription className="text-xs text-muted-foreground mt-0.5">
                    Agen {agentName} meminta izin eksekusi
                  </SheetDescription>
                </div>
              </div>
              <span
                className={`text-[10px] uppercase font-bold px-2 py-1 rounded-md border flex items-center gap-1.5 ${riskConfig.colorClass}`}
              >
                {riskConfig.icon}
                {riskConfig.title}
              </span>
            </div>
          </SheetHeader>

          {/* Cwd / Project Info */}
          <div className="flex flex-col gap-1 text-xs text-left">
            <span className="text-muted-foreground font-medium">Direktori Kerja:</span>
            <code className="px-2 py-1.5 bg-background border border-border rounded text-foreground font-mono text-[11px] truncate select-all">
              {cwd}
            </code>
          </div>

          {/* Command Box */}
          <div className="flex flex-col gap-1 text-xs text-left">
            <span className="text-muted-foreground font-medium flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-muted-foreground" />
              Perintah Shell:
            </span>
            <div className="p-3 bg-code border border-code-border rounded-lg text-code-foreground font-mono text-[11px] overflow-x-auto whitespace-pre max-h-[220px] select-all">
              {command}
            </div>
          </div>

          {/* Warning messages */}
          {riskLevel === 'destructive' && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs flex gap-2 items-start text-left">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">Tindakan Destruktif Terdeteksi</strong>
                Perintah ini dapat menghapus data, menimpa file, atau melakukan modifikasi berbahaya
                secara permanen.
              </div>
            </div>
          )}

          {riskLevel === 'caution' && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500 text-xs flex gap-2 items-start text-left">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">Tindakan Memerlukan Verifikasi</strong>
                Pastikan perintah di atas sesuai dengan tugas yang sedang dikerjakan.
              </div>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2 mt-4 pt-4 border-t border-border w-full">
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => onResolve(false)}
              className="flex-1 text-xs h-9 cursor-pointer"
            >
              Tolak
            </Button>
            <Button
              variant="secondary"
              onClick={() => onResolve(true, false)}
              className="flex-1 text-xs h-9 cursor-pointer"
            >
              Izinkan Sekali
            </Button>
          </div>
          <Button
            variant="default"
            onClick={() => onResolve(true, true)}
            className="w-full text-xs h-9 bg-accent hover:bg-accent/90 text-accent-foreground font-semibold shadow-md shadow-accent/20 cursor-pointer"
          >
            Selalu Izinkan (Autonomous Mode)
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
