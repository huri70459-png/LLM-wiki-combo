#!/usr/bin/env python3
"""Double-fork daemon to start the Next.js dev server detached from the
Bash tool's process tree, so it survives after the Bash command returns.

The classic Unix daemon pattern:
  1. fork -> parent exits (child is orphaned, reparented to subreaper/PID 1)
  2. setsid -> child becomes session leader
  3. fork again -> second child cannot acquire a controlling terminal
  4. exec the dev server

The result: the dev server's parent becomes PID 1 (tini, a subreaper),
so it is NOT killed when the Bash tool's process group / cgroup slice
is torn down at command end.
"""
import os
import sys
import time

PROJECT = "/home/z/my-project"
LOG = "/home/z/my-project/dev.log"

# Step 1: first fork
pid = os.fork()
if pid > 0:
    # parent exits immediately
    sys.stdout.write(f"[daemon] parent exited, child pid {pid}\n")
    sys.stdout.flush()
    sys.exit(0)

# Step 2: child becomes session leader
os.setsid()

# Step 3: second fork (so the process can never reacquire a controlling tty)
pid = os.fork()
if pid > 0:
    # first child exits
    sys.exit(0)

# Step 4: grandchild is now the daemon. Redirect stdio to the log file.
os.chdir(PROJECT)
os.umask(0)
# reopen stdio
log_fd = os.open(LOG, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644)
os.dup2(log_fd, 0)
os.dup2(log_fd, 1)
os.dup2(log_fd, 2)

# Set a memory cap to stay under the 4GB container limit
os.environ["NODE_OPTIONS"] = "--max-old-space-size=1024"

# Write a marker so we can confirm the daemon reached this point
sys.stdout.write(f"[daemon] starting dev server at {time.strftime('%H:%M:%S')}\n")
sys.stdout.flush()

# Step 5: exec the dev server (replaces the daemon process)
os.execv(
    os.path.join(PROJECT, "node_modules/.bin/next"),
    ["next", "dev", "-p", "3000", "--webpack"],
)
