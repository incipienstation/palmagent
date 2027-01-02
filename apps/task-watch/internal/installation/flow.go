// Package installation drives an installation through the release's private
// host-effect pipe. No host environment, credentials or provider inputs need
// to be copied into the state machine.
package installation

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
)

type frame map[string]any
type host func(frame) (any, error)

func (h host) call(op string) (any, error) { return h(frame{"op": op}) }
func (h host) step(op string) error        { _, err := h.call(op); return err }
func (h host) flag(op string) (bool, error) {
	value, err := h.call(op)
	if err != nil {
		return false, err
	}
	flag, ok := value.(bool)
	if !ok {
		return false, errors.New("invalid installation receipt: " + op)
	}
	return flag, nil
}
func (h host) facts(op string, fields ...string) (map[string]bool, error) {
	value, err := h.call(op)
	if err != nil {
		return nil, err
	}
	data, _ := value.(map[string]any)
	flags := map[string]bool{}
	for _, key := range fields {
		v, ok := data[key].(bool)
		if !ok {
			return nil, errors.New("missing installation fact: " + key)
		}
		flags[key] = v
	}
	return flags, nil
}

type request struct {
	Resume, Automatic, RecoverApplication bool
	DryRun, Interactive, Force            bool
}

func Run(install bool, in io.Reader, out io.Writer) error {
	reader := bufio.NewReaderSize(in, 65536)
	encoder := json.NewEncoder(out)
	receive := func(value any) error {
		line, err := reader.ReadSlice(10)
		if err != nil {
			return errors.New("incomplete installation response")
		}
		return json.Unmarshal(line, value)
	}
	var fields map[string]any
	if err := receive(&fields); err != nil {
		return err
	}
	var req request
	required := map[string]*bool{"resume": &req.Resume, "automatic": &req.Automatic, "recoverApplication": &req.RecoverApplication}
	if install {
		required = map[string]*bool{"dryRun": &req.DryRun, "interactive": &req.Interactive, "force": &req.Force}
	}
	for key, dest := range required {
		flag, ok := fields[key].(bool)
		if !ok {
			return errors.New("missing installation flag: " + key)
		}
		*dest = flag
	}
	var h host = func(effect frame) (any, error) {
		if err := encoder.Encode(effect); err != nil {
			return nil, err
		}
		var reply map[string]any
		if err := receive(&reply); err != nil {
			return nil, err
		}
		if message, ok := reply["error"].(string); ok {
			return nil, errors.New(message)
		}
		value, ok := reply["value"]
		if !ok {
			return nil, errors.New("missing host receipt")
		}
		return value, nil
	}
	var done bool
	var err error
	if install {
		done, err = h.install(req)
	} else {
		done, err = h.update(req)
	}
	if err != nil {
		return encoder.Encode(frame{"error": err.Error()})
	}
	return encoder.Encode(frame{"done": done})
}

func (h host) install(r request) (bool, error) {
	if !r.DryRun {
		if err := h.step("identity"); err != nil {
			return false, err
		}
	}
	if exists, err := h.flag("installed"); err != nil {
		return false, err
	} else if exists {
		return h.flag("setup")
	}
	if passed, err := h.flag("preflight"); err != nil {
		return false, err
	} else if !passed && !r.Force {
		return false, h.step("blocked")
	}
	config, err := h.facts("resolve", "user", "daemon")
	if err != nil {
		return false, err
	}
	if config["daemon"] {
		if err = h.step("bootstrapSupported"); err != nil {
			return false, err
		}
	}
	if err = h.step("describe"); err != nil {
		return false, err
	}
	if !r.DryRun && r.Interactive {
		if ok, e := h.flag("confirm"); e != nil || !ok {
			return false, e
		}
	}
	if config["user"] {
		if err = h.step("prepareUser"); err != nil {
			return false, err
		}
	}
	if r.DryRun {
		if err = h.step("preview"); err != nil {
			return false, err
		}
	} else {
		if err = h.step("retain"); err != nil {
			return false, err
		}
		if config["user"] {
			if err = h.step("isolation"); err != nil {
				return false, err
			}
		}
		if err = h.step("save"); err != nil {
			return false, err
		}
	}
	if err = h.step("configure"); err != nil {
		return false, err
	}
	if !r.DryRun {
		if config["daemon"] {
			if err = h.step("bootstrap"); err != nil {
				return false, err
			}
		}
		if err = h.step("start"); err != nil {
			return false, err
		}
		if healthy, e := h.flag("health"); e != nil || !healthy {
			return false, e
		}
		if !config["daemon"] {
			if err = h.step("retireTimer"); err != nil {
				return false, err
			}
		}
		if automatic, e := h.flag("automatic"); e != nil {
			return false, e
		} else if automatic {
			if err = h.step("enableTimer"); err != nil {
				return false, err
			}
		}
		if err = h.step("signIn"); err != nil {
			return false, err
		}
	}
	return true, h.step("complete")
}
