package execution

import (
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
)

// Keep the v1 launch file readable by retained hosts through an update.
// No prompt, file bytes or provider settings are needed to retry a launch.
type descriptor struct {
	Protocol  int    `json:"protocol"`
	ID        string `json:"id"`
	Directory string `json:"directory"`
	Node      string `json:"node"`
	Release   string `json:"release"`
}

func (d descriptor) publish() error {
	file, err := os.CreateTemp(d.Directory, ".launch-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	err = json.NewEncoder(file).Encode(d)
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(file.Name(), filepath.Join(d.Directory, d.ID+".json")); err != nil {
		return err
	}
	dir, err := os.Open(d.Directory)
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Sync()
}

// Admission commits before host I/O. On an uncertain launch, keep the same
// durable starting record. The host claim remains the only authority to run.
func (j *Journal) launches(limit int64) any {
	require(limit > 0, "Invalid execution limit")
	j.run(request{Op: "admit", Limit: limit})
	rows, err := j.db.Query("SELECT id,protocol,node,release FROM executions WHERE state='starting' AND pid IS NULL ORDER BY rowid")
	check(err)
	defer rows.Close()
	attempts := map[string]time.Time{}
	var pending []descriptor
	for rows.Next() {
		d := descriptor{Directory: j.directory}
		check(rows.Scan(&d.ID, &d.Protocol, &d.Node, &d.Release))
		last := j.attempts[d.ID]
		attempts[d.ID] = last
		if time.Since(last) >= 5*time.Second {
			pending = append(pending, d)
		}
	}
	check(rows.Err())
	check(rows.Close())
	j.attempts = attempts
	ready := []string{}
	for _, d := range pending {
		// A malformed reservation cannot name a file outside the private
		// execution directory or prevent an unrelated valid launch.
		if len(d.ID) != 36 || uuid.Validate(d.ID) != nil || d.Protocol != 1 || d.Release == "" || d.Node == "" {
			continue
		}
		j.attempts[d.ID] = time.Now()
		if err := d.publish(); err == nil {
			ready = append(ready, d.ID)
		}
	}
	return map[string]any{"ready": ready, "pending": len(attempts) > 0}
}
