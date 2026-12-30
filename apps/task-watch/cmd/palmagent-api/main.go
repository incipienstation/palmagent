// Command palmagent-api owns the Task transaction and its post-commit streams.
package main

import (
	"encoding/json"
	"log"
	"os"
	"strconv"

	"palmagent/task-watch/internal/execution"
	"palmagent/task-watch/internal/owner"
	"palmagent/task-watch/internal/schedule"
)

// Release builds set these through the linker.
var version, sourceCommit string

func main() {
	if len(os.Args) == 4 && os.Args[1] == "execution-journal" {
		if err := execution.Run(os.Args[2], os.Args[3]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 6 && os.Args[1] == "routine-scheduler" {
		fd, err := strconv.Atoi(os.Args[5])
		if err != nil || fd < 3 {
			log.Fatal("expected application lease")
		}
		lease := os.NewFile(uintptr(fd), "owner.lock")
		defer lease.Close()
		if err := schedule.Run(os.Args[2], os.Args[3], os.Args[4], lease); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && (os.Args[1] == "--version" || os.Args[1] == "version") {
		if err := json.NewEncoder(os.Stdout).Encode(map[string]string{"version": version, "sourceCommit": sourceCommit}); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) < 3 || len(os.Args) > 4 || os.Args[1] != "task-command" {
		log.Fatal("expected task-command <database> [socket-directory]")
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	lease := os.NewFile(3, "runtime.lock")
	defer lease.Close()
	app, err := owner.Open(os.Args[2], lease, os.Stdin, os.Stdout)
	if err != nil {
		return err
	}
	defer app.Close()
	if len(os.Args) == 4 {
		closeHTTP, err := app.Listen(os.Args[2], os.Args[3])
		if err != nil {
			return err
		}
		defer closeHTTP()
	}
	return app.Run()
}
