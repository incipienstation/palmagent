// Package schedule owns local calendar policy and the independent wakeup clock.
package schedule

import (
	"errors"
	"strconv"
	"strings"
	"time"
)

type cron struct {
	fields [5][60]bool
	either bool
}

func parse(expression string) (cron, error) {
	var c cron
	parts := strings.Fields(expression)
	if len(parts) != 5 {
		return c, errors.New("Cron must have five fields")
	}
	c.either = parts[2] != "*" && parts[4] != "*"
	number := func(s string) int {
		n, err := strconv.ParseUint(s, 10, 32)
		if err != nil {
			return -1
		}
		return int(n)
	}
	for i, part := range parts {
		lo, hi := []int{0, 0, 1, 1, 0}[i], []int{59, 23, 31, 12, 7}[i]
		for _, piece := range strings.Split(part, ",") {
			field, stride, stepped := strings.Cut(piece, "/")
			step := 1
			if stepped {
				step = number(stride)
				if step <= 0 {
					return c, errors.New("Invalid cron step")
				}
			}
			start, end := lo, hi
			if field != "*" {
				first, last, ranged := strings.Cut(field, "-")
				start = number(first)
				if ranged {
					end = number(last)
				} else if !stepped {
					end = start
				}
			}
			if start < lo || end > hi || start > end {
				return c, errors.New("Cron field is out of range")
			}
			for n := start; n <= end; n += step {
				c.fields[i][n] = true
			}
		}
	}
	if c.fields[4][7] {
		c.fields[4][0] = true
	}
	return c, nil
}

func civil(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), 0, 0, time.UTC)
}

// ECMAScript local setters choose the first instant in a fold and shift
// forward across a gap. Test both offsets bordering the requested day.
func local(wall time.Time, zone *time.Location) time.Time {
	var best time.Time
	for _, day := range []int{-1, 0, 1} {
		_, offset := wall.AddDate(0, 0, day).In(zone).Zone()
		candidate := wall.Add(-time.Duration(offset) * time.Second).In(zone)
		if !civil(candidate).Before(wall) && (best.IsZero() || candidate.Before(best)) {
			best = candidate
		}
	}
	return best
}

func next(expression string, from int64, zone *time.Location) (*int64, error) {
	c, err := parse(expression)
	if err != nil {
		return nil, err
	}
	start := time.UnixMilli(from).In(zone)
	limit := start.Add(400 * 24 * time.Hour)
	wall := civil(start).Add(time.Minute)
	for {
		t := local(wall, zone)
		if t.IsZero() {
			return nil, errors.New("Invalid schedule timestamp")
		}
		if !t.Before(limit) {
			return nil, nil
		}
		wall = civil(t)
		dom, dow := c.fields[2][t.Day()], c.fields[4][t.Weekday()]
		day := dom && dow || c.either && (dom || dow)
		switch {
		case !day || !c.fields[3][t.Month()]:
			wall = wall.Truncate(24 * time.Hour).Add(24 * time.Hour)
		case !c.fields[1][t.Hour()]:
			wall = wall.Truncate(time.Hour).Add(time.Hour)
		case !c.fields[0][t.Minute()]:
			wall = wall.Add(time.Minute)
		default:
			ms := t.UnixMilli()
			return &ms, nil
		}
	}
}
