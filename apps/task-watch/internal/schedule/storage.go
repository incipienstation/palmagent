package schedule

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type object = map[string]any
type repository struct {
	Path string `json:"path"`
	Base string `json:"base"`
	VCS  string `json:"vcs"`
}
type writeObservation struct {
	Micros  int64 `json:"micros"`
	Success bool  `json:"success"`
}

// Report only elapsed storage time and outcome to the application's
// consent-scoped aggregate. Errors and row contents stay out of telemetry.
func (s *service) write(change func(*sql.Tx) error) (err error) {
	start := time.Now()
	defer func() { s.writes = append(s.writes, writeObservation{time.Since(start).Microseconds(), err == nil}) }()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = change(tx); err != nil {
		return err
	}
	return tx.Commit()
}
func changed(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return unavailable
	}
	return nil
}

const columns = "id,repo_id,kind,script_json,agent,title,prompt,permission,model,effort,preset,schedule,enabled,last_run_at,next_run_at,created_at,updated_at"

func scanRoutine(row interface{ Scan(...any) error }) (*routine, error) {
	r := new(routine)
	var raw *string
	err := row.Scan(&r.ID, &r.RepoID, &r.Kind, &raw, &r.Agent, &r.Title, &r.Prompt, &r.Permission, &r.Model, &r.Effort, &r.Preset, &r.Schedule, &r.Enabled, &r.Last, &r.Next, &r.Created, &r.Updated)
	if err != nil {
		return nil, err
	}
	if raw != nil {
		script := &scriptInput{Timeout: 300}
		if err = json.Unmarshal([]byte(*raw), script); err != nil {
			return nil, err
		}
		r.Script = script
	}
	return r, nil
}

// Query the coordinator's authorized snapshot without queueing a command
// behind script admission. Both the private and public reads use these rows.
type querySource interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}
type projection struct {
	ctx context.Context
	db  querySource
}

func Read(ctx context.Context, conn querySource, op, id string) (object, error) {
	p := projection{ctx, conn}
	if op == "routines" {
		rows, err := p.list()
		return object{"routines": rows}, err
	}
	r, err := p.get(id)
	if err != nil {
		return nil, err
	}
	if op == "runs" {
		rows, err := p.runs(r.ID)
		return object{"runs": rows}, err
	}
	if op == "routine" {
		return object{"routine": r}, nil
	}
	return nil, bad("Unknown routine projection")
}
func (s *service) reader() projection { return projection{context.Background(), s.db} }
func (s projection) list() ([]*routine, error) {
	rows, err := s.db.QueryContext(s.ctx, "SELECT "+columns+" FROM routines ORDER BY created_at,rowid")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []*routine{}
	for rows.Next() {
		r, err := scanRoutine(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}
func (s projection) get(id string) (*routine, error) {
	r, err := scanRoutine(s.db.QueryRowContext(s.ctx, "SELECT "+columns+" FROM routines WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, missing(id)
	}
	return r, err
}
func (s *service) repo(id string) (*repository, error) {
	var repo repository
	err := s.db.QueryRow("SELECT path,default_base_ref,vcs FROM repos WHERE id=?", id).Scan(&repo.Path, &repo.Base, &repo.VCS)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &repo, err
}
func save(tx *sql.Tx, r *routine, create bool) error {
	var script any
	if r.Script != nil {
		b, err := json.Marshal(r.Script)
		if err != nil {
			return err
		}
		script = string(b)
	}
	q := `UPDATE routines SET repo_id=?2,kind=?3,script_json=?4,agent=?5,title=?6,prompt=?7,permission=?8,
 model=?9,effort=?10,preset=?11,schedule=?12,enabled=?13,last_run_at=?14,next_run_at=?15,
 created_at=?16,updated_at=?17 WHERE id=?1 AND kind=?3`
	if create {
		q = "INSERT INTO routines(" + columns + ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
	}
	return changed(tx.Exec(q, r.ID, r.RepoID, r.Kind, script, r.Agent, r.Title, r.Prompt, r.Permission, r.Model, r.Effort, r.Preset, r.Schedule, r.Enabled, r.Last, r.Next, r.Created, r.Updated))
}
func (s *service) save(r *routine, create bool) error {
	return s.write(func(tx *sql.Tx) error { return save(tx, r, create) })
}
func (s *service) remove(r *routine) error {
	if s.hasPending(r.ID) {
		return conflict("Wait for the running script before deleting this routine")
	}
	return s.write(func(tx *sql.Tx) error {
		var pending, running bool
		err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM routine_runs WHERE routine_id=?1 AND dispatch_json IS NOT NULL),
 EXISTS(SELECT 1 FROM routine_runs WHERE routine_id=?1 AND status='running')`, r.ID).Scan(&pending, &running)
		if err != nil {
			return err
		}
		if pending {
			return conflict("Wait for Task dispatch before deleting this routine")
		}
		if running {
			return conflict("Wait for the running script before deleting this routine")
		}
		if err = changed(tx.Exec("DELETE FROM routines WHERE id=?", r.ID)); err != nil {
			return err
		}
		_, err = tx.Exec("DELETE FROM routine_runs WHERE routine_id=?", r.ID)
		return err
	})
}
func (s projection) runs(id string) ([]object, error) {
	rows, err := s.db.QueryContext(s.ctx, `SELECT id,fired_at,status,note,task_id,result_json FROM routine_runs
 WHERE routine_id=? ORDER BY fired_at DESC,id DESC LIMIT 20`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	history := []object{}
	for rows.Next() {
		var run, at int64
		var status string
		var note, task, details *string
		if err = rows.Scan(&run, &at, &status, &note, &task, &details); err != nil {
			return nil, err
		}
		entry := object{}
		if details != nil {
			if err = json.Unmarshal([]byte(*details), &entry); err != nil || entry == nil {
				return nil, unavailable
			}
			delete(entry, "note")
			delete(entry, "taskId")
		}
		entry["id"], entry["routineId"], entry["firedAt"], entry["status"] = run, id, at, status
		if task != nil {
			entry["taskId"] = *task
		}
		if note != nil {
			entry["note"] = *note
		}
		history = append(history, entry)
	}
	return history, rows.Err()
}

// A cadence update and its immutable admission are one transaction. No job
// descriptor or Task dispatch may leave this process before the commit.
func (s *service) admit(r *routine, status, note string, reason *string, task *agentTask) (int64, error) {
	var id int64
	err := s.write(func(tx *sql.Tx) error {
		if err := save(tx, r, false); err != nil {
			return err
		}
		var details, request any
		if reason != nil {
			raw, err := json.Marshal(object{"reason": *reason})
			if err != nil {
				return err
			}
			details = string(raw)
		}
		if task != nil {
			raw, err := json.Marshal(task)
			if err != nil {
				return err
			}
			request = string(raw)
		}
		return tx.QueryRow(`INSERT INTO routine_runs(routine_id,fired_at,status,task_id,note,result_json,dispatch_json)
 VALUES (?,?,?,NULL,?,?,?) RETURNING id`, r.ID, r.Updated, status, note, details, request).Scan(&id)
	})
	if err == nil {
		s.revision++
	}
	return id, err
}
func (s *service) firstDispatch() (*dispatch, error) {
	var out dispatch
	var raw string
	err := s.db.QueryRow("SELECT id,dispatch_json FROM routine_runs WHERE dispatch_json IS NOT NULL ORDER BY id LIMIT 1").Scan(&out.ID, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal([]byte(raw), &out.Task); err != nil {
		return nil, err
	}
	if out.Task.ClientRequestID == "" || out.Task.RepoID == "" || out.Task.Agent == "" || out.Task.Permission == "" || out.Task.Prompt == "" {
		return nil, unavailable
	}
	// v1 admissions predate the explicit account field. They always use
	// the local provider profile, even after a Space changes its default.
	out.Task.AccountID = "local-" + out.Task.Agent
	return &out, nil
}
func (s *service) settle(c command) error {
	if (c.TaskID == nil) == (c.Note == nil) {
		return bad("Expected one Task dispatch outcome")
	}
	return s.write(func(tx *sql.Tx) error {
		// A late duplicate never overwrites the first receipt. A wrong Task ID
		// leaves the original request pending for recovery.
		var expected string
		var committed bool
		err := tx.QueryRow(`SELECT 't_' || json_extract(r.dispatch_json,'$.clientRequestId'),
 EXISTS(SELECT 1 FROM tasks t WHERE t.id='t_' || json_extract(r.dispatch_json,'$.clientRequestId')
 AND t.repo_id=json_extract(r.dispatch_json,'$.repoId') AND t.agent=json_extract(r.dispatch_json,'$.agent')
 AND t.prompt=json_extract(r.dispatch_json,'$.prompt') AND t.origin IS NULL)
 FROM routine_runs r WHERE r.id=? AND r.dispatch_json IS NOT NULL`, c.Run).Scan(&expected, &committed)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if c.TaskID != nil && (*c.TaskID != expected || !committed) {
			return unavailable
		}
		// Creation may have committed before its adapter lost the reply.
		// Resolve the original admission against the Task in this transaction.
		if committed {
			c.TaskID, c.Note = &expected, nil
		}
		return changed(tx.Exec("UPDATE routine_runs SET task_id=?,note=?,dispatch_json=NULL WHERE id=? AND dispatch_json IS NOT NULL", c.TaskID, c.Note, c.Run))
	})
}
func (s *service) finish(id int64, result object) error {
	status, ok := result["status"].(string)
	if !ok || status == "" {
		return unavailable
	}
	raw, err := json.Marshal(result)
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		return changed(tx.Exec(`UPDATE routine_runs SET status=?,note=?,result_json=?
 WHERE id=? AND status='running' AND routine_id IN (SELECT id FROM routines WHERE kind='script')`, status, result["note"], string(raw), id))
	})
}
