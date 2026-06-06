// Scratch script to test Context7 tool call with session ID
const apiKey = 'ctx7sk-ed8a14bd-2cda-40aa-97e4-a08ab917f16d'

async function testToolCall() {
  console.log('1. Sending initialize...')
  const initHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    CONTEXT7_API_KEY: apiKey
  }
  const initBody = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'myagent', version: '1.0.0' }
    }
  }

  const initRes = await fetch('https://mcp.context7.com/mcp', {
    method: 'POST',
    headers: initHeaders,
    body: JSON.stringify(initBody)
  })

  const sessionId = initRes.headers.get('mcp-session-id')
  console.log('Obtained Session ID:', sessionId)

  if (!sessionId) {
    throw new Error('Failed to obtain session ID!')
  }

  // Read response stream to prevent hanging connection
  await initRes.text()

  console.log('\n2. Sending tools/call for resolve-library-id...')
  const callHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    CONTEXT7_API_KEY: apiKey,
    'MCP-Session-Id': sessionId
  }

  const callBody = {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'resolve-library-id',
      arguments: {
        libraryName: 'Next.js',
        query: 'how to setup dynamic routes'
      }
    }
  }

  const callRes = await fetch('https://mcp.context7.com/mcp', {
    method: 'POST',
    headers: callHeaders,
    body: JSON.stringify(callBody)
  })

  console.log('Call Status:', callRes.status)
  console.log('Call Headers:', [...callRes.headers.entries()])
  const callText = await callRes.text()
  console.log('Call Response Body:\n', callText)
}

testToolCall().catch(console.error)
