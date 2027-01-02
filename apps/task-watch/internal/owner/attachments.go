package owner

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"

	"github.com/google/uuid"
)

const binaryFile = "application/octet-stream"

var mp4Brands = regexp.MustCompile("^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$")

func attachmentDir(db string) string {
	return filepath.Join(filepath.Dir(db), "attachments", filepath.Base(db))
}
func validFileID(id string) bool { return len(id) == 36 && uuid.Validate(id) == nil }
func validMedia(header []byte, size int64, media string) bool {
	if media == binaryFile {
		return size <= 256<<20
	}
	if strings.HasPrefix(media, "video/") {
		if size > 20<<20 {
			return false
		}
		if len(header) >= 16 && string(header[4:8]) == "ftyp" {
			n := int64(binary.BigEndian.Uint32(header))
			brand := string(header[8:12])
			return n >= 16 && n <= size && (media == "video/quicktime" && brand == "qt  " || media == "video/mp4" && mp4Brands.MatchString(brand))
		}
		return media == "video/webm" && bytes.HasPrefix(header, []byte{26, 69, 223, 163}) && bytes.Contains(header[4:], []byte{66, 130, 132, 119, 101, 98, 109})
	}
	if size > 5<<20 {
		return false
	}
	switch media {
	case "image/png":
		return bytes.HasPrefix(header, []byte{137, 80, 78, 71, 13, 10, 26, 10})
	case "image/jpeg":
		return bytes.HasPrefix(header, []byte{255, 216, 255})
	case "image/gif":
		return bytes.HasPrefix(header, []byte("GIF87a")) || bytes.HasPrefix(header, []byte("GIF89a"))
	case "image/webp":
		return len(header) >= 12 && string(header[:4]) == "RIFF" && string(header[8:12]) == "WEBP"
	}
	return false
}

// Check and serve the same open inode. Hash in bounded chunks, including on
// range requests, so a damaged stored file is never partially disclosed.
func checkedFile(dir, name, media string, size int64, digest string) (*os.File, string) {
	f, err := os.OpenFile(filepath.Join(dir, name), os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, ""
	}
	ok := false
	defer func() {
		if !ok {
			f.Close()
		}
	}()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Size() != size || size < 0 || size > 256<<20 {
		return nil, ""
	}
	header := make([]byte, min(4096, size))
	if _, err = f.ReadAt(header, 0); err != nil || !validMedia(header, size, media) {
		return nil, ""
	}
	hash := sha256.New()
	if n, err := io.Copy(hash, io.LimitReader(f, size+1)); err != nil || n != size {
		return nil, ""
	}
	got := hex.EncodeToString(hash.Sum(nil))
	if digest != "" && digest != got {
		return nil, ""
	}
	ok = true
	return f, got
}
func (o *Owner) publishFile(m object) object {
	dir := attachmentDir(o.file)
	task, name, media, size := str(m["taskId"]), str(m["name"]), str(m["mediaType"]), num(m["size"])
	require(isStagedFile(name), "Invalid attachment stage")
	policy := obj(m["policy"])
	file, hash := checkedFile(dir, name, media, size, "")
	require(file != nil, "Invalid stored attachment")
	defer file.Close()
	row := o.one("SELECT id,media_type mediaType,size,expired_at expiredAt FROM attachments WHERE task_id=? AND digest=?", task, hash)
	id := uuid.NewString()
	if row != nil {
		require(row["mediaType"] == media, "This content was already attached with a different media type")
		id = str(row["id"])
		require(validFileID(id), "Invalid attachment ID")
		if row["expiredAt"] == nil {
			if good, _ := checkedFile(dir, id, media, size, hash); good != nil {
				good.Close()
				o.exec("UPDATE attachments SET unused_since=NULL WHERE id=?", id)
				return object{"id": id, "mediaType": media, "size": size, "taskId": task, "digest": hash}
			}
		}
	}
	// Count every file, including this upload, orphaned stages and the old inode.
	entries, err := os.ReadDir(dir)
	check(err)
	var used int64
	for _, e := range entries {
		st, err := e.Info()
		check(err)
		used += st.Size()
	}
	require(used <= num(policy["maxBytes"]), "Attachment storage is full. Free space or increase ATTACHMENT_MAX_BYTES, then retry.")
	var fs syscall.Statfs_t
	check(syscall.Statfs(dir, &fs))
	require(int64(fs.Bavail)*int64(fs.Bsize) >= num(policy["minFreeBytes"]), "Not enough disk space for attachments. Free disk space, then retry.")
	check(file.Sync())
	check(os.Rename(filepath.Join(dir, name), filepath.Join(dir, id)))
	parent, err := os.Open(dir)
	check(err)
	defer parent.Close()
	check(parent.Sync())
	if row == nil {
		o.exec("INSERT INTO attachments(id,task_id,media_type,size,digest) VALUES(?,?,?,?,?)", id, task, media, size, hash)
	} else {
		o.exec("UPDATE attachments SET size=?,unused_since=NULL,expired_at=NULL WHERE id=?", size, id)
	}
	return object{"id": id, "mediaType": media, "size": size, "taskId": task, "digest": hash, "created": row == nil}
}
func isStagedFile(name string) bool {
	return len(name) == 77 && validFileID(name[:36]) && name[36] == '.' && validFileID(name[37:73]) && name[73:] == ".tmp"
}
func (o *Owner) pruneFiles(policy object, now int64) {
	require(len(o.pending) == 0, "Cannot prune inside a transaction")
	retention, grace := num(policy["retentionMs"]), num(policy["unusedGraceMs"])
	o.atomic(func() any {
		refs := map[string]object{}
		for _, row := range o.files(object{"kind": "inventory"}).([]object) {
			if row["expiredAt"] != nil {
				continue
			}
			id, task := str(row["id"]), str(row["taskId"])
			if refs[task] == nil {
				refs[task] = o.files(object{"kind": "references", "taskId": task}).(object)
			}
			ref := refs[task]
			pending, history := slices.Contains(ref["pending"].([]string), id), slices.Contains(ref["history"].([]string), id)
			var unused, expired any
			switch {
			case pending:
			case history:
				if retention > 0 && row["status"] == "archived" && now-num(row["updatedAt"]) >= retention {
					expired = now
				}
			case row["unusedSince"] == nil:
				unused = now
			case now-num(row["unusedSince"]) >= grace:
				o.exec("DELETE FROM attachments WHERE id=?", id)
				continue
			default:
				continue
			}
			if unused != row["unusedSince"] || expired != nil {
				o.exec("UPDATE attachments SET unused_since=?,expired_at=? WHERE id=?", unused, expired, id)
			}
		}
		return nil
	})
	// Commit tombstones before unlink. Re-read under the writer lock to avoid
	// sweeping a file restored by a concurrent explicit upload.
	o.atomic(func() any {
		dir := attachmentDir(o.file)
		entries, err := os.ReadDir(dir)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		check(err)
		retained := map[string]bool{}
		for _, row := range o.rows("SELECT id FROM attachments WHERE expired_at IS NULL") {
			retained[str(row["id"])] = true
		}
		for _, entry := range entries {
			name := entry.Name()
			if !retained[name] && (validFileID(name) || isStagedFile(name)) && !entry.IsDir() {
				if err := os.Remove(filepath.Join(dir, name)); !errors.Is(err, os.ErrNotExist) {
					check(err)
				}
			}
		}
		return nil
	})
}

var singleRange = regexp.MustCompile("^bytes=([0-9]*)-([0-9]*)$")

func byteRange(value string, size int64) (int64, int64, bool) {
	m := singleRange.FindStringSubmatch(value)
	if m == nil || size == 0 {
		return 0, 0, false
	}
	start, _ := strconv.ParseInt(m[1], 10, 64)
	end := size - 1
	if m[1] == "" {
		suffix, _ := strconv.ParseInt(m[2], 10, 64)
		start = max(0, size-suffix)
	} else if m[2] != "" {
		n, _ := strconv.ParseInt(m[2], 10, 64)
		end = min(end, n)
	}
	return start, end, start <= end
}
func (g *gateway) sendFile(w http.ResponseWriter, r *http.Request, id string, body []byte) {
	h := w.Header()
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	fail := func(status int, code, message string) {
		w.WriteHeader(status)
		w.Write(encodeSnapshot(object{"code": code, "error": message}))
	}
	var row object
	if json.Unmarshal(body, &row) != nil || row["mediaType"] == nil {
		fail(404, "not_found", "Attachment not found")
		return
	}
	if row["expiredAt"] != nil {
		fail(410, "gone", "Attachment expired under the archived conversation retention policy")
		return
	}
	media, size, hash := str(row["mediaType"]), num(row["size"]), str(row["digest"])
	file, _ := checkedFile(attachmentDir(g.file), id, media, size, hash)
	if file == nil || hash == "" {
		if file != nil {
			file.Close()
		}
		fail(404, "not_found", "Attachment unavailable")
		return
	}
	defer file.Close()
	h.Set("Content-Type", media)
	if media == binaryFile {
		h.Set("Content-Disposition", "attachment")
	}
	h.Set("Accept-Ranges", "bytes")
	status, start, count := 200, int64(0), size
	if value := strings.Join(r.Header.Values("Range"), ","); value != "" && r.Header.Get("If-Range") == "" {
		first, last, ok := byteRange(value, size)
		if !ok {
			h.Set("Content-Range", fmt.Sprintf("bytes */%d", size))
			w.WriteHeader(416)
			return
		}
		status, start, count = 206, first, last-first+1
		h.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", first, last, size))
	}
	h.Set("Content-Length", strconv.FormatInt(count, 10))
	w.WriteHeader(status)
	io.Copy(w, io.NewSectionReader(file, start, count))
}
