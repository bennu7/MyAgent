import db from '../db'

export interface TokenUsageFilters {
  startDate?: string
  endDate?: string
  projectId?: string
  limit?: number
}

export interface TokenUsageSummary {
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
  sessionCount: number
  projectCount: number
}

export interface ProjectTokenUsage {
  projectId: string
  projectName: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface SessionTokenUsage {
  sessionId: string
  sessionTitle: string
  projectId: string
  projectName: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
  lastUsedAt: string
}

export interface DailyTokenUsage {
  date: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelTokenUsage {
  modelId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ProviderTokenUsage {
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelProviderTokenUsage {
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface DailyModelTokenUsage {
  date: string
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
}

/**
 * Aggregates token usage from assistant conversation rows.
 *
 * Only assistant messages carry actual LLM usage; user/tool rows are excluded
 * to avoid double-counting. Archived messages are ignored so compacted or
 * deleted history does not skew statistics.
 */
export class TokenUsageService {
  private buildWhereClause(filters: TokenUsageFilters): { clause: string; params: unknown[] } {
    const conditions: string[] = ["c.role = 'assistant'", 'COALESCE(c.is_archived, 0) = 0']
    const params: unknown[] = []

    if (filters.startDate) {
      conditions.push("date(c.created_at, '+7 hours') >= ?")
      params.push(filters.startDate)
    }
    if (filters.endDate) {
      conditions.push("date(c.created_at, '+7 hours') < ?")
      params.push(filters.endDate)
    }
    if (filters.projectId) {
      conditions.push('c.project_id = ?')
      params.push(filters.projectId)
    }

    return { clause: conditions.join(' AND '), params }
  }

  getSummary(filters: TokenUsageFilters = {}): TokenUsageSummary {
    const { clause, params } = this.buildWhereClause(filters)
    const row = db
      .prepare(
        `SELECT
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count,
          COUNT(DISTINCT c.session_id) AS session_count,
          COUNT(DISTINCT c.project_id) AS project_count
        FROM conversations c
        WHERE ${clause}`
      )
      .get(...params) as {
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
      session_count: number
      project_count: number
    }

    return {
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      cachedReadTokens: Number(row.cached_read_tokens),
      totalTokens: Number(row.input_tokens) + Number(row.output_tokens),
      messageCount: Number(row.message_count),
      sessionCount: Number(row.session_count),
      projectCount: Number(row.project_count)
    }
  }

  getProjectBreakdown(filters: TokenUsageFilters = {}): ProjectTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)
    const rows = db
      .prepare(
        `SELECT
          p.id AS project_id,
          p.name AS project_name,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count
        FROM conversations c
        JOIN projects p ON p.id = c.project_id
        WHERE ${clause}
        GROUP BY c.project_id
        ORDER BY (COALESCE(SUM(c.input_tokens), 0) + COALESCE(SUM(c.output_tokens), 0)) DESC`
      )
      .all(...params) as Array<{
      project_id: string
      project_name: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
    }>

    return rows.map((r) => ({
      projectId: r.project_id,
      projectName: r.project_name,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count)
    }))
  }

  getSessionBreakdown(filters: TokenUsageFilters = {}): SessionTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)
    const limit = Math.max(1, Math.min(filters.limit ?? 100, 500))
    const rows = db
      .prepare(
        `SELECT
          s.id AS session_id,
          s.title AS session_title,
          p.id AS project_id,
          p.name AS project_name,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count,
          MAX(c.created_at) AS last_used_at
        FROM conversations c
        JOIN chat_sessions s ON s.id = c.session_id
        JOIN projects p ON p.id = c.project_id
        WHERE ${clause}
        GROUP BY c.session_id
        ORDER BY last_used_at DESC
        LIMIT ?`
      )
      .all(...params, limit) as Array<{
      session_id: string
      session_title: string
      project_id: string
      project_name: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
      last_used_at: string
    }>

    return rows.map((r) => ({
      sessionId: r.session_id,
      sessionTitle: r.session_title,
      projectId: r.project_id,
      projectName: r.project_name,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count),
      lastUsedAt: r.last_used_at
    }))
  }

  getModelBreakdown(filters: TokenUsageFilters = {}): ModelTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)
    const rows = db
      .prepare(
        `SELECT
          c.model_id,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count
        FROM conversations c
        WHERE ${clause} AND c.model_id IS NOT NULL
        GROUP BY c.model_id
        ORDER BY (COALESCE(SUM(c.input_tokens), 0) + COALESCE(SUM(c.output_tokens), 0)) DESC`
      )
      .all(...params) as Array<{
      model_id: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
    }>

    return rows.map((r) => ({
      modelId: r.model_id,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count)
    }))
  }

  getProviderBreakdown(filters: TokenUsageFilters = {}): ProviderTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)
    const rows = db
      .prepare(
        `SELECT
          c.provider_id,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count
        FROM conversations c
        WHERE ${clause} AND c.provider_id IS NOT NULL
        GROUP BY c.provider_id
        ORDER BY (COALESCE(SUM(c.input_tokens), 0) + COALESCE(SUM(c.output_tokens), 0)) DESC`
      )
      .all(...params) as Array<{
      provider_id: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
    }>

    return rows.map((r) => ({
      providerId: r.provider_id,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count)
    }))
  }

  getModelProviderBreakdown(filters: TokenUsageFilters = {}): ModelProviderTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)
    const limit = Math.max(1, Math.min(filters.limit ?? 20, 100))
    const rows = db
      .prepare(
        `SELECT
          c.model_id,
          c.provider_id,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count
        FROM conversations c
        WHERE ${clause} AND c.model_id IS NOT NULL AND c.provider_id IS NOT NULL
        GROUP BY c.model_id, c.provider_id
        ORDER BY (COALESCE(SUM(c.input_tokens), 0) + COALESCE(SUM(c.output_tokens), 0)) DESC
        LIMIT ?`
      )
      .all(...params, limit) as Array<{
      model_id: string
      provider_id: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
    }>

    return rows.map((r) => ({
      modelId: r.model_id,
      providerId: r.provider_id,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count)
    }))
  }

  /**
   * Returns per-date, per-model token totals for the stacked bar chart.
   *
   * Rows with NULL model_id (messages recorded before migration 024) are excluded;
   * callers should fall back to the aggregated line chart when the result is empty.
   * Granularity controls the date bucket: 'day' yields YYYY-MM-DD, 'week' yields
   * YYYY-WNN, and 'month' yields YYYY-MM.
   */
  getDailyByModelBreakdown(
    filters: TokenUsageFilters = {},
    granularity: 'hour' | 'day' | 'week' | 'month' = 'day'
  ): DailyModelTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)

    const dateBucket =
      granularity === 'hour'
        ? "strftime('%Y-%m-%d %H:00', c.created_at, '+7 hours')"
        : granularity === 'week'
          ? "strftime('%Y-W%W', c.created_at, '+7 hours')"
          : granularity === 'month'
            ? "strftime('%Y-%m', c.created_at, '+7 hours')"
            : "date(c.created_at, '+7 hours')"

    const rows = db
      .prepare(
        `SELECT
          ${dateBucket} AS date,
          c.model_id,
          COALESCE(c.provider_id, '') AS provider_id,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens
        FROM conversations c
        WHERE ${clause} AND c.model_id IS NOT NULL
        GROUP BY date, c.model_id, c.provider_id
        ORDER BY date ASC,
                 (COALESCE(SUM(c.input_tokens), 0) + COALESCE(SUM(c.output_tokens), 0)) DESC`
      )
      .all(...params) as Array<{
      date: string
      model_id: string
      provider_id: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
    }>

    return rows.map((r) => ({
      date: r.date,
      modelId: r.model_id,
      providerId: r.provider_id,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens)
    }))
  }

  getDailyUsage(
    filters: TokenUsageFilters = {},
    granularity: 'hour' | 'day' | 'week' | 'month' = 'day'
  ): DailyTokenUsage[] {
    const { clause, params } = this.buildWhereClause(filters)

    const dateBucket =
      granularity === 'hour'
        ? "strftime('%Y-%m-%d %H:00', c.created_at, '+7 hours')"
        : granularity === 'week'
          ? "strftime('%Y-W%W', c.created_at, '+7 hours')"
          : granularity === 'month'
            ? "strftime('%Y-%m', c.created_at, '+7 hours')"
            : "date(c.created_at, '+7 hours')"

    const rows = db
      .prepare(
        `SELECT
          ${dateBucket} AS date,
          COALESCE(SUM(c.input_tokens), 0) AS input_tokens,
          COALESCE(SUM(c.output_tokens), 0) AS output_tokens,
          COALESCE(SUM(c.cached_read_tokens), 0) AS cached_read_tokens,
          COUNT(*) AS message_count
        FROM conversations c
        WHERE ${clause}
        GROUP BY ${dateBucket}
        ORDER BY date ASC`
      )
      .all(...params) as Array<{
      date: string
      input_tokens: number
      output_tokens: number
      cached_read_tokens: number
      message_count: number
    }>

    return rows.map((r) => ({
      date: r.date,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cachedReadTokens: Number(r.cached_read_tokens),
      totalTokens: Number(r.input_tokens) + Number(r.output_tokens),
      messageCount: Number(r.message_count)
    }))
  }
}

export const tokenUsageService = new TokenUsageService()
