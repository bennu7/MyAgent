import React from 'react'
import { ScrollArea } from '../ui/scroll-area'

interface RichPreviewDataTabProps {
  tableData: {
    headers: string[]
    rows: Array<Array<string | number | null>>
  }
}

export function RichPreviewDataTab({ tableData }: RichPreviewDataTabProps): React.JSX.Element {
  return (
    <ScrollArea className="h-72 w-full border-t border-border/10">
      <div className="p-4">
        <table className="w-full border-collapse text-left text-xs text-muted-foreground">
          <thead>
            <tr className="border-b border-border bg-muted/40 font-medium text-foreground">
              {tableData.headers.map((h, i) => (
                <th key={i} className="p-2 border border-border font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tableData.rows.map((row, rIdx) => (
              <tr key={rIdx} className="border-b border-border hover:bg-muted/30 transition-colors">
                {row.map((val, cIdx) => (
                  <td key={cIdx} className="p-2 border border-border font-mono text-foreground/80">
                    {val === null ? (
                      <span className="text-muted-foreground/40 italic">null</span>
                    ) : (
                      String(val)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ScrollArea>
  )
}
export default RichPreviewDataTab
