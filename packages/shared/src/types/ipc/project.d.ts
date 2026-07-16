export interface ProjectIpc {
  project: {
    list: () => Promise<
      Array<{ id: string; name: string; path: string; created_at: string; updated_at: string }>
    >
    create: (data: { id: string; name: string; path: string }) => Promise<{
      id: string
      name: string
      path: string
      created_at: string
      updated_at: string
    }>
    delete: (id: string) => Promise<{ success: boolean }>
  }
}
