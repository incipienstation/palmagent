import type { ClientDevice, TelemetryStatus } from "@palmagent/shared/telemetry";
export interface TelemetrySettings {
  recordClient(device: ClientDevice): void;
  status(): TelemetryStatus;
  change(enabled: boolean): TelemetryStatus;
}
