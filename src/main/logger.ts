import { appendFileSync, mkdirSync, existsSync } from 'fs'
import { join } from 'path'
import * as os from 'os'

const LOG_DIR = join(os.homedir(), '.myagent', 'logs')
const LOG_FILE = join(LOG_DIR, `agent-${new Date().toISOString().split('T')[0]}.log`)

// Ensure log directory exists
if (!existsSync(LOG_DIR)) {
  mkdirSync(LOG_DIR, { recursive: true })
}

export enum LogLevel {
  DEBUG = 'DEBUG',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR'
}

interface LogEntry {
  timestamp: string
  level: LogLevel
  category: string
  message: string
  data?: unknown
}

function formatLogEntry(entry: LogEntry): string {
  const { timestamp, level, category, message, data } = entry
  const dataStr = data ? `\n${JSON.stringify(data, null, 2)}` : ''
  return `[${timestamp}] [${level}] [${category}] ${message}${dataStr}\n`
}

export function logAgentRequest(
  agentId: string,
  model: string,
  prompt: string,
  systemPrompt: string,
  toolCount: number
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.INFO,
    category: 'AGENT_REQUEST',
    message: `Agent execution started`,
    data: {
      agentId,
      model,
      promptLength: prompt.length,
      systemPromptLength: systemPrompt.length,
      toolCount,
      prompt: prompt.substring(0, 200) + (prompt.length > 200 ? '...' : ''),
      systemPromptPreview: systemPrompt.substring(0, 300) + (systemPrompt.length > 300 ? '...' : '')
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.log(`[AGENT_REQUEST] ${agentId} - Model: ${model}, Prompt length: ${prompt.length}`)
}

export function logConversationHistory(
  agentId: string,
  historyCount: number,
  totalMessages: number
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.DEBUG,
    category: 'CONVERSATION_HISTORY',
    message: `Loaded conversation history`,
    data: {
      agentId,
      historyCount,
      totalMessages,
      maxHistoryLimit: 20
    }
  }
  // File-only (DEBUG level), no console.log to prevent spam
  appendFileSync(LOG_FILE, formatLogEntry(entry))
}

export function logToolCall(
  agentId: string,
  step: number,
  toolName: string,
  toolArgs: Record<string, unknown>
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.INFO,
    category: 'TOOL_CALL',
    message: `Tool call executed`,
    data: {
      agentId,
      step,
      toolName,
      argsLength: JSON.stringify(toolArgs).length,
      args: toolArgs
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.log(`[TOOL_CALL] Step ${step}: ${toolName}`)
}

export function logToolResult(
  agentId: string,
  step: number,
  toolName: string,
  result: unknown,
  duration: number
): void {
  const resultStr = JSON.stringify(result)
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.DEBUG,
    category: 'TOOL_RESULT',
    message: `Tool execution completed`,
    data: {
      agentId,
      step,
      toolName,
      resultLength: resultStr.length,
      durationMs: duration,
      resultPreview: resultStr.substring(0, 500) + (resultStr.length > 500 ? '...' : '')
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.log(`[TOOL_RESULT] Step ${step}: ${toolName} - ${duration}ms`)
}

export function logAIResponse(
  agentId: string,
  step: number,
  responseType: 'text' | 'function_call' | 'mixed',
  textLength: number,
  functionCallCount: number
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.INFO,
    category: 'AI_RESPONSE',
    message: `AI response received`,
    data: {
      agentId,
      step,
      responseType,
      textLength,
      functionCallCount,
      hasText: textLength > 0,
      hasFunctionCalls: functionCallCount > 0
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.log(
    `[AI_RESPONSE] Step ${step}: ${responseType} (text: ${textLength}, calls: ${functionCallCount})`
  )
}

export function logAgentCompletion(
  agentId: string,
  totalSteps: number,
  responseLength: number,
  duration: number
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.INFO,
    category: 'AGENT_COMPLETION',
    message: `Agent execution completed`,
    data: {
      agentId,
      totalSteps,
      responseLength,
      durationMs: duration,
      avgStepTime: Math.round(duration / totalSteps)
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.log(`[AGENT_COMPLETION] ${agentId} - Steps: ${totalSteps}, Duration: ${duration}ms`)
}

export function logAgentError(
  agentId: string,
  error: Error,
  context: Record<string, unknown>
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.ERROR,
    category: 'AGENT_ERROR',
    message: `Agent execution failed`,
    data: {
      agentId,
      errorName: error.name,
      errorMessage: error.message,
      errorStack: error.stack,
      context
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))
  console.error(`[AGENT_ERROR] ${agentId} - ${error.message}`)
}

export function logProviderAPICall(
  providerId: string,
  model: string,
  contentLength: number,
  toolCount: number,
  options?: { verbose?: boolean; payload?: unknown }
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.INFO,
    category: 'PROVIDER_API_CALL',
    message: `API call initiated`,
    data: {
      providerId,
      model,
      contentLength,
      toolCount,
      ...(options?.verbose && options?.payload ? { payload: options.payload } : {})
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))

  if (options?.verbose) {
    console.log(
      `[PROVIDER_API_CALL] ${providerId} - Model: ${model}, Content: ${contentLength} chars, Tools: ${toolCount}`
    )
    console.log('  Payload:', JSON.stringify(options.payload, null, 2).substring(0, 1000) + '...')
  } else {
    console.log(
      `[PROVIDER_API_CALL] ${providerId} - Model: ${model}, Content: ${contentLength} chars, Tools: ${toolCount}`
    )
  }
}

export function logProviderAPIResponse(
  providerId: string,
  model: string,
  responseTime: number,
  finishReason: string,
  options?: { verbose?: boolean; isError?: boolean; payload?: unknown }
): void {
  const level = options?.isError ? LogLevel.ERROR : LogLevel.INFO
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    category: 'PROVIDER_API_RESPONSE',
    message: `API response received`,
    data: {
      providerId,
      model,
      responseTimeMs: responseTime,
      finishReason,
      ...(options?.verbose && options?.payload ? { payload: options.payload } : {})
    }
  }
  appendFileSync(LOG_FILE, formatLogEntry(entry))

  if (options?.isError) {
    console.error(
      `[PROVIDER_API_ERROR] ${providerId} - Model: ${model}, Time: ${responseTime}ms, Reason: ${finishReason}`
    )
    if (options?.payload) {
      console.error(
        '  Error Payload:',
        JSON.stringify(options.payload, null, 2).substring(0, 1000) + '...'
      )
    }
  } else if (options?.verbose) {
    console.log(
      `[PROVIDER_API_RESPONSE] ${providerId} - Model: ${model}, Time: ${responseTime}ms, Reason: ${finishReason}`
    )
    console.log('  Response:', JSON.stringify(options.payload, null, 2).substring(0, 1000) + '...')
  } else {
    console.log(
      `[PROVIDER_API_RESPONSE] ${providerId} - Model: ${model}, Time: ${responseTime}ms, Reason: ${finishReason}`
    )
  }
}

export function logConversationSave(
  projectId: string,
  agentId: string,
  messageId: string,
  role: string,
  contentLength: number
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: LogLevel.DEBUG,
    category: 'CONVERSATION_SAVE',
    message: `Conversation saved to database`,
    data: {
      projectId,
      agentId,
      messageId,
      role,
      contentLength
    }
  }
  // File-only (DEBUG level), no console.log to prevent spam
  appendFileSync(LOG_FILE, formatLogEntry(entry))
}

export function getLogFilePath(): string {
  return LOG_FILE
}

export function getLogDirPath(): string {
  return LOG_DIR
}
