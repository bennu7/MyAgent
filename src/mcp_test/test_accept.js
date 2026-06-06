// Scratch script to test Context7 Accept headers
const apiKey = 'ctx7sk-ed8a14bd-2cda-40aa-97e4-a08ab917f16d'

async function testAccept() {
  console.log('Sending initialize request with Accept headers...')

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    CONTEXT7_API_KEY: apiKey
  }

  const body = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: {
        name: 'myagent',
        version: '1.0.0'
      }
    }
  }

  const response = await fetch('https://mcp.context7.com/mcp', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify(body)
  })

  console.log('Status:', response.status)
  console.log('Headers:', [...response.headers.entries()])
  const resBody = await response.text()
  console.log('Response Body:\n', resBody)
}

testAccept().catch(console.error)
