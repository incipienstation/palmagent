"""Exercise the generated Go client against the real Rust listener and SQLite WAL."""

import base64
import json
from pathlib import Path
import select
import sqlite3
import subprocess
import sys
import tempfile
import time


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            raise


def check(runtime, client, directory):
    path = directory / "fixture.db"
    db = sqlite3.connect(path)
    db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE tasks(id TEXT PRIMARY KEY, origin TEXT);
        CREATE TABLE events(task_id TEXT, seq INTEGER, kind TEXT, ts INTEGER, payload_json TEXT);
        CREATE INDEX idx_events_task_seq ON events(task_id,seq);
        INSERT INTO tasks VALUES ('one',NULL), ('two',NULL), ('chat','pinky'), ('gap',NULL), ('large',NULL);
        INSERT INTO events VALUES ('two',1,'status',1,'{}'), ('chat',1,'status',1,'{}'),
            ('gap',2,'status',2,'{}'), ('large',1,'status',1,printf('%*s',4000000,''));
    """)
    payload = '{"text":"이벤트","n":1e999,"n":0}'

    def append(seq):
        db.execute("INSERT INTO events VALUES ('one',?,'assistant_text',?,?)", (seq, seq, payload))

    for seq in range(1, 301):
        append(seq)
    db.commit()
    server = [runtime, "task-stream", str(path), str(directory)]
    socket = directory / "tasks.sock"
    directory.chmod(0o755)
    assert subprocess.run(server, timeout=5, capture_output=True).returncode != 0
    assert not socket.exists()
    directory.chmod(0o700)
    run = subprocess.Popen(server)
    args = [client, "-dir", str(directory), "-task"]

    def watch(task, *flags, failure=None):
        result = subprocess.run([*args, task, *flags], capture_output=True, timeout=10)
        if failure:
            assert result.returncode and failure in result.stderr and not result.stdout, result
        else:
            assert result.returncode == 0, result.stderr
            return [json.loads(line) for line in result.stdout.splitlines()]

    try:
        deadline = time.monotonic() + 10
        while not socket.exists():
            assert run.poll() is None and time.monotonic() < deadline
            time.sleep(0.01)
        assert socket.stat().st_mode & 0o077 == 0
        append(301)
        replay = watch("one", "-payload")
        assert [event["seq"] for event in replay] == list(range(1, 301))
        assert all(base64.b64decode(event["payloadBase64"]) == payload.encode() for event in replay)
        assert watch("one", "-after", "300") == []
        watch("chat", failure=b"NotFound")
        watch("one", "-after", "301", failure=b"OutOfRange")
        watch("gap", failure=b"DataLoss")
        watch("large", failure=b"ResourceExhausted")

        follower = subprocess.Popen([*args, "one", "-after", "299", "-follow"], stdout=subprocess.PIPE, bufsize=0)
        try:
            def receive():
                assert select.select([follower.stdout], [], [], 5)[0], "follow timed out"
                row = json.loads(follower.stdout.readline())
                assert "payloadBase64" not in row
                return row["seq"]

            assert receive() == 300
            db.commit()
            assert receive() == 301
        finally:
            stop(follower)
        assert follower.returncode == 0
        append(302)
        db.commit()
        assert [event["seq"] for event in watch("one", "-after", "301")] == [302]
    finally:
        stop(run)
        db.close()
    assert run.returncode == 0 and not socket.exists()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        check(sys.argv[1], sys.argv[2], Path(directory))
