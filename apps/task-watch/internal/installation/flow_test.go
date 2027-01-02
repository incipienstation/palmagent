package installation

import (
	"bytes"
	"strings"
	"testing"
)

func TestIncompletePolicyRequestHasNoEffects(t *testing.T) {
	for _, install := range []bool{true, false} {
		for _, input := range []string{"{}", "null", `{"force":true,"interactive":false}`, `{"automatic":true,"resume":false}`} {
			var effects bytes.Buffer
			if err := Run(install, strings.NewReader(input+"\n"), &effects); err == nil || effects.Len() != 0 {
				t.Fatalf("incomplete request %s started installation effects", input)
			}
		}
	}
}
