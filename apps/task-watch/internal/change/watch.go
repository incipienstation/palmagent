// Package change provides coalesced wakeups for readers of external SQLite
// commits. Only the next SQLite snapshot determines visibility and ordering.
package change

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

// Watch registers synchronously before the initial snapshot. Closing the file
// stops the reader. Lost watches close the channel so consumers can fail closed.
func Watch(path string) (*os.File, <-chan struct{}, error) {
	base := filepath.Base(path)
	return Directory(filepath.Dir(path), func(name string, mask uint32) (bool, bool) {
		return name == base || name == base+"-wal" || name == base+"-journal", name == base && mask&(unix.IN_DELETE|unix.IN_MOVED_FROM|unix.IN_MOVED_TO) != 0
	})
}

func Directory(dir string, filter func(string, uint32) (bool, bool)) (*os.File, <-chan struct{}, error) {
	fd, err := unix.InotifyInit1(unix.IN_CLOEXEC | unix.IN_NONBLOCK)
	if err != nil {
		return nil, nil, err
	}
	file := os.NewFile(uintptr(fd), "sqlite-changes")
	_, err = unix.InotifyAddWatch(fd, dir, unix.IN_MODIFY|unix.IN_CLOSE_WRITE|unix.IN_CREATE|unix.IN_MOVED_TO|unix.IN_MOVED_FROM|unix.IN_DELETE|unix.IN_DELETE_SELF|unix.IN_MOVE_SELF)
	if err != nil {
		file.Close()
		return nil, nil, err
	}
	out := make(chan struct{}, 1)
	go func() {
		defer close(out)
		var buf [16384]byte
		for {
			n, err := file.Read(buf[:])
			if err != nil {
				return
			}
			for b := buf[:n]; len(b) >= unix.SizeofInotifyEvent; {
				mask := binary.NativeEndian.Uint32(b[4:])
				end := unix.SizeofInotifyEvent + int(binary.NativeEndian.Uint32(b[12:]))
				if end > len(b) || mask&(unix.IN_IGNORED|unix.IN_Q_OVERFLOW|unix.IN_DELETE_SELF|unix.IN_MOVE_SELF) != 0 {
					return
				}
				name := string(bytes.TrimRight(b[unix.SizeofInotifyEvent:end], "\x00"))
				b = b[end:]
				notify, lost := filter(name, mask)
				if lost {
					return
				}
				if notify {
					select {
					case out <- struct{}{}:
					default:
					}
				}
			}
		}
	}()
	return file, out, nil
}
