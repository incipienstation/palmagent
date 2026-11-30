import { z } from "zod";
import { lstatSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { TelemetryChoiceSchema, type ClientDevice, type TelemetryChoice, type TelemetryStatus } from "@palmagent/shared/telemetry";
import { writePrivateFileAtomic } from "../../../../platform/filesystem/private-files.js";
import type { TelemetrySettings } from "../../application/ports/inbound/settings.js";

const LegacyOptOutSchema = TelemetryChoiceSchema.extend({ schemaVersion: z.union([z.literal(1), z.literal(2)]), enabled: z.literal(false) });

/** Separate file protects this choice from retained older config.json writers. */
export function readTelemetryChoice(path: string): TelemetryChoice | undefined {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 4096) return undefined;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    // Preserve a prior opt-out. A prior opt-in needs the client-device disclosure.
    const legacyOff = LegacyOptOutSchema.safeParse(value);
    return legacyOff.success ? { ...legacyOff.data, schemaVersion: 3 } : TelemetryChoiceSchema.parse(value);
  } catch { return undefined; } // Missing/corrupt/unsupported preferences always stop optional collection.
}
export function telemetrySettings(path: string, changed: () => void, available: boolean, recordClient: (device: ClientDevice) => void): TelemetrySettings {
  const status = (): TelemetryStatus => {
    const choice = readTelemetryChoice(path);
    return { enabled: choice?.enabled ?? true, pendingDisclosure: !choice, available, ...(available && choice?.enabled && { clientDeviceReporting: true as const }) };
  };
  return {
    status, recordClient,
    change(enabled) {
      writePrivateFileAtomic(path, JSON.stringify({ schemaVersion: 3, enabled, disclosed: true, revision: randomUUID() }) + "\n");
      changed();
      return status();
    },
  };
}
