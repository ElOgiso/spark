import { IntegrationManifest } from './integrationManifest';
import { ServiceRegistry } from './serviceRegistry';
import { ServiceHealthMonitor } from './serviceHealthMonitor';

export class IntegrationManager {
  private static instance: IntegrationManager;

  static getInstance(): IntegrationManager {
    if (!IntegrationManager.instance) {
      IntegrationManager.instance = new IntegrationManager();
    }
    return IntegrationManager.instance;
  }

  installIntegration(manifest: IntegrationManifest): void {
    // A manifest is descriptive data, never credential or execution authority.
    const { apiKey: _discard, endpoint: _endpoint, ...description } = manifest;
    if (!description.id || !description.provider || !Array.isArray(description.capabilities)) return;
    ServiceRegistry.getInstance().registerService({
      id: description.id,
      provider: description.provider,
      category: description.category,
      type: description.type,
      version: description.version,
      capabilities: [...description.capabilities],
      executionStrategy: description.executionStrategy,
      fallbackPolicy: { ...description.fallbackPolicy },
      permissions: { read: false, write: false, execute: false, destructive: false },
    });
    ServiceHealthMonitor.getInstance().clearObservation(manifest.id);
  }

  uninstallIntegration(id: string): void {
    ServiceRegistry.getInstance().unregisterService(id);
    ServiceHealthMonitor.getInstance().clearObservation(id);
  }

  /** A registered manifest or public provider catalog can never grant owner-scoped tool access. */
  getToolAvailability(_request: { integrationId: string; tool: string; ownerId?: string; workspaceId?: string }): { status: "unverified"; executionAllowed: false; reason: string } {
    return { status: "unverified", executionAllowed: false, reason: "No verified owner-scoped tool adapter or authorization receipt is available in this registry." };
  }

  enableIntegration(id: string): void {
    ServiceHealthMonitor.getInstance().setEnabled(id, true);
  }

  disableIntegration(id: string): void {
    ServiceHealthMonitor.getInstance().setEnabled(id, false);
  }
}
