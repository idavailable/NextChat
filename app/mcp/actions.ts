// MCP 已在此静态部署版本中停用，这里保留浏览器安全的空实现，
// 避免引入仅服务端可用的模块（静态导出不支持 Server Actions）。
import {
  DEFAULT_MCP_CONFIG,
  ListToolsResponse,
  McpConfigData,
  McpRequestMessage,
  ServerConfig,
  ServerStatusResponse,
} from "./types";

export async function getClientsStatus(): Promise<
  Record<string, ServerStatusResponse>
> {
  return {};
}

export async function getClientTools(
  clientId: string,
): Promise<ListToolsResponse | null> {
  return null;
}

export async function getAvailableClientsCount(): Promise<number> {
  return 0;
}

export async function getAllTools(): Promise<
  { clientId: string; tools: ListToolsResponse }[]
> {
  return [];
}

export async function initializeMcpSystem(): Promise<McpConfigData> {
  return DEFAULT_MCP_CONFIG;
}

export async function addMcpServer(
  clientId: string,
  config: ServerConfig,
): Promise<McpConfigData> {
  return DEFAULT_MCP_CONFIG;
}

export async function pauseMcpServer(clientId: string): Promise<McpConfigData> {
  return DEFAULT_MCP_CONFIG;
}

export async function resumeMcpServer(clientId: string): Promise<void> {}

export async function removeMcpServer(clientId: string): Promise<void> {}

export async function restartAllClients(): Promise<McpConfigData> {
  return DEFAULT_MCP_CONFIG;
}

export async function executeMcpAction(
  clientId: string,
  request: McpRequestMessage,
): Promise<string> {
  return "";
}

export async function getMcpConfigFromFile(): Promise<McpConfigData> {
  return DEFAULT_MCP_CONFIG;
}

export async function isMcpEnabled(): Promise<boolean> {
  return false;
}
