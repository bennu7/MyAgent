export interface DialogIpc {
  dialog: {
    openDirectory: () => Promise<string | null>
    svgToPng: (
      svgString: string,
      width: number,
      height: number
    ) => Promise<{ success: boolean; dataUrl?: string; error?: string }>
  }
}
