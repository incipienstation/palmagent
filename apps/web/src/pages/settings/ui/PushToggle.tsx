import { Pending } from "@/shared/ui/spinner";
import { useEffect, useId, useSyncExternalStore } from "react";

import { Bell } from "lucide-react";
import { SettingsSwitchRow } from "@/components/SettingsLayout";
import { getPushPreference, refreshPushPreference, setPushPreference, subscribePushPreference } from "../model/push-preference";

// Device notification preference; unsupported platforms do not show this row.
export function PushToggle() {
  const { status, checked, pending, requestingPermission } = useSyncExternalStore(subscribePushPreference, getPushPreference);
  const id = useId();

  useEffect(() => {
    void refreshPushPreference();
  }, []);

  if (status === "unsupported") return null;

  const description = requestingPermission ? "Waiting for permission…"
    : status === "denied" ? "Blocked in browser settings" : null;

  return (
    <SettingsSwitchRow icon={Bell} label="Push notifications" id={id}
      checked={checked} disabled={requestingPermission} onCheckedChange={setPushPreference}
      aria-busy={pending} description={description &&
        <span role="status">{requestingPermission ? <Pending>{description}</Pending> : description}</span>} />
  );
}
