package change

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"modernc.org/sqlite"
)

// Committed waits for a file change then crosses SQLite's writer lock. A WAL
// notification can precede commit, including on retained hosts with no separate
// post-commit hint. Callers open their databases with _txlock=immediate. Only a
// busy writer warrants a retry. A broken watch or database retires the channel.
func Committed(ctx context.Context, db *sql.DB, events <-chan struct{}) bool {
	select {
	case <-ctx.Done():
		return false
	case _, ok := <-events:
		if !ok {
			return false
		}
	}
	for {
		tx, err := db.BeginTx(ctx, nil)
		if err == nil {
			return tx.Rollback() == nil
		}
		var e *sqlite.Error
		if !errors.As(err, &e) || e.Code()&255 != 5 {
			return false
		}
		select {
		case <-ctx.Done():
			return false
		case <-time.After(10 * time.Millisecond):
		}
	}
}
