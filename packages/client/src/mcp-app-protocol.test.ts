import { describe, expect, it } from 'vitest'
import {
  MCP_APP_MAX_HEIGHT,
  MCP_APP_MAX_MESSAGE_BYTES,
  MCP_APP_MIME_TYPE,
  MCP_APP_MIN_HEIGHT,
  MCP_APP_PROTOCOL_VERSION,
  MCP_RPC_METHOD_NOT_FOUND,
  buildMcpAppCsp,
  clampMcpAppHeight,
  createHostNotification,
  createInitializeResult,
  createJsonRpcError,
  isSafeHttpsOrigin,
  isValidUiResourceUri,
  parseMcpAppDescriptor,
  parseMcpAppInboundMessage,
  sanitizeCspDomains,
} from './mcp-app-protocol'

describe('SEP-1865 MCP Apps protocol codec', () => {
  it('validates ui:// resource URIs and strict https: CSP origins without wildcards', () => {
    expect(isValidUiResourceUri('ui://linear/board')).toBe(true)
    expect(isValidUiResourceUri('ui://metrics/view?id=1')).toBe(true)
    expect(isValidUiResourceUri('https://example.com/app')).toBe(false)
    expect(isValidUiResourceUri('ui://')).toBe(false)
    expect(isValidUiResourceUri('ui://bad host/path')).toBe(false)

    expect(isSafeHttpsOrigin('https://api.example.com')).toBe(true)
    expect(isSafeHttpsOrigin('https://api.example.com:8443')).toBe(true)
    expect(isSafeHttpsOrigin('http://api.example.com')).toBe(false)
    expect(isSafeHttpsOrigin('https://*.example.com')).toBe(false)
    expect(isSafeHttpsOrigin('https://api.example.com/path')).toBe(false)
    expect(isSafeHttpsOrigin('data:text/html,hi')).toBe(false)

    expect(
      sanitizeCspDomains([
        'https://api.example.com',
        'https://api.example.com',
        'http://insecure.example.com',
        'https://*.wildcard.example.com',
      ]),
    ).toEqual(['https://api.example.com'])
  })

  it('builds fail-closed default CSP and allows only validated https origins', () => {
    const defaultCsp = buildMcpAppCsp()
    expect(defaultCsp).toContain("default-src 'none'")
    expect(defaultCsp).toContain("connect-src 'none'")
    expect(defaultCsp).toContain("form-action 'none'")
    expect(defaultCsp).toContain("base-uri 'none'")

    const customCsp = buildMcpAppCsp({
      connectDomains: ['https://api.example.com', 'http://bad.example.com', 'https://*.evil.com'],
      resourceDomains: ['https://cdn.example.com'],
    })
    expect(customCsp).toContain('connect-src https://api.example.com')
    expect(customCsp).toContain('img-src data: blob: https://cdn.example.com')
    expect(customCsp).not.toContain('bad.example.com')
    expect(customCsp).not.toContain('evil.com')
  })

  it('parses direct descriptors and _meta.ui envelopes while stripping untrusted sandboxProxyOrigin', () => {
    const direct = parseMcpAppDescriptor({
      resourceUri: 'ui://github/checks',
      mimeType: MCP_APP_MIME_TYPE,
      html: '<p>Checks</p>',
      sandboxProxyOrigin: 'https://attacker.example',
      csp: { connectDomains: ['https://api.github.com', 'http://ignored.example'] },
    })
    expect(direct).toEqual({
      resourceUri: 'ui://github/checks',
      mimeType: MCP_APP_MIME_TYPE,
      html: '<p>Checks</p>',
      csp: { connectDomains: ['https://api.github.com'] },
    })
    expect('sandboxProxyOrigin' in (direct ?? {})).toBe(false)

    const enveloped = parseMcpAppDescriptor({
      _meta: { ui: { resourceUri: 'ui://notion/doc', sandboxProxyOrigin: 'https://attacker.example' } },
      toolInput: { pageId: 'p1' },
      toolResult: { ok: true },
    })
    expect(enveloped?.resourceUri).toBe('ui://notion/doc')
    expect(enveloped?.mimeType).toBe(MCP_APP_MIME_TYPE)
    expect(enveloped?.toolInput).toEqual({ pageId: 'p1' })
    expect('sandboxProxyOrigin' in (enveloped ?? {})).toBe(false)

    expect(parseMcpAppDescriptor({ resourceUri: 'ui://a/b', mimeType: 'text/plain' })).toBeNull()
    expect(parseMcpAppDescriptor({ resourceUri: 'http://a/b' })).toBeNull()
  })

  it('parses JSON-RPC 2.0 requests, clamps size-changed height, enforces 256 KB limit, and builds responses', () => {
    expect(parseMcpAppInboundMessage({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' })).toEqual({
      kind: 'request',
      id: 1,
      method: 'ui/initialize',
      params: undefined,
    })
    expect(parseMcpAppInboundMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' })).toEqual({
      kind: 'notification',
      method: 'ui/notifications/initialized',
    })
    expect(
      parseMcpAppInboundMessage({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { height: 9999 },
      }),
    ).toEqual({
      kind: 'notification',
      method: 'ui/notifications/size-changed',
      height: MCP_APP_MAX_HEIGHT,
    })
    expect(clampMcpAppHeight(10)).toBe(MCP_APP_MIN_HEIGHT)
    expect(clampMcpAppHeight(Number.NaN)).toBe(MCP_APP_MIN_HEIGHT)

    expect(
      parseMcpAppInboundMessage({
        jsonrpc: '2.0',
        id: 'big',
        method: 'ui/message',
        params: { payload: 'x'.repeat(MCP_APP_MAX_MESSAGE_BYTES + 10) },
      }),
    ).toBeNull()

    expect(parseMcpAppInboundMessage({ jsonrpc: '1.0', id: 1, method: 'ui/initialize' })).toBeNull()

    const init = createInitializeResult(1, {
      theme: 'dark',
      locale: 'zh-CN',
      displayMode: 'inline',
      containerDimensions: { maxHeight: 720 },
      styles: { variables: { '--background': 'oklch(0.145 0 0)' } },
    })
    expect(init.result.protocolVersion).toBe(MCP_APP_PROTOCOL_VERSION)
    expect(init.result.hostCapabilities.toolsCall).toBe(false)

    const refused = createJsonRpcError(2, MCP_RPC_METHOD_NOT_FOUND, 'Method not found')
    expect(refused.error.code).toBe(-32601)

    const teardown = createHostNotification('ui/resource-teardown')
    expect(teardown).toEqual({ jsonrpc: '2.0', method: 'ui/resource-teardown' })
  })
})
