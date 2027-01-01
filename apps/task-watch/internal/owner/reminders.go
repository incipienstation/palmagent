package owner

import (
	"database/sql"
	"fmt"
	"net/http"
	"time"
)

// The one coordinator for this database waits until delivery is due. Re-arm
// only after delivery so the same unacknowledged row cannot spin a timer.
// The committed view remains authoritative across process replacement.
func (g *gateway) waitForReminder(w http.ResponseWriter, r *http.Request) {
	changes, off := g.owner.reminders.Subscribe("deadline")
	defer off()
	for {
		var next sql.NullInt64
		if err := g.db.QueryRowContext(r.Context(), "SELECT min(due_at) FROM pinky_active_reminders").Scan(&next); err != nil {
			http.Error(w, "{}", 503)
			return
		}
		var tick <-chan time.Time
		var timer *time.Timer
		if next.Valid {
			delay := time.Until(time.UnixMilli(next.Int64))
			if delay <= 0 {
				fmt.Fprint(w, "{}")
				return
			}
			timer = time.NewTimer(delay)
			tick = timer.C
		}
		select {
		case <-r.Context().Done():
			if timer != nil {
				timer.Stop()
			}
			return
		case <-changes:
			if timer != nil {
				timer.Stop()
			}
		case <-tick:
		}
	}
}
