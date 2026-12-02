#!/usr/bin/env python3
"""check_launcher.py: command-line test of the companion launcher (src/launcher/marvin_open.py + .sh).

PURPOSE
    Checks the launcher of MARVIN stage D (package WP3):
    list files, exit statuses, the Bash wrapper, the WSL path handling, the browser opening, and the web
    server's routes and safety rules. Prints one line per check ("PASS <what>" or "FAIL <what>"; "SKIP
    <what>" for a check this platform cannot run, not counted) and as the LAST line exactly
        cli_launcher: <n> checks, <f> failed
    Exit status 0 only when no check failed, else 1.

DATA
    Synthetic files only: random bytes (seeded, so every run writes the same bytes) under made-up names in
    a new temporary folder (tempfile), removed at the end unless --keep-temp is given. No real scan is
    read. The page served in the test is a tiny synthetic HTML file, not the real app. No browser starts:
    the server runs with --no-browser, and the --browser check uses a tiny stand-in program.

WHAT IT CHECKS
    unit level (the module is imported; no socket):
        windows_drive_path_to_wsl and wsl_path_to_windows (any platform), clean_path_text (quotes,
        file:/// addresses), resolve_path_text in WSL mode, path_comparison_key and is_inside_folder
        (whole folder names; case ignored below /mnt/<letter>/ under WSL only), the hint for a Windows
        drive that WSL does not mount, parse_byte_range, ordered_input_sources, find_page (default name,
        newest marvin*.html, an old-name mni_displaypad*.html not taken, none), the CSV and text list readers (header / no header / quoted
        fields with commas / comments / empty lines / UTF-16), respond() called directly with a dict of
        headers (the way src/serve.py may use it), and the private redirect page (folder mode 700, file
        mode 600, removed again).
    command line (subprocesses with --dry-run, so no server starts):
        .txt and .csv lists with relative paths, ~ (HOME is pointed at a synthetic home folder), quotes;
        command-line order across PATHs and --list; a missing file gives status 2; --skip-missing opens
        the rest; no page gives 2 and the newest fallback page is named; a --root that is not a folder
        gives 2.
    Bash wrapper: arguments with spaces arrive whole; the exit status (0 and 2) passes through; it works
        through a symbolic link; --help shows the wrapper's text and the Python help.
    server (a subprocess with --no-browser on a free port; only that process is stopped at the end):
        wrong / missing key -> 403; wrong / missing Host -> 403; POST, PUT, HEAD -> 405; path outside the
        roots, ".." escapes and a symbolic link inside a root that points outside -> 403; /api/ping and
        /api/list content; listed files and a 3 MiB file byte for byte (SHA-256); byte ranges (206 with
        the exact bytes and Content-Range; 416 past the end); /api/stat answers; /api/path below a root;
        no folder listing; no cross-origin (CORS) header; clean stop on SIGTERM; the key printed once.
    browser command: --browser CMD runs CMD with the address appended (a stand-in program records it).
    install and updates (fake home folders; a test web server on 127.0.0.1 plays the GitHub releases):
        version_tuple / is_newer_version (1.10 > 1.9; bad texts refused); automatic_check_wanted (off with
        --png, --dry-run, --no-update-check, MARVIN_NO_UPDATE_CHECK=1, without a terminal, without
        update_check.json, with "check_for_updates": false; at most once a day); the 7 file names and the
        version agree in marvin_open.py, make_release.py, install_marvin.sh and CITATION.cff;
        make_release.py (three files, two builds byte-identical, exactly the 7 files in the archive, the
        checksum in marvin_update.json, a full output folder refused); install_marvin.sh (--dry-run writes
        nothing; the copy in ~/.local/share/marvin with modes 755/644, the link, update_check.json; a
        second run keeps "false"; --no-update-check; a folder with other files refused; link only for its
        own folder; --uninstall); `marvin --update` (refused outside a copy, 404, no, wrong SHA-256,
        unexpected archive entry, wrong version inside, yes, already newest); the automatic check in a
        pseudo-terminal (silent on 404, once a day, no / not asked again, yes restarts the new program
        with the same arguments, no request in the quiet cases); the archive reached through two
        GitHub-like redirects to another host name; own_copy_wanted (each of its conditions false on
        its own) and own_copy_problem; a home whose `marvin` links into a read-only shared folder (no
        copy without a terminal, with --dry-run, --no-update-check, MARVIN_NO_UPDATE_CHECK=1, or when
        the folder is writable; on a terminal the first start makes the own copy with no question,
        moves the link, names the old target, then the copy asks its one update question and yes
        starts the new program; ~/.bashrc and the shared folder unchanged; no second install;
        `marvin --update` through the link makes the copy first), a member who never installed (the
        shared installer's copy is byte-identical; the newer release is offered), a failed install (one
        line, opens from the shared folder), and a link into the source tree (no copy).

USAGE
    python3 src/check_launcher.py
    python3 src/check_launcher.py --python /path/to/python3.8      # run the launcher with another Python
    python3 src/check_launcher.py --keep-temp                      # keep the synthetic folder to inspect

INPUTS / OUTPUTS
    Inputs: src/launcher/marvin_open.py, marvin_open.sh and install_marvin.sh, src/make_release.py,
    CITATION.cff and marvin.html at the top of the repository (found from this file's folder).
    Outputs: the PASS / FAIL lines on standard output; nothing written outside the temporary folder.
    Network: only 127.0.0.1 (the launcher's server and the test release server); nothing leaves the computer.
DEPENDENCIES
    Python 3.8+ standard library; bash for the wrapper, installer and update checks (skipped when bash is
    missing); pseudo-terminals (the `pty` module, Linux and macOS) for the automatic update checks.
"""

# =====================================================================================================
# SECTION 0. Imports (standard library only)
# =====================================================================================================

# `argparse` builds this script's --help and options.
import argparse

# `contextlib.redirect_stderr` sends what a function prints to stderr into a text buffer instead, so the
# test can read the launcher's problem messages (the drive hint check).
import contextlib

# `hashlib.sha256` gives a fingerprint of bytes; equal fingerprints = equal bytes.
import hashlib

# `http.client` sends HTTP requests with full control over the headers (a wrong Host, no Host, ...),
# which urllib.request does not allow.
import http.client

# `http.server` provides the small web server that plays the part of the GitHub releases (section 8).
import http.server

# `importlib.util` loads the launcher file as a module from its path (it is not an installed package).
import importlib.util

# `io.StringIO` is a text buffer in memory that behaves like an open text file.
import io

# `json` reads the server's JSON answers.
import json

# `os` and `os.path` for files, links and environment variables.
import os

# `pathlib.Path.as_uri` writes file:/// addresses for the /api/stat check.
import pathlib

# `random.Random(seed)` makes the same "random" bytes on every run (reproducible synthetic data).
import random

# `re` finds the printed address and the numbered file lines in the launcher's output; each pattern is
# explained where it is used.
import re

# `select.select` waits until a pseudo-terminal has output to read (section 8).
import select

# `shlex.quote` quotes a word for a POSIX shell command text (the --browser check).
import shlex

# `shutil.which` tells whether bash exists; `shutil.copy2` copies the program for the no-page check.
import shutil

# `stat.S_IMODE` keeps the permission bits of a file mode (the redirect page check).
import stat

# `subprocess` runs the launcher and the wrapper as separate programs.
import subprocess

# `tarfile` opens the release archive that make_release.py writes, to list its entries (section 8).
import tarfile

# `sys` for sys.executable (this Python), sys.exit and the output streams.
import sys

# `tempfile` makes the private temporary folder for the synthetic files.
import tempfile

# `threading` reads the server's output in the background so that its output pipe never fills up.
import threading

# `time` waits for the server to print its address (time.sleep, time.monotonic).
import time

# `urllib.parse.quote` %XX-escapes the path values in the test requests, as the page's
# encodeURIComponent does.
import urllib.parse

# Type hints only (documentation): Dict[k, v] = dictionary, List[x] = list, Optional[x] = x or None,
# Tuple[a, b] = a pair. Python does not enforce them.
from typing import Dict, List, Optional, Tuple

# `pty` makes pseudo-terminals (Linux, macOS), so the automatic update check sees a terminal (section 8).
# On Windows the module does not exist: `pty = None` then, and those checks are skipped.
try:
    import pty
except ImportError:
    pty = None


# =====================================================================================================
# SECTION 1. Constants and the PASS / FAIL counter
# =====================================================================================================

# The folder of this script (src/): `__file__` is this file's path, abspath makes it absolute, dirname
# keeps the folder part.
HERE = os.path.dirname(os.path.abspath(__file__))
# The launcher's folder and its two files below src/.
LAUNCHER_FOLDER = os.path.join(HERE, "launcher")
LAUNCHER_PROGRAM = os.path.join(LAUNCHER_FOLDER, "marvin_open.py")
LAUNCHER_WRAPPER = os.path.join(LAUNCHER_FOLDER, "marvin_open.sh")

# The loopback address the server listens on.
LOOPBACK = "127.0.0.1"

# The seed of the synthetic bytes (any fixed number; this one is the date the test was written).
DATA_SEED = 20261113

# Seconds to wait for a subprocess to finish, and for the server to print its address.
SUBPROCESS_TIMEOUT_SECONDS = 60
SERVER_START_TIMEOUT_SECONDS = 20

# The counters, changed only by check(). A dictionary is used instead of `global` variables so that
# check() can change them without the `global` keyword (changing a dictionary's entries is allowed
# from inside a function; rebinding a module-level name is not, without `global`).
COUNTS = {"checks": 0, "failed": 0}


def check(condition: bool, text: str) -> None:
    """Count one check and print "PASS <text>" or "FAIL <text>"."""
    # One more check.
    COUNTS["checks"] = COUNTS["checks"] + 1
    # The condition holds: PASS. flush=True writes the line at once (also into a pipe).
    if condition:
        print(f"PASS {text}", flush=True)
    # It does not: count the failure and print FAIL.
    else:
        COUNTS["failed"] = COUNTS["failed"] + 1
        print(f"FAIL {text}", flush=True)


def skip(text: str) -> None:
    """Print "SKIP <text>" for a check this platform cannot run (not counted)."""
    # Only printed; COUNTS does not change.
    print(f"SKIP {text}", flush=True)


# =====================================================================================================
# SECTION 2. Helpers: the module, synthetic files, subprocesses, HTTP requests
# =====================================================================================================


def load_launcher_module():
    """Import src/launcher/marvin_open.py as a module named "marvin_open" and return it.

    `spec_from_file_location(name, path)` describes how to load the file; `module_from_spec` makes an
    empty module object; `spec.loader.exec_module(module)` runs the file's code inside it (its
    `if __name__ == "__main__"` block does not run, because the module's name is not "__main__").
    DEBUG CHECK: the returned module has the attributes respond, LauncherState, parse_byte_range, ...
    """
    # `sys.dont_write_bytecode = True` stops Python from writing a compiled copy of the imported file
    # into src/launcher/__pycache__/, so the test leaves nothing behind in the repository.
    sys.dont_write_bytecode = True
    # The loading recipe for the file.
    spec = importlib.util.spec_from_file_location("marvin_open", LAUNCHER_PROGRAM)
    # An empty module object.
    module = importlib.util.module_from_spec(spec)
    # Run the file's code inside the module (defines its functions and classes).
    spec.loader.exec_module(module)
    # The loaded module.
    return module


def synthetic_bytes(byte_count: int, seed_offset: int) -> bytes:
    """Return byte_count reproducible pseudo-random bytes (different for each seed_offset).

    `getrandbits(k)` returns a k-bit random integer; `.to_bytes(n, "little")` writes it as n bytes.
    This is fast even for megabytes and works on Python 3.8 (random.randbytes needs 3.9).
    Example: synthetic_bytes(4, 1) gives the same 4 bytes on every run.
    """
    # A private generator with its own seed (the global `random` state is not touched).
    generator = random.Random(DATA_SEED + seed_offset)
    # getrandbits(0) is not allowed on every Python version, so an empty file is handled first.
    if byte_count == 0:
        return b""
    # 8 bits per byte.
    return generator.getrandbits(8 * byte_count).to_bytes(byte_count, "little")


def write_file(path: str, content: bytes) -> str:
    """Write bytes to path (folders are created), return the path."""
    # `exist_ok=True`: no error when the folder exists already.
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # mode="wb": write bytes, replacing the file (only files inside the new temporary folder are written).
    with open(path, mode="wb") as output_file:
        # Write the bytes.
        output_file.write(content)
    # The path, so that callers can store it in one line.
    return path


def write_text(path: str, text: str, encoding: str = "utf-8") -> str:
    """Write text to path in the given encoding, with the line ends exactly as given."""
    # Create the folders.
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # newline="" writes the text's line ends unchanged (no "\\r\\n" translation on Windows).
    with open(path, mode="w", encoding=encoding, newline="") as output_file:
        # Write the text.
        output_file.write(text)
    # The path.
    return path


def sha256_of(content: bytes) -> str:
    """Return the SHA-256 fingerprint of bytes as 64 hexadecimal characters."""
    # `.hexdigest()` gives the fingerprint as text.
    return hashlib.sha256(content).hexdigest()


def run_command(command: List[str], environment: Dict[str, str]) -> Tuple[int, str]:
    """Run a command, wait for it, return (exit status, standard output + standard error as text)."""
    # stdout=PIPE collects the output; stderr=STDOUT puts the error stream into the same text, in order;
    # stdin=DEVNULL: the program reads nothing; timeout: a hanging program raises TimeoutExpired.
    completed = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               stdin=subprocess.DEVNULL, env=environment,
                               timeout=SUBPROCESS_TIMEOUT_SECONDS)
    # errors="replace": never fail on unexpected bytes in the output.
    output_text = completed.stdout.decode("utf-8", errors="replace")
    # DEBUG CHECK: print(output_text) shows what the launcher printed.
    return completed.returncode, output_text


def printed_file_list(output_text: str) -> List[str]:
    """Return the numbered file lines of the launcher's summary ("  1. /path") as a list of paths.

    The pattern `^  (\\d+)\\. (.*)$`, piece by piece: `^` start of a line; two spaces; `(\\d+)` one or more
    digits (group 1, the number); `\\.` a literal dot; a space; `(.*)` the rest of the line (group 2, the
    path, spaces included); `$` end of the line. re.MULTILINE makes ^ and $ work at every line.
    """
    # The paths found, in printed order.
    paths = []
    # `re.finditer` yields one match object per matching line. The r"..." (raw string) keeps each
    # backslash as written, so `\d` reaches the pattern unchanged.
    for match in re.finditer(r"^  (\d+)\. (.*)$", output_text, flags=re.MULTILINE):
        # Group 2 = the path.
        paths.append(match.group(2))
    # DEBUG CHECK: paths has one entry per opened file.
    return paths


def http_request(port: int, method: str, target: str, host: Optional[str] = "default",
                 extra_headers: Optional[Dict[str, str]] = None) -> Tuple[int, Dict[str, str], bytes]:
    """Send one request to the test server and return (status, headers with lower-case names, body).

    host="default" sends "127.0.0.1:<port>"; another text sends that Host; None sends no Host at all.
    """
    # A connection to the server (opened at the first request); timeout in seconds.
    connection = http.client.HTTPConnection(LOOPBACK, port, timeout=15)
    # `try ... finally`: the connection is closed whatever happens.
    try:
        # putrequest(..., skip_host=True) stops http.client from adding its own Host header, so the test
        # decides what Host is sent (or none); skip_accept_encoding: no "Accept-Encoding" header either.
        connection.putrequest(method, target, skip_host=True, skip_accept_encoding=True)
        # The usual Host.
        if host == "default":
            connection.putheader("Host", f"{LOOPBACK}:{port}")
        # A chosen Host (None = no Host header at all).
        elif host is not None:
            connection.putheader("Host", host)
        # Extra headers such as Range.
        if extra_headers is not None:
            # One header per (name, value) pair.
            for header_name, header_value in extra_headers.items():
                connection.putheader(header_name, header_value)
        # End the headers and send the request.
        connection.endheaders()
        # Read the status line and headers.
        response = connection.getresponse()
        # The body; a HEAD answer has none, and read() then returns b"".
        body = response.read()
        # The headers with lower-case names, for lookups that ignore case.
        headers = {}
        # `getheaders()` gives (name, value) pairs.
        for header_name, header_value in response.getheaders():
            headers[header_name.lower()] = header_value
        # DEBUG CHECK: status is an int such as 200; body is bytes.
        return response.status, headers, body
    finally:
        # Close the connection.
        connection.close()


def api_target(route: str, key: str, parameters: Dict[str, str]) -> str:
    """Build "/api/<route>?<name>=<value>&...&key=<key>" with every value %XX-escaped.

    `urllib.parse.quote(value, safe="")` escapes every character except letters, digits and "_.-~", the
    same as the page's encodeURIComponent for these synthetic paths ("/" becomes %2F, " " becomes %20).
    Example: api_target("stat", "k", {"p": "/a b"}) -> "/api/stat?p=%2Fa%20b&key=k".
    """
    # The "name=value" parts.
    parts = []
    # One part per parameter.
    for name, value in parameters.items():
        parts.append(f"{name}={urllib.parse.quote(value, safe='')}")
    # The key last.
    parts.append(f"key={key}")
    # "&" between the parts.
    return f"/api/{route}?" + "&".join(parts)


class ServerProcess:
    """The launcher running as a server subprocess, with its output collected by a background thread."""

    # `__init__` is the constructor: it runs when `ServerProcess(command, environment)` makes the object.
    def __init__(self, command: List[str], environment: Dict[str, str]) -> None:
        # `subprocess.Popen` starts the program and returns at once. text=True + bufsize=1 = line-buffered
        # text reading, so each printed line arrives as soon as it is written (the launcher flushes).
        self.process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        stdin=subprocess.DEVNULL, env=environment, text=True,
                                        encoding="utf-8", errors="replace", bufsize=1)
        # The lines read so far (appended by the reader thread).
        self.lines: List[str] = []
        # A thread that runs read_output; daemon=True: it never keeps this script alive at the end.
        self.reader = threading.Thread(target=self.read_output, daemon=True)
        # Start reading.
        self.reader.start()

    def read_output(self) -> None:
        """Append every output line to self.lines until the process closes its output."""
        # Iterating over a text stream gives one line at a time, until the process ends.
        for line in self.process.stdout:
            # Without the line end.
            self.lines.append(line.rstrip("\n"))

    def has_printed(self, text: str) -> bool:
        """Return True when one of the lines read so far contains text."""
        # `list(self.lines)` copies the list, because the reader thread may append meanwhile.
        for line in list(self.lines):
            # One line is enough.
            if text in line:
                return True
        # Not printed (yet).
        return False

    def wait_for_address(self) -> Optional[Tuple[int, str]]:
        """Wait until the address and "Serving until Ctrl+C" appear; return (port, key), or None.

        Pattern `http://127\\.0\\.0\\.1:(\\d+)/\\?launcher=([A-Za-z0-9_-]+)`: the literal address start
        (dots and "?" escaped with a backslash because they are special in patterns), the port digits
        (group 1), and the key (group 2: the URL-safe characters that secrets.token_urlsafe uses).
        None = timeout, or the process ended first.
        """
        # `time.monotonic()` is a clock that never jumps (good for timeouts).
        deadline = time.monotonic() + SERVER_START_TIMEOUT_SECONDS
        # Until the deadline.
        while time.monotonic() < deadline:
            # Ready only after the "Serving" line (the address line comes just before it).
            if self.has_printed("Serving until Ctrl+C"):
                # Look for the address in a copy of the lines.
                for line in list(self.lines):
                    # A match object, or None.
                    match = re.search(r"http://127\.0\.0\.1:(\d+)/\?launcher=([A-Za-z0-9_-]+)", line)
                    # Found: the port as a number and the key as text.
                    if match is not None:
                        return int(match.group(1)), match.group(2)
            # `poll()` returns the exit status once the process has ended, else None.
            if self.process.poll() is not None:
                return None
            # Wait 50 ms before looking again.
            time.sleep(0.05)
        # Timeout.
        return None

    def stop(self) -> Optional[int]:
        """Stop THIS process only (SIGTERM, then kill after 10 s); return its exit status."""
        # Still running?
        if self.process.poll() is None:
            # `terminate()` sends SIGTERM to this one process (on Windows: TerminateProcess).
            self.process.terminate()
            # Wait for it to end.
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                # It did not stop: `kill()` sends SIGKILL to this one process.
                self.process.kill()
                self.process.wait(timeout=10)
        # Let the reader thread read the last lines.
        self.reader.join(timeout=5)
        # DEBUG CHECK: 0 after a clean stop.
        return self.process.returncode


# =====================================================================================================
# SECTION 3. The synthetic folder tree
# =====================================================================================================


def make_synthetic_tree(base_folder: str) -> Dict[str, object]:
    """Write the synthetic files and links; return a dictionary of their paths and bytes.

    Layout (all below base_folder; every file is random bytes with a made-up name):
        root/a.mnc (300,000 B), root/sub/b.nii.gz (5,000 B), root/name with  spaces.mnc (2,000 B),
        root/with, comma.mnc (1,000 B), root/big.mnc (3 MiB, more than the 1 MiB chunk size),
        root/link_out.mnc -> outside/secret.mnc, root/linkdir -> outside, root/link_in.mnc -> root/a.mnc,
        outside/secret.mnc, outside/listed.mnc (listed on the command line, not below the root),
        home/home_file.mnc (reached as ~/home_file.mnc), page/marvin.html (tiny synthetic page).
    Keys of the dictionary: "<label>" = path, "<label>_bytes" = content, plus "base", "root", "outside",
    "home", "lists", "page", "page_bytes", "links_made" (False when links cannot be made here).
    """
    # `os.path.realpath` because the temporary folder may itself be reached through a link (macOS /tmp).
    base = os.path.realpath(base_folder)
    # The dictionary of paths; the folder names first.
    tree = {"base": base}
    tree["root"] = os.path.join(base, "root")
    tree["outside"] = os.path.join(base, "outside")
    tree["home"] = os.path.join(base, "home")
    tree["lists"] = os.path.join(base, "lists")
    # The files as (label, path, size in bytes, seed offset) tuples; the seed offsets differ so that no
    # two files have the same bytes.
    file_specs = [
        ("a", os.path.join(tree["root"], "a.mnc"), 300000, 1),
        ("b", os.path.join(tree["root"], "sub", "b.nii.gz"), 5000, 2),
        ("spaces", os.path.join(tree["root"], "name with  spaces.mnc"), 2000, 3),
        ("comma", os.path.join(tree["root"], "with, comma.mnc"), 1000, 4),
        ("big", os.path.join(tree["root"], "big.mnc"), 3 * 1024 * 1024, 5),
        ("secret", os.path.join(tree["outside"], "secret.mnc"), 4000, 6),
        ("listed", os.path.join(tree["outside"], "listed.mnc"), 6000, 7),
        ("home_file", os.path.join(tree["home"], "home_file.mnc"), 700, 8),
    ]
    # Write each file and remember its path and bytes.
    for label, path, size, seed_offset in file_specs:
        # The synthetic bytes.
        content = synthetic_bytes(size, seed_offset)
        # Write them.
        write_file(path, content)
        # Remember the path and the bytes.
        tree[label] = path
        tree[label + "_bytes"] = content
    # A tiny synthetic page (the real app is not needed to test the server).
    page_bytes = b"<!doctype html><html><head><meta charset=\"utf-8\"><title>synthetic page</title></head><body>ok</body></html>\n"
    # Write it where --page will point.
    tree["page"] = write_file(os.path.join(base, "page", "marvin.html"), page_bytes)
    tree["page_bytes"] = page_bytes
    # Symbolic links (may fail on Windows without the right to create them).
    tree["links_made"] = True
    # `try` because os.symlink raises OSError (or NotImplementedError) where links are not allowed.
    try:
        # A link inside the root that points to a file outside it.
        tree["link_out"] = os.path.join(tree["root"], "link_out.mnc")
        os.symlink(tree["secret"], tree["link_out"])
        # A linked folder inside the root that points outside it.
        tree["linkdir"] = os.path.join(tree["root"], "linkdir")
        os.symlink(tree["outside"], tree["linkdir"])
        # A link inside the root that points inside it.
        tree["link_in"] = os.path.join(tree["root"], "link_in.mnc")
        os.symlink(tree["a"], tree["link_in"])
    except (OSError, NotImplementedError):
        # The link checks are skipped then.
        tree["links_made"] = False
    # DEBUG CHECK: os.listdir(tree["root"]) shows the files and links above.
    return tree


def write_lists(tree: Dict[str, object]) -> None:
    """Write the list files used by the list checks (paths are synthetic) and their expected results."""
    # The lists folder and the root folder.
    lists = tree["lists"]
    root = tree["root"]
    # .txt: a comment, an empty line, a quoted absolute path with two spaces inside, a path relative to
    # the list's folder, a line of spaces, a ~ path, a single-quoted path, an indented comment, a line
    # with spaces around a path. Adjacent string literals inside the parentheses are joined into one.
    tree["txt_list"] = write_text(os.path.join(lists, "paths.txt"), (
        "# synthetic list for check_launcher.py\n"
        "\n"
        f"\"{tree['spaces']}\"\n"
        "../root/sub/b.nii.gz\n"
        "   \n"
        "~/home_file.mnc\n"
        f"'{tree['a']}'\n"
        "  # an indented comment\n"
        f"   {tree['comma']}   \n"
    ))
    # The real paths these lines must give, in order.
    tree["txt_expected"] = [tree["spaces"], tree["b"], tree["home_file"], tree["a"], tree["comma"]]
    # .csv with a header whose path column is the second one, named "Path" (case ignored); a comment row,
    # an empty line, a quoted field with a comma, a relative path.
    tree["csv_header"] = write_text(os.path.join(lists, "subjects.csv"), (
        "# comment before the header\n"
        "id,Path,age\n"
        f"s1,{tree['a']},70\n"
        "\n"
        f"s2,\"{tree['comma']}\",71\n"
        "# s3 left out\n"
        "s4,../root/sub/b.nii.gz,72\n"
    ))
    # Its expected paths.
    tree["csv_header_expected"] = [tree["a"], tree["comma"], tree["b"]]
    # .csv without a header: the paths are in the first column; quoted fields with commas.
    tree["csv_no_header"] = write_text(os.path.join(lists, "no_header.csv"), (
        f"\"{tree['comma']}\",\"x, y\"\n"
        f"{tree['spaces']},2\n"
        "\n"
        f"\"{tree['b']}\"\n"
    ))
    # Its expected paths.
    tree["csv_no_header_expected"] = [tree["comma"], tree["spaces"], tree["b"]]
    # A .csv whose header names the column "FileName" and whose second data row has an empty path cell.
    tree["csv_empty_cell"] = write_text(os.path.join(lists, "empty_cell.csv"), (
        "FileName,note\n"
        f"{tree['a']},one\n"
        ",two\n"
    ))
    # A .txt list in UTF-16 with a byte-order mark and CRLF line ends, as Windows PowerShell 5 writes
    # with "> list.txt" (Python's "utf-16" codec writes the byte-order mark itself).
    tree["utf16_list"] = write_text(os.path.join(lists, "powershell.txt"), f"{tree['a']}\r\n{tree['b']}\r\n",
                                    encoding="utf-16")
    # A path that does not exist, and a list that names it between two files that do.
    tree["missing_path"] = os.path.join(root, "does_not_exist.mnc")
    tree["missing_list"] = write_text(os.path.join(lists, "with_missing.txt"), (
        f"{tree['a']}\n{tree['missing_path']}\n{tree['b']}\n"
    ))


# =====================================================================================================
# SECTION 4. Unit-level checks (import the module; no socket)
# =====================================================================================================


def check_path_text_functions(launcher) -> None:
    """WSL conversion, cleaning of pasted text, resolving in WSL mode, comparison keys, containment."""
    # --- WSL path conversion (pure text, any platform): (given text, expected result) pairs ---
    wsl_cases = [
        ("K:\\a\\b.mnc", "/mnt/k/a/b.mnc"),
        ("K:/a/b.mnc", "/mnt/k/a/b.mnc"),
        ("k:\\a/b\\c d.nii.gz", "/mnt/k/a/b/c d.nii.gz"),
        ("K:\\", "/mnt/k/"),
        ("K:", "/mnt/k"),
        ("/home/x.mnc", None),
        ("K:a\\b.mnc", None),
        ("KK:\\x", None),
        ("1:\\x", None),
    ]
    # One check per pair.
    for given_text, expected in wsl_cases:
        # The function's answer.
        result = launcher.windows_drive_path_to_wsl(given_text)
        # `!r` shows the value with quotes, so the backslashes and spaces are visible.
        check(result == expected, f"windows_drive_path_to_wsl({given_text!r}) = {expected!r} (got {result!r})")
    # The other direction.
    back_cases = [
        ("/mnt/k/a/b.mnc", "K:\\a\\b.mnc"),
        ("/mnt/k", "K:\\"),
        ("/mnt/wsl/x", None),
        ("/home/x", None),
    ]
    # One check per pair.
    for given_text, expected in back_cases:
        # The function's answer.
        result = launcher.wsl_path_to_windows(given_text)
        check(result == expected, f"wsl_path_to_windows({given_text!r}) = {expected!r} (got {result!r})")
    # --- cleaning of pasted text ---
    clean_cases = [
        ('  "K:\\a b\\c.mnc"  ', "K:\\a b\\c.mnc"),
        ("'/data/x.mnc'", "/data/x.mnc"),
        ("file:///K:/a%20b/c.mnc", "K:/a b/c.mnc"),
        ("file://localhost/home/x/c.mnc", "/home/x/c.mnc"),
        ("file:///home/x/c%2Bd.mnc", "/home/x/c+d.mnc"),
    ]
    # One check per pair.
    for given_text, expected in clean_cases:
        # The function's answer.
        result = launcher.clean_path_text(given_text)
        check(result == expected, f"clean_path_text({given_text!r}) = {expected!r} (got {result!r})")
    # --- resolve_path_text in WSL mode: K:\ becomes /mnt/k, and the Windows form is kept for display ---
    # Needs a POSIX system where /mnt/k does not exist (so realpath follows no link there).
    if os.name == "posix" and not os.path.exists("/mnt/k"):
        # wsl=True forces WSL mode on any Linux; the quotes are removed by clean_path_text.
        resolved = launcher.resolve_path_text('"K:\\study\\sub-01\\scan.mnc"', "/", True)
        check(resolved is not None and resolved.real_path == "/mnt/k/study/sub-01/scan.mnc"
              and resolved.display_path == "K:\\study\\sub-01\\scan.mnc" and resolved.name == "scan.mnc",
              "resolve_path_text (WSL mode): K:\\study\\sub-01\\scan.mnc -> /mnt/k/..., shown as K:\\...")
    else:
        skip("resolve_path_text in WSL mode (needs a POSIX system without /mnt/k)")
    # --- is_inside_folder: whole folder names, never the folder itself (any platform) ---
    inside_cases = [
        ("/data/a/x.mnc", "/data/a", True),
        ("/data/ab/x.mnc", "/data/a", False),
        ("/data/a", "/data/a", False),
    ]
    # One check per case (wsl=False).
    for path_text, folder_text, expected in inside_cases:
        # The function's answer.
        result = launcher.is_inside_folder(path_text, folder_text, False)
        check(result == expected, f"is_inside_folder({path_text!r}, {folder_text!r}) = {expected}")
    # --- case below /mnt/<letter>/ under WSL (POSIX rules: elsewhere case matters) ---
    if os.name == "posix":
        # (real path, wsl, expected comparison key).
        key_cases = [
            ("/mnt/k/Data/X.mnc", True, "/mnt/k/data/x.mnc"),
            ("/mnt/k/Data/X.mnc", False, "/mnt/k/Data/X.mnc"),
            ("/home/A/X.mnc", True, "/home/A/X.mnc"),
            ("/mnt/wsl/A.mnc", True, "/mnt/wsl/A.mnc"),
        ]
        # One check per case.
        for path_text, wsl, expected in key_cases:
            # The function's answer.
            result = launcher.path_comparison_key(path_text, wsl)
            check(result == expected, f"path_comparison_key({path_text!r}, wsl={wsl}) = {expected!r} (got {result!r})")
        # A Windows drive ignores case under WSL: "Data" and "data" are the same folder ...
        check(launcher.is_inside_folder("/mnt/k/Data/x.mnc", "/mnt/k/data", True),
              "is_inside_folder under WSL: /mnt/k/Data/x.mnc is inside /mnt/k/data (case ignored on a drive)")
        # ... but not on Linux, and not in a Linux folder under WSL.
        check(not launcher.is_inside_folder("/mnt/k/Data/x.mnc", "/mnt/k/data", False)
              and not launcher.is_inside_folder("/home/A/x.mnc", "/home/a", True),
              "is_inside_folder: case matters without WSL, and in Linux folders under WSL")
    else:
        skip("case rules of path_comparison_key (POSIX only)")


def check_drive_hint(launcher) -> None:
    """The hint for a Windows drive that WSL does not mount (no /mnt/<letter>)."""
    # Only meaningful where /mnt/<letter> folders could exist.
    if os.name != "posix":
        skip("hint for a drive WSL does not mount (POSIX only)")
        return
    # A drive letter whose /mnt/<letter> does not exist on this computer (Q, Z, Y, ... in this order).
    free_letter = None
    # Try the letters one by one.
    for letter in "QZYXWVUTSRPONMLJIHGFE":
        # The first one without a mount folder is used.
        if not os.path.exists("/mnt/" + letter.lower()):
            free_letter = letter
            break
    # Every letter is mounted (very unusual).
    if free_letter is None:
        skip("hint for a drive WSL does not mount (every /mnt/<letter> exists here)")
        return
    # Two missing files on that drive, one missing Linux path, and one folder (not "missing").
    problems = [
        launcher.InputProblem("missing", f"{free_letter}:\\study\\a.mnc", "command line"),
        launcher.InputProblem("missing", f"{free_letter}:\\study\\b.mnc", "command line"),
        launcher.InputProblem("missing", "/home/nobody/c.mnc", "command line"),
        launcher.InputProblem("not a file", "C:\\study", "command line"),
    ]
    # Under WSL: the one letter, once.
    letters = launcher.unmounted_wsl_drives(problems, True)
    check(letters == [free_letter], f"unmounted_wsl_drives under WSL -> [{free_letter!r}] (got {letters})")
    # Without WSL: no hint.
    check(launcher.unmounted_wsl_drives(problems, False) == [], "unmounted_wsl_drives without WSL -> []")
    # The printed text: print_problems writes to sys.stderr, which redirect_stderr points at the buffer.
    message_buffer = io.StringIO()
    # `with contextlib.redirect_stderr(buffer):` sends stderr to the buffer until the block ends.
    with contextlib.redirect_stderr(message_buffer):
        launcher.print_problems(problems, 0, False, True)
    # Everything that was printed.
    printed_text = message_buffer.getvalue()
    check(f"Drive {free_letter}: is not mounted in WSL" in printed_text and "py marvin_open.py" in printed_text,
          "print_problems under WSL names the unmounted drive and the Windows-Python way out")


def check_byte_ranges_and_order(launcher) -> None:
    """parse_byte_range for a 1000-byte file, and ordered_input_sources."""
    # (Range header, expected (kind, start, end)) pairs.
    range_cases = [
        (None, ("full", 0, 999)),
        ("bytes=100-199", ("partial", 100, 199)),
        ("bytes=900-", ("partial", 900, 999)),
        ("bytes=-50", ("partial", 950, 999)),
        ("bytes=-5000", ("partial", 0, 999)),
        ("bytes=990-5000", ("partial", 990, 999)),
        ("bytes=1000-", ("unsatisfiable", 0, -1)),
        ("bytes=5-2", ("full", 0, 999)),
        ("bytes=0-1,5-6", ("full", 0, 999)),
        ("items=0-5", ("full", 0, 999)),
    ]
    # One check per pair.
    for header_value, expected in range_cases:
        # The function's answer.
        result = launcher.parse_byte_range(header_value, 1000)
        check(result == expected, f"parse_byte_range({header_value!r}, 1000) = {expected} (got {result})")
    # --- the command-line order: PATH, list, PATH, list (with =), a flag, "--", a PATH like an option ---
    argv = ["a.mnc", "--port", "0", "--list", "l1.txt", "b.mnc", "--list=l2.csv", "--no-browser", "--", "-c.mnc"]
    # What argparse gives for that command line (PATHs and lists in separate lists).
    sources, order_kept = launcher.ordered_input_sources(argv, ["a.mnc", "b.mnc", "-c.mnc"], ["l1.txt", "l2.csv"])
    # The order that must come back.
    expected_sources = [("path", "a.mnc"), ("list", "l1.txt"), ("path", "b.mnc"), ("list", "l2.csv"), ("path", "-c.mnc")]
    check(order_kept and sources == expected_sources, "ordered_input_sources keeps the command-line order")


def check_find_page(launcher, tree: Dict[str, object]) -> None:
    """find_page: the newest fallback page, the default name, and no page at all."""
    # A folder with two versioned pages and no marvin.html yet.
    pages_folder = os.path.join(tree["base"], "pages_newest")
    old_page = write_text(os.path.join(pages_folder, "marvin_v1.0_2026-11-16.html"), "old")
    new_page = write_text(os.path.join(pages_folder, "marvin_v1.1_2026-11-20.html"), "new")
    # `os.utime(path, (access time, modification time))` sets the times (seconds since 1970), so "newest"
    # does not depend on how fast the two files were written.
    os.utime(old_page, (1700000000, 1700000000))
    os.utime(new_page, (1700001000, 1700001000))
    # MARVIN 1.0 (only the new names): a page of the old name is never taken, even the newest.
    old_name_page = write_text(os.path.join(pages_folder, "mni_displaypad_v5.0d_2026-11-15.html"), "old name")
    os.utime(old_name_page, (1800000000, 1800000000))
    # The newest marvin*.html, with a note naming it.
    page_path, note = launcher.find_page(None, pages_folder, False, tree["base"])
    check(page_path == os.path.realpath(new_page) and note is not None and new_page in note,
          "find_page: no marvin.html -> the newest marvin*.html (a newer mni_displaypad*.html is ignored), with a note")
    # Now the default name exists too: it wins, without a note.
    default_page = write_text(os.path.join(pages_folder, "marvin.html"), "default")
    page_path, note = launcher.find_page(None, pages_folder, False, tree["base"])
    check(page_path == os.path.realpath(default_page) and note is None, "find_page: marvin.html beside the program wins")
    # An empty folder: LauncherInputError.
    empty_folder = os.path.join(tree["base"], "no_pages")
    os.makedirs(empty_folder, exist_ok=True)
    # `try ... except`: the error is expected here.
    try:
        launcher.find_page(None, empty_folder, False, tree["base"])
        raised = False
    except launcher.LauncherInputError:
        raised = True
    check(raised, "find_page: no page at all -> LauncherInputError (exit status 2 in main)")
    # A copy of the source tree: the program in <top>/src/launcher/, the page at <top>/marvin.html.
    clone_top = os.path.join(tree["base"], "clone_layout")
    clone_launcher_folder = os.path.join(clone_top, "src", "launcher")
    os.makedirs(clone_launcher_folder, exist_ok=True)
    clone_page = write_text(os.path.join(clone_top, "marvin.html"), "clone page")
    page_path, note = launcher.find_page(None, clone_launcher_folder, False, tree["base"])
    check(page_path == os.path.realpath(clone_page) and note is None,
          "find_page: in a source tree (src/launcher/), the marvin.html two folders up is used")
    # The same two folders up, but under other folder names: never used (here: no page at all).
    other_layout = os.path.join(tree["base"], "other_layout")
    other_folder = os.path.join(other_layout, "tools", "bin")
    os.makedirs(other_folder, exist_ok=True)
    write_text(os.path.join(other_layout, "marvin.html"), "not for this program")
    try:
        launcher.find_page(None, other_folder, False, tree["base"])
        raised = False
    except launcher.LauncherInputError:
        raised = True
    check(raised, "find_page: a marvin.html two folders up is not used outside a src/launcher/ layout")


def entry_texts(entries) -> List[str]:
    """Return the path_text of each ListEntry, in order."""
    # The texts.
    texts = []
    # One per entry.
    for entry in entries:
        texts.append(entry.path_text)
    return texts


def check_list_readers(launcher, tree: Dict[str, object]) -> None:
    """read_list_file on the synthetic .csv and .txt lists (the paths are not resolved here)."""
    # CSV with a header: the "Path" column.
    entries, problems = launcher.read_list_file(tree["csv_header"], False, tree["base"])
    check(entry_texts(entries) == [tree["a"], tree["comma"], "../root/sub/b.nii.gz"] and problems == [],
          "CSV with header 'id,Path,age': the Path column, comments and empty lines skipped, quoted comma kept")
    # CSV without a header: the first column.
    entries, problems = launcher.read_list_file(tree["csv_no_header"], False, tree["base"])
    check(entry_texts(entries) == [tree["comma"], tree["spaces"], tree["b"]] and problems == [],
          "CSV without header: the first column, quoted fields with commas")
    # CSV whose header says "FileName" and with an empty path cell.
    entries, problems = launcher.read_list_file(tree["csv_empty_cell"], False, tree["base"])
    check(len(entries) == 1 and len(problems) == 1 and problems[0].kind == "no path",
          "CSV with header 'FileName': one path, and a row with an empty path cell reported as 'no path'")
    # The .txt list: 5 entries; the quotes are still there (they are removed when the path is resolved).
    entries, problems = launcher.read_list_file(tree["txt_list"], False, tree["base"])
    texts = entry_texts(entries)
    check(len(texts) == 5 and texts[0].startswith('"') and texts[1] == "../root/sub/b.nii.gz",
          ".txt list: 5 entries (comment, indented comment and empty lines skipped)")
    # Relative entries are read against the list's own folder.
    check(entries[1].base_folder == os.path.realpath(tree["lists"]), ".txt list: relative entries read against the list's folder")
    # UTF-16 with a byte-order mark and CRLF line ends.
    entries, problems = launcher.read_list_file(tree["utf16_list"], False, tree["base"])
    check(entry_texts(entries) == [tree["a"], tree["b"]], ".txt list in UTF-16 with BOM and CRLF line ends (Windows PowerShell 5)")


def check_respond_and_redirect_page(launcher, tree: Dict[str, object]) -> None:
    """respond() without a socket (as src/serve.py may call it), and the private redirect page."""
    # A state with no files, one root, a known key and a made-up port (no socket is opened).
    state = launcher.LauncherState(files=[], roots=[launcher.ServedRoot(tree["root"], tree["root"])],
                                   key="unit-test-key", page_path=tree["page"], port=8766, wsl=False)
    # A plain dict of headers, as a test or serve.py would pass.
    status, headers, body = launcher.respond(state, "GET", "/api/ping?key=unit-test-key", {"Host": "127.0.0.1:8766"})
    # The body is a list of bytes pieces: join them and read the JSON.
    ping = json.loads(b"".join(body).decode("utf-8"))
    # MARVIN 1.1: ping also names the picture (None without --png), the saved view and the table count.
    # MARVIN 1.2: ping also advertises "save": True for POST /api/save.
    # MARVIN 1.3: ping also advertises "save_check": True and "browse": True.
    # MARVIN 1.4: ping also advertises "history": True for /api/history_*.
    # MARVIN 1.6: ping also advertises "processing": True for /api/proc/*.
    check(status == 200 and ping == {"app": "marvin_open", "version": 1, "files": 0, "roots": [tree["root"]],
                                     "png": None, "view": False, "tables": 0, "save": True,
                                     "save_check": True, "browse": True, "history": True, "processing": True},
          "respond() called directly with a dict of headers: /api/ping answers")
    # A wrong Host given with a lower-case header name.
    status, headers, body = launcher.respond(state, "GET", "/api/ping?key=unit-test-key", {"host": "evil.example:8766"})
    check(status == 403, "respond() called directly: wrong Host -> 403 (header names compared without case)")
    # --- the private redirect page of the default browser opening (POSIX file modes only) ---
    if os.name == "posix":
        # write_redirect_page makes a new folder in the system's temporary folder and the page in it.
        redirect_folder, redirect_file = launcher.write_redirect_page("http://127.0.0.1:1/?launcher=abc")
        # `stat.S_IMODE` keeps only the permission bits of st_mode: 0o700 = rwx for the user only.
        folder_mode = stat.S_IMODE(os.stat(redirect_folder).st_mode)
        file_mode = stat.S_IMODE(os.stat(redirect_file).st_mode)
        # Read the page back.
        with open(redirect_file, mode="r", encoding="utf-8") as redirect_page:
            redirect_text = redirect_page.read()
        check(folder_mode == 0o700 and file_mode == 0o600 and "url=http://127.0.0.1:1/?launcher=abc" in redirect_text,
              f"redirect page: folder mode {oct(folder_mode)} (0o700), file mode {oct(file_mode)} (0o600), sends the browser on")
        # remove_redirect_page removes exactly that file and that (then empty) folder.
        launcher.remove_redirect_page(redirect_folder, redirect_file)
        check(not os.path.exists(redirect_folder), "remove_redirect_page removes the page and its folder")
    else:
        skip("redirect page file modes (POSIX only)")


def check_unit_level(launcher, tree: Dict[str, object]) -> None:
    """Checks of single functions of marvin_open.py (the module is imported; no socket)."""
    # Path text: conversion, cleaning, resolving, comparison keys, containment.
    check_path_text_functions(launcher)
    # The hint for an unmounted Windows drive.
    check_drive_hint(launcher)
    # Byte ranges and the command-line order.
    check_byte_ranges_and_order(launcher)
    # The page search.
    check_find_page(launcher, tree)
    # The list readers.
    check_list_readers(launcher, tree)
    # respond() without a socket, and the redirect page.
    check_respond_and_redirect_page(launcher, tree)


# =====================================================================================================
# SECTION 5. Command-line checks (subprocesses with --dry-run) and the Bash wrapper
# =====================================================================================================


def check_command_line(tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """Lists, order and exit statuses through the real command line (no server: --dry-run)."""
    # The start of every command: the chosen Python, the program, --dry-run and the synthetic page.
    base_command = [python, LAUNCHER_PROGRAM, "--dry-run", "--page", tree["page"]]
    # .txt list: quotes, relative path, ~, spaces.
    status, output = run_command(base_command + ["--list", tree["txt_list"]], environment)
    check(status == 0 and printed_file_list(output) == tree["txt_expected"],
          ".txt list via the command line: quoted, relative (to the list's folder), ~ and padded paths resolved in order")
    # .csv list with a header.
    status, output = run_command(base_command + ["--list", tree["csv_header"]], environment)
    check(status == 0 and printed_file_list(output) == tree["csv_header_expected"],
          ".csv list with header via the command line: the Path column, relative path resolved")
    # .csv list without a header.
    status, output = run_command(base_command + ["--list", tree["csv_no_header"]], environment)
    check(status == 0 and printed_file_list(output) == tree["csv_no_header_expected"],
          ".csv list without header via the command line: the first column")
    # Order: PATH, list, PATH, list (the second one in the --list=FILE form).
    status, output = run_command(base_command + [tree["big"], "--list", tree["csv_no_header"], tree["listed"],
                                                 "--list=" + tree["csv_header"]], environment)
    # `list + list` joins lists: the expected order across the four sources.
    expected_order = [tree["big"]] + tree["csv_no_header_expected"] + [tree["listed"]] + tree["csv_header_expected"]
    check(status == 0 and printed_file_list(output) == expected_order,
          "opening order = command-line order, each list in its own order")
    # A missing file in a list: status 2, the missing path named, nothing served.
    status, output = run_command(base_command + ["--list", tree["missing_list"]], environment)
    check(status == 2 and tree["missing_path"] in output and "missing" in output,
          "a missing file in a list -> exit status 2, the missing path is listed")
    # A missing file on the command line.
    status, output = run_command(base_command + [tree["a"], tree["missing_path"]], environment)
    check(status == 2, "a missing file on the command line -> exit status 2")
    # --skip-missing: the rest opens, in order.
    status, output = run_command(base_command + ["--skip-missing", "--list", tree["missing_list"]], environment)
    check(status == 0 and printed_file_list(output) == [tree["a"], tree["b"]],
          "--skip-missing: exit status 0, the other files open in order")
    # A CSV row with an empty path cell counts as a problem.
    status, output = run_command(base_command + ["--list", tree["csv_empty_cell"]], environment)
    check(status == 2 and "no path" in output, "a CSV row with an empty path cell -> exit status 2 ('no path')")
    # A folder given as a PATH.
    status, output = run_command(base_command + [tree["root"]], environment)
    check(status == 2 and "not a file" in output, "a folder given as a PATH -> exit status 2 ('not a file')")
    # A --root that is not a folder.
    status, output = run_command(base_command + ["--root", tree["a"]], environment)
    check(status == 2 and "not a folder" in output, "--root that is a file -> exit status 2")
    # A list file that does not exist.
    status, output = run_command(base_command + ["--list", os.path.join(tree["lists"], "nope.txt")], environment)
    check(status == 2, "--list with a file that does not exist -> exit status 2")
    # No page beside the program: copy the program alone into an empty folder and run it there.
    lonely_folder = os.path.join(tree["base"], "lonely_program")
    os.makedirs(lonely_folder, exist_ok=True)
    lonely_program = os.path.join(lonely_folder, "marvin_open.py")
    # `shutil.copy2` copies the file with its times and permissions.
    shutil.copy2(LAUNCHER_PROGRAM, lonely_program)
    # Without --page: no page found -> 2.
    status, output = run_command([python, lonely_program, "--dry-run", tree["a"]], environment)
    check(status == 2 and "no page found" in output, "no page beside the program and no --page -> exit status 2")
    # MARVIN 1.0 (only the new names): a page of the old name alone beside the copied program is not used -> still 2.
    write_text(os.path.join(lonely_folder, "mni_displaypad_v5.0d_test.html"), "synthetic")
    status, output = run_command([python, lonely_program, "--dry-run", tree["a"]], environment)
    check(status == 2 and "no page found" in output, "only an mni_displaypad*.html beside the program -> exit status 2")
    # A versioned page beside the copied program: it is used and named.
    write_text(os.path.join(lonely_folder, "marvin_v1.0_test.html"), "synthetic")
    status, output = run_command([python, lonely_program, "--dry-run", tree["a"]], environment)
    check(status == 0 and "marvin_v1.0_test.html" in output and "newest" in output,
          "no marvin.html beside the program -> the newest marvin*.html, printed")
    # --help works and exits 0.
    status, output = run_command([python, LAUNCHER_PROGRAM, "--help"], environment)
    check(status == 0 and "--skip-missing" in output and "ssh -L" in output, "marvin_open.py --help (exit 0, tunnel example shown)")


def check_wrapper(tree: Dict[str, object], environment: Dict[str, str]) -> None:
    """The Bash wrapper: spaces in arguments, exit status, a symbolic link to it, --help."""
    # The path of bash, or None.
    bash_program = shutil.which("bash")
    # No bash (plain Windows): skip.
    if bash_program is None:
        skip("Bash wrapper checks (bash not found)")
        return
    # A path with two spaces in its name, given as ONE argument.
    status, output = run_command([bash_program, LAUNCHER_WRAPPER, "--dry-run", "--page", tree["page"], tree["spaces"]],
                                 environment)
    check(status == 0 and printed_file_list(output) == [tree["spaces"]],
          "Bash wrapper: an argument with spaces arrives whole (exit 0 passes through)")
    # A page path with spaces too (an option value with spaces).
    spaced_page = write_text(os.path.join(tree["base"], "page folder", "my page.html"), "synthetic")
    status, output = run_command([bash_program, LAUNCHER_WRAPPER, "--dry-run", "--page", spaced_page, tree["a"]],
                                 environment)
    check(status == 0 and os.path.realpath(spaced_page) in output, "Bash wrapper: an option value with spaces arrives whole")
    # Exit status 2 passes through.
    status, output = run_command([bash_program, LAUNCHER_WRAPPER, "--dry-run", "--page", tree["page"],
                                  tree["missing_path"]], environment)
    check(status == 2, "Bash wrapper: exit status 2 of the launcher passes through")
    # Through a symbolic link to the wrapper in another folder.
    link_folder = os.path.join(tree["base"], "bin")
    os.makedirs(link_folder, exist_ok=True)
    wrapper_link = os.path.join(link_folder, "marvin_open")
    # `try` because links may not be allowed here.
    try:
        # The link.
        os.symlink(LAUNCHER_WRAPPER, wrapper_link)
        # Run the wrapper through it: it must still find marvin_open.py.
        status, output = run_command([bash_program, wrapper_link, "--dry-run", "--page", tree["page"], tree["a"]],
                                     environment)
        check(status == 0 and printed_file_list(output) == [tree["a"]], "Bash wrapper called through a symbolic link finds the program")
    except (OSError, NotImplementedError):
        skip("Bash wrapper through a symbolic link (links cannot be made here)")
    # --help: the wrapper's own text and the Python help.
    status, output = run_command([bash_program, LAUNCHER_WRAPPER, "--help"], environment)
    check(status == 0 and "marvin_open.sh: runs marvin_open.py" in output and "usage: marvin_open.py" in output,
          "Bash wrapper --help shows its own text and the launcher's help")


# =====================================================================================================
# SECTION 6. Server checks (the launcher as a subprocess on a free port)
# =====================================================================================================


def check_server(tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """Start the server with --no-browser, run the route and safety checks, stop it."""
    # Four listed files (one of them outside the root) and one root; port 0 = any free port.
    command = [python, LAUNCHER_PROGRAM, "--no-browser", "--port", "0", "--page", tree["page"],
               "--root", tree["root"], tree["a"], tree["listed"], tree["b"], tree["big"]]
    # Start it.
    server = ServerProcess(command, environment)
    # `try ... finally`: the server is stopped whatever happens.
    try:
        # (port, key), or None.
        started = server.wait_for_address()
        check(started is not None, "server starts with --no-browser and prints http://127.0.0.1:<port>/?launcher=<key> and 'Serving until Ctrl+C'")
        # Show the output and stop when it did not start.
        if started is None:
            print("\n".join(server.lines))
            return
        # The port and the key.
        port, key = started
        # Every request check.
        run_server_checks(tree, port, key)
    finally:
        # Stop only this process.
        exit_status = server.stop()
        # SIGTERM exists on POSIX only (terminate() kills at once on Windows).
        if os.name == "posix":
            check(exit_status == 0 and server.has_printed("stopped"),
                  f"server stops cleanly on SIGTERM (exit status {exit_status})")
    # The output must never show a key-bearing address other than the one printed line.
    printed_keys = 0
    # Count the lines with "?launcher=".
    for line in server.lines:
        if "?launcher=" in line:
            printed_keys = printed_keys + 1
    check(printed_keys == 1, "the address with the key is printed once (refusal lines show no query)")


def check_page_key_and_host(port: int, key: str) -> None:
    """The page route, the key on every route, the Host header and the methods."""
    # --- the page ---
    status, headers, body = http_request(port, "GET", f"/?launcher={key}")
    check(status == 200 and headers.get("content-type") == "text/html; charset=utf-8",
          "GET /?launcher=<key> -> the page, text/html; charset=utf-8")
    # `.get(name)` returns None when the header is absent.
    check("access-control-allow-origin" not in headers, "no cross-origin (CORS) header on a 200 answer")
    # A wrong key.
    status, headers, body = http_request(port, "GET", "/?launcher=wrong-key")
    check(status == 403, "page with a wrong key -> 403")
    check("access-control-allow-origin" not in headers, "no cross-origin (CORS) header on a 403 answer")
    # No key.
    status, headers, body = http_request(port, "GET", "/")
    check(status == 403, "page with no key -> 403")
    # --- the key on the API ---
    status, headers, body = http_request(port, "GET", "/api/list?key=wrong-key")
    check(status == 403, "/api/list with a wrong key -> 403")
    status, headers, body = http_request(port, "GET", "/api/list")
    check(status == 403, "/api/list with no key -> 403")
    status, headers, body = http_request(port, "GET", f"/api/file?i=0&key={key}x")
    check(status == 403, "/api/file with a key that has one extra character -> 403")
    # --- the Host header ---
    status, headers, body = http_request(port, "GET", api_target("ping", key, {}), host=f"evil.example:{port}")
    check(status == 403, "wrong Host (another name, same port) -> 403")
    status, headers, body = http_request(port, "GET", api_target("ping", key, {}), host=f"127.0.0.1:{port + 1}")
    check(status == 403, "wrong Host (another port) -> 403")
    status, headers, body = http_request(port, "GET", api_target("ping", key, {}), host=None)
    check(status == 403, "no Host header -> 403")
    status, headers, body = http_request(port, "GET", api_target("ping", key, {}), host=f"localhost:{port}")
    check(status == 200, "Host localhost:<port> is accepted")
    # --- methods (a body length of 0 is sent so that the server does not wait for a body) ---
    status, headers, body = http_request(port, "POST", api_target("list", key, {}), extra_headers={"Content-Length": "0"})
    check(status == 405 and headers.get("allow") == "GET", "POST -> 405 with Allow: GET")
    status, headers, body = http_request(port, "PUT", api_target("list", key, {}), extra_headers={"Content-Length": "0"})
    check(status == 405, "PUT -> 405")
    status, headers, body = http_request(port, "HEAD", api_target("list", key, {}))
    check(status == 405 and body == b"", "HEAD -> 405 with no body")


def check_ping_list_and_files(tree: Dict[str, object], port: int, key: str) -> None:
    """/api/ping, /api/list and /api/file (whole files and byte ranges)."""
    # The page bytes (checked here, with the other byte-for-byte checks).
    status, headers, body = http_request(port, "GET", f"/?launcher={key}")
    check(status == 200 and body == tree["page_bytes"], "the page arrives byte for byte")
    # --- /api/ping ---
    status, headers, body = http_request(port, "GET", api_target("ping", key, {}))
    # Read the JSON only for a 200 answer.
    ping = None
    if status == 200:
        ping = json.loads(body.decode("utf-8"))
    # MARVIN 1.1: plus "png", "view" and "tables" (no --png, --view or --lut in this run).
    # MARVIN 1.2: plus "save": True for POST /api/save.
    # MARVIN 1.3: plus "save_check": True and "browse": True.
    # MARVIN 1.4: plus "history": True.
    # MARVIN 1.6: plus "processing": True.
    check(ping == {"app": "marvin_open", "version": 1, "files": 4, "roots": [tree["root"]],
                   "png": None, "view": False, "tables": 0, "save": True,
                   "save_check": True, "browse": True, "history": True, "processing": True},
          f"/api/ping content (got {ping})")
    # --- /api/list ---
    status, headers, body = http_request(port, "GET", api_target("list", key, {}))
    # An empty listing stands in when the answer is not 200.
    listing = {"files": []}
    if status == 200:
        listing = json.loads(body.decode("utf-8"))
    # The expected entries, in command-line order; `enumerate` gives (0, "a"), (1, "listed"), ...
    expected_files = []
    for index, label in enumerate(["a", "listed", "b", "big"]):
        # MARVIN 1.1: "role" is "auto" for PATHs and list entries (no role flag in this run).
        expected_files.append({"i": index, "name": os.path.basename(tree[label]), "path": tree[label],
                               "size": len(tree[label + "_bytes"]), "role": "auto"})
    check(status == 200 and headers.get("content-type") == "application/json; charset=utf-8"
          and listing["files"] == expected_files, "/api/list: i, name, absolute path, size, in command-line order")
    # --- /api/file: whole files byte for byte ---
    for index, label in enumerate(["a", "listed", "b", "big"]):
        # The file with this number.
        status, headers, body = http_request(port, "GET", f"/api/file?i={index}&key={key}")
        # The bytes written by make_synthetic_tree.
        expected_bytes = tree[label + "_bytes"]
        check(status == 200 and sha256_of(body) == sha256_of(expected_bytes)
              and headers.get("content-length") == str(len(expected_bytes))
              and headers.get("accept-ranges") == "bytes"
              and headers.get("content-type") == "application/octet-stream"
              and os.path.basename(tree[label]) in headers.get("content-disposition", ""),
              f"/api/file?i={index} ({os.path.basename(tree[label])}, {len(expected_bytes)} B): SHA-256 equal, headers right")
    # Bad numbers: past the end, negative, not a number, empty.
    for bad_index in ["4", "-1", "abc", ""]:
        status, headers, body = http_request(port, "GET", f"/api/file?i={bad_index}&key={key}")
        check(status == 404, f"/api/file?i={bad_index!r} -> 404")
    # --- byte ranges ---
    a_bytes = tree["a_bytes"]
    a_size = len(a_bytes)
    # bytes=100-199: 100 bytes; `a_bytes[100:200]` is the slice of bytes 100 to 199.
    status, headers, body = http_request(port, "GET", f"/api/file?i=0&key={key}", extra_headers={"Range": "bytes=100-199"})
    check(status == 206 and body == a_bytes[100:200] and headers.get("content-range") == f"bytes 100-199/{a_size}"
          and headers.get("content-length") == "100", "Range bytes=100-199 -> 206, exact 100 bytes, Content-Range")
    # bytes=-50: the last 50 bytes (`a_bytes[-50:]`).
    status, headers, body = http_request(port, "GET", f"/api/file?i=0&key={key}", extra_headers={"Range": "bytes=-50"})
    check(status == 206 and body == a_bytes[-50:] and headers.get("content-range") == f"bytes {a_size - 50}-{a_size - 1}/{a_size}",
          "Range bytes=-50 -> 206, the last 50 bytes")
    # bytes=<size-10>-: from there to the end.
    status, headers, body = http_request(port, "GET", f"/api/file?i=0&key={key}", extra_headers={"Range": f"bytes={a_size - 10}-"})
    check(status == 206 and body == a_bytes[-10:], "Range bytes=<size-10>- -> 206, the last 10 bytes")
    # A range across the 1 MiB chunk border of the 3 MiB file.
    big_bytes = tree["big_bytes"]
    big_start = 1024 * 1024 - 7
    big_end = 2 * 1024 * 1024 + 13
    status, headers, body = http_request(port, "GET", f"/api/file?i=3&key={key}",
                                         extra_headers={"Range": f"bytes={big_start}-{big_end}"})
    check(status == 206 and sha256_of(body) == sha256_of(big_bytes[big_start:big_end + 1]),
          "Range across the 1 MiB chunk border of the 3 MiB file -> 206, exact bytes")
    # A range starting at the end: 416 with the real size.
    status, headers, body = http_request(port, "GET", f"/api/file?i=0&key={key}", extra_headers={"Range": f"bytes={a_size}-"})
    check(status == 416 and headers.get("content-range") == f"bytes */{a_size}", "Range starting at the end -> 416 with bytes */<size>")


def stat_answer(port: int, key: str, path_text: str) -> Tuple[int, dict]:
    """Ask /api/stat about path_text; return (status, the JSON answer as a dictionary)."""
    # The request.
    status, headers, body = http_request(port, "GET", api_target("stat", key, {"p": path_text}))
    # The JSON body.
    return status, json.loads(body.decode("utf-8"))


def check_stat_and_path(tree: Dict[str, object], port: int, key: str) -> None:
    """/api/stat and /api/path: allowed, outside, missing, not a file, '..' and symbolic links."""
    # --- /api/stat ---
    status, answer = stat_answer(port, key, tree["spaces"])
    check(status == 200 and answer == {"ok": True, "name": "name with  spaces.mnc", "path": tree["spaces"],
                                       "size": len(tree["spaces_bytes"])}, "/api/stat of a file below the root -> ok, name, path, size")
    # A quoted path (as Windows "Copy as path" gives).
    status, answer = stat_answer(port, key, f"\"{tree['spaces']}\"")
    check(answer.get("ok") is True, "/api/stat of a quoted path -> ok")
    # A file:/// address with %20 for the spaces.
    status, answer = stat_answer(port, key, pathlib.Path(tree["spaces"]).as_uri())
    check(answer.get("ok") is True and answer.get("path") == tree["spaces"], "/api/stat of a file:/// address (with %20) -> ok")
    # A listed file outside the roots.
    status, answer = stat_answer(port, key, tree["listed"])
    check(answer.get("ok") is True, "/api/stat of a listed file outside the roots -> ok (listed)")
    # Outside: ok false, status still 200.
    status, answer = stat_answer(port, key, tree["secret"])
    check(status == 200 and answer == {"ok": False, "reason": "outside"}, "/api/stat outside the roots -> ok false, reason outside (status 200)")
    # Missing below the root.
    status, answer = stat_answer(port, key, os.path.join(tree["root"], "nothing_here.mnc"))
    check(answer == {"ok": False, "reason": "missing"}, "/api/stat of a missing file below the root -> reason missing")
    # A folder below the root.
    status, answer = stat_answer(port, key, os.path.join(tree["root"], "sub"))
    check(answer == {"ok": False, "reason": "not a file"}, "/api/stat of a folder below the root -> reason not a file")
    # A relative path.
    status, answer = stat_answer(port, key, "root/a.mnc")
    check(answer == {"ok": False, "reason": "outside"}, "/api/stat of a relative path -> reason outside")
    # --- /api/path below the root, and refusals ---
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["comma"]}))
    check(status == 200 and body == tree["comma_bytes"], "/api/path of a file below --root (name with a comma) -> its bytes")
    # A byte range on /api/path.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["spaces"]}), extra_headers={"Range": "bytes=10-19"})
    check(status == 206 and body == tree["spaces_bytes"][10:20], "/api/path with a byte range -> 206, exact bytes")
    # A listed file outside the roots.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["listed"]}))
    check(status == 200 and body == tree["listed_bytes"], "/api/path of a listed file outside the roots -> its bytes")
    # Outside: 403, and none of the secret's bytes in the answer.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["secret"]}))
    check(status == 403 and tree["secret_bytes"][:16] not in body, "/api/path outside the roots -> 403")
    # ".." leaving the root, once and twice.
    escape_one = tree["root"] + "/../outside/secret.mnc"
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": escape_one}))
    check(status == 403, "/api/path with '..' leaving the root (root/../outside/secret.mnc) -> 403")
    escape_two = tree["root"] + "/sub/../../outside/secret.mnc"
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": escape_two}))
    check(status == 403, "/api/path with '..' leaving the root (root/sub/../../outside/secret.mnc) -> 403")
    # Missing below the root.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": os.path.join(tree["root"], "nothing_here.mnc")}))
    check(status == 404, "/api/path of a missing file below the root -> 404")
    # A folder below the root: 404 and no names of its files.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": os.path.join(tree["root"], "sub")}))
    check(status == 404 and b"b.nii.gz" not in body, "/api/path of a folder below the root -> 404, no folder listing")
    # The root folder itself.
    status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["root"]}))
    check(status in (403, 404) and b"a.mnc" not in body, "/api/path of the root folder itself -> refused, no folder listing")
    # Symbolic links (when they could be made).
    if tree["links_made"]:
        # A link inside the root that points outside.
        status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["link_out"]}))
        check(status == 403, "/api/path of a symbolic link inside the root that points outside -> 403")
        # A linked folder inside the root that points outside.
        status, headers, body = http_request(port, "GET", api_target("path", key, {"p": os.path.join(tree["linkdir"], "secret.mnc")}))
        check(status == 403, "/api/path through a linked folder inside the root that points outside -> 403")
        # /api/stat of the outward link.
        status, answer = stat_answer(port, key, tree["link_out"])
        check(answer == {"ok": False, "reason": "outside"}, "/api/stat of the outward link -> reason outside")
        # A link inside the root that points inside.
        status, headers, body = http_request(port, "GET", api_target("path", key, {"p": tree["link_in"]}))
        check(status == 200 and body == tree["a_bytes"], "/api/path of a link inside the root that points inside -> its target's bytes")
    else:
        skip("symbolic-link checks (links cannot be made on this system)")
    # --- unknown routes ---
    status, headers, body = http_request(port, "GET", f"/api/unknown?key={key}")
    check(status == 404, "unknown route with the key -> 404")
    status, headers, body = http_request(port, "GET", f"/testdata/?key={key}")
    check(status == 404, "no folder is ever listed (a folder-like route -> 404)")


def run_server_checks(tree: Dict[str, object], port: int, key: str) -> None:
    """All requests against the running server (port, key), in three groups."""
    # The page, the key, the Host header and the methods.
    check_page_key_and_host(port, key)
    # /api/ping, /api/list, /api/file and byte ranges.
    check_ping_list_and_files(tree, port, key)
    # /api/stat and /api/path.
    check_stat_and_path(tree, port, key)


def check_browser_command(tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """--browser CMD: the launcher must run CMD with the address appended as its last argument.

    The "browser" here is a tiny synthetic Python program that writes its last argument into a file, so
    no real browser starts. POSIX only (shlex.quote builds a POSIX shell command text).
    """
    # Windows splits --browser differently (posix=False).
    if os.name != "posix":
        skip("--browser CMD (POSIX quoting only)")
        return
    # The stand-in browser: writes sys.argv[2] (the address) into the file named by sys.argv[1].
    recorder_program = write_text(os.path.join(tree["base"], "record_address.py"),
                                  "import sys\nopen(sys.argv[1], 'w').write(sys.argv[2])\n")
    # Its output file (a name with a space, to test the quoting).
    record_file = os.path.join(tree["base"], "recorded address.txt")
    # `shlex.quote` puts quotes around a word when needed, so the path with a space stays one word after
    # the launcher's shlex.split.
    browser_command = f"{shlex.quote(python)} {shlex.quote(recorder_program)} {shlex.quote(record_file)}"
    # Start the launcher with that browser.
    server = ServerProcess([python, LAUNCHER_PROGRAM, "--browser", browser_command, "--page", tree["page"],
                            tree["a"]], environment)
    # `try ... finally`: the server is stopped whatever happens.
    try:
        # (port, key), or None.
        started = server.wait_for_address()
        # What the stand-in browser received.
        recorded_address = None
        # Wait up to 10 s for the stand-in browser to write the file.
        deadline = time.monotonic() + 10
        # Only when the server started.
        while started is not None and time.monotonic() < deadline:
            # The file exists: read it.
            if os.path.isfile(record_file):
                with open(record_file, mode="r", encoding="utf-8") as recorded:
                    recorded_address = recorded.read()
                # A non-empty text: done (an empty one may be half written).
                if recorded_address != "":
                    break
            # Wait 50 ms before looking again.
            time.sleep(0.05)
        # The address the launcher printed.
        expected_address = None
        if started is not None:
            expected_address = f"http://127.0.0.1:{started[0]}/?launcher={started[1]}"
        check(started is not None and recorded_address == expected_address,
              "--browser CMD runs CMD with the address (and its key) appended")
    finally:
        # Stop only this process.
        server.stop()


# =====================================================================================================
# SECTION 7. main()
# =====================================================================================================


# =====================================================================================================
# SECTION 7. MARVIN 1.1: role flags, per-file options, --view, --png
# =====================================================================================================


def respond_json(launcher, state, method: str, target: str, headers: Dict[str, str],
                 read_body=None) -> Tuple[int, object]:
    """Call respond() directly; return (status, parsed JSON or None when the body is not JSON)."""
    # The answer as (status, headers, body pieces).
    status, answer_headers, body = launcher.respond(state, method, target, headers, read_body)
    # Join the pieces; FileChunks bodies are iterated and then closed.
    body_bytes = b"".join(body)
    close_method = getattr(body, "close", None)
    if close_method is not None:
        close_method()
    # Try JSON; plain-text refusals give None.
    try:
        return status, json.loads(body_bytes.decode("utf-8"))
    except ValueError:
        return status, None


def check_marvin11_order(launcher) -> None:
    """ordered_sources_with_options: roles, per-file options, refusals."""
    # A command line with every 1.1 spelling: -v FILE, --colormap after it, -lFILE (attached), --lut=,
    # --opacity, a plain PATH, --segmentation=FILE, and a --list.
    argv = ["-v", "T1.mgz", "--colormap", "hot", "-laseg.mgz", "--lut=lut.txt", "--opacity", "0.4",
            "plain.mgz", "--segmentation=seg.mnc", "--list", "l.txt", "--port", "0"]
    # What argparse would give for it, by name.
    parsed = {"paths": ["plain.mgz"], "lists": ["l.txt"], "volume": ["T1.mgz"], "labels": ["aseg.mgz"],
              "segmentation": ["seg.mnc"], "lut": ["lut.txt"], "colormap": ["hot"], "opacity": ["0.4"]}
    sources, order_kept = launcher.ordered_sources_with_options(argv, parsed)
    # (kind, text, final role, colormap, lut, opacity) per source, in order.
    summary = []
    for kind, text, options in sources:
        summary.append((kind, text, options.final_role(), options.colormap, options.lut_text, options.opacity))
    expected = [("path", "T1.mgz", "volume", "hot", None, None),
                ("path", "aseg.mgz", "labels", None, "lut.txt", 0.4),
                ("path", "plain.mgz", "auto", None, None, None),
                ("path", "seg.mnc", "segmentation", None, None, None),
                ("list", "l.txt", "auto", None, None, None)]
    check(order_kept and summary == expected, f"1.1 order: roles and per-file options kept (got {summary})")
    # A plain PATH with --lut becomes a label map; with --colormap a scan.
    sources, _ = launcher.ordered_sources_with_options(
        ["a.mgz", "--lut", "t.txt", "b.mgz", "--colormap", "gray"],
        {"paths": ["a.mgz", "b.mgz"], "lut": ["t.txt"], "colormap": ["gray"]})
    check([sources[0][2].final_role(), sources[1][2].final_role()] == ["labels", "volume"],
          "1.1 order: PATH + --lut -> label map, PATH + --colormap -> scan")
    # Command lines that must be refused, each with argparse's view of it.
    refused_cases = [
        (["--opacity", "0.5", "a.mgz"], {"paths": ["a.mgz"], "opacity": ["0.5"]}, "option before any file"),
        (["--list", "l.txt", "--lut", "t.txt"], {"lists": ["l.txt"], "lut": ["t.txt"]}, "option after --list"),
        (["a.mgz", "--opacity", "0.2", "--opacity", "0.3"], {"paths": ["a.mgz"], "opacity": ["0.2", "0.3"]},
         "same option twice for one file"),
        (["a.mgz", "--opacity", "1.5"], {"paths": ["a.mgz"], "opacity": ["1.5"]}, "opacity above 1"),
        (["a.mgz", "--opacity", "nan"], {"paths": ["a.mgz"], "opacity": ["nan"]}, "opacity NaN"),
        (["-v", "a.mgz", "--lut", "t.txt"], {"volume": ["a.mgz"], "lut": ["t.txt"]}, "--lut after -v"),
        (["-l", "a.mgz", "--colormap", "hot"], {"labels": ["a.mgz"], "colormap": ["hot"]}, "--colormap after -l"),
        (["a.mgz", "--lut", "t.txt", "--colormap", "hot"], {"paths": ["a.mgz"], "lut": ["t.txt"],
                                                            "colormap": ["hot"]}, "--lut and --colormap"),
        (["-v", "a.mgz"], {"volume": ["other.mgz"]}, "walk differs from argparse with role flags"),
    ]
    for argv_case, parsed_case, case_name in refused_cases:
        # `try ... except`: the error is expected.
        try:
            launcher.ordered_sources_with_options(argv_case, parsed_case)
            raised = False
        except launcher.LauncherInputError:
            raised = True
        check(raised, f"1.1 order refuses: {case_name}")


def check_marvin11_respond(launcher, tree: Dict[str, object]) -> None:
    """respond() with tables, a view and a --png target: /api/list roles, /api/view, /api/table, POST /api/png."""
    # Synthetic inputs in their own folder.
    folder = os.path.join(tree["base"], "marvin11")
    os.makedirs(folder, exist_ok=True)
    scan_path = write_file(os.path.join(folder, "scan.mnc"), synthetic_bytes(4000, 11))
    label_path = write_file(os.path.join(folder, "labels.mnc"), synthetic_bytes(3000, 12))
    lut_bytes = b"0 Unknown 0 0 0 0\n1 Region 255 0 0 0\n"
    lut_path = write_file(os.path.join(folder, "lut.txt"), lut_bytes)
    view_bytes = b'{"kind": "marvin-view", "version": 1, "crosshair_mm": [0, 0, 0]}'
    view_path = write_file(os.path.join(folder, "place.json"), view_bytes)
    # The files and options as main() would build them.
    sources = [("path", scan_path, launcher.FileOptions(role="volume", flag="-v", colormap="hot")),
               ("path", label_path, launcher.FileOptions(role="labels", flag="-l", lut_text=lut_path, opacity=0.4))]
    files, problems, tables = launcher.collect_files(sources, False, folder)
    check(len(files) == 2 and problems == [] and len(tables) == 1, "1.1 collect_files: 2 files, 1 table")
    # read_view_file: good file, and refusals.
    read_bytes, read_shown = launcher.read_view_file(view_path, False, folder)
    check(read_bytes == view_bytes and read_shown == view_path, "1.1 read_view_file reads a marvin-view file")
    bad_view = write_file(os.path.join(folder, "bad_view.json"), b'{"kind": "other", "version": 1}')
    not_json = write_file(os.path.join(folder, "not_json.json"), b"\x00\x01 no json")
    for bad_path, bad_name in ((bad_view, "another kind"), (not_json, "not JSON"),
                               (os.path.join(folder, "none.json"), "missing")):
        try:
            launcher.read_view_file(bad_path, False, folder)
            raised = False
        except launcher.LauncherInputError:
            raised = True
        check(raised, f"1.1 read_view_file refuses: {bad_name}")
    # check_png_target: refusals at the start.
    existing_png = write_file(os.path.join(folder, "exists.png"), b"old")
    png_folder = os.path.join(folder, "folder.png")
    os.makedirs(png_folder, exist_ok=True)
    png_refusals = [(os.path.join(folder, "picture.jpg"), False, "not .png"),
                    (os.path.join(folder, "no_folder", "p.png"), False, "folder missing"),
                    (existing_png, False, "existing file without --overwrite"),
                    (png_folder, True, "a folder named *.png, even with --overwrite")]
    for png_text, overwrite, case_name in png_refusals:
        try:
            launcher.check_png_target(png_text, overwrite, False, folder)
            raised = False
        except launcher.LauncherInputError:
            raised = True
        check(raised, f"1.1 check_png_target refuses: {case_name}")
    check(launcher.check_png_target(existing_png, True, False, folder).overwrite,
          "1.1 check_png_target accepts an existing file with --overwrite")
    # A state with the picture target "out.png" (relative: read against `folder`).
    png_target = launcher.check_png_target("out.png", False, False, folder)
    state = launcher.LauncherState(files=files, roots=[], key="k11", page_path=tree["page"], port=8799,
                                   wsl=False, tables=tables, view_bytes=view_bytes, png_target=png_target)
    host = {"Host": "127.0.0.1:8799"}
    # /api/ping names the picture, the view and the table count.
    status, ping = respond_json(launcher, state, "GET", "/api/ping?key=k11", host)
    check(status == 200 and ping["png"] == "out.png" and ping["view"] is True and ping["tables"] == 1,
          f"1.1 /api/ping: png, view, tables (got {ping})")
    # /api/list: roles and options.
    status, listing = respond_json(launcher, state, "GET", "/api/list?key=k11", host)
    first, second = listing["files"][0], listing["files"][1]
    check(first["role"] == "volume" and first["colormap"] == "hot" and "lut" not in first and "opacity" not in first
          and second["role"] == "labels" and second["opacity"] == 0.4 and second["lut"]["i"] == 0
          and second["lut"]["name"] == "lut.txt", f"1.1 /api/list: role, colormap, opacity, lut (got {listing})")
    # /api/view and /api/table.
    status, answer_headers, body = launcher.respond(state, "GET", "/api/view?key=k11", host)
    check(status == 200 and b"".join(body) == view_bytes, "1.1 /api/view sends the view file unchanged")
    status, answer_headers, body = launcher.respond(state, "GET", "/api/table?i=0&key=k11", host)
    table_bytes = b"".join(body)
    body.close()
    check(status == 200 and table_bytes == lut_bytes, "1.1 /api/table?i=0 sends the colour table")
    status, _, _ = launcher.respond(state, "GET", "/api/table?i=1&key=k11", host)
    check(status == 404, "1.1 /api/table?i=1 (no such table) -> 404")
    # POST /api/png: the refusals, in the order picture_response checks them.
    good_png = launcher.PNG_SIGNATURE + b"synthetic picture body"
    png_headers = {"Host": "127.0.0.1:8799", "Content-Type": "image/png", "Content-Length": str(len(good_png))}
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=wrong", png_headers, lambda n: good_png)
    check(status == 403, "1.1 POST /api/png with a wrong key -> 403")
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11", {"Host": "evil.example:8799",
                             "Content-Type": "image/png", "Content-Length": "30"}, lambda n: good_png)
    check(status == 403, "1.1 POST /api/png with a wrong Host -> 403")
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11", dict(png_headers, **{"Content-Type": "text/plain"}),
                             lambda n: good_png)
    check(status == 415, "1.1 POST /api/png as text/plain -> 415")
    no_length = dict(png_headers)
    del no_length["Content-Length"]
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11", no_length, lambda n: good_png)
    check(status == 411, "1.1 POST /api/png without Content-Length -> 411")
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11",
                             dict(png_headers, **{"Content-Length": str(launcher.MAX_PNG_BYTES + 1)}), lambda n: b"")
    check(status == 413, "1.1 POST /api/png above the size limit -> 413")
    not_png = b"GIF89a not a png at all"
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11",
                             dict(png_headers, **{"Content-Length": str(len(not_png))}), lambda n: not_png)
    check(status == 400 and not os.path.exists(png_target.real_path), "1.1 POST /api/png without the PNG signature -> 400, nothing written")
    status, _ = respond_json(launcher, state, "POST", "/api/file?key=k11", png_headers, lambda n: good_png)
    check(status == 405, "1.1 POST to another route -> 405")
    status, _ = respond_json(launcher, state, "GET", "/api/png?key=k11", host)
    check(status == 405, "1.1 GET /api/png -> 405")
    # The good picture: written, mode 600, then a second one is refused.
    status, written = respond_json(launcher, state, "POST", "/api/png?key=k11", png_headers, lambda n: good_png)
    with open(png_target.real_path, "rb") as written_file:
        on_disk = written_file.read()
    mode_ok = os.name != "posix" or (os.stat(png_target.real_path).st_mode & 0o777) == 0o600
    check(status == 200 and written["ok"] and on_disk == good_png and mode_ok and state.png_written,
          "1.1 POST /api/png writes the picture byte for byte, mode 600")
    status, _ = respond_json(launcher, state, "POST", "/api/png?key=k11", png_headers, lambda n: good_png)
    check(status == 409, "1.1 a second POST /api/png -> 409 (only the first picture counts)")
    # A file that appeared after the start check is not overwritten without --overwrite.
    late_target = launcher.check_png_target("late.png", False, False, folder)
    write_file(late_target.real_path, b"made by someone else")
    check(launcher.write_png_file(late_target, good_png) is not None
          and open(late_target.real_path, "rb").read() == b"made by someone else",
          "1.1 write_png_file never replaces a file that appeared after the start (O_EXCL)")
    # --overwrite replaces it in one step.
    late_target.overwrite = True
    check(launcher.write_png_file(late_target, good_png) is None and open(late_target.real_path, "rb").read() == good_png,
          "1.1 write_png_file with --overwrite replaces the file")
    # Without --png every POST is refused with 405, as in MARVIN 1.0.
    plain_state = launcher.LauncherState(files=files, roots=[], key="k11", page_path=tree["page"], port=8799, wsl=False)
    status, _ = respond_json(launcher, plain_state, "POST", "/api/png?key=k11", png_headers, lambda n: good_png)
    check(status == 405, "1.1 without --png, POST /api/png -> 405")


def post_bytes(port: int, target: str, body: bytes, content_type: str) -> int:
    """POST body to the test server; return the status."""
    # One connection per request (the server speaks HTTP/1.0).
    connection = http.client.HTTPConnection(LOOPBACK, port, timeout=15)
    try:
        # `request` sends method, target, body and headers; http.client adds Host and Content-Length.
        connection.request("POST", target, body=body, headers={"Content-Type": content_type})
        response = connection.getresponse()
        response.read()
        return response.status
    finally:
        connection.close()


def check_marvin11_server(tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """The real program with --png: it stops by itself after the picture (exit 0), or after the idle
    timeout (exit 3); --dry-run prints each file's role."""
    folder = os.path.join(tree["base"], "marvin11_server")
    os.makedirs(folder, exist_ok=True)
    # --dry-run prints the role lines, and "  N. path" lines stay readable by printed_file_list.
    command = [python, LAUNCHER_PROGRAM, "--dry-run", "--page", tree["page"], "-v", tree["a"], "--colormap", "hot",
               tree["b"]]
    exit_status, output_text = run_command(command, environment)
    check(exit_status == 0 and "scan (-v given); colour map hot" in output_text
          and "automatic (no flag: the page decides" in output_text
          and printed_file_list(output_text) == [tree["a"], tree["b"]],
          "1.1 --dry-run prints the role of each file under its line")
    # An existing --png file stops the program at the start with exit status 2.
    existing_png = write_file(os.path.join(folder, "exists.png"), b"old")
    exit_status, output_text = run_command([python, LAUNCHER_PROGRAM, "--dry-run", "--page", tree["page"],
                                            tree["a"], "--png", existing_png], environment)
    check(exit_status == 2 and "--overwrite" in output_text, "1.1 --png FILE that exists -> exit status 2 with a hint")
    # A short idle timeout for the two server runs (see png_idle_timeout_seconds).
    quick_environment = dict(environment)
    quick_environment["MARVIN_OPEN_PNG_IDLE_SECONDS"] = "2"
    # Run 1: the picture arrives -> the program stops with exit status 0.
    picture_path = os.path.join(folder, "picture.png")
    server = ServerProcess([python, LAUNCHER_PROGRAM, "--no-browser", "--port", "0", "--page", tree["page"],
                            tree["a"], "--png", picture_path], quick_environment)
    try:
        started = server.wait_for_address()
        check(started is not None, "1.1 --png server starts")
        if started is not None:
            port, key = started
            status = post_bytes(port, f"/api/png?key={key}", PNG_TEST_BYTES, "image/png")
            server.process.wait(timeout=20)
            check(status == 200 and server.process.returncode == 0 and os.path.isfile(picture_path),
                  f"1.1 --png: picture written, program stopped with exit status 0 (got {server.process.returncode})")
    finally:
        server.stop()
    # Run 2: one request, then silence -> exit status 3 after the idle timeout.
    server = ServerProcess([python, LAUNCHER_PROGRAM, "--no-browser", "--port", "0", "--page", tree["page"],
                            tree["a"], "--png", os.path.join(folder, "never.png")], quick_environment)
    try:
        started = server.wait_for_address()
        if started is not None:
            port, key = started
            http_request(port, "GET", api_target("ping", key, {}))
            # `wait` raises TimeoutExpired when the program is still running after 30 s.
            try:
                server.process.wait(timeout=30)
            except subprocess.TimeoutExpired:
                pass
        check(server.process.poll() == 3 and not os.path.exists(os.path.join(folder, "never.png")),
              f"1.1 --png: silent page -> exit status 3 after the idle timeout (got {server.process.poll()})")
    finally:
        server.stop()


# A tiny valid-looking PNG body for the server test: the signature and some bytes (the launcher checks
# only the signature; the page makes real PNGs).
PNG_TEST_BYTES = b"\x89PNG\r\n\x1a\n" + b"synthetic"


def build_argument_parser() -> argparse.ArgumentParser:
    """Options of this test."""
    # The parser and its description (shown by --help).
    parser = argparse.ArgumentParser(
        description="Command-line test of src/launcher/marvin_open.py and marvin_open.sh "
                    "(synthetic files only). Last line: 'cli_launcher: <n> checks, <f> failed'.")
    # --python: the interpreter for the launcher subprocesses (to test Python 3.8, for example).
    parser.add_argument("--python", default=sys.executable,
                        help="Python that runs the launcher subprocesses (default: this Python)")
    # --keep-temp: do not remove the synthetic folder (action="store_true": a flag without a value).
    parser.add_argument("--keep-temp", action="store_true",
                        help="keep the temporary folder with the synthetic files and print its path")
    return parser


def check_marvin12_save(launcher, tree: Dict[str, object]) -> None:
    """MARVIN 1.2: POST /api/save writes calculated volumes into an opened file's folder or --root safely."""
    folder = os.path.join(tree["base"], "marvin12_save")
    outside = os.path.join(tree["base"], "marvin12_outside")
    os.makedirs(folder, exist_ok=True)
    os.makedirs(outside, exist_ok=True)
    src_file = write_file(os.path.join(folder, "vol1.nii.gz"), synthetic_bytes(512, 21))
    served, probs, _ = launcher.collect_files([("path", src_file, launcher.FileOptions(role="volume", flag="-v"))], False, folder)
    check(len(served) == 1 and probs == [], "1.2 collect_files resolves source file for /api/save test")
    state = launcher.LauncherState(served, [], "k12", tree["page"], port=8798, wsl=False)
    host = {"Host": "127.0.0.1:8798"}
    status, ping_data = respond_json(launcher, state, "GET", "/api/ping?key=k12", host)
    check(status == 200 and ping_data.get("save") is True, "1.2 /api/ping advertises save=true")
    payload = synthetic_bytes(1024, 99)
    hdrs = {"Host": "127.0.0.1:8798", "Content-Type": "application/octet-stream", "Content-Length": str(len(payload))}
    q_ok = f"/api/save?dir={urllib.parse.quote(folder)}&name=mask_out.nii.gz&overwrite=0&key=k12"
    # Refusals
    s, _ = respond_json(launcher, state, "POST", q_ok.replace("key=k12", "key=bad"), hdrs, lambda n: payload)
    check(s == 403, "1.2 POST /api/save wrong key -> 403")
    s, _ = respond_json(launcher, state, "POST", q_ok, dict(hdrs, Host="evil.example:8798"), lambda n: payload)
    check(s == 403, "1.2 POST /api/save wrong Host -> 403")
    q_out = f"/api/save?dir={urllib.parse.quote(outside)}&name=mask_out.nii.gz&overwrite=0&key=k12"
    s, _ = respond_json(launcher, state, "POST", q_out, hdrs, lambda n: payload)
    check(s == 403, "1.2 POST /api/save outside opened folder -> 403")
    q_trav = f"/api/save?dir={urllib.parse.quote(folder)}&name=../escape.nii.gz&overwrite=0&key=k12"
    s, _ = respond_json(launcher, state, "POST", q_trav, hdrs, lambda n: payload)
    check(s == 400, "1.2 POST /api/save path traversal in name -> 400")
    # MARVIN 1.3: .txt is now allowed for ITK/ANTs transforms & colour tables; executable scripts stay refused.
    q_ext = f"/api/save?dir={urllib.parse.quote(folder)}&name=evil.sh&overwrite=0&key=k12"
    s, _ = respond_json(launcher, state, "POST", q_ext, hdrs, lambda n: payload)
    check(s == 400, "1.2/1.3 POST /api/save disallowed extension (.sh) -> 400")
    # Valid write
    s, res = respond_json(launcher, state, "POST", q_ok, hdrs, lambda n: payload)
    out_path = os.path.join(folder, "mask_out.nii.gz")
    check(s == 200 and res.get("ok") is True and os.path.isfile(out_path) and open(out_path, "rb").read() == payload,
          "1.2 POST /api/save writes exact volume bytes into source folder")
    # Refuses overwrite without overwrite=1
    s, _ = respond_json(launcher, state, "POST", q_ok, hdrs, lambda n: payload)
    check(s == 409, "1.2 POST /api/save refuses overwriting existing file without overwrite=1 (409)")
    # Overwrite with overwrite=1 succeeds
    payload2 = synthetic_bytes(768, 77)
    hdrs2 = dict(hdrs, **{"Content-Length": str(len(payload2))})
    q_ov = f"/api/save?dir={urllib.parse.quote(folder)}&name=mask_out.nii.gz&overwrite=1&key=k12"
    s, res2 = respond_json(launcher, state, "POST", q_ov, hdrs2, lambda n: payload2)
    check(s == 200 and open(out_path, "rb").read() == payload2, "1.2 POST /api/save overwrites when overwrite=1")


def check_marvin13_safesave_and_browse(launcher, tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """MARVIN 1.3: save_check, verified POST /api/save (all formats, mode 600,
    --root subfolder fix, WSL conversion fix), /api/browse security, host:/path normalization,
    persistent roots config, and auto-allowed opened-file parent folders."""
    root_dir = os.path.join(tree["base"], "marvin13_root")
    sub_dir = os.path.join(root_dir, "exports")
    ro_dir = os.path.join(root_dir, "readonly_dir")
    outside_dir = os.path.join(tree["base"], "marvin13_outside")
    os.makedirs(sub_dir, exist_ok=True)
    os.makedirs(ro_dir, exist_ok=True)
    os.makedirs(outside_dir, exist_ok=True)
    scan_in_root = write_file(os.path.join(root_dir, "subject_a.mnc"), synthetic_bytes(512, 31))
    secret_out = write_file(os.path.join(outside_dir, "private.mnc"), synthetic_bytes(256, 32))
    if tree["links_made"]:
        try:
            os.symlink(outside_dir, os.path.join(root_dir, "link_outside_dir"))
            os.symlink(secret_out, os.path.join(root_dir, "link_outside_file.mnc"))
        except OSError:
            pass
    # 1. host:/path normalization & shell-escaped space normalization
    check(launcher.clean_path_text("workstation:/data/study/a.mnc") == "/data/study/a.mnc",
          "1.3 clean_path_text strips workstation prefix workstation:/...")
    check(launcher.clean_path_text("K:/data/a.mnc") == "K:/data/a.mnc",
          "1.3 clean_path_text preserves single-letter Windows drive K:/...")
    check(launcher.clean_path_text("/data/my\\ folder/scan\\ 1.mnc") == "/data/my folder/scan 1.mnc",
          "1.3 clean_path_text unescapes shell-escaped spaces")
    # 2. LauncherState with root_dir (no files in sub_dir): previously crashed with NameError path_is_inside_root!
    state = launcher.LauncherState(
        files=[], roots=[launcher.ServedRoot(os.path.realpath(root_dir), os.path.realpath(root_dir))],
        key="k13", page_path=tree["page"], port=8797, wsl=False,
    )
    host = {"Host": "127.0.0.1:8797"}
    # /api/save_check on writable subfolder inside --root
    q_chk = f"/api/save_check?dir={urllib.parse.quote(sub_dir)}&name=view_01.json&bytes=128&key=k13"
    s, chk = respond_json(launcher, state, "GET", q_chk, host)
    check(s == 200 and chk.get("ok") is True and chk.get("writable") is True and chk.get("exists") is False and chk.get("free_bytes", 0) > 0,
          f"1.3 GET /api/save_check allows writable --root subfolder (got {chk})")
    # /api/save_check refuses outside folder and executable extension
    q_chk_out = f"/api/save_check?dir={urllib.parse.quote(outside_dir)}&name=view_01.json&key=k13"
    s, chk_out = respond_json(launcher, state, "GET", q_chk_out, host)
    check(s == 200 and chk_out.get("ok") is False and chk_out.get("allowed") is False,
          "1.3 GET /api/save_check flags outside folder as not allowed")
    q_chk_badext = f"/api/save_check?dir={urllib.parse.quote(sub_dir)}&name=run.py&key=k13"
    s, chk_bad = respond_json(launcher, state, "GET", q_chk_badext, host)
    check(s == 200 and chk_bad.get("ok") is False, "1.3 GET /api/save_check rejects .py extension")
    # /api/save_check detects read-only folder (POSIX)
    if os.name == "posix" and os.geteuid() != 0:
        os.chmod(ro_dir, 0o500)
        try:
            q_chk_ro = f"/api/save_check?dir={urllib.parse.quote(ro_dir)}&name=out.png&key=k13"
            s, chk_ro = respond_json(launcher, state, "GET", q_chk_ro, host)
            check(s == 200 and chk_ro.get("ok") is False and chk_ro.get("writable") is False,
                  "1.3 GET /api/save_check detects read-only folder (writable=false)")
            hdrs_ro = {"Host": "127.0.0.1:8797", "Content-Type": "application/octet-stream", "Content-Length": "4"}
            s_ro, _ = respond_json(launcher, state, "POST", f"/api/save?dir={urllib.parse.quote(ro_dir)}&name=out.png&overwrite=0&key=k13", hdrs_ro, lambda n: b"1234")
            check(s_ro == 403, "1.3 POST /api/save refuses read-only folder with 403")
        finally:
            os.chmod(ro_dir, 0o700)
    # 3. POST /api/save inside --root subfolder for multiple MARVIN formats (.json, .png, .xfm, .txt) + mode 600 + verified=True
    for fname, body in [
        ("view_01.json", b'{"kind":"marvin-view","version":1}\n'),
        ("shot.png", PNG_TEST_BYTES),
        ("align.xfm", b"MNI Transform File\nLinear_Transform =\n1 0 0 0\n0 1 0 0\n0 0 1 0;\n"),
        ("lut.txt", b"0 Unknown 0 0 0 0\n1 Region 255 0 0 0\n"),
    ]:
        hdrs = {"Host": "127.0.0.1:8797", "Content-Type": "application/octet-stream", "Content-Length": str(len(body))}
        q = f"/api/save?dir={urllib.parse.quote(sub_dir)}&name={urllib.parse.quote(fname)}&overwrite=0&key=k13"
        s, res = respond_json(launcher, state, "POST", q, hdrs, lambda n, b=body: b)
        written_path = os.path.join(sub_dir, fname)
        mode_ok = os.name != "posix" or (os.stat(written_path).st_mode & 0o777) == 0o600
        check(s == 200 and res.get("ok") is True and res.get("verified") is True and res.get("bytes") == len(body)
              and open(written_path, "rb").read() == body and mode_ok,
              f"1.3 POST /api/save writes & verifies {fname} in --root subfolder (mode 600)")
    # /api/save_check now reports exists=True for view_01.json
    s, chk2 = respond_json(launcher, state, "GET", q_chk, host)
    check(s == 200 and chk2.get("exists") is True and chk2.get("existing_bytes") > 0,
          "1.3 GET /api/save_check reports exists=true + existing_bytes after write")
    # 4. WSL save path helper does not crash with NameError (wsl=True with Linux path under root)
    state_wsl = launcher.LauncherState(
        files=[], roots=[launcher.ServedRoot(os.path.realpath(root_dir), os.path.realpath(root_dir))],
        key="k13w", page_path=tree["page"], port=8797, wsl=True,
    )
    hdrs_w = {"Host": "127.0.0.1:8797", "Content-Type": "application/octet-stream", "Content-Length": "5"}
    s_w, res_w = respond_json(launcher, state_wsl, "POST", f"/api/save?dir={urllib.parse.quote(sub_dir)}&name=wsl_ok.txt&overwrite=0&key=k13w", hdrs_w, lambda n: b"hello")
    check(s_w == 200 and res_w.get("verified") is True, "1.3 POST /api/save under wsl=True succeeds without NameError")
    # 5. GET /api/browse lists allowed root/subfolders, hides outward symlinks, refuses outside folder
    s_br0, br0 = respond_json(launcher, state, "GET", "/api/browse?key=k13", host)
    check(s_br0 == 200 and os.path.realpath(root_dir) in br0.get("roots", []), "1.3 GET /api/browse with empty dir returns allowed roots")
    s_br1, br1 = respond_json(launcher, state, "GET", f"/api/browse?dir={urllib.parse.quote(root_dir)}&key=k13", host)
    names1 = [e["name"] for e in br1.get("entries", [])]
    check(s_br1 == 200 and "exports" in names1 and "subject_a.mnc" in names1
          and "link_outside_dir" not in names1 and "link_outside_file.mnc" not in names1 and br1.get("parent") is None,
          f"1.3 GET /api/browse lists allowed entries & hides outward symlinks (entries={names1})")
    s_br2, br2 = respond_json(launcher, state, "GET", f"/api/browse?dir={urllib.parse.quote(sub_dir)}&key=k13", host)
    check(s_br2 == 200 and br2.get("parent") == os.path.realpath(root_dir), "1.3 GET /api/browse returns allowed parent for subfolder")
    s_brout, _ = respond_json(launcher, state, "GET", f"/api/browse?dir={urllib.parse.quote(outside_dir)}&key=k13", host)
    check(s_brout == 403, "1.3 GET /api/browse outside allowed roots -> 403")
    # 6. Auto-allowed parent folder when --root is omitted + persistent roots config via MARVIN_ROOTS_CONFIG
    cfg_env = dict(environment)
    cfg_file = os.path.join(tree["base"], "test_roots.json")
    cfg_env["MARVIN_ROOTS_CONFIG"] = cfg_file
    rc_auto, out_auto = run_command([python, LAUNCHER_PROGRAM, "--dry-run", "--page", tree["page"], scan_in_root], cfg_env)
    check(rc_auto == 0 and f"root: {os.path.realpath(root_dir)}" in out_auto,
          "1.3 CLI without --root auto-allows opened file's parent folder")
    rc_strict, out_strict = run_command([python, LAUNCHER_PROGRAM, "--dry-run", "--strict-roots", "--page", tree["page"], scan_in_root], cfg_env)
    check(rc_strict == 0 and "0 root folder(s)" in out_strict,
          "1.3 CLI with --strict-roots does not auto-allow parent folders")
    rc_save_r, _ = run_command([python, LAUNCHER_PROGRAM, "--dry-run", "--save-root", sub_dir, "--page", tree["page"]], cfg_env)
    rc_use_r, out_use_r = run_command([python, LAUNCHER_PROGRAM, "--dry-run", "--page", tree["page"]], cfg_env)
    check(rc_save_r == 0 and rc_use_r == 0 and os.path.isfile(cfg_file) and f"root: {os.path.realpath(sub_dir)}" in out_use_r,
          "1.3 --save-root persists root in roots.json and subsequent runs load it automatically")


def check_marvin14_history_and_updates(launcher, tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """MARVIN 1.4 (DOC_LEVEL=ULTRA): stable default port 18765, POST /api/history_probe,
    POST /api/history_write (replace + append + mode 600 + byte verify + traversal/suffix guards),
    GET /api/history_discover + history_index.json, GET /api/history_read, and make_release.py
    critical urgency/message fields."""
    # 1. Verify the stable default port constant is 18765 so browser origin storage persists across runs.
    check(getattr(launcher, "PREFERRED_DEFAULT_PORT", None) == 18765,
          f"1.4 PREFERRED_DEFAULT_PORT is 18765 (got {getattr(launcher, 'PREFERRED_DEFAULT_PORT', None)})")

    # 2. Prepare synthetic writable, read-only, and outside-root folders inside the test temp tree.
    root_dir = os.path.join(tree["base"], "marvin14_root")
    ro_dir = os.path.join(root_dir, "readonly_dir")
    outside_dir = os.path.join(tree["base"], "marvin14_outside")
    os.makedirs(root_dir, exist_ok=True)
    os.makedirs(ro_dir, exist_ok=True)
    os.makedirs(outside_dir, exist_ok=True)
    # Build a synthetic LauncherState with `root_dir` as its sole allowed root.
    state = launcher.LauncherState(
        files=[],
        roots=[launcher.ServedRoot(os.path.realpath(root_dir), os.path.realpath(root_dir))],
        key="k14",
        page_path=tree["page"],
        port=8798,
        wsl=False,
    )
    host = {"Host": "127.0.0.1:8798"}
    folder_name = "volume_ukbb_mnc_to_volume_target_nii_gz_marvin_reg"

    # 3. POST /api/history_probe on a writable root folder must return `writable: True`.
    q_probe = f"/api/history_probe?dir={urllib.parse.quote(root_dir)}&key=k14"
    s, res = respond_json(launcher, state, "POST", q_probe, host, lambda n: b"")
    check(s == 200 and res.get("writable") is True and res.get("ok") is True,
          f"1.4 POST /api/history_probe allows writable folder (got {res})")

    # 4. POST /api/history_probe outside `--root` must report `writable: False` with reason.
    q_probe_out = f"/api/history_probe?dir={urllib.parse.quote(outside_dir)}&key=k14"
    s_out, res_out = respond_json(launcher, state, "POST", q_probe_out, host, lambda n: b"")
    check(s_out == 200 and res_out.get("writable") is False and "outside" in str(res_out.get("reason", "")).lower(),
          f"1.4 POST /api/history_probe refuses outside-root folder (got {res_out})")

    # 5. POST /api/history_probe on a read-only folder (POSIX non-root) must report `writable: False`.
    if os.name == "posix" and os.geteuid() != 0:
        os.chmod(ro_dir, 0o500)
        try:
            q_probe_ro = f"/api/history_probe?dir={urllib.parse.quote(ro_dir)}&key=k14"
            s_ro, res_ro = respond_json(launcher, state, "POST", q_probe_ro, host, lambda n: b"")
            check(s_ro == 200 and res_ro.get("writable") is False and bool(res_ro.get("reason")),
                  f"1.4 POST /api/history_probe detects read-only folder (got {res_ro})")
        finally:
            os.chmod(ro_dir, 0o700)

    # 6. POST /api/history_write: replace write (`registration.json`) + append (`steps.jsonl`).
    reg_json_bytes = json.dumps({"kind": "marvin-registration-history", "pair_base": "volume_ukbb_mnc_to_volume_target_nii_gz", "moving": "volume_ukbb.mnc", "target": "volume_target.nii.gz"}).encode("utf-8")
    q_w1 = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(folder_name)}&rel=registration.json&mode=replace&key=k14"
    hdrs1 = {"Host": "127.0.0.1:8798", "Content-Type": "application/json", "Content-Length": str(len(reg_json_bytes))}
    s_w1, r_w1 = respond_json(launcher, state, "POST", q_w1, hdrs1, lambda n, b=reg_json_bytes: b)
    session_dir = os.path.join(root_dir, folder_name)
    written_reg = os.path.join(session_dir, "registration.json")
    mode_dir_ok = os.name != "posix" or (os.stat(session_dir).st_mode & 0o777) == 0o700
    mode_file_ok = os.name != "posix" or (os.stat(written_reg).st_mode & 0o777) == 0o600
    check(s_w1 == 200 and r_w1.get("ok") is True and r_w1.get("verified") is True and mode_dir_ok and mode_file_ok,
          f"1.4 POST /api/history_write writes registration.json (mode 700/600, verified={r_w1.get('verified')})")

    # Append two lines to `steps.jsonl` and verify both lines persist in order.
    step1 = b'{"step":1,"what":"init"}\n'
    step2 = b'{"step":2,"what":"nudge"}\n'
    for line_bytes in (step1, step2):
        q_ap = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(folder_name)}&rel=steps.jsonl&mode=append&key=k14"
        h_ap = {"Host": "127.0.0.1:8798", "Content-Type": "application/octet-stream", "Content-Length": str(len(line_bytes))}
        s_ap, r_ap = respond_json(launcher, state, "POST", q_ap, h_ap, lambda n, b=line_bytes: b)
        check(s_ap == 200 and r_ap.get("ok") is True, "1.4 POST /api/history_write appends line to steps.jsonl")
    steps_disk = open(os.path.join(session_dir, "steps.jsonl"), "rb").read()
    check(steps_disk == step1 + step2, "1.4 steps.jsonl holds both appended NDJSON lines in order")

    # 7. Path-traversal and invalid-suffix guards on /api/history_write.
    q_bad_folder = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder=not_a_history_dir&rel=steps.jsonl&mode=replace&key=k14"
    s_bf, _ = respond_json(launcher, state, "POST", q_bad_folder, {"Host": "127.0.0.1:8798", "Content-Length": "2"}, lambda n: b"{}")
    q_bad_trav = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(folder_name)}&rel=../escape.txt&mode=replace&key=k14"
    s_bt, _ = respond_json(launcher, state, "POST", q_bad_trav, {"Host": "127.0.0.1:8798", "Content-Length": "2"}, lambda n: b"{}")
    check(s_bf == 400 and s_bt == 400, f"1.4 POST /api/history_write rejects invalid folder suffix ({s_bf}) and traversal ({s_bt})")

    # 8. GET /api/history_discover finds the session & GET /api/history_read reads registration.json back verbatim.
    q_disc = "/api/history_discover?key=k14"
    s_d, r_d = respond_json(launcher, state, "GET", q_disc, host)
    sessions = r_d.get("sessions") or []
    check(s_d == 200 and any(x.get("folder") == folder_name for x in sessions),
          f"1.4 GET /api/history_discover finds {folder_name} ({len(sessions)} session(s))")
    q_rd = f"/api/history_read?dir={urllib.parse.quote(session_dir)}&rel=registration.json&key=k14"
    s_r, _, b_r = launcher.respond(state, "GET", q_rd, host)
    check(s_r == 200 and b"".join(b_r) == reg_json_bytes,
          "1.4 GET /api/history_read returns exact registration.json bytes")

    # 9. make_release.py --urgency critical --message "..." writes urgency + message into marvin_update.json.
    crit_dir = os.path.join(tree["base"], "release_critical_v14")
    crit_msg = "Critical safety update: automatic registration history on disk."
    rc_crit, out_crit = run_command([python, RELEASE_BUILDER, "--output", crit_dir, "--urgency", "critical", "--message", crit_msg], environment)
    if rc_crit == 0:
        crit_doc = read_json_file(os.path.join(crit_dir, "marvin_update.json"))
        check(crit_doc.get("urgency") == "critical" and crit_doc.get("message") == crit_msg,
              "1.4 make_release --urgency critical embeds urgency & message in marvin_update.json")
    else:
        check(False, f"1.4 make_release --urgency critical failed (rc={rc_crit}): {out_crit}")


def check_marvin15_history(launcher, tree: Dict[str, object]) -> None:
    """MARVIN 1.5/1.6 (DOC_LEVEL=ULTRA): MARVIN_VERSION == 1.6, POST /api/history_write mode=delete,
    *_marvin_tags suffix & tag_sessions discovery, and indexed custom-folder write permission."""
    check(launcher.MARVIN_VERSION == "1.7.1", f"1.7.1 MARVIN_VERSION is '1.7.1' (got {launcher.MARVIN_VERSION!r})")

    root_dir = os.path.join(tree["base"], "marvin15_root")
    custom_dir = os.path.join(tree["base"], "marvin15_custom_outside_root")
    os.makedirs(root_dir, exist_ok=True)
    os.makedirs(custom_dir, exist_ok=True)
    state = launcher.LauncherState(
        files=[],
        roots=[launcher.ServedRoot(os.path.realpath(root_dir), os.path.realpath(root_dir))],
        key="k15",
        page_path=tree["page"],
        port=8799,
        wsl=False,
    )
    host = {"Host": "127.0.0.1:8799"}

    # 1. Write & delete Landmarks_for_MarvinRegister.tag via mode=delete (idempotent on second delete).
    reg_folder = "rB_nii_gz_to_rA_nii_gz_marvin_reg"
    tag_bytes = b"MNI Tag Point File\nVolumes = 2;\nPoints =\n 1 2 3 1 2 3 \"L1\";\n"
    q_wr = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(reg_folder)}&rel=Landmarks_for_MarvinRegister.tag&mode=replace&key=k15"
    s_wr, r_wr = respond_json(launcher, state, "POST", q_wr, {"Host": "127.0.0.1:8799", "Content-Length": str(len(tag_bytes))}, lambda n: tag_bytes)
    tag_disk = os.path.join(root_dir, reg_folder, "Landmarks_for_MarvinRegister.tag")
    check(s_wr == 200 and r_wr.get("ok") is True and os.path.isfile(tag_disk), "1.5 POST /api/history_write writes Landmarks_for_MarvinRegister.tag")
    q_del = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(reg_folder)}&rel=Landmarks_for_MarvinRegister.tag&mode=delete&key=k15"
    s_del1, r_del1 = respond_json(launcher, state, "POST", q_del, {"Host": "127.0.0.1:8799", "Content-Length": "0"}, lambda n: b"")
    s_del2, r_del2 = respond_json(launcher, state, "POST", q_del, {"Host": "127.0.0.1:8799", "Content-Length": "0"}, lambda n: b"")
    check(s_del1 == 200 and r_del1.get("deleted") is True and not os.path.exists(tag_disk) and s_del2 == 200 and r_del2.get("deleted") is False,
          f"1.5 POST /api/history_write mode=delete removes stale .tag cleanly and is idempotent ({r_del1}, {r_del2})")

    # 2. Display tags history folder (*_marvin_tags): write tags.json + Tags_for_MarvinDisplay.tag & discover in tag_sessions.
    tags_folder = "rA_nii_gz_marvin_tags"
    tags_json = json.dumps({"schema": "marvin-display-tags-v1", "scan": {"name": "rA.nii.gz"}, "tag_count": 1}).encode("utf-8")
    q_tj = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(tags_folder)}&rel=tags.json&mode=replace&key=k15"
    s_tj, r_tj = respond_json(launcher, state, "POST", q_tj, {"Host": "127.0.0.1:8799", "Content-Length": str(len(tags_json))}, lambda n: tags_json)
    disp_tag_bytes = b"MNI Tag Point File\nVolumes = 1;\nPoints =\n 0 0 0 \"P1\";\n"
    q_dt = f"/api/history_write?dir={urllib.parse.quote(root_dir)}&folder={urllib.parse.quote(tags_folder)}&rel=Tags_for_MarvinDisplay.tag&mode=replace&key=k15"
    s_dt, r_dt = respond_json(launcher, state, "POST", q_dt, {"Host": "127.0.0.1:8799", "Content-Length": str(len(disp_tag_bytes))}, lambda n: disp_tag_bytes)
    s_disc, r_disc = respond_json(launcher, state, "GET", "/api/history_discover?key=k15", host)
    tag_sessions = r_disc.get("tag_sessions") or []
    check(s_tj == 200 and r_tj.get("ok") and s_dt == 200 and r_dt.get("ok") and s_disc == 200 and any(x.get("folder") == tags_folder for x in tag_sessions),
          f"1.5 *_marvin_tags writes & is discovered in tag_sessions ({len(tag_sessions)} tag session(s))")

    # 3. Indexed custom session folder outside --root is allowed for history_write & history_read, while unknown outside folder remains 403.
    custom_sess = os.path.join(custom_dir, "custom_pair_marvin_reg")
    os.makedirs(custom_sess, exist_ok=True)
    launcher.record_history_index_entry(
        os.path.realpath(custom_sess),
        os.path.realpath(custom_dir),
        "custom_pair_marvin_reg",
        {"kind": "registration", "pair_key": "custom"},
    )
    q_cust_ok = f"/api/history_write?dir={urllib.parse.quote(custom_dir)}&folder=custom_pair_marvin_reg&rel=steps.jsonl&mode=append&key=k15"
    s_co, r_co = respond_json(launcher, state, "POST", q_cust_ok, {"Host": "127.0.0.1:8799", "Content-Length": "11"}, lambda n: b'{"step":1}\n')
    q_unk = f"/api/history_write?dir={urllib.parse.quote(custom_dir)}&folder=unknown_pair_marvin_reg&rel=steps.jsonl&mode=append&key=k15"
    s_unk, _ = respond_json(launcher, state, "POST", q_unk, {"Host": "127.0.0.1:8799", "Content-Length": "11"}, lambda n: b'{"step":1}\n')
    check(s_co == 200 and r_co.get("ok") is True and s_unk == 403,
          f"1.5 indexed custom session folder allows write after Continue (status={s_co}), unindexed outside folder stays 403 (status={s_unk})")


# =====================================================================================================
# SECTION 8. The installer, the release files and the update check from GitHub
# =====================================================================================================
#
# Everything runs inside the temporary folder: fake home folders (HOME points there), copies made by
# install_marvin.sh, and a small web server on 127.0.0.1 that plays the part of the GitHub releases
# (MARVIN_UPDATE_URL points the launcher at it). No request leaves this computer. The "newer" release is
# version 9.9, built from the real files with MARVIN_VERSION changed (or, for the checks of the
# automatic restart, a tiny stand-in program that prints its arguments).
#
# The parts, run by check_install_and_updates() at the end of this section:
#   check_update_units       functions called directly (no files, no network);
#   check_own_copy_units     own_copy_wanted / own_copy_problem (section 13c of marvin_open.py) directly;
#   check_release_builder    src/make_release.py writes the three release files;
#   check_installer          install_marvin.sh in fake home folders;
#   check_explicit_updates   `marvin --update` against the test server;
#   check_automatic_updates  the check at the start of `marvin`, inside a pseudo-terminal.
#   check_upgrade_from_shared_folder  a home whose `marvin` links into a read-only shared folder (a lab
#                            folder): the quiet cases, the folder's owner, the automatic move to an own
#                            copy on a terminal and its update question, no second move, --update
#                            through the link; then a member who never installed, a failed install, and a
#                            link into the source tree.

# The version the fake newer release carries (higher than any real version for a long time).
NEWER_TEST_VERSION = "9.9"

# The stand-in for a newer marvin_open.py: it carries the version line that the updater checks
# (check_unpacked_program in marvin_open.py looks for `MARVIN_VERSION = "9.9"`) and prints the arguments
# it was started with, so the restart after an update can be seen in the output.
# `repr(list)` writes the list with quotes, for example ['--no-update-check', 'scan.mnc'].
STAND_IN_PROGRAM_TEXT = (
    '#!/usr/bin/env python3\n'
    '"""Stand-in for a newer marvin_open.py (written by check_launcher.py): prints its arguments."""\n'
    'import sys\n'
    f'MARVIN_VERSION = "{NEWER_TEST_VERSION}"\n'
    f'print("STAND-IN {NEWER_TEST_VERSION} ARGS: " + repr(sys.argv[1:]))\n'
)

# The repository's top folder (HERE is src/, so its parent folder), the release builder and the installer.
REPOSITORY_TOP = os.path.dirname(HERE)
RELEASE_BUILDER = os.path.join(HERE, "make_release.py")
INSTALLER = os.path.join(LAUNCHER_FOLDER, "install_marvin.sh")

# The time stamp written into the test archives (2026-11-22 00:00 UTC, as for release 1.3). Any fixed
# number works; a fixed one keeps the archives the same from run to run.
TEST_ARCHIVE_TIME_STAMP = 1795305600


def load_release_builder_module():
    """Import src/make_release.py as a module (the way load_launcher_module imports the launcher).

    Returns the module object; its functions (build_archive, update_info_document, read_citation_fields,
    read_launcher_settings) and its list ARCHIVE_FILES are then used directly by the checks.
    """
    # `spec_from_file_location(name, path)` describes a module that lives in a file outside sys.path;
    # `module_from_spec` makes the empty module; `exec_module` runs the file's code inside it (the code
    # under `if __name__ == "__main__":` does not run, because the module's name is "make_release").
    spec = importlib.util.spec_from_file_location("make_release", RELEASE_BUILDER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ReleaseServer:
    """A web server on 127.0.0.1 (a free port) that answers GET requests from a dictionary.

    It plays the part of https://github.com/waadgo/MARVIN/releases/latest/download/: the launcher reads
    marvin_update.json there and then the archive named inside it, from the same folder of the address.

    Attributes:
        files:    {"/marvin_update.json": b"...", "/marvin-9.9.tar.gz": b"..."}; any other path gets 404.
                  The checks replace this dictionary to publish another release.
        requests: every path asked for, in order. A check empties it and reads its length afterwards to
                  see whether the launcher used the network at all.
        address:  "http://127.0.0.1:<port>/marvin_update.json", the value for MARVIN_UPDATE_URL.
        redirect_address: "http://127.0.0.1:<port>/latest/marvin_update.json". Every path below /latest/
                  is answered as GitHub answers .../releases/latest/download/<file>: a 302 redirect to
                  another host name (localhost, /tagged/<file>), then a second 302 back to 127.0.0.1
                  (/assets/<file>), which finally serves files["/<file>"]. Both redirects and the
                  change of host are what the launcher meets on github.com.
    """

    def __init__(self) -> None:
        self.files = {}
        self.requests = []
        # The handler class below needs this object. A class defined inside a method can read the
        # method's local names, so `release_server` is visible inside it.
        release_server = self

        # `http.server.BaseHTTPRequestHandler` reads one request; the server calls do_GET for a GET.
        class ReleaseRequestHandler(http.server.BaseHTTPRequestHandler):
            """Answers GET from release_server.files; prints nothing."""

            def do_GET(self) -> None:
                # `self.path` is the asked path, for example "/marvin_update.json".
                release_server.requests.append(self.path)
                # The two GitHub-like redirects: /latest/<file> -> localhost /tagged/<file> -> 127.0.0.1
                # /assets/<file>. `text[len(prefix):]` is the text after the prefix.
                port = release_server.server.server_address[1]
                for prefix, next_address in (("/latest/", f"http://localhost:{port}/tagged/"),
                                             ("/tagged/", f"http://{LOOPBACK}:{port}/assets/")):
                    if self.path.startswith(prefix):
                        self.send_response(302)
                        self.send_header("Location", next_address + self.path[len(prefix):])
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                # /assets/<file> is served as /<file>; any other path as it is.
                served_path = self.path
                if served_path.startswith("/assets/"):
                    served_path = "/" + served_path[len("/assets/"):]
                body = release_server.files.get(served_path)
                # Not published: 404 with an empty body, as GitHub answers for a missing release asset.
                if body is None:
                    self.send_response(404)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                # Published: 200, the length, then the bytes.
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            # The base class prints one line per request on standard error; this keeps the test output clean.
            def log_message(self, format_text, *format_arguments) -> None:
                return

        # `(LOOPBACK, 0)`: listen on 127.0.0.1 only; port 0 lets the system pick a free port, which
        # `server_address[1]` then holds. ThreadingHTTPServer answers each request in its own thread.
        self.server = http.server.ThreadingHTTPServer((LOOPBACK, 0), ReleaseRequestHandler)
        self.address = f"http://{LOOPBACK}:{self.server.server_address[1]}/marvin_update.json"
        self.redirect_address = f"http://{LOOPBACK}:{self.server.server_address[1]}/latest/marvin_update.json"
        # `serve_forever` answers requests until shutdown(); daemon=True: the thread never keeps this
        # program from ending, even after an unexpected error.
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        # DEBUG CHECK: self.address looks like "http://127.0.0.1:41234/marvin_update.json".

    def close(self) -> None:
        """Stop the server thread and close its socket."""
        self.server.shutdown()
        self.server.server_close()


def write_release_files(folder: str, version: str, stand_in: bool) -> List[Tuple[str, str]]:
    """Write the 7 files of a test release into folder.

    Parameters:
        folder:   a new folder inside the temporary folder.
        version:  the version written into marvin_open.py's MARVIN_VERSION line.
        stand_in: True = marvin_open.py is STAND_IN_PROGRAM_TEXT instead of the real program.
    Returns:
        (archive name, path) pairs in the order of make_release.ARCHIVE_FILES, ready for build_archive.
    """
    builder = load_release_builder_module()
    file_paths = []
    os.makedirs(folder, exist_ok=True)
    # ARCHIVE_FILES holds (name in the archive, path inside the repository) pairs, for example
    # ("marvin_open.py", "src/launcher/marvin_open.py").
    for archive_name, relative_path in builder.ARCHIVE_FILES:
        with open(os.path.join(REPOSITORY_TOP, relative_path), mode="rb") as source_file:
            file_bytes = source_file.read()
        if archive_name == "marvin_open.py":
            if stand_in:
                file_bytes = STAND_IN_PROGRAM_TEXT.encode("utf-8")
            else:
                launcher_text = file_bytes.decode("utf-8")
                # `re.sub(pattern, replacement, text, count=1, flags=re.MULTILINE)` replaces the first
                # match. Pattern parts: `^` = start of a line (re.MULTILINE makes it match at every line
                # start, not only at the start of the text); `MARVIN_VERSION = "` = those characters;
                # `[0-9.]+` = one or more digits or dots; `"` = the closing quote.
                launcher_text = re.sub(r'^MARVIN_VERSION = "[0-9.]+"', f'MARVIN_VERSION = "{version}"',
                                       launcher_text, count=1, flags=re.MULTILINE)
                file_bytes = launcher_text.encode("utf-8")
        file_paths.append((archive_name, write_file(os.path.join(folder, archive_name), file_bytes)))
    # DEBUG CHECK: len(file_paths) == 7; the names are those of launcher.APP_FILE_NAMES.
    return file_paths


def publish_release(server: ReleaseServer, version: str, file_paths: List[Tuple[str, str]],
                    wrong_checksum: bool = False) -> None:
    """Build an archive with make_release.build_archive and put it and marvin_update.json on the server.

    Parameters:
        server, version, file_paths: the test server, the announced version, the files to pack (a list
                    like the one write_release_files returns; extra pairs test unexpected entries).
        wrong_checksum: True writes the SHA-256 of other bytes into marvin_update.json, as a damaged or
                    changed download would look to the launcher.
    """
    builder = load_release_builder_module()
    # The same functions that build the real release, so the test archives have the real layout.
    archive_bytes = builder.build_archive(version, file_paths, TEST_ARCHIVE_TIME_STAMP)
    info_document = builder.update_info_document(version, archive_bytes)
    if wrong_checksum:
        info_document["archive_sha256"] = sha256_of(b"other bytes")
    # `json.dumps(dictionary)` writes the dictionary as JSON text; `.encode` turns it into bytes.
    server.files = {
        "/marvin_update.json": json.dumps(info_document).encode("utf-8"),
        f"/marvin-{version}.tar.gz": archive_bytes,
    }


def install_environment(environment: Dict[str, str], home_folder: str, python: str,
                        server: ReleaseServer) -> Dict[str, str]:
    """The environment for the installer and the installed `marvin` in one fake home folder.

    HOME = home_folder; the tested Python (--python) is the first `python3` on the PATH (a symbolic link
    in home_folder/test_python), so the installer and marvin_open.sh find it; MARVIN_UPDATE_URL = the
    test server; MARVIN_NO_UPDATE_CHECK is removed, so a value set in the tester's own shell has no effect.
    """
    os.makedirs(home_folder, exist_ok=True)
    python_folder = os.path.join(home_folder, "test_python")
    os.makedirs(python_folder, exist_ok=True)
    python_link = os.path.join(python_folder, "python3")
    # `os.path.lexists` is True also for a link whose target is missing; the link is made only once.
    if not os.path.lexists(python_link):
        os.symlink(python, python_link)
    install_env = dict(environment)
    install_env["HOME"] = home_folder
    # `os.pathsep` is ":" on Linux and macOS: the test Python's folder goes before the usual PATH.
    install_env["PATH"] = python_folder + os.pathsep + environment.get("PATH", "")
    install_env["MARVIN_UPDATE_URL"] = server.address
    # Isolate fake-home launcher tests from any real shared site_tools.json on the test workstation.
    install_env["MARVIN_SITE_TOOLS_CONFIG"] = "none"
    # `dict.pop(key, None)` removes the key when it is there and does nothing otherwise.
    install_env.pop("MARVIN_NO_UPDATE_CHECK", None)
    return install_env


def fresh_copy(base_folder: str, name: str, python: str, environment: Dict[str, str],
               server: ReleaseServer, extra_options: Optional[List[str]] = None) -> Tuple[str, Dict[str, str], int, str]:
    """Install MARVIN from this source tree into a new fake home base_folder/name.

    Parameters:
        extra_options: more installer options, for example ["--dry-run"] (None = none).
    Returns:
        (install folder ~/.local/share/marvin of that home, environment for that home, installer exit
        status, installer output).
    """
    home_folder = os.path.join(base_folder, name)
    install_env = install_environment(environment, home_folder, python, server)
    # An empty ~/.bashrc, so the installer's PATH lines go into the fake home's file only.
    write_text(os.path.join(home_folder, ".bashrc"), "")
    # `x or []`: an empty list when extra_options is None.
    command = ["bash", INSTALLER] + (extra_options or [])
    status, output = run_command(command, install_env)
    return os.path.join(home_folder, ".local", "share", "marvin"), install_env, status, output


def file_digests(folder: str, names) -> Dict[str, str]:
    """{name: SHA-256 of folder/name} for the names that exist; used to see whether files changed."""
    digests = {}
    for name in names:
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            with open(path, mode="rb") as digest_file:
                digests[name] = sha256_of(digest_file.read())
    return digests


def read_json_file(path: str) -> object:
    """Parse a JSON file (update_check.json, marvin_update.json) into Python values."""
    with open(path, mode="r", encoding="utf-8") as json_file:
        return json.load(json_file)


def run_with_answer(command: List[str], environment: Dict[str, str], answer_text: str) -> Tuple[int, str]:
    """Run a command with answer_text as its standard input (a pipe, not a terminal).

    `marvin --update` asks its question also without a terminal and reads the answer from standard input,
    so this is how the explicit update is answered. Returns (exit status, output text).
    """
    # `input=bytes` writes the bytes into the program's standard input, then closes it (end of file).
    completed = subprocess.run(command, input=answer_text.encode("utf-8"), stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, env=environment, timeout=SUBPROCESS_TIMEOUT_SECONDS)
    return completed.returncode, completed.stdout.decode("utf-8", errors="replace")


def run_in_terminal(command: List[str], environment: Dict[str, str], answer_text: Optional[str]) -> Tuple[int, str]:
    """Run a command inside a pseudo-terminal, so the launcher sees a terminal (isatty() is True).

    `pty.openpty()` makes a pair of connected ends: the program gets the "slave" end as its input and
    outputs; this function reads and writes the "master" end, like a person at a keyboard. When the text
    "Answer yes/no:" appears, answer_text is typed (None = never type anything; a question would then
    wait until the time limit and the check fails).
    Returns (exit status, everything the program printed, including the echo of the typed answer).
    """
    master_end, slave_end = pty.openpty()
    # close_fds=True: the program inherits only its three standard streams.
    process = subprocess.Popen(command, stdin=slave_end, stdout=slave_end, stderr=slave_end, env=environment,
                               close_fds=True)
    # This process keeps only the master end; when the program ends, reading the master end then stops.
    os.close(slave_end)
    printed = bytearray()
    answered = False
    # `time.monotonic()` is a clock that never jumps; the loop stops at the time limit in any case.
    deadline = time.monotonic() + SUBPROCESS_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        # `select.select([end], [], [], 0.2)` waits at most 0.2 s until the end has something to read;
        # it returns the list of ends that are ready (empty after the 0.2 s).
        readable, _, _ = select.select([master_end], [], [], 0.2)
        if readable:
            try:
                piece = os.read(master_end, 4096)
            except OSError:
                # Linux reports an error (EIO) on the master end once the program has closed the terminal.
                piece = b""
            # b"" = the program closed the terminal (it ended).
            if not piece:
                break
            printed.extend(piece)
            # Type the answer once, when the question is complete. A terminal turns the typed "\r" into
            # a line end, as the Enter key does.
            if answer_text is not None and not answered and b"Answer yes/no:" in printed:
                os.write(master_end, answer_text.encode("utf-8"))
                answered = True
        # Nothing to read and the program has ended: stop waiting.
        elif process.poll() is not None:
            break
    # Past the time limit: stop the program (only this test's own child process).
    if process.poll() is None:
        process.kill()
    process.wait(timeout=10)
    os.close(master_end)
    return process.returncode, printed.decode("utf-8", errors="replace")


def check_update_units(launcher) -> None:
    """version_tuple, is_newer_version, automatic_check_wanted, and the agreement of the release parts."""
    # Version texts: two to four parts of digits.
    check(launcher.version_tuple("1.3") == (1, 3) and launcher.version_tuple("1.10.2") == (1, 10, 2),
          "updates: version_tuple reads 1.3 and 1.10.2")
    bad_versions = ["1", "v1.3", "1.3a", "", "1..3", "1.2.3.4.5", None, 13, "1.3 "]
    all_refused = True
    for bad_version in bad_versions:
        if launcher.version_tuple(bad_version) is not None:
            all_refused = False
    check(all_refused, "updates: version_tuple refuses 1, v1.3, 1.3a, empty, 1..3, five parts, null, a number")
    # Numbers, not texts, are compared: as texts "1.10" < "1.9".
    check(launcher.is_newer_version("1.10", "1.9") and launcher.is_newer_version("1.3.1", "1.3")
          and not launcher.is_newer_version("1.3", "1.3") and not launcher.is_newer_version("1.2", "1.3")
          and not launcher.is_newer_version("garbage", "1.3"),
          "updates: is_newer_version compares numbers (1.10 > 1.9), equal and older are not newer")

    # automatic_check_wanted: each check changes one argument of a case that gives True.
    # `argparse.Namespace(png=..., ...)` builds the object argparse would return, with only the three
    # options that the function reads. state="default" stands for the state of a fresh copy.
    def wanted(png=None, dry_run=False, no_update_check=False, environment=None, on_terminal=True,
               state="default", now_seconds=1_000_000_000.0) -> bool:
        arguments = argparse.Namespace(png=png, dry_run=dry_run, no_update_check=no_update_check)
        if state == "default":
            state = {"check_for_updates": True, "last_check_seconds": None, "declined_version": None}
        return launcher.automatic_check_wanted(arguments, environment or {}, on_terminal, state, now_seconds)

    # One day in seconds (24 * 3600), as the launcher defines it.
    day = launcher.UPDATE_CHECK_INTERVAL_SECONDS
    check(wanted(), "updates: automatic check wanted on a terminal in a fresh copy")
    check(not wanted(png="x.png") and not wanted(dry_run=True) and not wanted(no_update_check=True),
          "updates: no automatic check with --png, --dry-run, --no-update-check")
    check(not wanted(environment={"MARVIN_NO_UPDATE_CHECK": "1"}) and wanted(environment={"MARVIN_NO_UPDATE_CHECK": "0"}),
          "updates: MARVIN_NO_UPDATE_CHECK=1 turns it off, =0 does not")
    check(not wanted(on_terminal=False), "updates: no automatic check without a terminal (scripts, batch jobs)")
    check(not wanted(state=None), "updates: no automatic check without a usable update_check.json")
    check(not wanted(state={"check_for_updates": False}) and not wanted(state={"check_for_updates": "yes"}),
          "updates: \"check_for_updates\": false (or a text) turns it off")
    # now = 1,000,000,000 s; the last check 60 s less than a day before, 60 s more than a day before,
    # and one hour in the future (a clock that was wrong).
    check(not wanted(state={"check_for_updates": True, "last_check_seconds": 1_000_000_000 - day + 60})
          and wanted(state={"check_for_updates": True, "last_check_seconds": 1_000_000_000 - day - 60})
          and not wanted(state={"check_for_updates": True, "last_check_seconds": 1_000_000_000 + 3600}),
          "updates: at most once a day (a check 23 h 59 min ago waits; 24 h 1 min ago runs; a future time waits)")

    # The parts of a release must agree: the 7 names in make_release.py and marvin_open.py, the version
    # in CITATION.cff and marvin_open.py, the names in install_marvin.sh and the update address.
    builder = load_release_builder_module()
    builder_names = []
    for archive_name, _ in builder.ARCHIVE_FILES:
        builder_names.append(archive_name)
    check(tuple(builder_names) == launcher.APP_FILE_NAMES,
          "updates: make_release.py and marvin_open.py name the same 7 files in the same order")
    # read_citation_fields returns (version, date-released), for example ("1.3", "2026-11-22").
    citation_version, _ = builder.read_citation_fields(os.path.join(REPOSITORY_TOP, "CITATION.cff"))
    check(citation_version == launcher.MARVIN_VERSION,
          f"updates: MARVIN_VERSION ({launcher.MARVIN_VERSION}) equals the version in CITATION.cff ({citation_version})")
    # read_launcher_settings raises ValueError with a sentence when a part does not agree.
    try:
        settings_version = builder.read_launcher_settings(LAUNCHER_PROGRAM, INSTALLER)
        settings_ok = settings_version == launcher.MARVIN_VERSION
    except ValueError as settings_error:
        print(f"  ({settings_error})")
        settings_ok = False
    check(settings_ok, "updates: the installer lists the same 7 files and the update address is in the repository")


def check_release_builder(tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """make_release.py: the three files, a reproducible archive with exactly the 7 files."""
    first_folder = os.path.join(tree["base"], "release_first")
    second_folder = os.path.join(tree["base"], "release_second")
    # Two builds into two new folders, with the tested Python.
    status_first, output_first = run_command([python, RELEASE_BUILDER, "--output", first_folder], environment)
    status_second, _ = run_command([python, RELEASE_BUILDER, "--output", second_folder], environment)
    # `[0]` keeps the version of the (version, date) pair.
    version = load_release_builder_module().read_citation_fields(os.path.join(REPOSITORY_TOP, "CITATION.cff"))[0]
    archive_name = f"marvin-{version}.tar.gz"
    expected_names = sorted([archive_name, "marvin.html", "marvin_update.json"])
    check(status_first == 0 and status_second == 0 and sorted(os.listdir(first_folder)) == expected_names,
          f"make_release: writes {archive_name}, marvin_update.json and marvin.html")
    # Without a first build the other checks would only repeat the failure.
    if status_first != 0:
        print(output_first)
        return
    first_digests = file_digests(first_folder, expected_names)
    second_digests = file_digests(second_folder, expected_names)
    check(first_digests == second_digests, "make_release: two builds give the same bytes (reproducible archive)")
    # `tarfile.open(path, mode="r:gz")` reads a gzip-compressed tar archive; `getnames()` lists the
    # entries in their order, for example ["marvin-1.3", "marvin-1.3/marvin.html", ...].
    with tarfile.open(os.path.join(first_folder, archive_name), mode="r:gz") as archive:
        member_names = archive.getnames()
    expected_members = [f"marvin-{version}"]
    for file_name in load_launcher_module().APP_FILE_NAMES:
        expected_members.append(f"marvin-{version}/{file_name}")
    check(member_names == expected_members, "make_release: the archive holds the folder and exactly the 7 files")
    info_document = read_json_file(os.path.join(first_folder, "marvin_update.json"))
    check(info_document.get("archive_sha256") == first_digests[archive_name] and info_document.get("version") == version,
          "make_release: marvin_update.json carries the archive's SHA-256 and the version")
    # A third build into the full first folder must stop before writing anything.
    status_again, output_again = run_command([python, RELEASE_BUILDER, "--output", first_folder], environment)
    check(status_again == 2 and "not an empty folder" in output_again, "make_release: refuses a folder that is not empty (exit 2)")


def check_installer(tree: Dict[str, object], python: str, environment: Dict[str, str], server: ReleaseServer) -> None:
    """install_marvin.sh in fake homes: copy, link, state file, reinstall, refusals, link only, uninstall."""
    if shutil.which("bash") is None:
        skip("installer checks (bash not found)")
        return
    homes = os.path.join(tree["base"], "homes")
    launcher = load_launcher_module()
    # What a copy holds: the 7 files and the state file (sorted, as os.listdir has no fixed order).
    expected_names = sorted(list(launcher.APP_FILE_NAMES) + ["update_check.json"])

    # A dry run: it names what it would copy and makes neither the copy nor ~/.local/bin.
    install_folder, install_env, status, output = fresh_copy(homes, "dry_run_home", python, environment, server,
                                                             ["--dry-run"])
    dry_run_bin_folder = os.path.join(install_env["HOME"], ".local", "bin")
    check(status == 0 and not os.path.exists(dry_run_bin_folder) and not os.path.exists(install_folder)
          and "would copy 7 files" in output,
          "installer --dry-run: says what it would do and writes nothing")

    # A normal install in a fresh home.
    install_folder, install_env, status, output = fresh_copy(homes, "first_home", python, environment, server)
    check(status == 0, "installer: exit 0 in a fresh home")
    if status != 0:
        print(output)
        return
    check(sorted(os.listdir(install_folder)) == expected_names,
          "installer: ~/.local/share/marvin holds exactly the 7 files and update_check.json")
    modes_ok = True
    for file_name in launcher.APP_FILE_NAMES:
        # `stat.S_IMODE(st_mode)` keeps the permission bits only (for example 0o755).
        file_mode = stat.S_IMODE(os.stat(os.path.join(install_folder, file_name)).st_mode)
        expected_mode = 0o755 if file_name in launcher.EXECUTABLE_APP_FILE_NAMES else 0o644
        if file_mode != expected_mode:
            modes_ok = False
    check(modes_ok, "installer: the program files have mode 755, the others 644")
    link_path = os.path.join(install_env["HOME"], ".local", "bin", "marvin")
    check(os.path.islink(link_path) and os.readlink(link_path) == os.path.join(install_folder, "marvin_open.sh"),
          "installer: ~/.local/bin/marvin links to the copy's marvin_open.sh")
    check(read_json_file(os.path.join(install_folder, "update_check.json"))
          == {"check_for_updates": True, "declined_version": None, "last_check_seconds": None},
          "installer: update_check.json turns the check on, nothing checked or refused yet")
    # The copy has the same bytes as the source tree (page at the top, program in src/launcher).
    copied = file_digests(install_folder, ["marvin.html", "marvin_open.py"])
    source = {"marvin.html": file_digests(REPOSITORY_TOP, ["marvin.html"]).get("marvin.html"),
              "marvin_open.py": file_digests(LAUNCHER_FOLDER, ["marvin_open.py"]).get("marvin_open.py")}
    check(copied == source, "installer: the copied page and program are byte-identical to the source tree's")
    # The command through the link finds the copy's own page.
    status, output = run_command([link_path, "--dry-run"], install_env)
    check(status == 0 and os.path.join(install_folder, "marvin.html") in output,
          "installer: `marvin --dry-run` through the link uses the copy's page")
    check(not os.path.exists(os.path.join(LAUNCHER_FOLDER, "update_check.json")),
          "installer: nothing was written into the source tree")

    # A second run over the copy, after the checks were turned off by hand: the copy is renewed and the
    # "false" is kept (a reinstall must not turn the checks on again).
    state_path = os.path.join(install_folder, "update_check.json")
    write_text(state_path, '{\n  "check_for_updates": false,\n  "declined_version": null,\n  "last_check_seconds": null\n}\n')
    status, output = run_command(["bash", INSTALLER], install_env)
    check(status == 0 and sorted(os.listdir(install_folder)) == expected_names
          and read_json_file(state_path)["check_for_updates"] is False,
          "installer: a second run renews the copy and keeps \"check_for_updates\": false")

    # The README's way to turn the checks off later: the copy's own installer with --no-update-check.
    # Run from the copy, the installer only renews the link (nothing to copy) and writes "false".
    write_text(state_path, '{\n  "check_for_updates": true,\n  "declined_version": null,\n  "last_check_seconds": null\n}\n')
    files_before_rerun = file_digests(install_folder, launcher.APP_FILE_NAMES)
    status, output = run_command(["bash", os.path.join(install_folder, "install_marvin.sh"), "--no-update-check"], install_env)
    check(status == 0 and read_json_file(state_path)["check_for_updates"] is False
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == files_before_rerun and os.path.islink(link_path),
          "installer run from the copy with --no-update-check: writes \"false\", keeps the files and the link")

    # --no-update-check in a fresh home.
    install_folder_off, _, status, _ = fresh_copy(homes, "no_check_home", python, environment, server,
                                                  ["--no-update-check"])
    check(status == 0 and read_json_file(os.path.join(install_folder_off, "update_check.json"))["check_for_updates"] is False,
          "installer --no-update-check: writes \"check_for_updates\": false")

    # A folder that holds something else is refused, and nothing is written into it.
    foreign_folder = os.path.join(homes, "foreign_home", "tools")
    write_text(os.path.join(foreign_folder, "notes.txt"), "synthetic notes")
    _, _, status, output = fresh_copy(homes, "foreign_home", python, environment, server,
                                      ["--install-dir", foreign_folder])
    check(status == 2 and "not part of MARVIN" in output and sorted(os.listdir(foreign_folder)) == ["notes.txt"],
          "installer: a folder holding other files is refused (exit 2) and left as it was")

    # A folder with only the private Python of an earlier link-only install is accepted and kept.
    python_only_folder = os.path.join(homes, "python_only_home", ".local", "share", "marvin")
    write_text(os.path.join(python_only_folder, "python", "bin", "placeholder.txt"), "synthetic")
    install_folder_py, _, status, _ = fresh_copy(homes, "python_only_home", python, environment, server)
    check(status == 0 and "python" in os.listdir(install_folder_py) and "marvin_open.py" in os.listdir(install_folder_py),
          "installer: a folder holding only MARVIN's python/ is accepted and kept")

    # Link only: --install-dir = the installer's own folder (as in a git clone): only the link is made,
    # to the clone's marvin_open.sh; no copy and no update_check.json (a clone is updated with git pull).
    link_home = os.path.join(homes, "link_only_home")
    link_env = install_environment(environment, link_home, python, server)
    write_text(os.path.join(link_home, ".bashrc"), "")
    status, output = run_command(["bash", INSTALLER, "--install-dir", LAUNCHER_FOLDER], link_env)
    link_only_path = os.path.join(link_home, ".local", "bin", "marvin")
    # `os.path.realpath` resolves symbolic links in the folder's path, as the installer does.
    check(status == 0 and os.path.islink(link_only_path)
          and os.readlink(link_only_path) == os.path.join(os.path.realpath(LAUNCHER_FOLDER), "marvin_open.sh")
          and not os.path.exists(os.path.join(LAUNCHER_FOLDER, "update_check.json"))
          and not os.path.exists(os.path.join(link_home, ".local", "share", "marvin")),
          "installer --install-dir <its own folder>: only the link, no copy, no update_check.json")

    # Uninstall, run from the copy: the link goes, the copy stays, and the message names its folder.
    status, output = run_command(["bash", os.path.join(install_folder, "install_marvin.sh"), "--uninstall"], install_env)
    check(status == 0 and not os.path.lexists(link_path) and os.path.isdir(install_folder)
          and f"The MARVIN files are still in {install_folder}" in output,
          "installer --uninstall: removes the link, leaves the copy and names its folder")


def check_explicit_updates(tree: Dict[str, object], python: str, environment: Dict[str, str],
                           server: ReleaseServer) -> None:
    """`marvin --update`: not a copy, no release, no, a wrong checksum, an unexpected entry, a wrong
    version inside, yes, and the newest version."""
    if shutil.which("bash") is None:
        skip("update checks (bash not found)")
        return
    launcher = load_launcher_module()
    homes = os.path.join(tree["base"], "update_homes")
    releases = os.path.join(tree["base"], "update_releases")

    # The source tree is not a copy made by the installer: refused, and no request is sent.
    server.files = {}
    server.requests = []
    plain_env = dict(environment)
    plain_env["MARVIN_UPDATE_URL"] = server.address
    status, output = run_with_answer([python, LAUNCHER_PROGRAM, "--update"], plain_env, "yes\n")
    check(status == 2 and "not made by install_marvin.sh" in output and len(server.requests) == 0,
          "update --update in the source tree: refused (exit 2), no request sent")

    # A fresh copy for the following checks; `before` = its files' checksums, to see any change.
    install_folder, install_env, status, output = fresh_copy(homes, "explicit_home", python, environment, server)
    if status != 0:
        check(False, "update: the fresh copy for the update checks could not be installed")
        print(output)
        return
    # From here on through the two redirects, as on github.com (see ReleaseServer.redirect_address).
    install_env["MARVIN_UPDATE_URL"] = server.redirect_address
    program = os.path.join(install_folder, "marvin_open.py")
    before = file_digests(install_folder, launcher.APP_FILE_NAMES)
    download_folder = os.path.join(install_folder, launcher.UPDATE_DOWNLOAD_FOLDER_NAME)

    # No release yet (the server answers 404).
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    check(status == 2 and "could not download" in output and file_digests(install_folder, launcher.APP_FILE_NAMES) == before,
          "update --update with no release (404): exit 2, files unchanged")

    # A newer release, answered no.
    newer_files = write_release_files(os.path.join(releases, "real_newer"), NEWER_TEST_VERSION, stand_in=False)
    publish_release(server, NEWER_TEST_VERSION, newer_files)
    status, output = run_with_answer([python, program, "--update"], install_env, "no\n")
    state = launcher.read_update_state(install_folder)
    check(status == 0 and f"MARVIN {NEWER_TEST_VERSION} is available (you have {launcher.MARVIN_VERSION})" in output
          and "Answer yes/no:" in output and "Not updated" in output
          and state.get("declined_version") == NEWER_TEST_VERSION
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == before,
          "update --update answered no: asks, changes no file, remembers the version")

    # A wrong checksum in marvin_update.json: nothing is unpacked.
    publish_release(server, NEWER_TEST_VERSION, newer_files, wrong_checksum=True)
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    check(status == 2 and "SHA-256" in output and file_digests(install_folder, launcher.APP_FILE_NAMES) == before
          and not os.path.exists(download_folder),
          "update with a wrong SHA-256: exit 2, files unchanged, update_download/ removed")

    # An archive with an unexpected entry and a correct checksum, so only the unpacking rule can stop it.
    unexpected_path = write_text(os.path.join(releases, "unexpected.sh"), "echo synthetic\n")
    unexpected_files = list(newer_files) + [("unexpected.sh", unexpected_path)]
    publish_release(server, NEWER_TEST_VERSION, unexpected_files)
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    check(status == 2 and "unexpected entry" in output and file_digests(install_folder, launcher.APP_FILE_NAMES) == before
          and not os.path.exists(download_folder) and not os.path.exists(os.path.join(install_folder, "unexpected.sh")),
          "update with an unexpected file in the archive: refused, nothing written, update_download/ removed")

    # The archive is announced as 9.9 but its program says 9.8.
    wrong_files = write_release_files(os.path.join(releases, "wrong_inside"), "9.8", stand_in=False)
    publish_release(server, NEWER_TEST_VERSION, wrong_files)
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    check(status == 2 and f"is not version {NEWER_TEST_VERSION}" in output
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == before,
          "update whose program is another version than announced: refused, files unchanged")

    # Yes: the 7 files become the release's, byte for byte.
    publish_release(server, NEWER_TEST_VERSION, newer_files)
    server.requests = []
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    archive_hops = [f"/latest/marvin-{NEWER_TEST_VERSION}.tar.gz", f"/tagged/marvin-{NEWER_TEST_VERSION}.tar.gz",
                    f"/assets/marvin-{NEWER_TEST_VERSION}.tar.gz"]
    check(server.requests[-3:] == archive_hops,
          "update: the archive is asked at releases/latest and reached through two redirects (another host name)")
    expected_after = {}
    for archive_name, path in newer_files:
        expected_after[archive_name] = file_digests(os.path.dirname(path), [archive_name])[archive_name]
    check(status == 0 and f"updated to MARVIN {NEWER_TEST_VERSION}" in output
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == expected_after
          and not os.path.exists(download_folder)
          and os.path.isfile(os.path.join(install_folder, "update_check.json")),
          "update answered yes: the 7 files are the release's, update_download/ removed, update_check.json kept")
    status, output = run_command([python, program, "--version"], install_env)
    check(status == 0 and output.strip() == f"MARVIN {NEWER_TEST_VERSION}", "update: --version then prints the new version")
    # Asked again: there is nothing newer.
    status, output = run_with_answer([python, program, "--update"], install_env, "yes\n")
    check(status == 0 and f"MARVIN {NEWER_TEST_VERSION} is the newest version" in output,
          "update --update when current: says so, exit 0")


def check_automatic_updates(tree: Dict[str, object], python: str, environment: Dict[str, str],
                            server: ReleaseServer) -> None:
    """The automatic check at the start of `marvin`, inside a pseudo-terminal."""
    if pty is None or shutil.which("bash") is None:
        skip("automatic update checks (no pseudo-terminals or no bash here)")
        return
    launcher = load_launcher_module()
    homes = os.path.join(tree["base"], "automatic_homes")
    releases = os.path.join(tree["base"], "automatic_releases")
    # A missing file makes the launcher stop with exit 2 right AFTER the update check, so no viewer
    # server starts and each run ends at once.
    missing_file = os.path.join(tree["base"], "no_such_folder", "scan.mnc")

    # No release (404) on a terminal: nothing is said, the launcher goes on (here: to the missing
    # file), and the time of the check is stored.
    server.files = {}
    install_folder, install_env, status, _ = fresh_copy(homes, "silent_home", python, environment, server)
    program = os.path.join(install_folder, "marvin_open.py")
    server.requests = []
    status, output = run_in_terminal([python, program, missing_file], install_env, None)
    state = launcher.read_update_state(install_folder)
    check(status == 2 and len(server.requests) == 1 and "update" not in output.lower()
          and isinstance(state.get("last_check_seconds"), int),
          "automatic check, no release: one request, nothing said, the launcher goes on, the time is kept")
    # Once a day: the second start sends nothing.
    status, output = run_in_terminal([python, program, missing_file], install_env, None)
    check(status == 2 and len(server.requests) == 1, "automatic check: not again on the same day (no request)")

    # Answered no: the launcher goes on and the version is remembered.
    newer_files = write_release_files(os.path.join(releases, "real_newer"), NEWER_TEST_VERSION, stand_in=False)
    publish_release(server, NEWER_TEST_VERSION, newer_files)
    install_folder, install_env, status, _ = fresh_copy(homes, "declining_home", python, environment, server)
    program = os.path.join(install_folder, "marvin_open.py")
    status, output = run_in_terminal([python, program, missing_file], install_env, "no\r")
    state = launcher.read_update_state(install_folder)
    check(status == 2 and "Answer yes/no:" in output and "Not updated" in output
          and state.get("declined_version") == NEWER_TEST_VERSION,
          "automatic check answered no: the launcher goes on and remembers the version")
    # The refused version is not offered again, even when the last check is long ago.
    state["last_check_seconds"] = 0
    launcher.write_update_state(install_folder, state)
    status, output = run_in_terminal([python, program, missing_file], install_env, None)
    check(status == 2 and "Answer yes/no:" not in output, "automatic check: a version answered no is not offered again")

    # Answered yes: the files are replaced and the NEW program (the stand-in) starts with the same
    # arguments, plus --no-update-check in front so it does not ask again.
    stand_in_files = write_release_files(os.path.join(releases, "stand_in"), NEWER_TEST_VERSION, stand_in=True)
    publish_release(server, NEWER_TEST_VERSION, stand_in_files)
    install_folder, install_env, status, _ = fresh_copy(homes, "accepting_home", python, environment, server)
    program = os.path.join(install_folder, "marvin_open.py")
    status, output = run_in_terminal([python, program, "--no-browser", missing_file], install_env, "yes\r")
    expected_arguments = repr(["--no-update-check", "--no-browser", missing_file])
    check(status == 0 and f"updated to MARVIN {NEWER_TEST_VERSION}" in output
          and f"STAND-IN {NEWER_TEST_VERSION} ARGS: {expected_arguments}" in output,
          "automatic check answered yes: updates, then the new program starts with the same arguments")

    # No request at all: without a terminal, with --dry-run, with --png, with MARVIN_NO_UPDATE_CHECK=1,
    # and with "check_for_updates": false. Then, as a control, one start with none of these: it must
    # send a request and ask (else the zero above would prove nothing).
    install_folder, install_env, status, _ = fresh_copy(homes, "quiet_home", python, environment, server)
    program = os.path.join(install_folder, "marvin_open.py")
    server.requests = []
    run_command([python, program, missing_file], install_env)
    run_in_terminal([python, program, "--dry-run", missing_file], install_env, None)
    run_in_terminal([python, program, "--png", os.path.join(tree["base"], "picture.png"), missing_file], install_env, None)
    quiet_env = dict(install_env)
    quiet_env["MARVIN_NO_UPDATE_CHECK"] = "1"
    run_in_terminal([python, program, missing_file], quiet_env, None)
    state = launcher.read_update_state(install_folder)
    state["check_for_updates"] = False
    launcher.write_update_state(install_folder, state)
    run_in_terminal([python, program, missing_file], install_env, None)
    requests_while_quiet = len(server.requests)
    state["check_for_updates"] = True
    launcher.write_update_state(install_folder, state)
    status, output = run_in_terminal([python, program, missing_file], install_env, "no\r")
    check(requests_while_quiet == 0 and len(server.requests) >= 1 and "Answer yes/no:" in output,
          "automatic check: no request without a terminal, with --dry-run, --png, MARVIN_NO_UPDATE_CHECK=1, "
          "or check off; a plain start then asks")


def check_own_copy_units(launcher) -> None:
    """own_copy_wanted and own_copy_problem (section 13c of marvin_open.py), called directly.

    own_copy_wanted takes four facts about the folder and the link plus the quiet rules, and must give
    True only when all of them hold; each check below turns exactly one condition false.
    """
    # A plain start: no option of the quiet rules. `argparse.Namespace(...)` builds the object argparse
    # would return, with only the three options that quiet_rules_allow reads.
    def plain_arguments(png=None, dry_run=False, no_update_check=False) -> argparse.Namespace:
        return argparse.Namespace(png=png, dry_run=dry_run, no_update_check=no_update_check)

    # The lab member's case: not a copy (no state file), all 7 files, folder not writable, link here.
    # Each keyword changes one value of that case; `environment or {}` = an empty environment for None.
    def wanted(arguments=None, environment=None, on_terminal=True, has_state_file=False, has_all_files=True,
               folder_writable=False, link_points_here=True) -> bool:
        if arguments is None:
            arguments = plain_arguments()
        return launcher.own_copy_wanted(arguments, environment or {}, on_terminal, has_state_file,
                                        has_all_files, folder_writable, link_points_here)

    check(wanted(), "own copy: wanted for a read-only shared folder that the user's `marvin` links to, on a terminal")
    check(not wanted(has_state_file=True), "own copy: not wanted in a copy made by the installer (update_check.json)")
    check(not wanted(has_all_files=False), "own copy: not wanted when the 7 files are not all there (a git clone)")
    check(not wanted(folder_writable=True), "own copy: not wanted when this user may write to the folder (its owner)")
    check(not wanted(link_points_here=False), "own copy: not wanted when ~/.local/bin/marvin does not lead here")
    check(not wanted(on_terminal=False), "own copy: not wanted without a terminal (scripts, batch jobs)")
    check(not wanted(arguments=plain_arguments(png="x.png")) and not wanted(arguments=plain_arguments(dry_run=True))
          and not wanted(arguments=plain_arguments(no_update_check=True)),
          "own copy: not wanted with --png, --dry-run, --no-update-check")
    check(not wanted(environment={"MARVIN_NO_UPDATE_CHECK": "1"}) and wanted(environment={"MARVIN_NO_UPDATE_CHECK": "0"}),
          "own copy: MARVIN_NO_UPDATE_CHECK=1 turns it off, =0 does not")

    # own_copy_problem: an installer failure and an empty folder are both reported (never "ready").
    # The folder and link names need not exist; the function only looks at them.
    check(launcher.own_copy_problem(2, "/no/such/copy", "/no/such/link") == "install_marvin.sh ended with exit status 2"
          and launcher.own_copy_problem(0, "/no/such/copy", "/no/such/link") is not None,
          "own copy: own_copy_problem reports a failed installer and a copy without its files")


def shared_link_home(base_folder: str, name: str, shared_folder: str, python: str, environment: Dict[str, str],
                     server: ReleaseServer) -> Tuple[str, Dict[str, str], str]:
    """Make a lab member's fake home whose ~/.local/bin/marvin links into the shared folder.

    Parameters:
        base_folder, name: the home is base_folder/name (new).
        shared_folder:     the folder that holds the shared marvin_open.sh.
        python, environment, server: as for install_environment.
    Returns:
        (home folder, environment for that home, path of the link ~/.local/bin/marvin).
    The home's ~/.local/bin goes FIRST on the PATH (an earlier install put it on the PATH): it holds only
    `marvin`, so the test Python is still the first python3, the installer finds the folder on the PATH
    (and leaves ~/.bashrc alone), and no other `marvin` of the tester's own PATH can come before it.
    ~/.bashrc is empty; a check that needs known text writes its own.
    """
    home_folder = os.path.join(base_folder, name)
    install_env = install_environment(environment, home_folder, python, server)
    bin_folder = os.path.join(home_folder, ".local", "bin")
    # `os.pathsep` is ":" on Linux and macOS (the separator of the folders in PATH).
    install_env["PATH"] = bin_folder + os.pathsep + install_env["PATH"]
    write_text(os.path.join(home_folder, ".bashrc"), "")
    # `os.makedirs(folder, exist_ok=True)` makes ~/.local/bin (and its parents) when missing.
    os.makedirs(bin_folder, exist_ok=True)
    link_path = os.path.join(bin_folder, "marvin")
    # `os.symlink(target, link)` makes the symbolic link `link` that points to `target`.
    os.symlink(os.path.join(shared_folder, "marvin_open.sh"), link_path)
    # DEBUG CHECK: os.readlink(link_path) == <shared folder>/marvin_open.sh.
    return home_folder, install_env, link_path


def check_upgrade_from_shared_folder(tree: Dict[str, object], python: str, environment: Dict[str, str],
                                     server: ReleaseServer) -> None:
    """Lab members whose `marvin` links into a read-only shared folder (section 13c of marvin_open.py).

    The shared folder is an unpacked release of this version that the tester may only read (mode 555,
    as the members of a lab folder see it); its mode is set back to 755 at the end in every case, so the
    temporary folder can be removed. The test server offers a newer stand-in release throughout.
    check_shared_folder_member: the quiet cases (no terminal; --dry-run, --no-update-check or
        MARVIN_NO_UPDATE_CHECK=1 on a terminal; the folder writable, as for its owner) install nothing and
        keep the link; then on a terminal the installer makes the copy and moves the link with no
        question, the copy starts with the same arguments and asks its update question (the only
        question), yes updates it and starts the new program; ~/.bashrc and the shared folder stay as
        they were; later starts install nothing again.
    check_shared_folder_update: `marvin --update` through such a link makes the copy first, and the copy
        then runs --update itself.
    check_shared_folder_new_member: a member who never installed runs the shared command
        `bash <shared folder>/install_marvin.sh`; the copy is byte-identical and is offered the update.
    check_shared_folder_install_fails: the installer refuses (exit 2): one line, opens as before.
    check_clone_link_not_moved: a link into the source tree (a git clone) makes no copy.
    """
    if pty is None or shutil.which("bash") is None:
        skip("upgrade from a shared folder (no pseudo-terminals or no bash here)")
        return
    launcher = load_launcher_module()
    base_folder = os.path.join(tree["base"], "upgrade")
    # A missing file makes the launcher stop with exit 2 right after the start steps (no server starts).
    missing_file = os.path.join(tree["base"], "no_such_folder", "scan.mnc")

    # The shared folder: the 7 files of this version, as an unpacked release, with the program modes.
    shared_folder = os.path.join(base_folder, "shared_lab_folder")
    write_release_files(shared_folder, launcher.MARVIN_VERSION, stand_in=False)
    for file_name in launcher.EXECUTABLE_APP_FILE_NAMES:
        os.chmod(os.path.join(shared_folder, file_name), 0o755)
    # {name: SHA-256} of the 7 files, to see later that nothing in the shared folder changed.
    shared_before = file_digests(shared_folder, launcher.APP_FILE_NAMES)

    # A newer release is published (the stand-in, which prints its arguments).
    stand_in_folder = os.path.join(base_folder, "stand_in_release")
    stand_in_files = write_release_files(stand_in_folder, NEWER_TEST_VERSION, stand_in=True)
    publish_release(server, NEWER_TEST_VERSION, stand_in_files)

    # The folder is made read-only for everyone (r-x): the tester may then not write to it, as a lab
    # member may not. `try ... finally` gives it mode 755 again even when a check raises an error.
    os.chmod(shared_folder, 0o555)
    try:
        # The super-user (root) may write anyway; then the read-only case cannot be tested.
        if os.access(shared_folder, os.W_OK):
            skip("upgrade from a shared folder (this user may write to a read-only folder, for example root)")
            return
        check_shared_folder_member(launcher, base_folder, shared_folder, shared_before, stand_in_folder, python,
                                   environment, missing_file, server)
        check_shared_folder_update(launcher, base_folder, shared_folder, python, environment, server)
        check_shared_folder_new_member(launcher, base_folder, shared_folder, shared_before, python,
                                       environment, missing_file, server)
        check_shared_folder_install_fails(base_folder, shared_folder, python, environment, missing_file, server)
    finally:
        os.chmod(shared_folder, 0o755)
    check_clone_link_not_moved(base_folder, python, environment, missing_file, server)


def check_shared_folder_member(launcher, base_folder: str, shared_folder: str, shared_before: Dict[str, str],
                               stand_in_folder: str, python: str, environment: Dict[str, str],
                               missing_file: str, server: ReleaseServer) -> None:
    """One member of check_upgrade_from_shared_folder: the quiet cases, the owner's case, the real move."""
    shared_program = os.path.join(shared_folder, "marvin_open.sh")
    # What a copy holds: the 7 files and the state file (sorted, as os.listdir has no fixed order).
    expected_names = sorted(list(launcher.APP_FILE_NAMES) + ["update_check.json"])
    home_folder, install_env, link_path = shared_link_home(base_folder, "labmate_home", shared_folder, python,
                                                           environment, server)
    install_folder = os.path.join(home_folder, ".local", "share", "marvin")
    # Known text in ~/.bashrc: the move must not change it (~/.local/bin is on the PATH already).
    bashrc_path = os.path.join(home_folder, ".bashrc")
    bashrc_text = "# synthetic ~/.bashrc of a lab member (check_launcher.py)\nexport SYNTHETIC_SETTING=1\n"
    write_text(bashrc_path, bashrc_text)

    # No terminal (a script): nothing installed, the link unchanged, no request to the server.
    # `server.requests = []` empties the list of asked paths, so its length afterwards counts this run.
    server.requests = []
    status, output = run_command([link_path, missing_file], install_env)
    check(status == 2 and not os.path.exists(install_folder) and os.readlink(link_path) == shared_program
          and len(server.requests) == 0 and "install_marvin:" not in output,
          "shared folder: without a terminal `marvin` makes no copy, keeps the link, sends no request")

    # On a terminal, but quiet: --dry-run, --no-update-check, MARVIN_NO_UPDATE_CHECK=1.
    # None = never type an answer (a question would wait until the time limit).
    quiet_env = dict(install_env)
    quiet_env["MARVIN_NO_UPDATE_CHECK"] = "1"
    dry_status, dry_output = run_in_terminal([link_path, "--dry-run", missing_file], install_env, None)
    off_status, off_output = run_in_terminal([link_path, "--no-update-check", missing_file], install_env, None)
    env_status, env_output = run_in_terminal([link_path, missing_file], quiet_env, None)
    # `a + b + c` joins the three output texts, so one `not in` looks at all of them.
    check(dry_status == 2 and off_status == 2 and env_status == 2 and not os.path.exists(install_folder)
          and os.readlink(link_path) == shared_program and len(server.requests) == 0
          and "install_marvin:" not in dry_output + off_output + env_output,
          "shared folder: on a terminal with --dry-run, --no-update-check or MARVIN_NO_UPDATE_CHECK=1 no copy, link kept")

    # The control: the same folder writable (as for its owner, who keeps using it): no copy. The mode
    # goes back to 555 right after the run (the caller's `finally` covers an error in between).
    os.chmod(shared_folder, 0o755)
    status, output = run_in_terminal([link_path, missing_file], install_env, None)
    os.chmod(shared_folder, 0o555)
    check(status == 2 and not os.path.exists(install_folder) and os.readlink(link_path) == shared_program
          and "install_marvin:" not in output,
          "shared folder: a folder this user may write to (its owner) is not moved away from")

    # The real case, on a terminal. The copy is made with no question, the copy starts with the same
    # arguments and asks about the newer release (the only "Answer yes/no:"), yes updates it, and the
    # new program (the stand-in) prints its arguments. --no-browser is given because marvin_open.sh adds
    # it by itself on a computer without a display, and the arguments must not depend on that.
    server.requests = []
    status, output = run_in_terminal([link_path, "--no-browser", missing_file], install_env, "yes\r")
    check(status == 0 and "is copied into your home folder" in output and "MARVIN copied into" in output
          and os.path.isfile(os.path.join(install_folder, "update_check.json"))
          and sorted(os.listdir(install_folder)) == expected_names,
          "shared folder: on a terminal the first `marvin` makes the own copy (7 files + update_check.json)")
    check(os.readlink(link_path) == os.path.join(install_folder, "marvin_open.sh")
          and f"before, it pointed to {shared_program}" in output,
          "shared folder: the link now points to the copy, and the installer names the shared program")
    # `text.count(part)` = how often the part appears. Exactly one question: the copy's update question
    # (so no question of the installer was answered by accident). The stand-in gets --no-update-check
    # from the update's restart (13b), not from the move (13c), which passes the arguments unchanged.
    expected_arguments = repr(["--no-update-check", "--no-browser", missing_file])
    check(output.count("Answer yes/no:") == 1 and f"updated to MARVIN {NEWER_TEST_VERSION}" in output
          and f"STAND-IN {NEWER_TEST_VERSION} ARGS: {expected_arguments}" in output and len(server.requests) >= 1,
          "shared folder: the copy starts with the same arguments, asks once (the update), yes updates it")
    # After the yes, the copy holds the newer (stand-in) release; its 7 files were copied before from
    # the shared folder (byte-identity with the shared folder is checked for the new member below).
    with open(bashrc_path, mode="r", encoding="utf-8") as bashrc_file:
        bashrc_after = bashrc_file.read()
    check(file_digests(install_folder, launcher.APP_FILE_NAMES) == file_digests(stand_in_folder, launcher.APP_FILE_NAMES)
          and bashrc_after == bashrc_text
          and file_digests(shared_folder, launcher.APP_FILE_NAMES) == shared_before
          and not os.path.exists(os.path.join(shared_folder, "update_check.json")),
          "shared folder: the copy holds the update, ~/.bashrc and the shared folder are unchanged")

    # Later starts: no second install. Through the link (now the copy, which runs the stand-in), and the
    # shared folder's program started directly (the link no longer leads there).
    copy_before = file_digests(install_folder, launcher.APP_FILE_NAMES)
    link_status, link_output = run_in_terminal([link_path, "--no-browser", missing_file], install_env, None)
    direct_status, direct_output = run_in_terminal([shared_program, missing_file], install_env, None)
    check(link_status == 0 and f"STAND-IN {NEWER_TEST_VERSION} ARGS:" in link_output and direct_status == 2
          and "install_marvin:" not in link_output + direct_output
          and "is copied into your home folder" not in link_output + direct_output
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == copy_before,
          "shared folder: later starts (the link, or the shared program itself) install nothing again")


def check_shared_folder_update(launcher, base_folder: str, shared_folder: str, python: str,
                               environment: Dict[str, str], server: ReleaseServer) -> None:
    """`marvin --update` through a link into the shared folder: the copy first, then --update in the copy."""
    home_folder, install_env, link_path = shared_link_home(base_folder, "update_labmate_home", shared_folder,
                                                           python, environment, server)
    install_folder = os.path.join(home_folder, ".local", "share", "marvin")
    # "no\r" answers the update question of the copy's --update; --update then stops with exit 0.
    status, output = run_in_terminal([link_path, "--update"], install_env, "no\r")
    check(status == 0 and "is copied into your home folder" in output
          and os.readlink(link_path) == os.path.join(install_folder, "marvin_open.sh")
          and output.count("Answer yes/no:") == 1 and "Not updated" in output
          and "not made by install_marvin.sh" not in output,
          "shared folder: `marvin --update` makes the own copy first, then the copy runs --update (no)")


def check_shared_folder_new_member(launcher, base_folder: str, shared_folder: str, shared_before: Dict[str, str],
                                   python: str, environment: Dict[str, str], missing_file: str,
                                   server: ReleaseServer) -> None:
    """A lab member who never installed runs the shared command `bash <shared folder>/install_marvin.sh`."""
    expected_names = sorted(list(launcher.APP_FILE_NAMES) + ["update_check.json"])
    # A fresh home with no link yet (install_environment: HOME, the test Python, the test server).
    home_folder = os.path.join(base_folder, "new_labmate_home")
    install_env = install_environment(environment, home_folder, python, server)
    write_text(os.path.join(home_folder, ".bashrc"), "")
    # The command the lab shared, run once without a terminal (it asks nothing when Python is found).
    status, output = run_command(["bash", os.path.join(shared_folder, "install_marvin.sh")], install_env)
    install_folder = os.path.join(home_folder, ".local", "share", "marvin")
    link_path = os.path.join(home_folder, ".local", "bin", "marvin")
    check(status == 0 and sorted(os.listdir(install_folder)) == expected_names
          and file_digests(install_folder, launcher.APP_FILE_NAMES) == shared_before
          and os.readlink(link_path) == os.path.join(install_folder, "marvin_open.sh"),
          "shared folder, new member: the shared installer makes a byte-identical copy and the link")
    # The first `marvin` on a terminal is offered the newer release; "no" keeps the copy as it is.
    status, output = run_in_terminal([link_path, missing_file], install_env, "no\r")
    check(status == 2 and output.count("Answer yes/no:") == 1 and f"MARVIN {NEWER_TEST_VERSION} is available" in output
          and "Not updated" in output and file_digests(install_folder, launcher.APP_FILE_NAMES) == shared_before
          and "is copied into your home folder" not in output,
          "shared folder, new member: `marvin` offers the newer release, no keeps the copy")


def check_shared_folder_install_fails(base_folder: str, shared_folder: str, python: str,
                                      environment: Dict[str, str], missing_file: str, server: ReleaseServer) -> None:
    """A member whose ~/.local/share/marvin holds another file: the installer refuses it (exit 2), so
    `marvin` prints the one failure line and opens from the shared folder as before."""
    home_folder, install_env, link_path = shared_link_home(base_folder, "blocked_labmate_home", shared_folder,
                                                           python, environment, server)
    # A file that is not part of MARVIN in the copy's folder: install_marvin.sh refuses such a folder.
    write_text(os.path.join(home_folder, ".local", "share", "marvin", "notes.txt"), "synthetic notes")
    status, output = run_in_terminal([link_path, missing_file], install_env, None)
    # Status 2 and the missing-file message: the shared folder's program went on to the files as usual.
    check(status == 2 and "your own copy of MARVIN could not be made (install_marvin.sh ended with exit status 2)" in output
          and f"bash {os.path.join(shared_folder, 'install_marvin.sh')}" in output and "cannot be opened" in output
          and os.readlink(link_path) == os.path.join(shared_folder, "marvin_open.sh") and "Answer yes/no:" not in output,
          "shared folder: a failed install prints one line and MARVIN opens from the shared folder as before")


def check_clone_link_not_moved(base_folder: str, python: str, environment: Dict[str, str], missing_file: str,
                               server: ReleaseServer) -> None:
    """A link-only install into the source tree (as from a git clone): a terminal start makes no copy."""
    home_folder = os.path.join(base_folder, "clone_link_home")
    install_env = install_environment(environment, home_folder, python, server)
    write_text(os.path.join(home_folder, ".bashrc"), "")
    # --install-dir = the installer's own folder: only the link to src/launcher/marvin_open.sh is made.
    install_status, _ = run_command(["bash", INSTALLER, "--install-dir", LAUNCHER_FOLDER], install_env)
    link_path = os.path.join(home_folder, ".local", "bin", "marvin")
    # A terminal start through that link: the source tree's src/launcher has no marvin.html beside the
    # program (not all 7 files) and is writable, so no copy is made and nothing is written there.
    status, output = run_in_terminal([link_path, missing_file], install_env, None)
    check(install_status == 0 and status == 2 and os.path.islink(link_path)
          and os.readlink(link_path) == os.path.join(os.path.realpath(LAUNCHER_FOLDER), "marvin_open.sh")
          and not os.path.exists(os.path.join(home_folder, ".local", "share", "marvin"))
          and not os.path.exists(os.path.join(LAUNCHER_FOLDER, "update_check.json"))
          and "install_marvin:" not in output,
          "shared folder: a link into the source tree (git clone) makes no copy on a terminal")


def check_install_and_updates(launcher, tree: Dict[str, object], python: str, environment: Dict[str, str]) -> None:
    """Run the parts of section 8, sharing one test server (closed at the end in every case)."""
    check_update_units(launcher)
    check_own_copy_units(launcher)
    check_release_builder(tree, python, environment)
    server = ReleaseServer()
    # `try ... finally`: the server is stopped even when a part raises an unexpected error.
    try:
        check_installer(tree, python, environment, server)
        check_explicit_updates(tree, python, environment, server)
        check_automatic_updates(tree, python, environment, server)
        check_upgrade_from_shared_folder(tree, python, environment, server)
    finally:
        server.close()


def main() -> None:
    """Run every section; an unexpected error in a section is one FAIL line, and the others still run."""
    # Read the options.
    arguments = build_argument_parser().parse_args()
    # The launcher files must exist.
    if not os.path.isfile(LAUNCHER_PROGRAM) or not os.path.isfile(LAUNCHER_WRAPPER):
        print(f"check_launcher: the launcher files are missing in {LAUNCHER_FOLDER}", file=sys.stderr)
        print("cli_launcher: 0 checks, 1 failed")
        sys.exit(1)
    # The temporary folder: kept with --keep-temp ...
    if arguments.keep_temp:
        temporary_folder = tempfile.mkdtemp(prefix="dp_launcher_check_")
        cleanup_object = None
    # ... else a TemporaryDirectory, whose cleanup() removes it with everything inside.
    else:
        cleanup_object = tempfile.TemporaryDirectory(prefix="dp_launcher_check_")
        temporary_folder = cleanup_object.name
    # `try ... finally`: the folder is removed whatever happens.
    try:
        # The synthetic files and lists.
        tree = make_synthetic_tree(temporary_folder)
        write_lists(tree)
        # The environment of the subprocesses: a copy of this one, with HOME (and USERPROFILE on Windows)
        # pointing at the synthetic home folder, so "~/home_file.mnc" means the synthetic file there.
        environment = dict(os.environ)
        environment["HOME"] = tree["home"]
        environment["USERPROFILE"] = tree["home"]
        # The launcher as a module (for the unit-level checks).
        launcher = load_launcher_module()
        # The sections as (name, function, arguments) tuples, run in this order.
        sections = [
            ("unit level", check_unit_level, (launcher, tree)),
            ("command line", check_command_line, (tree, arguments.python, environment)),
            ("Bash wrapper", check_wrapper, (tree, environment)),
            ("server", check_server, (tree, arguments.python, environment)),
            ("browser command", check_browser_command, (tree, arguments.python, environment)),
            ("MARVIN 1.1 order", check_marvin11_order, (launcher,)),
            ("MARVIN 1.1 respond", check_marvin11_respond, (launcher, tree)),
            ("MARVIN 1.1 server", check_marvin11_server, (tree, arguments.python, environment)),
            ("MARVIN 1.2 save", check_marvin12_save, (launcher, tree)),
            ("MARVIN 1.3 safe save & browse", check_marvin13_safesave_and_browse, (launcher, tree, arguments.python, environment)),
            ("MARVIN 1.4 history & critical updates", check_marvin14_history_and_updates, (launcher, tree, arguments.python, environment)),
            ("MARVIN 1.5 history & Display tags", check_marvin15_history, (launcher, tree)),
            ("install and updates", check_install_and_updates, (launcher, tree, arguments.python, environment)),
        ]
        # Run each section.
        for section_name, section_function, section_arguments in sections:
            # An unexpected error becomes one FAIL line; the next section still runs.
            try:
                # `function(*tuple)` calls the function with the tuple's items as its arguments.
                section_function(*section_arguments)
            except Exception as unexpected_error:
                check(False, f"{section_name}: unexpected error {type(unexpected_error).__name__}: {unexpected_error}")
    finally:
        # Remove the folder, or say where it was kept.
        if cleanup_object is not None:
            cleanup_object.cleanup()
        else:
            print(f"check_launcher: synthetic files kept in {temporary_folder}")
    # The last line, exactly in this form.
    print(f"cli_launcher: {COUNTS['checks']} checks, {COUNTS['failed']} failed")
    # Exit status 0 only when nothing failed.
    if COUNTS["failed"] == 0:
        sys.exit(0)
    sys.exit(1)


# Run main() only when this file is run as a program (not when it is imported).
if __name__ == "__main__":
    main()
