"""Compare the reference kernel's input channel and interrupt recovery in CI."""
from pathlib import Path
from queue import Empty
import os
import subprocess
import sys
import tempfile
import time

from jupyter_client import BlockingKernelClient
from jupyter_client.connect import write_connection_file


def receive(channel, parent, kind, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            message = channel.get_msg(timeout=1)
        except Empty:
            continue
        if message["parent_header"].get("msg_id") == parent and message["msg_type"] == kind:
            return message["content"]
    raise TimeoutError(kind)


def compare(client):
    command = client.execute('sentinel <- Sys.getpid(); reply <- readline(prompt="")', allow_stdin=True)
    request = receive(client.stdin_channel, command, "input_request")
    print("Ark requested input", repr(request["prompt"]), flush=True)
    client.input("after prompt")
    assert receive(client.shell_channel, command, "execute_reply")["status"] == "ok"
    command = client.execute('stopifnot(reply == "after prompt"); cat("computing\\n"); repeat {}')
    output = receive(client.iopub_channel, command, "stream")
    assert "computing" in output["text"], output
    client.control_channel.send(client.session.msg("interrupt_request"))
    result = receive(client.shell_channel, command, "execute_reply")
    print("Ark interrupted an unbounded loop, reply status", result["status"])
    command = client.execute('stopifnot(sentinel == Sys.getpid()); cat(as.character(getRversion()), sentinel, 6*7, "\\n")')
    output = receive(client.iopub_channel, command, "stream")
    assert receive(client.shell_channel, command, "execute_reply")["status"] == "ok"
    assert output["text"].strip().endswith("42"), output
    print("Ark recovered", output["text"].strip())


with tempfile.TemporaryDirectory() as directory:
    connection = str(Path(directory, "connection.json"))
    write_connection_file(connection, key=os.urandom(24).hex().encode())
    client = BlockingKernelClient(connection_file=connection)
    client.load_connection_file()
    with subprocess.Popen([sys.argv[1], "--connection_file", connection,
                           "--session-mode", "console", "--", "--vanilla", "--interactive"],
                          cwd=directory) as kernel:
        try:
            client.start_channels()
            client.wait_for_ready(timeout=45)
            compare(client)
        finally:
            client.stop_channels()
            if kernel.poll() is None:
                kernel.terminate()
                try:
                    kernel.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    kernel.kill()
