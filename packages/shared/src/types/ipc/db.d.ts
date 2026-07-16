export interface DbIpc {
  db: {
    query: <T = unknown>(sql: string, params?: unknown[]) => Promise<T[]>
  }
}
