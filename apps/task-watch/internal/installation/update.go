package installation

import "errors"

func (h host) record(status, reason string) error {
	_, err := h(frame{"op": "record", "status": status, "reason": reason})
	return err
}
func (h host) fail(reason string, cause error) (bool, error) {
	if err := h.record("failed", reason); err != nil {
		return false, err
	}
	_, err := h(frame{"op": "report", "message": cause.Error()})
	return false, err
}
func (h host) update(r request) (bool, error) {
	if !r.Resume {
		plan, err := h.facts("resolve", "eligible", "hasPlugins", "refresh", "keep")
		if err != nil {
			return false, err
		}
		if !plan["eligible"] {
			if r.Automatic {
				return true, h.record("deferred", "plugin-update-required")
			}
			if !plan["hasPlugins"] {
				return false, errors.New("Crossing a compatibility line requires --plugin-manifest for each participating installed plugin")
			}
		}
		if plan["refresh"] {
			if err = h.record("applying", "plugin-update"); err != nil {
				return false, err
			}
			if err = h.step("refreshPlugins"); err != nil {
				return h.fail("plugin-update-failed", err)
			}
		}
		if plan["keep"] && !r.RecoverApplication {
			if err = h.step("verifyCurrent"); err != nil {
				return false, err
			}
			reason := "already-current"
			if plan["refresh"] {
				reason = "plugins-updated"
			}
			return true, h.record("succeeded", reason)
		}
		if err = h.record("applying", "candidate-preparation"); err != nil {
			return false, err
		}
	}
	policy, err := h.facts("stage", "live", "rollback")
	if err != nil {
		if r.Resume {
			return false, err
		}
		return h.fail("candidate-preparation-failed", err)
	}
	changed, err := h.activate(r, policy["live"])
	if err == nil {
		return true, nil
	}
	if changed {
		restored := false
		if policy["rollback"] {
			restored, _ = h.flag("restore")
		}
		if _, e := h(frame{"op": "recoveryReceipt", "restored": restored}); e != nil {
			return false, e
		}
	}
	return h.fail("application-activation-failed", err)
}

// The boolean marks whether a failed activation might have changed the
// installation. Only a retained pair with explicit rollback support may restore.
func (h host) activate(r request, live bool) (bool, error) {
	if r.Resume && !live {
		return false, errors.New("Interrupted release pair no longer supports handoff")
	}
	reason := "application-activation"
	if live {
		reason = "handoff-activation"
		if err := h.step("openGateway"); err != nil {
			return false, err
		}
	}
	block, err := h.call("admission")
	if err != nil {
		return false, err
	}
	if block != nil {
		code, ok := block.(string)
		if !ok {
			return false, errors.New("invalid admission receipt")
		}
		return false, h.record("deferred", code)
	}
	if ok, e := h.flag("preferences"); e != nil {
		return false, e
	} else if !ok {
		return false, h.record("deferred", "settings-changed")
	}
	if err = h.step("prepareIntent"); err != nil {
		return false, err
	}
	if err = h.record("applying", reason); err != nil {
		return false, err
	}
	change := true
	if r.Resume {
		change, err = h.flag("needsSwitch")
		if err != nil {
			return true, err
		}
	}
	if change {
		if err = h.step("configure"); err != nil {
			return true, err
		}
		if err = h.step("restart"); err != nil {
			return true, err
		}
	}
	if err = h.step("verify"); err != nil {
		return true, err
	}
	if err = h.step("commit"); err != nil {
		return true, err
	}
	return true, h.record("succeeded", "application-and-executions-verified")
}
