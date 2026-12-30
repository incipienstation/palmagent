// Package wire serves private request/reply pipes inherited from a single
// release-matched parent. Each request has exactly one receipt.
package wire

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
)

type Reply struct {
	OK    bool   `json:"ok"`
	Value any    `json:"value"`
	Error string `json:"error,omitempty"`
	Code  string `json:"code,omitempty"`
}

func Serve[T any](in io.Reader, out io.Writer, handle func([]byte) T) error {
	r := bufio.NewReader(in)
	for {
		line, err := r.ReadBytes('\n')
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		data, err := json.Marshal(handle(line))
		if err != nil {
			return err
		}
		if len(data) > 1<<32-1 {
			return errors.New("oversized receipt")
		}
		if err = binary.Write(out, binary.BigEndian, uint32(len(data))); err != nil {
			return err
		}
		if _, err = out.Write(data); err != nil {
			return err
		}
	}
}
