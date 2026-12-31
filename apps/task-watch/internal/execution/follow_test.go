package execution

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestBusyJournalProgressRequiresFileChangesAndPreservesFinalBarrier(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := signals{pending: make(chan struct{}, 1)}
		changes := make(chan struct{})
		defer close(changes)
		barrier := s.withProgress(t.Context(), changes)
		changes <- struct{}{}
		<-barrier // Simulate a coordinator waiting on the writer lock.
		changes <- struct{}{}
		synctest.Wait()
		time.Sleep(time.Second)
		if len(s.pending) != 0 {
			t.Fatal("read scheduled without a new file change")
		}
		changes <- struct{}{}
		synctest.Wait()
		if len(s.pending) != 1 || len(barrier) != 1 {
			t.Fatal("missing progress hint or trailing commit barrier")
		}
		<-s.pending
		changes <- struct{}{}
		synctest.Wait()
		if len(s.pending) != 0 {
			t.Fatal("unbounded progress hints")
		}
	})
}
