package schedule

import (
	"database/sql"
	"encoding/json"

	"github.com/google/uuid"
)

// The retained application serializes commands on the inherited application
// lease. It executes only the jobs included in a successful, matched reply.
type command struct {
	Op          string          `json:"op"`
	ID          string          `json:"id"`
	Run         int64           `json:"run"`
	Input       json.RawMessage `json:"input"`
	Startup     bool            `json:"startup"`
	TaskID      *string         `json:"taskId"`
	Note        *string         `json:"note"`
	IncludeNext bool            `json:"includeNext"`
	Phase       string          `json:"phase"`
	Prepared    *prepared       `json:"prepared"`
	Result      object          `json:"result"`
	Success     bool            `json:"success"`
}
type receipt struct {
	Value    any                `json:"value"`
	Error    *problem           `json:"error,omitempty"`
	Jobs     []object           `json:"jobs,omitempty"`
	Revision uint64             `json:"revision"`
	Active   int                `json:"active"`
	Retry    bool               `json:"retry"`
	Writes   []writeObservation `json:"writes,omitempty"`
}
type service struct {
	db         *sql.DB
	pending    map[int64]*pending
	revision   uint64
	now        int64
	updating   bool
	agentReady bool
	writes     []writeObservation
	retry      bool
}

func (s *service) apply(c command, now int64, updating bool) receipt {
	s.now, s.updating, s.writes, s.retry = now, updating, nil, false
	var reply receipt
	result, err := s.handle(c, &reply.Jobs)
	if err != nil {
		reply.Error = publicError(err)
	} else {
		reply.Value = result
	}
	reply.Active, reply.Revision, reply.Writes = len(s.pending), s.revision, s.writes
	reply.Retry = s.retry
	for _, p := range s.pending {
		if !p.busy && (p.prepared != nil || p.result != nil) {
			reply.Retry = true
		}
	}
	return reply
}
func (s *service) handle(c command, jobs *[]object) (any, error) {
	if c.Op == "startup" && s.pending == nil {
		if err := s.restore(); err != nil {
			return nil, err
		}
		return nil, s.skipMissed("script")
	}
	if s.pending == nil {
		return nil, unavailable
	}
	switch c.Op {
	case "tick", "complete":
		if c.Op == "complete" {
			s.complete(c)
		}
		s.reconcile(c.Op == "tick", jobs)
		return nil, nil
	case "agentTick":
		if c.Startup || !s.agentReady {
			if err := s.skipMissed("agent"); err != nil {
				return nil, err
			}
			s.agentReady = true
		} else if !s.updating {
			if err := s.eachDue("agent", false, func(r *routine) error { _, err := s.admitAgent(r, false); return err }); err != nil {
				return nil, err
			}
		}
		return s.firstDispatch()
	case "nextDispatch":
		return s.firstDispatch()
	case "settleDispatch":
		if err := s.settle(c); err != nil {
			return nil, err
		}
		s.revision++
		result := object{}
		// An unavailable lookahead cannot invalidate a committed receipt.
		if c.IncludeNext {
			if d, err := s.firstDispatch(); err == nil {
				result["next"] = d
			}
		}
		return result, nil
	case "list":
		list, err := s.reader().list()
		return object{"routines": list}, err
	case "create":
		r, err := s.create(c.Input)
		if err != nil {
			return nil, err
		}
		s.revision++
		return object{"routine": r}, nil
	}
	r, err := s.reader().get(c.ID)
	if err != nil {
		return nil, err
	}
	result := object{"routine": r}
	switch c.Op {
	case "get":
	case "update":
		if err = s.patch(r, c.Input); err != nil {
			return nil, err
		}
		s.revision++
	case "remove":
		if err = s.remove(r); err != nil {
			return nil, err
		}
		s.revision++
	case "run":
		if s.updating {
			return nil, unavailable
		}
		if r.Kind == "agent" {
			result["dispatch"], err = s.admitAgent(r, true)
		} else {
			err = s.fire(r, true, jobs)
		}
		if err != nil {
			return nil, err
		}
	case "stop":
		if r.Kind == "agent" {
			return nil, bad("Stop agent runs from their task")
		}
		for _, id := range s.ordered() {
			p := s.pending[id]
			if p.routine == r.ID && !p.stop {
				p.stop = true
				*jobs = append(*jobs, object{"kind": "stop", "id": id})
			}
		}
		return object{"pending": s.hasPending(r.ID)}, nil
	case "pending":
		result["pending"] = s.hasPending(r.ID)
	case "runs":
		rows, err := s.reader().runs(r.ID)
		return object{"runs": rows}, err
	default:
		return nil, bad("Unknown routine command")
	}
	return result, nil
}

func (s *service) eachDue(kind string, startup bool, run func(*routine) error) error {
	rows, err := s.db.Query("SELECT "+columns+enabled+"AND kind=? AND (next_run_at<=? OR (? AND next_run_at IS NULL)) ORDER BY created_at,rowid", kind, s.now, startup)
	if err != nil {
		return err
	}
	defer rows.Close()
	var due []*routine
	for rows.Next() {
		r, e := scanRoutine(rows)
		if e != nil {
			return e
		}
		due = append(due, r)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, r := range due {
		if err = run(r); err != nil {
			return err
		}
	}
	return nil
}
func (s *service) skipMissed(kind string) error {
	return s.eachDue(kind, true, func(r *routine) error {
		missed := r.Next != nil
		if err := r.advance(s.now); err != nil {
			return err
		}
		if !missed {
			return s.save(r, false)
		}
		reason := "missed_while_down"
		_, err := s.admit(r, "skipped", "missed while the server was down", &reason, nil)
		return err
	})
}

type agentTask struct {
	AccountID       string  `json:"accountId"`
	ClientRequestID string  `json:"clientRequestId"`
	RepoID          string  `json:"repoId"`
	Agent           string  `json:"agent"`
	Prompt          string  `json:"prompt"`
	Permission      string  `json:"permission"`
	Title           string  `json:"title"`
	Isolate         bool    `json:"isolate"`
	Model           *string `json:"model,omitempty"`
	Effort          *string `json:"effort,omitempty"`
}
type dispatch struct {
	ID   int64     `json:"id"`
	Task agentTask `json:"task"`
}

func (s *service) markRun(r *routine, manual bool) error {
	now := s.now
	r.Last = &now
	r.Updated = now
	if !manual {
		return r.advance(now)
	}
	return nil
}
func (s *service) admitAgent(r *routine, manual bool) (*dispatch, error) {
	if err := s.markRun(r, manual); err != nil {
		return nil, err
	}
	status := "fired"
	if manual {
		status = "manual"
	}
	title := value(optional(r.Title), "routine "+r.ID)
	task := agentTask{AccountID: "local-" + r.Agent, ClientRequestID: uuid.NewString(), RepoID: r.RepoID, Agent: r.Agent, Prompt: r.Prompt,
		Permission: r.Permission, Title: "⏱ " + title, Isolate: true, Model: r.Model, Effort: r.Effort}
	id, err := s.admit(r, status, "Awaiting Task dispatch", nil, &task)
	if err != nil {
		return nil, err
	}
	return &dispatch{ID: id, Task: task}, nil
}
