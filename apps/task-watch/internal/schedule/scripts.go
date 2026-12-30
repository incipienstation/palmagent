package schedule

import (
	"maps"
	"slices"
)

const scriptCapacity = 4

type prepared struct {
	CWD      string  `json:"cwd"`
	Worktree *string `json:"worktree"`
}
type pending struct {
	routine              string
	worktree             *string
	script               *scriptInput
	prepared             *prepared
	result               object
	busy, recorded, stop bool
}

// A recovered admission has no launch capability. Even an uncertain launch
// can only be inspected by its original run ID.
func (s *service) restore() error {
	rows, err := s.db.Query(`SELECT rr.id,rr.routine_id,json_extract(rr.result_json,'$.worktreePath')
 FROM routine_runs rr JOIN routines r ON r.id=rr.routine_id WHERE r.kind='script' AND rr.status='running'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	active := map[int64]*pending{}
	for rows.Next() {
		var id int64
		p := new(pending)
		if err = rows.Scan(&id, &p.routine, &p.worktree); err != nil {
			return err
		}
		active[id] = p
	}
	if err = rows.Err(); err != nil {
		return err
	}
	s.pending = active
	return nil
}
func (s *service) ordered() []int64 { return slices.Sorted(maps.Keys(s.pending)) }
func (s *service) hasPending(key string) bool {
	for _, p := range s.pending {
		if p.routine == key {
			return true
		}
	}
	return false
}
func (s *service) fire(r *routine, manual bool, jobs *[]object) error {
	full := s.hasPending(r.ID) || len(s.pending) >= scriptCapacity
	if full && manual {
		return conflict("A script is already running or all 4 script slots are busy")
	}
	var repo *repository
	status, note := "running", "scheduled"
	if manual {
		note = "manual"
	}
	if full {
		status, note = "skipped", "script already running or script capacity reached"
	} else {
		if r.Script == nil {
			return unavailable
		}
		var err error
		repo, err = s.repo(r.RepoID)
		if err != nil {
			return err
		}
	}
	if err := s.markRun(r, manual); err != nil {
		return err
	}
	id, err := s.admit(r, status, note, nil, nil)
	if err != nil || full {
		return err
	}
	p := &pending{routine: r.ID, script: r.Script}
	s.pending[id] = p
	if repo == nil {
		p.result = object{"status": "failed", "note": "Space no longer exists", "finishedAt": s.now}
	} else {
		p.busy = true
		*jobs = append(*jobs, object{"kind": "prepare", "id": id, "repo": repo, "worktreeId": "routine-" + unique()})
	}
	return nil
}

func (s *service) complete(c command) {
	p := s.pending[c.Run]
	if p == nil {
		return
	}
	switch c.Phase {
	case "prepared":
		if p.script == nil || p.prepared != nil || !p.busy {
			return
		}
		p.busy = false
		if c.Prepared != nil {
			p.prepared, p.worktree = c.Prepared, c.Prepared.Worktree
		} else {
			p.result = object{"status": "failed", "note": c.Note, "finishedAt": s.now}
		}
	case "launched":
		p.busy = false
	case "inspectionFailed":
		p.busy = false
		s.retry = true
	case "inspected":
		p.busy = false
		p.result = c.Result
	case "acknowledged":
		if c.Success {
			delete(s.pending, c.Run)
		} else {
			p.busy = false
		}
	case "stopped":
		if !c.Success {
			p.stop = false
		}
	}
}

func (s *service) reconcile(wake bool, jobs *[]object) {
	for _, id := range s.ordered() {
		p := s.pending[id]
		switch {
		case p.busy:
			continue
		case p.result != nil:
			// A failed acknowledgement is still pending. Retry it only on
			// the next wake, never recursively in its own completion.
			if p.recorded && !wake {
				continue
			}
			if !p.recorded {
				if err := s.finish(id, p.result); err != nil {
					continue
				}
				p.recorded = true
				s.revision++
			}
			p.busy = true
			*jobs = append(*jobs, object{"kind": "acknowledge", "id": id})
		case p.prepared != nil:
			result := object{"status": "running"}
			if p.worktree != nil {
				result["worktreePath"] = *p.worktree
			}
			if err := s.finish(id, result); err != nil {
				continue
			}
			*jobs = append(*jobs, object{"kind": "launch", "id": id, "routineId": p.routine, "cwd": p.prepared.CWD, "worktree": p.worktree, "script": p.script})
			p.prepared, p.script, p.busy = nil, nil, true
		case wake:
			p.busy = true
			*jobs = append(*jobs, object{"kind": "inspect", "id": id, "routineId": p.routine, "worktree": p.worktree})
		}
	}
	if wake && !s.updating {
		err := s.eachDue("script", false, func(r *routine) error {
			if e := s.fire(r, false, jobs); e != nil {
				s.retry = true
			}
			return nil
		})
		if err != nil {
			s.retry = true
		}
	}
}
