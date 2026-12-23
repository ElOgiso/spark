export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  type: "github" | "notion" | "supabase" | "figma" | "custom";
  status: "connected" | "disconnected" | "connecting" | "unverified";
  tools: string[];
}

export class McpManager {
  private static instance: McpManager;
  private servers: Map<string, McpServerConfig> = new Map();

  constructor() {
    this.registerDefaultProviders();
  }

  static getInstance(): McpManager {
    if (!McpManager.instance) {
      McpManager.instance = new McpManager();
    }
    return McpManager.instance;
  }

  private registerDefaultProviders() {
    const defaults: McpServerConfig[] = [
      { id: "github", name: "GitHub MCP Server", url: "https://api.github.com/mcp", type: "github", status: "unverified", tools: [] },
      { id: "notion", name: "Notion Brain MCP", url: "https://api.notion.com/v1/mcp", type: "notion", status: "unverified", tools: [] },
      { id: "supabase", name: "Supabase DB MCP", url: "https://api.supabase.com/mcp", type: "supabase", status: "unverified", tools: [] },
      { id: "figma", name: "Figma Assets MCP", url: "https://api.figma.com/v1/mcp", type: "figma", status: "unverified", tools: [] },
    ];

    defaults.forEach((s) => this.servers.set(s.id, s));
  }

  getServers(): McpServerConfig[] {
    return Array.from(this.servers.values(), server => ({ ...server, tools: [...server.tools] }));
  }

  async connectMcpServer(url: string, type: McpServerConfig["type"] = "custom"): Promise<boolean> {
    // Do not retain embedded credentials or an arbitrary URL with query tokens.
    let safeUrl: URL;
    try { safeUrl = new URL(url); } catch { return false; }
    if (safeUrl.protocol !== "https:" || safeUrl.username || safeUrl.password || safeUrl.search || safeUrl.hash) return false;
    const id = `mcp-${Date.now()}-${this.servers.size}`;
    const newServer: McpServerConfig = {
      id,
      name: `MCP Server (${type})`,
      url: safeUrl.toString(),
      type,
      status: "unverified",
      tools: [],
    };
    this.servers.set(id, newServer);
    // Registration alone cannot prove a server handshake, authentication or tool execution.
    return false;
  }
}
