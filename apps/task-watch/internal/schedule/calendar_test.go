package schedule

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
	"time"
)

func TestLocalCalendar(t *testing.T) {
	raw, err := os.ReadFile("testdata/calendar.json")
	if err != nil {
		t.Fatal(err)
	}
	var suites []struct {
		Timezone string
		Cases    []struct {
			Schedule string
			From     int64
			Next     *int64
		}
	}
	if err = json.Unmarshal(raw, &suites); err != nil {
		t.Fatal(err)
	}
	for _, suite := range suites {
		zone, err := time.LoadLocation(suite.Timezone)
		if err != nil {
			t.Fatal(err)
		}
		for _, tc := range suite.Cases {
			got, err := next(tc.Schedule, tc.From, zone)
			if err != nil || !reflect.DeepEqual(got, tc.Next) {
				t.Errorf("%s %q from %d: mismatch %v", zone, tc.Schedule, tc.From, err)
			}
		}
	}
	for _, invalid := range []string{"", "*/0 * * * *", "1, * * * *", "-1 * * * *", "1-60 * * * *", "1 * * * 8"} {
		if _, err := parse(invalid); err == nil {
			t.Errorf("accepted %q", invalid)
		}
	}
}
