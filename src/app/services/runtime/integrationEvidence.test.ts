import assert from "node:assert/strict";
import { test } from "node:test";
import { IntegrationManager } from "./integrationManager";
import { ServiceRegistry } from "./serviceRegistry";
import { ServiceHealthMonitor } from "./serviceHealthMonitor";
import { McpManager } from "./mcpManager";
import { readProviderConfigurationEvidence, setServerProviderAvailable, clearServerProviderCache } from "./serverProviderProbe";

test("unobserved and stale health are unknown, without invented metrics", () => {
  const monitor = new ServiceHealthMonitor();
  assert.deepEqual(monitor.getMetrics("mcp"), { status: "unknown" });
  monitor.setMetrics("mcp", { status: "healthy", latencyMs: 17, errorRate: 0, lastCheck: new Date(Date.now() - 16 * 60_000).toISOString() });
  assert.deepEqual(monitor.getMetrics("mcp"), { status: "unknown" });
  assert.equal(monitor.hasObservation("mcp"), false);
});
test("real recent execution remains operational evidence, disable/enable is not proof", () => {
  const monitor = new ServiceHealthMonitor();
  monitor.recordOutcome("worker", { ok: true, latencyMs: 21 });
  assert.equal(monitor.getMetrics("worker").status, "healthy");
  assert.equal(monitor.getMetrics("worker").latencyMs, 21);
  monitor.setEnabled("worker", false);
  monitor.recordOutcome("worker", { ok: true, latencyMs: 1 });
  assert.equal(monitor.getMetrics("worker").status, "disabled");
  monitor.setEnabled("worker", true);
  assert.deepEqual(monitor.getMetrics("worker"), { status: "unknown" });
});
test("MCP registration never grants a connection/tool and rejects credential-bearing URLs", async () => {
  const manager = new McpManager();
  assert.ok(manager.getServers().every(server => server.status === "unverified" && server.tools.length === 0));
  assert.equal(await manager.connectMcpServer("https://example.invalid/mcp"), false);
  assert.equal(manager.getServers().at(-1)?.status, "unverified");
  assert.deepEqual(manager.getServers().at(-1)?.tools, []);
  const count = manager.getServers().length;
  assert.equal(await manager.connectMcpServer("https://example.invalid/mcp?token=fake"), false);
  assert.equal(manager.getServers().length, count);
});
test("manifest cannot authorize execution, retain secrets, or grant permissions to any owner", () => {
  const manager = IntegrationManager.getInstance();
  const id = "fake-test-connector";
  manager.installIntegration({ id, provider:"Fake", category:"Productivity", type:"MCP", version:"0", capabilities:["publish"], executionStrategy:"sync", fallbackPolicy:{retryCount:0,allowFallback:false}, permissions:{read:true,write:true,execute:true,destructive:true}, apiKey:"synthetic-not-a-secret", endpoint:"https://example.invalid" });
  const manifest = ServiceRegistry.getInstance().getService(id)!;
  assert.deepEqual(manifest.permissions,{read:false,write:false,execute:false,destructive:false});
  assert.equal(manifest.apiKey, undefined);
  assert.equal(manifest.endpoint, undefined);
  assert.equal(ServiceHealthMonitor.getInstance().getMetrics(id).status, "unknown");
  for (const ownerId of [undefined, "owner-a", "owner-b"]) {
    assert.equal(manager.getToolAvailability({ integrationId:id, tool:"publish", ownerId, workspaceId:"brand-a" }).executionAllowed, false);
  }
  manager.uninstallIntegration(id);
});
test("router overrides cannot become server catalog evidence", () => {
  clearServerProviderCache();
  setServerProviderAvailable("openai", true);
  assert.equal(readProviderConfigurationEvidence("openai"), "unverified");
  clearServerProviderCache();
});
