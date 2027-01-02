package execution

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	process "os/exec"
	"os/signal"
	"syscall"
	"time"
)

// Each direction admits one complete ACP message at a time. A blocked peer
// applies pipe backpressure instead of accumulating an unbounded queue.
func relayACP(dst io.Writer, src io.Reader) error {
	reader := bufio.NewScanner(src)
	reader.Buffer(make([]byte, 32768), 64<<20)
	for reader.Scan() {
		line := reader.Bytes()
		if !json.Valid(line) {
			return errors.New("invalid ACP message")
		}
		if _, err := dst.Write(append(line, 10)); err != nil {
			return err
		}
	}
	return reader.Err()
}

func ACP(argv []string) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	bridge := process.Command(argv[0], argv[1:]...)
	bridge.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL, Setpgid: true}
	input, err := bridge.StdinPipe()
	if err != nil {
		return err
	}
	output, err := bridge.StdoutPipe()
	if err != nil {
		return err
	}
	if err = bridge.Start(); err != nil {
		return errors.New("ACP bridge did not start")
	}
	sent, received := make(chan error, 1), make(chan error, 1)
	go func() { sent <- relayACP(input, os.Stdin); input.Close() }()
	go func() { received <- relayACP(os.Stdout, output) }()
	var result error
	select {
	case result = <-sent:
		// EOF is a half-close. Give a bridge processing the final request
		// a bounded chance to finish writing its response.
		if result == nil {
			select {
			case result = <-received:
			case <-ctx.Done():
			case <-time.After(time.Second):
			}
		}
	case result = <-received:
	case <-ctx.Done():
	}
	// The bridge owns a distinct process group. Terminate its provider children
	// even if the bridge has already closed stdout.
	group := -bridge.Process.Pid
	syscall.Kill(group, syscall.SIGTERM)
	done := make(chan error, 1)
	go func() { done <- bridge.Wait() }()
	select {
	case exit := <-done:
		if result == nil && ctx.Err() == nil {
			var e *process.ExitError
			if errors.As(exit, &e) && e.ExitCode() > 0 {
				result = exit
			}
		}
	case <-time.After(1500 * time.Millisecond):
		syscall.Kill(group, syscall.SIGKILL)
		<-done
	}
	syscall.Kill(group, syscall.SIGKILL)
	return result
}
