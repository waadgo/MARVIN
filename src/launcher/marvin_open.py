#!/usr/bin/env python3
"""marvin_open.py: open files in MARVIN from the command line, with no folder question.

PURPOSE
    MARVIN is one offline HTML page. A web page may not read a file from its path: the browser
    only hands it files or folders that the person picked by hand. This small program removes that step.
    It starts a web server on this computer only, opens the page in the browser, and gives the page the
    files named on the command line (or in list files). The page itself does not change and still works
    without this program, exactly as before.

PRIVACY (read this first)
    The files go only to the browser of the person who started this program:
      - the server listens on the loopback address 127.0.0.1 only, so no other computer can connect;
      - every request must carry a random key (32 random bytes, printed once in this terminal), so other
        users of this computer and other web pages open in the same browser cannot read the files;
      - from another computer the only way in is the person's own ssh tunnel (example below), which
        needs their own ssh login.
    Nothing is uploaded anywhere. Only the files listed and the files below a --root folder can be read.
    Keep the printed address private: whoever has it can read those files until the program stops.

USAGE EXAMPLES
    python3 marvin_open.py scan.mnc labels.mnc                 # opens both (paths separated by spaces)
    python3 marvin_open.py --list paths.txt                    # a text file with one path per line
    python3 marvin_open.py --list subjects.csv                 # a CSV file: the column "path" (or "file",
                                                                   # "filename"), else the first column
    ./marvin_open.sh /data/study/*.mnc                         # the same through the Bash wrapper
    python3 marvin_open.py --root /data/study --no-browser     # pasted paths below /data/study open with
                                                                   # no question
    ssh -L 8765:127.0.0.1:8765 workstation python3 marvin_open.py --port 8765 --no-browser /path/*.mnc
                                                                   # at home: open http://127.0.0.1:8765/
                                                                   # (address printed with its key)
    python3 marvin_open.py --dry-run --list subjects.csv       # only check the paths and print them
    python3 marvin_open.py -v T1.mgz -l aseg.mgz --lut FreeSurferColorLUT.txt --opacity 0.4
                                                                   # MARVIN 1.1: a scan and a label map
                                                                   # with its colour table, 40 % opaque
    python3 marvin_open.py -v T1.mgz --view place.json --png figure.png
                                                                   # MARVIN 1.1: open, apply a saved view,
                                                                   # save a picture, stop
    py marvin_open.py K:\\data\\scan.mnc                         # Windows without Bash

    Over an ssh tunnel use the SAME port number on both ends (8765:127.0.0.1:8765): the browser then
    sends "Host: 127.0.0.1:8765", which is the only Host (with localhost:8765) that the server accepts.

INPUTS
    PATH ...          files to open, in this order. Windows paths (K:\\a\\b), quoted paths ("..."), file:///
                      addresses and ~ are understood; relative paths are read against the current folder.
    --list FILE       repeatable; mixed freely with PATHs. The Files list follows the command-line order,
                      and each list file keeps its own order.
                      .csv : read with Python's csv module (comma-separated; quoted fields may contain
                             commas). When the first row (after comments) has a cell named path, file or
                             filename (any case; "path" wins over "file", "file" over "filename"), that row
                             is the header and that column holds the paths; otherwise the first column
                             holds the paths and the first row is data. A data row whose path cell is
                             empty is reported like a missing file.
                      other: one path per line (.txt and any other extension).
                      In both: empty lines and lines starting with # are skipped, surrounding quotes are
                      removed (Windows "Copy as path"), ~ is expanded, relative paths are read against the
                      list file's folder. UTF-8 (with or without BOM) and UTF-16 with a BOM (Windows
                      PowerShell 5 "> list.txt") are read.
    -v FILE           MARVIN 1.1, repeatable: open FILE as a scan (also --volume FILE, --volume=FILE, -vFILE).
    -l FILE           MARVIN 1.1, repeatable: open FILE as a label map (also --labels).
    -s FILE           MARVIN 1.1, repeatable: open FILE as the editable segmentation (also --segmentation).
                      A file with no role flag (a PATH, or a line of a --list file) gets role "auto": the
                      page decides from its name, then from its contents.
    --lut FILE        MARVIN 1.1: the colour table of the file given just before it (a PATH with --lut
                      opens as a label map; refused after -v and after a --list).
    --colormap NAME   MARVIN 1.1: the colour map of the file just before it (a PATH with --colormap opens
                      as a scan; refused after -l / -s). The page checks the name.
    --opacity X       MARVIN 1.1: the opacity (0 to 1) of the file just before it.
                      Each of the three may be given once per file; before the first file it is refused.
    --view FILE       MARVIN 1.1: a view saved with View > Save view... (JSON, kind "marvin-view",
                      version 1, at most 1 MiB): crosshair in world mm, zoom and centre of each view, layout.
    --png FILE        MARVIN 1.1: once the files are open (and --view applied), the page sends a picture
                      of the views, which is written to FILE (must end with .png, its folder must exist);
                      the program then stops by itself. An existing FILE stops the program at the start
                      (exit status 2) unless --overwrite is given.
    --overwrite       MARVIN 1.1: with --png, replace an existing FILE.
    --root DIR        repeatable; files below this folder may be asked for by path from the page
                      (/api/path), for example paths pasted into MARVIN's Open dialog.
    --page FILE       the MARVIN page (default: marvin.html beside this program, or two folders up in a
                      copy of the source tree (src/launcher/); when it is missing, the newest
                      marvin*.html beside this program, with a note).
    Every path is checked before the browser opens. Missing files are listed and the program stops with
    exit status 2, unless --skip-missing is given (then the other files open).
    --version         print "MARVIN <version>" and stop.
    --update          check GitHub for a newer MARVIN now, ask yes/no before installing it, then stop
                      (see UPDATES). Takes no files.
    --no-update-check no automatic update check at this start (and no move to an own copy, section 13c).

UPDATES
    Only a copy made by install_marvin.sh (it holds update_check.json beside this program, and this user
    may write to its folder) is ever updated; a git clone or a shared folder is never changed. At most
    once a day, and only when the input and the error output are a terminal, the program reads
    marvin_update.json of the newest GitHub release (UPDATE_INFO_ADDRESS; MARVIN_UPDATE_URL replaces it
    for tests). When that version is newer and was not answered "no" before, it asks yes/no. After a yes
    it downloads marvin-<version>.tar.gz, compares its size and SHA-256 with marvin_update.json, unpacks
    only the 7 known file names into update_download/, replaces each file by a rename, and starts the new
    program with the same arguments. No check (and no network) with --png, --dry-run, --no-update-check,
    MARVIN_NO_UPDATE_CHECK set to anything but 0, or "check_for_updates": false in update_check.json.
    Every failure of the automatic check is silent; the viewer opens as usual. The request tells
    github.com the computer's internet address and the time, never a file name, path or user name.
    A shared folder itself is never changed, but its users get their own copy (section 13c): when
    ~/.local/bin/marvin links to the marvin_open.sh of a complete MARVIN folder that has no
    update_check.json and that this user may not write to (a lab folder), the first start on a terminal
    (same quiet rules as the check) prints one line, runs that folder's install_marvin.sh (no question:
    it copies the 7 files into ~/.local/share/marvin and moves the link there), and starts the copy with
    the same arguments; the copy then checks GitHub at once. If that fails, one line says so and MARVIN
    opens from the shared folder as before.

OUTPUTS
    No file is written, except one small private redirect page (see BROWSER) that is removed again when
    the program stops, and (MARVIN 1.1) the --png picture: mode 600 (only this user can read it, since it
    may show participant data), created so that it never replaces a file without --overwrite (even a file
    that appeared after the start), and with --overwrite written to a temporary file first that then
    replaces the old one in one step. In a copy made by install_marvin.sh, update_check.json (the time of
    the last check, a version answered "no") and, after a yes, the files of the new version (UPDATES).
    Started through a ~/.local/bin/marvin that links into a shared folder (UPDATES, section 13c): the
    user's own copy in ~/.local/share/marvin and the moved link, written by that folder's
    install_marvin.sh (it adds PATH lines to ~/.bashrc only when ~/.local/bin is not on the PATH).
    The terminal shows the files (MARVIN 1.1: with each file's role and
    options on an indented line when any role flag or per-file option was used, and always with
    --dry-run), the page and the address with its key.

BROWSER
    Default (Linux, macOS, Windows): Python's webbrowser module opens a small redirect page written to a
    private temporary folder (folder mode 700, file mode 600). The redirect page sends the browser on to
    the address. Reason: on a shared Linux computer every user can read the command line of every
    process (ps, /proc/<pid>/cmdline); a browser started with the address on its command line would show
    the key to them. Jupyter uses the same method. If the browser shows nothing, open the printed address.
    WSL (Windows Subsystem for Linux, detected from /proc/version containing "microsoft"): wslview when it
    is installed, else cmd.exe /c start "" <address> (the Windows browser).
    --browser CMD runs CMD with the address appended (CMD is split like a shell command line); that
    address is then visible on CMD's command line.
    --no-browser only prints the address.

WSL NOTES
    K:\\a\\b and K:/a/b become /mnt/k/a/b; paths given that way are shown and sent to the page in the
    Windows form again. Windows drives under WSL normally ignore upper / lower case, so below
    /mnt/<letter>/ the allow / refuse comparisons ignore case too. A mapped network drive is often not
    mounted in WSL (no /mnt/k): the program then says so; Windows Python (py marvin_open.py ...)
    reads such drives directly.

ROUTES (the contract that the page code src/js/29_launcher.js uses; every route needs the key)
    GET /?launcher=<key>             the page file (text/html; charset=utf-8)
    GET /api/ping?key=<key>          JSON {"app": "marvin_open", "version": 1, "files": <count>,
                                           "roots": [<display paths of the roots>],
                                           "png": <file name of --png, or null>, "view": <true when
                                           --view was given>, "tables": <number of --lut tables>}
                                     (MARVIN 1.1 added png, view and tables; a 1.0 page ignores them)
    GET /api/list?key=<key>          JSON {"files": [{"i": 0, "name": "scan.mnc", "path": "<absolute real
                                           path; under WSL the Windows form K:\\... when given that way>",
                                           "size": <bytes>, "role": "auto" | "volume" | "labels" |
                                           "segmentation", optional "colormap": <name>, "opacity": <0-1>,
                                           "lut": {"i": <table number>, "name", "path"}}, ...]}
    GET /api/table?i=<n>&key=<key>   MARVIN 1.1: the bytes of --lut colour table n (as /api/file)
    GET /api/view?key=<key>          MARVIN 1.1: the --view file, unchanged (application/json); 404
                                     without --view
    POST /api/png?key=<key>          MARVIN 1.1, only with --png: the body is the picture (Content-Type
                                     image/png, Content-Length at most 64 MiB, starting with the PNG
                                     signature). 200 JSON {"ok": true, "path", "bytes"} when written;
                                     415 wrong type, 411 no length, 413 too large, 400 not a PNG,
                                     409 a picture was written already, 500 the file could not be written
    GET /api/file?i=<n>&key=<key>    the bytes of file n (application/octet-stream, Content-Length,
                                     Accept-Ranges: bytes, Content-Disposition with the file name);
                                     404 for a bad index
    GET /api/stat?p=<path>&key=<key> JSON {"ok": true, "name", "path", "size"} when the path is a listed
                                     file or lies below a root; {"ok": false, "reason": "outside" |
                                     "missing" | "not a file"} otherwise (status 200 for both)
    GET /api/path?p=<path>&key=<key> the bytes of that file when allowed (as /api/file); 403 when outside
                                     the roots and not listed; 404 when missing or not a file
    <path> may be a Windows or Unix path, in quotes or not, or a file:/// address; the page must encode it
    with encodeURIComponent (a "+" left unencoded would be read as a space). Relative paths are refused
    ("outside"): the page cannot know this program's current folder.
    Byte ranges: one range "bytes=a-b", "bytes=a-" or "bytes=-n" gives 206 Partial Content with
    Content-Range; a range that starts past the end gives 416; other Range headers are ignored (200).

SAFETY RULES OF THE SERVER
    binds 127.0.0.1 only; answers only GET (every other method: 405; MARVIN 1.1: POST is answered only
    for /api/png and only when --png was given, after the same Host and key checks, and its body is
    read only after them); key compared with
    hmac.compare_digest (wrong or missing key: 403); Host header must be 127.0.0.1:<port> or
    localhost:<port> (else 403, which stops "DNS rebinding" pages); no cross-origin (CORS) headers; never
    lists a folder; reads only the listed files and files whose real path (os.path.realpath, so ".." and
    symbolic links cannot leave) lies below the real path of a --root; files are streamed in 1 MiB chunks,
    never read whole into memory. Requests are not logged (the address holds the key, file names may hold
    participant codes); refusals are printed with their route and status only.

EXIT STATUS
    0  stopped with Ctrl+C (or a signal), or --dry-run found every file
    1  unexpected internal error (Python prints a traceback)
    0  also (MARVIN 1.1): --png, and the picture was written
    2  a problem with the command line or its inputs: missing files, an unreadable list, a root that is
       not a folder, no page, a port that cannot be used; MARVIN 1.1: a bad role flag or per-file option,
       a missing --lut table, a bad --view file, a --png file that exists (without --overwrite), or
       --png with no file to show
    0  also: --version, and --update when the copy is current, was updated, or the answer was no
    2  also: --update in a copy it may not change, or a failed check or download (the message says why)
    3  MARVIN 1.1: --png, and the page sent no request for 120 s before the picture arrived (the clock
       restarts with every request; with --no-browser it starts at the first request). The environment
       variable MARVIN_OPEN_PNG_IDLE_SECONDS sets another number of seconds (used by the tests).

DEPENDENCIES
    Python 3.8 or newer, standard library only. Linux, macOS, WSL and Windows.

USE FROM OTHER PROGRAMS
    The request logic does not need a socket: build a LauncherState and call
    respond(state, method, raw_path, headers) -> (status, header_list, body_iterable);
    send_launcher_response(handler, method, status, header_list, body_iterable) writes it to an
    http.server request handler. src/serve.py may import both for the browser tests.

TESTS
    python3 src/check_launcher.py      (synthetic files in a temporary folder; last line
                                        "cli_launcher: <n> checks, <f> failed")
"""

# =====================================================================================================
# SECTION 0. Imports (all from Python's standard library, so nothing has to be installed)
# =====================================================================================================

# `from __future__ import annotations` makes Python store type hints as plain text instead of
# evaluating them. It lets the hints below use names such as "LauncherState" before the class is
# defined, and it costs nothing at run time. It must be the first statement after the docstring.
from __future__ import annotations

# `argparse` builds the command-line interface: options, --help text, and error messages for bad input.
import argparse

# `csv` reads comma-separated files correctly, including quoted fields that contain commas.
import csv

# `datetime` formats UTC ISO-8601 timestamps recorded inside MARVIN 1.6 `.marvin_proc.json` provenance sidecars.
import datetime

# `fnmatch` matches shell-style filename globs (e.g. "fondue_v1_6.sif", "gouhfi*.sif") when discovering local
# containers in configured tool search folders (MARVIN 1.6).
import fnmatch

# `hashlib.sha256` computes the SHA-256 checksum of a downloaded update (section 13b) and container fingerprints.
import hashlib

# `hmac.compare_digest` compares two byte strings in constant time, so the time an answer takes does not
# reveal how many leading characters of a guessed key were right.
import hmac

# `html.escape` turns characters such as < > & " into HTML entities; used for the redirect page.
import html

# `http.server` holds the classes for a small HTTP server: ThreadingHTTPServer (one thread per
# connection) and BaseHTTPRequestHandler (parses each request and calls do_GET, do_POST, ...).
import http.server

# `io.StringIO` wraps a string in a file-like object, so the csv reader can read decoded text.
import io

# `json` turns Python dictionaries and lists into JSON text for the /api/* answers.
import json

# `os` and `os.path` work with files and paths: realpath, isfile, open, fstat, ...
import os

# `pathlib.Path.as_uri` turns an absolute file path into a correct file:/// address.
import pathlib

# `re` validates strict safe parameter patterns (for example numeric voxel sizes and tool identifiers in MARVIN 1.6).
import re

# `secrets.token_urlsafe` makes the random key from the operating system's secure random source.
import secrets

# `shlex.split` splits the --browser command text into a program and its arguments like a shell does.
import shlex

# `shutil.which` finds a program (wslview) on the PATH.
import shutil

# `signal` lets SIGTERM (kill) and SIGHUP (terminal closed) stop the server as cleanly as Ctrl+C.
import signal

# `socket.gethostname` gives this computer's name for the ssh tunnel hint.
import socket

# `stat.S_ISREG` tells whether a file status describes a regular file (not a folder, pipe or device).
import stat

# `subprocess.Popen` starts the browser program without waiting for it.
import subprocess

# `tarfile` reads the .tar.gz archive of an update (section 13b).
import tarfile

# `sys` gives the command-line arguments (sys.argv), the output streams and sys.exit.
import sys

# `tempfile.mkdtemp` makes a new private folder (mode 700) for the redirect page and dropped-file staging.
import tempfile

# `traceback.print_exc` logs unexpected server-side errors to stderr so a handler never drops a socket silently.
import traceback

# `urllib.parse` decodes the query part of a request (?key=...&p=...) and %XX escapes in file:/// addresses.
import urllib.parse

# `urllib.request.urlopen` downloads the update information and the update archive (section 13b);
# `urllib.error.URLError` is the error it raises when the network or the server fails.
import urllib.error
import urllib.request

# `webbrowser.open` asks the operating system to open an address in the default browser.
import webbrowser

# `zlib.error` is raised when compressed data in an update archive is damaged (section 13b).
import zlib

# `typing` provides names for type hints (List[str] = a list of strings, Optional[X] = X or None,
# Tuple[a, b] = a pair, Dict[k, v] = a dictionary, Iterable[bytes] = anything a for loop can walk that
# gives bytes). The hints only document the code; Python does not enforce them.
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

# `threading` runs code in parallel threads. MARVIN 1.1 (--png): an Event (a flag that one thread sets
# and another one waits for) tells the main program that the picture was written; a Lock (only one thread
# at a time may hold it) makes sure that only the first picture is accepted.
import threading

# `time.monotonic()` gives seconds from a clock that never jumps (unlike the wall clock); used for the
# --png idle timeout.
import time


# =====================================================================================================
# SECTION 1. Constants
# =====================================================================================================

# The name that /api/ping reports, so the page can recognise this program.
APP_NAME = "marvin_open"

# The MARVIN release this program belongs to (the same number as CITATION.cff; src/make_release.py
# refuses to build a release when they differ, and src/check_launcher.py checks it). `marvin --version`
# prints it, and the update check (section 13b) compares it with the newest release.
MARVIN_VERSION = "1.7.1"

# Section 13b (updates). The newest release's information file. GitHub answers an address of the form
# .../releases/latest/download/<file name> with a redirection to that file of the newest release, so this
# address never changes. MARVIN_UPDATE_URL replaces it (src/check_launcher.py uses a server on 127.0.0.1).
UPDATE_INFO_ADDRESS = "https://github.com/waadgo/MARVIN/releases/latest/download/marvin_update.json"

# The state file that install_marvin.sh writes into every copy it makes (its presence marks such a copy),
# and the folder an update is unpacked in before its files are moved into place. Both are in the copy's
# own folder; install_marvin.sh uses the same names.
UPDATE_STATE_FILE_NAME = "update_check.json"
UPDATE_DOWNLOAD_FOLDER_NAME = "update_download"

# The files of an installed copy, the same in every release archive (src/make_release.py writes them,
# install_marvin.sh copies them). An update replaces exactly these and nothing else.
APP_FILE_NAMES = ("marvin.html", "marvin_open.py", "marvin_open.sh", "install_marvin.sh", "README.md",
                  "LICENSE", "THIRD_PARTY_NOTICES.md")
# The ones that must be runnable (mode 755); the others get mode 644.
EXECUTABLE_APP_FILE_NAMES = ("marvin_open.py", "marvin_open.sh", "install_marvin.sh")

# The automatic check runs at most once per this many seconds (24 h x 3600 s).
UPDATE_CHECK_INTERVAL_SECONDS = 24 * 3600
# The longest wait for the information file (so a computer without network starts at most 3 s later,
# once a day) and for each piece of the archive.
UPDATE_INFO_TIMEOUT_SECONDS = 3.0
UPDATE_ARCHIVE_TIMEOUT_SECONDS = 30.0
# Size limits: the information file is a few hundred bytes (64 KiB = 64 x 1024); the archive of 1.3 is
# about 1.4 MB (64 MiB is far above it); one file in it at most 32 MiB (marvin.html is about 4 MB).
MAX_UPDATE_INFO_BYTES = 64 << 10
MAX_UPDATE_ARCHIVE_BYTES = 64 << 20
MAX_APP_FILE_BYTES = 32 << 20

# The version of the route contract described in the module docstring. The page reads it from
# /api/ping; raise it only when a route changes in a way the page must know about.
API_VERSION = 1

# The default page file name, looked for in the folder of this program.
# MARVIN 1.0 (LP4): the app was called MNI DisplayPad up to 5.0d; its page was mni_displaypad.html.
# MARVIN 1.0 (only the new names): pages of the old name are not looked for.
DEFAULT_PAGE_NAME = "marvin.html"

# The start and the end of the names accepted when DEFAULT_PAGE_NAME is missing ("marvin*.html").
FALLBACK_PAGE_PREFIX = "marvin"
FALLBACK_PAGE_SUFFIX = ".html"

# The folder that holds this program. `__file__` is the path Python used to load this file;
# `os.path.abspath` makes it absolute; `os.path.dirname` keeps the folder part.
# Example: "/home/alex/marvin/src/launcher".
PROGRAM_FOLDER = os.path.dirname(os.path.abspath(__file__))

# The loopback address. Binding only to it means that no other computer can connect.
LOOPBACK_ADDRESS = "127.0.0.1"

# Files are sent in pieces of this many bytes (1 MiB = 1,048,576 bytes), so a 2 GB volume never has to
# fit in memory. `1 << 20` shifts the number 1 left by 20 bits, which equals 2 ** 20.
CHUNK_SIZE_BYTES = 1 << 20

# Exit statuses (see EXIT STATUS in the module docstring). 2 is also what argparse uses for bad options.
EXIT_OK = 0
EXIT_INPUT_PROBLEM = 2

# MARVIN 1.1: the exit status when --png gave up waiting for the picture (see EXIT STATUS).
EXIT_PNG_NOT_RECEIVED = 3

# MARVIN 1.1: the role flags, as in MNI register (register-style flags only).
# Each flag takes the next token as a file path and says how the page opens that file. The dictionary maps
# each spelling of a flag to the role name that /api/list sends to the page:
#   -v / --volume        a scan (a volume shown with a colour map);
#   -l / --labels        a label map (integer labels drawn over the scans with a colour table);
#   -s / --segmentation  a label map opened as the editable segmentation.
# A file given without one of these flags (a plain PATH, or a line of a --list file) gets the role
# "auto": the page decides from the file's name and then from its contents (src/js/16_open.js).
ROLE_FLAGS = {
    "-v": "volume",
    "--volume": "volume",
    "-l": "labels",
    "--labels": "labels",
    "-s": "segmentation",
    "--segmentation": "segmentation",
}

# MARVIN 1.1: the words the terminal summary uses for each role.
ROLE_WORDS = {
    "auto": "automatic",
    "volume": "scan",
    "labels": "label map",
    "segmentation": "editable segmentation",
}

# MARVIN 1.1: the per-file options. Each one applies to the file given just before it on the
# command line (a role-flag file or a plain PATH), as in register and Freeview:
#   --lut FILE       the colour table of that label map (FreeSurfer LUT, ITK-SNAP, BIDS dseg.tsv, CSV,
#                    JSON); a file with --lut and no role flag opens as a label map; not allowed after -v;
#   --colormap NAME  the colour map of that scan (one of MARVIN's colour-map names, e.g. gray, hot,
#                    viridis; the page checks the name, because the list of names lives in the page);
#                    a file with --colormap and no role flag opens as a scan; not allowed after -l / -s;
#   --opacity X      its opacity, a number from 0 (invisible) to 1 (opaque).
PER_FILE_OPTIONS = ("--lut", "--colormap", "--opacity")

# The options that take a value. Section 5 needs them to tell option values from PATHs when it rebuilds
# the command-line order. Keep this tuple in step with build_argument_parser().
# MARVIN 1.1: --view and --png added. MARVIN 1.3: --save-root added. MARVIN 1.6: --tools-dir added.
# The role flags and the per-file options also take a value; section 5 reads those itself, because they
# are part of the order it rebuilds.
OPTIONS_WITH_A_VALUE = (
    "--page", "--port", "--browser", "--root", "--save-root", "--list", "--view", "--png",
    "--tools-dir", "--set-site-config",
)

# MARVIN 1.1: size limits.
#   A saved view (--view) is a few hundred bytes of JSON; 1 MiB is far above any real one and keeps a
#   wrong file (a scan given by mistake) from being read whole.
#   A picture (POST /api/png) of four 1600 x 1000 views at pixel density 2 is about 5-15 MB; 64 MiB leaves
#   room for very large screens and still refuses anything absurd. `64 << 20` = 64 x 2 ** 20 bytes.
#   A colour table (--lut) is a text file of at most a few hundred kB (FreeSurferColorLUT.txt: 0.2 MB).
MAX_VIEW_FILE_BYTES = 1 << 20
MAX_PNG_BYTES = 64 << 20
# MARVIN 1.2 & MARVIN 1.3: maximum size of one file saved via POST /api/save
# (512 MiB) and the complete allowlist of MARVIN data/export extensions. Executable scripts and web pages
# (.sh, .py, .exe, .html, .js, ...) remain strictly refused.
MAX_SAVE_BYTES = 512 << 20
ALLOWED_SAVE_EXTENSIONS = (
    ".mnc", ".mnc.gz", ".nii", ".nii.gz",
    ".png", ".json", ".xfm", ".lta", ".mat",
    ".txt", ".tsv", ".csv", ".tag",
    ".obj", ".surf", ".stl", ".zip",
)
# MARVIN 1.3: extensions highlighted as openable neuroimaging/MARVIN files in GET /api/browse.
BROWSE_NEURO_EXTENSIONS = (
    ".mnc", ".mnc.gz", ".nii", ".nii.gz", ".mgz", ".mgh",
    ".xfm", ".lta", ".mat", ".txt", ".tsv", ".csv", ".json", ".tag",
    ".obj", ".gii", ".stl", ".pial", ".white", ".inflated", ".orig", ".sphere", ".annot", ".curv",
)
# MARVIN 1.3: relative path under $HOME for persistent allowed root folders (JSON list).
# Overridden by MARVIN_ROOTS_CONFIG for isolated tests.
DEFAULT_ROOTS_CONFIG_REL = os.path.join(".config", "marvin", "roots.json")

# MARVIN 1.4: stable preferred loopback port when --port is omitted so browser storage
# (settings, keys, IndexedDB) stays on one stable origin across launches; steps upward if busy.
PREFERRED_DEFAULT_PORT = 18765
PREFERRED_PORT_ATTEMPTS = 50

# MARVIN 1.4: persistent index mapping participating files to their on-disk registration history folders
# (overridden by MARVIN_HISTORY_INDEX for isolated tests), plus strict naming/size boundaries for the
# launcher history API (/api/history_probe, /api/history_write, /api/history_discover, /api/history_read).
DEFAULT_HISTORY_INDEX_REL = os.path.join(".config", "marvin", "history_index.json")
MAX_HISTORY_WRITE_BYTES = 128 << 20
# MARVIN 1.5: add `_marvin_tags` alongside `_marvin_reg` and `_seg` so Display tag points
# (`Tags_for_MarvinDisplay.tag` + `tags.json` + `steps.jsonl`) auto-save with the same verified pipeline.
HISTORY_FOLDER_SUFFIXES = ("_marvin_reg", "_marvin_tags", "_seg")
ALLOWED_HISTORY_EXTENSIONS = (
    ".json", ".jsonl", ".xfm", ".tag", ".txt",
    ".nii", ".nii.gz", ".mnc", ".mnc.gz",
)

# MARVIN 1.6: Processing Tools configuration, cache defaults, and strict request/extension guards.
#   DEFAULT_TOOLS_CONFIG_REL: user/lab JSON file storing registered local .sif paths, custom checkpoints,
#                             and extra container search directories (never pushed to public git).
#                             Override with MARVIN_TOOLS_CONFIG for isolated tests.
#   DEFAULT_TOOLS_CACHE_REL:  where manual `marvin --download-tools` places pulled .sif files by default.
#                             Override with MARVIN_TOOLS_CACHE for isolated tests.
#   MAX_PROC_REQUEST_BYTES:   1 MiB cap for JSON payloads posted to /api/proc/* endpoints.
#   MAX_PROC_LOG_LINES:       ring-buffer cap for live terminal lines held in memory per job.
DEFAULT_TOOLS_CONFIG_REL = os.path.join(".config", "marvin", "tools.json")
DEFAULT_TOOLS_CACHE_REL = os.path.join(".cache", "marvin", "containers")
DEFAULT_WEIGHTS_CACHE_REL = os.path.join(".cache", "marvin", "weights")
MAX_PROC_REQUEST_BYTES = 1 << 20
# Maximum byte size accepted by POST /api/proc/stage_input when staging a browser-dropped volume (2 GiB, streamed).
MAX_PROC_STAGE_BYTES = 2 << 30
MAX_PROC_LOG_LINES = 4000
PROC_ALLOWED_SIF_EXTENSIONS = (".sif", ".simg")
PROC_ALLOWED_CKPT_EXTENSIONS = (".pt", ".pth", ".ckpt", ".onnx", ".h5")
PROC_ALLOWED_VOLUME_EXTENSIONS = (".mnc", ".mnc.gz", ".nii", ".nii.gz", ".mgz", ".mgh")

# The kind and version that a saved-view file must carry (written by the page's Save view, 36_viewstate.js).
VIEW_FILE_KIND = "marvin-view"
VIEW_FILE_VERSION = 1

# The 8 bytes every PNG file starts with (the PNG signature): the byte 137, the letters "PNG", carriage
# return, line feed, the byte 26 and line feed. `b"..."` is a bytes literal; `\x89` is the byte whose
# hexadecimal value is 89 (= 137 in decimal).
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

# MARVIN 1.1: with --png the program stops by
# itself once the picture is written. When the page sends no request for this many seconds before the
# picture arrives (a browser that never opened the page, or a page that stopped with an error), the
# program gives up with exit status 3. Every request from the page starts the count again, so a large
# file that loads slowly does not end it. With --no-browser the count starts only at the page's first
# request, because the person opens the address by hand.
PNG_IDLE_TIMEOUT_SECONDS = 120.0

# Flags for creating the picture file (section 10b). O_EXCL makes os.open fail when the file exists, so a
# file that appeared after the start check is never overwritten without --overwrite.
OPEN_FLAGS_FOR_NEW_FILE = (
    os.O_WRONLY
    | os.O_CREAT
    | os.O_EXCL
    | getattr(os, "O_NOFOLLOW", 0)
    | getattr(os, "O_BINARY", 0)
)

# Header names in the CSV header row that name the path column, in order of preference.
CSV_PATH_COLUMN_NAMES = ("path", "file", "filename")

# The terminal shows at most this many file names when the server starts (all of them with --dry-run).
MAX_FILES_PRINTED = 20

# Flags for os.open (section 9). `getattr(module, name, default)` returns the attribute when the platform
# has it and the default (0 = "no flag") when it does not. `|` combines flags bit by bit.
#   O_RDONLY   open for reading only.
#   O_NOFOLLOW (Linux, macOS): refuse to open the file when its last path part is a symbolic link. The
#              server opens real paths (no links), so a link found there was put in after the check.
#   O_NONBLOCK (Linux, macOS): opening a named pipe returns at once instead of waiting for a writer, so a
#              pipe below a --root cannot hang a server thread (it is then refused as "not a file").
#              It changes nothing for regular files.
#   O_BINARY   (Windows): read bytes exactly, with no line-ending translation.
OPEN_FLAGS_FOR_READING = (
    os.O_RDONLY
    | getattr(os, "O_NOFOLLOW", 0)
    | getattr(os, "O_NONBLOCK", 0)
    | getattr(os, "O_BINARY", 0)
)

# Headers sent with every answer, as (name, value) pairs:
#   Cache-Control: no-store       the browser keeps no copy of files or answers on disk;
#   X-Content-Type-Options        the browser must trust Content-Type and never guess (a file is never run
#                                 as a page);
#   Referrer-Policy: no-referrer  the address with the key is never sent to another site.
COMMON_HEADERS = [
    ("Cache-Control", "no-store"),
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "no-referrer"),
]


# =====================================================================================================
# SECTION 2. The error type for problems with the user's input
# =====================================================================================================


class LauncherInputError(Exception):
    """A problem with the command line or its inputs; main() prints the message and exits with status 2.

    Raised for: a list file that cannot be read, a --root that is not a folder, no page file.
    The message is written for the person at the terminal and names the path concerned.
    """

    # `pass` means "nothing more to add": the class only gives this kind of error its own name, so that
    # main() can catch it separately from programming errors (which keep their traceback and status 1).
    pass


# =====================================================================================================
# SECTION 3. Path text: Windows and WSL forms, quotes, file:/// addresses, real paths
# =====================================================================================================


def is_ascii_letter(character: str) -> bool:
    """Return True when `character` is one of a-z or A-Z.

    `str.isalpha` is not used because it also accepts letters such as "é" or "ß", which are never
    drive letters.
    """
    # `in` on a string tests whether the character occurs in it; the string holds the 52 ASCII letters.
    # The empty text "" is refused first, because `"" in "abc"` is True in Python.
    return character != "" and character in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"


def is_ascii_decimal(text: str) -> bool:
    """Return True when `text` is one or more of the digits 0-9 (and nothing else).

    `str.isdigit` is not used because it also accepts digits such as "²" that int() refuses.
    Example: is_ascii_decimal("120") -> True; is_ascii_decimal("-1"), ("1.5"), ("") -> False.
    """
    # An empty text is not a number.
    if text == "":
        return False
    # Check each character in turn.
    for character in text:
        # One character that is not 0-9 is enough to refuse.
        if character not in "0123456789":
            return False
    # Every character was a digit.
    return True


def detect_wsl(proc_version_path: str = "/proc/version") -> bool:
    """Return True when this Linux runs under WSL (Windows Subsystem for Linux).

    Parameters
        proc_version_path: the kernel version file; WSL kernels write "microsoft" in it (WSL 1:
            "Microsoft", WSL 2: "microsoft-standard-WSL2"). A parameter so that tests can give another file.
    Returns
        True under WSL, False on every other system (including Windows itself and macOS).
    """
    # `os.name` is "posix" on Linux and macOS and "nt" on Windows. Only Linux has /proc/version.
    if os.name != "posix":
        return False
    # `try ... except OSError` catches "file not found" (macOS) and "permission denied" alike.
    try:
        # `with open(...) as version_file` opens the file and closes it when the block ends.
        # errors="replace" turns bytes that are not valid UTF-8 into "?" instead of raising an error.
        with open(proc_version_path, mode="r", encoding="utf-8", errors="replace") as version_file:
            # `.read()` returns the whole (one-line) file as text.
            # DEBUG CHECK: under WSL 2, version_text contains "microsoft-standard-WSL2".
            version_text = version_file.read()
    except OSError:
        # No such file: not WSL.
        return False
    # `.lower()` makes the test independent of case ("Microsoft" in WSL 1, "microsoft" in WSL 2).
    return "microsoft" in version_text.lower()


def windows_drive_path_to_wsl(path_text: str) -> Optional[str]:
    """Turn a Windows drive path into the path WSL uses for it, or return None when it is not one.

    Rule: "<letter>:" followed by nothing, "\\" or "/" is a drive path; WSL mounts drive K: at /mnt/k.
    Every "\\" becomes "/". A drive-relative path such as "K:a\\b" (no separator after the colon) is not
    accepted, because its meaning depends on the current folder of drive K: in Windows.
    Examples
        "K:\\a\\b.mnc" -> "/mnt/k/a/b.mnc"     "K:/a/b.mnc" -> "/mnt/k/a/b.mnc"
        "k:\\"         -> "/mnt/k/"            "K:"         -> "/mnt/k"
        "/home/x"      -> None                 "K:a"        -> None          "KK:\\x" -> None
    Works on every platform (pure text), so it can be tested anywhere.
    """
    # A drive path has at least two characters: the letter and the colon.
    if len(path_text) < 2:
        return None
    # `path_text[0]` is the first character (the drive letter, if any).
    drive_letter = path_text[0]
    # `path_text[1]` is the second character (it must be ":").
    second_character = path_text[1]
    # Both rules must hold: an ASCII letter, then ":".
    if not is_ascii_letter(drive_letter) or second_character != ":":
        return None
    # `path_text[2:]` is everything after "K:" (a "slice" from index 2 to the end).
    rest_of_path = path_text[2:]
    # After the colon there must be nothing or a separator; otherwise it is drive-relative ("K:a").
    if rest_of_path != "" and rest_of_path[0] not in "\\/":
        return None
    # `.replace("\\", "/")` changes every backslash into a slash ("\\" in Python source is ONE backslash).
    rest_with_slashes = rest_of_path.replace("\\", "/")
    # WSL's mount folders use the lower-case letter: /mnt/c, /mnt/k.
    # DEBUG CHECK: windows_drive_path_to_wsl("K:\\a\\b") == "/mnt/k/a/b".
    return "/mnt/" + drive_letter.lower() + rest_with_slashes


def wsl_path_to_windows(path_text: str) -> Optional[str]:
    """Turn a WSL drive path (/mnt/<letter>/...) into its Windows form, or return None when it is not one.

    Used to show paths the way the person typed them (K:\\...) and, on Windows itself, to accept a
    /mnt/k/... path pasted from WSL.
    Examples
        "/mnt/k/a/b.mnc" -> "K:\\a\\b.mnc"    "/mnt/k" -> "K:\\"    "/mnt/k/" -> "K:\\"
        "/mnt/wsl/x"     -> None (not a single letter)              "/home/x" -> None
    """
    # Every WSL drive path starts with "/mnt/".
    prefix = "/mnt/"
    # Anything else is not a WSL drive path.
    if not path_text.startswith(prefix):
        return None
    # `path_text[len(prefix):]` drops the prefix: "/mnt/k/a/b" -> "k/a/b".
    after_prefix = path_text[len(prefix):]
    # `.partition("/")` splits at the FIRST "/" into (before, "/", after); without a "/" the last two
    # parts are "". Example: "k/a/b" -> ("k", "/", "a/b"); "k" -> ("k", "", ""). The middle part is not
    # needed here, so it gets the conventional name `_` ("unused").
    drive_part, _, remainder = after_prefix.partition("/")
    # The drive part must be exactly one ASCII letter ("wsl" in /mnt/wsl is not a drive).
    if len(drive_part) != 1 or not is_ascii_letter(drive_part):
        return None
    # Windows uses "\\" between folders.
    windows_rest = remainder.replace("/", "\\")
    # Windows writes drive letters in capitals: "k" -> "K:\\" + rest.
    # DEBUG CHECK: wsl_path_to_windows("/mnt/k/a/b") == "K:\\a\\b".
    return drive_part.upper() + ":\\" + windows_rest


def clean_path_text(raw_text: str) -> str:
    """Remove what is not part of a path: outer spaces, surrounding quotes, and the file:// prefix.

    Steps
        1. strip spaces, tabs and line ends at both ends;
        2. remove ONE pair of matching surrounding quotes ("..." from Windows "Copy as path", or '...');
        3. a file:/// or file://localhost/ address: drop the prefix, decode %XX escapes (%20 = space),
           and drop the "/" before a drive letter ("/K:/a" -> "K:/a").
    Examples
        '  "K:\\a b\\c.mnc"  '              -> 'K:\\a b\\c.mnc'
        "file:///K:/a%20b/c.mnc"           -> "K:/a b/c.mnc"
        "file://localhost/home/x/c.mnc"    -> "/home/x/c.mnc"
    Other text is returned unchanged (after step 1). UNC addresses (file://server/share) are not turned
    into paths.
    """
    # Step 1. `.strip()` without arguments removes all leading and trailing whitespace.
    text = raw_text.strip()
    # Step 2. Two or more characters, the same quote character at both ends (`text[-1]` = last character).
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        # `text[1:-1]` keeps everything except the first and the last character.
        text = text[1:-1].strip()
    # Step 3. `.lower()` so that "FILE:///" also matches.
    if text.lower().startswith("file://"):
        # Everything after "file://": "/K:/a" for file:///K:/a, "localhost/home/x" for file://localhost/...
        after_scheme = text[len("file://"):]
        # The host name "localhost" means this computer.
        if after_scheme.lower().startswith("localhost/"):
            # Drop the host name and keep the "/" that follows it.
            after_scheme = after_scheme[len("localhost"):]
        # `urllib.parse.unquote` decodes %XX escapes as UTF-8: "%20" -> " ", "%C3%A9" -> "é".
        decoded = urllib.parse.unquote(after_scheme)
        # "/K:/a/b" (three or more characters, "/" + letter + ":") is a Windows drive path.
        if len(decoded) >= 3 and decoded[0] == "/" and is_ascii_letter(decoded[1]) and decoded[2] == ":":
            # Drop the leading "/": "/K:/a/b" -> "K:/a/b".
            decoded = decoded[1:]
        # The decoded address replaces the text.
        text = decoded
    # Step 4 (MARVIN 1.3): strip a workstation/cluster prefix such as "workstation:/data/a.mnc"
    # or "cluster:/data/b.nii.gz". Require at least 2 hostname characters before ":/" so Windows drive
    # letters ("C:/...", "K:\\...") and URL schemes ("http://...") are never stripped.
    colon_slash = text.find(":/")
    if colon_slash >= 2 and not text[colon_slash:].startswith("://"):
        host_part = text[:colon_slash]
        host_ok = all(ch.isalnum() or ch in "._-" for ch in host_part)
        if host_ok:
            text = text[colon_slash + 1:]
    # Step 5 (MARVIN 1.3): unescape shell-escaped spaces ("\ " -> " ") in POSIX paths ("/..." or "~/...").
    if (text.startswith("/") or text.startswith("~/")) and "\\ " in text:
        text = text.replace("\\ ", " ")
    # DEBUG CHECK: the result has no surrounding quotes, no "file://" prefix, and no "host:/" prefix.
    return text


class ResolvedPath:
    """One path after cleaning and resolving; produced by resolve_path_text().

    Attributes
        given_text:     the text as the person gave it (before cleaning).
        absolute_path:  absolute local path, symbolic links NOT followed (str). Used for the file name and
                        as the base folder of a list file's relative entries.
        real_path:      os.path.realpath of the path: every symbolic link followed and every ".." applied
                        (str). All allow / refuse decisions use this one.
        display_path:   the path shown to the person and sent to the page: real_path, or under WSL its
                        Windows form (K:\\...) when the person gave the path that way.
        name:           the last part of absolute_path, e.g. "scan.mnc". Taken before links are followed,
                        so a link named "scan.nii.gz" keeps the extension the page needs.
        windows_form:   True when display_path uses the Windows form because the input did.
    """

    # `__init__` is the constructor: Python runs it when `ClassName(...)` makes a new object, with
    # `self` = that new object and the other parameters = the values given in the call.
    def __init__(self, given_text: str, absolute_path: str, real_path: str, display_path: str,
                 name: str, windows_form: bool) -> None:
        # `self.<name> = value` stores each value on the object, so other code reads it as
        # resolved.real_path, resolved.display_path, and so on. These six lines are plain assignments.
        self.given_text = given_text
        self.absolute_path = absolute_path
        self.real_path = real_path
        self.display_path = display_path
        self.name = name
        self.windows_form = windows_form


def resolve_path_text(path_text: str, base_folder: Optional[str], wsl: bool,
                      base_in_windows_form: bool = False) -> Optional[ResolvedPath]:
    """Clean a path text and resolve it to an absolute and a real local path.

    Parameters
        path_text:            the path as given (command line, list line, or the page's ?p=).
        base_folder:          folder for relative paths (the current folder, or the list file's folder);
                              None = relative paths are not accepted (the page's requests).
        wsl:                  True under WSL: K:\\... becomes /mnt/k/...
        base_in_windows_form: True when base_folder was itself given in the Windows form, so that a
                              relative entry of a K:\\ list is also shown in the Windows form.
    Returns
        A ResolvedPath, or None when the text is empty, is relative while base_folder is None, or is not
        a usable path (for example it contains a NUL character).
    Raises
        Nothing; problems give None.
    """
    # Remove quotes, spaces and a file:// prefix first (see clean_path_text).
    cleaned_text = clean_path_text(path_text)
    # An empty text names no file.
    if cleaned_text == "":
        return None
    # By default the cleaned text is already a local path...
    local_text = cleaned_text
    # ... and it was not given in the Windows form.
    given_in_windows_form = False
    # Under WSL, K:\a\b is turned into /mnt/k/a/b (and remembered for display).
    if wsl:
        # None when the text is not a Windows drive path.
        converted_text = windows_drive_path_to_wsl(cleaned_text)
        # Use the converted path and remember that the person typed the Windows form.
        if converted_text is not None:
            local_text = converted_text
            given_in_windows_form = True
    # On Windows itself (`elif` = "else if"), a path pasted from WSL (/mnt/k/a/b) becomes K:\a\b.
    elif os.name == "nt":
        # None when the text is not a /mnt/<letter>/ path.
        converted_text = wsl_path_to_windows(cleaned_text)
        # Use the converted path.
        if converted_text is not None:
            local_text = converted_text
    # `os.path.expanduser` replaces a leading "~" with the home folder ($HOME on Linux and macOS,
    # %USERPROFILE% on Windows): "~/data/a.mnc" -> "/home/alex/data/a.mnc". Other text is unchanged.
    expanded_text = os.path.expanduser(local_text)
    # `os.path.isabs` is True for "/a/b" (and for "K:\\a" on Windows).
    if os.path.isabs(expanded_text):
        # An absolute path is used as it is.
        joined_path = expanded_text
    # A relative path while no base folder is given (a request from the page).
    elif base_folder is None:
        # The page cannot mean a folder of this program, so relative paths from the page are refused.
        return None
    # A relative path with a base folder.
    else:
        # `os.path.join` puts the base folder in front: ("/lists", "sub/a.mnc") -> "/lists/sub/a.mnc".
        joined_path = os.path.join(base_folder, expanded_text)
        # A relative entry of a list given as K:\... is shown in the Windows form too.
        given_in_windows_form = given_in_windows_form or base_in_windows_form
    # `try` because os.path functions raise ValueError for a path with a NUL character ("\x00").
    try:
        # `os.path.abspath` makes the path absolute and tidies it as TEXT, without touching the disk:
        # "/a//b/./c/../d" -> "/a/b/d". Because it applies ".." as text (not the way the operating system
        # does when a folder is a symbolic link), it is never used for allow / refuse decisions; it only
        # gives the list file's folder and the shown name.
        absolute_path = os.path.abspath(joined_path)
        # `os.path.realpath` follows every symbolic link and applies "..", the way the operating system
        # does when it opens the file. Example: /data/link -> /other/place gives /other/place.
        # DEBUG CHECK: real_path never contains "..", and no part of it is a symbolic link.
        real_path = os.path.realpath(joined_path)
        # The name of the file as given: the last part of the tidied absolute path.
        # Example: os.path.basename("/data/sub/scan.mnc") -> "scan.mnc".
        name = os.path.basename(absolute_path)
    except ValueError:
        # Not a usable path.
        return None
    # By default the shown path is the real path...
    display_path = real_path
    # ... in its local form.
    windows_form = False
    # The person gave a Windows path: show the Windows form of the real path.
    if given_in_windows_form:
        # None when the real path left /mnt/<letter>/ (a link from /mnt/k into a Linux folder).
        windows_text = wsl_path_to_windows(real_path)
        # Use the Windows form when there is one.
        if windows_text is not None:
            display_path = windows_text
            windows_form = True
    # DEBUG CHECK: under WSL, resolve_path_text("K:\\a\\b.mnc", "/", True).display_path == "K:\\a\\b.mnc"
    # when /mnt/k/a has no links.
    return ResolvedPath(given_text=path_text, absolute_path=absolute_path, real_path=real_path,
                        display_path=display_path, name=name, windows_form=windows_form)


def path_comparison_key(real_path: str, wsl: bool) -> str:
    """Return the form of a real path used to compare it with other paths.

    `os.path.normcase` ignores case on Windows (it also turns "/" into "\\" there); on Linux and macOS it
    changes nothing. Under WSL, the Windows drives below /mnt/<letter>/ normally ignore case as well
    (folders made by Windows are case-insensitive), so such paths are compared in lower case:
    "/mnt/k/Data/x.mnc" and "/mnt/k/data/x.mnc" are then the same file, as Windows itself sees them.
    Examples
        path_comparison_key("/mnt/k/Data/X.mnc", True)  -> "/mnt/k/data/x.mnc"
        path_comparison_key("/mnt/k/Data/X.mnc", False) -> "/mnt/k/Data/X.mnc" (on Linux)
        path_comparison_key("/home/A.mnc", True)        -> "/home/A.mnc"
    """
    # The platform's normal form.
    comparison_form = os.path.normcase(real_path)
    # Under WSL, a /mnt/<letter>/ path (wsl_path_to_windows gives a Windows form only for those) ...
    if wsl and wsl_path_to_windows(comparison_form) is not None:
        # ... is compared without case.
        comparison_form = comparison_form.lower()
    # DEBUG CHECK: two spellings of the same Windows file give the same key under WSL.
    return comparison_form


def is_inside_folder(real_path: str, real_folder: str, wsl: bool = False) -> bool:
    """Return True when real_path lies strictly below real_folder (both must be real paths).

    Both paths are first put in their comparison form (path_comparison_key). `os.path.commonpath`
    returns the longest common leading folder of the given paths, comparing whole folder names:
    commonpath(["/data/ab", "/data/a"]) is "/data", so the folder "/data/a" does not wrongly contain
    "/data/ab". It raises ValueError for paths on two different Windows drives, which means "not inside".
    The folder itself is not "inside" (a folder is never served or listed).
    Examples
        is_inside_folder("/data/a/x.mnc", "/data/a") -> True
        is_inside_folder("/data/ab/x.mnc", "/data/a") -> False
        is_inside_folder("/data/a", "/data/a") -> False
    """
    # The comparison form of the path.
    path_for_comparison = path_comparison_key(real_path, wsl)
    # The comparison form of the folder.
    folder_for_comparison = path_comparison_key(real_folder, wsl)
    # `try` because commonpath raises ValueError for paths on different drives (Windows).
    try:
        # The longest folder that both paths start with.
        common_folder = os.path.commonpath([path_for_comparison, folder_for_comparison])
    except ValueError:
        # Different drives: not inside.
        return False
    # Inside = the common part is the whole folder, and the path is longer than the folder.
    return common_folder == folder_for_comparison and path_for_comparison != folder_for_comparison


# =====================================================================================================
# SECTION 4. List files (.txt and .csv)
# =====================================================================================================


class ListEntry:
    """One path to open, before it is resolved, with where it came from.

    Attributes
        path_text:            the path text (from the command line, a list line or a CSV cell).
        base_folder:          the folder that relative paths are read against.
        base_in_windows_form: True when that folder was given in the Windows form (see resolve_path_text).
        source:               where the path came from, for messages, e.g. "command line" or
                              "list subjects.csv, line 4".
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, path_text: str, base_folder: str, base_in_windows_form: bool, source: str) -> None:
        # Store the four values on the object (plain assignments).
        self.path_text = path_text
        self.base_folder = base_folder
        self.base_in_windows_form = base_in_windows_form
        self.source = source


class InputProblem:
    """One path that cannot be opened.

    Attributes
        kind:   "missing", "not a file", "not readable" or "no path" (a CSV row whose path cell is empty).
        shown:  the path as it is shown (real path or its Windows form), or a short description.
        source: where it came from (see ListEntry.source).
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, kind: str, shown: str, source: str) -> None:
        # Store the three values on the object (plain assignments).
        self.kind = kind
        self.shown = shown
        self.source = source


def decode_list_bytes(raw_bytes: bytes, list_display_path: str) -> str:
    """Decode the bytes of a list file into text.

    Accepted: UTF-8 with a byte-order mark (BOM, the 3 bytes EF BB BF that Excel and Notepad may write),
    UTF-8 without one, and UTF-16 with a BOM (FF FE or FE FF; Windows PowerShell 5 writes this with
    "> list.txt"). Lists are small text files, so reading them whole is fine (unlike the volumes).
    Raises
        LauncherInputError when the bytes are not valid in that encoding.
    """
    # `bytes.startswith` compares the first bytes; b"\xff\xfe" is a bytes literal with two bytes.
    if raw_bytes.startswith(b"\xff\xfe") or raw_bytes.startswith(b"\xfe\xff"):
        # The "utf-16" codec reads the BOM, picks the byte order, and drops the BOM.
        encoding_name = "utf-16"
    else:
        # "utf-8-sig" reads UTF-8 and drops a leading BOM when there is one.
        encoding_name = "utf-8-sig"
    # `try` because invalid bytes raise UnicodeDecodeError.
    try:
        # `bytes.decode` turns bytes into text; errors are raised (not replaced), so a list in another
        # encoding is reported instead of silently giving wrong paths.
        decoded_text = raw_bytes.decode(encoding_name)
    except UnicodeDecodeError as decode_error:
        # `as decode_error` keeps the error object; its `.reason` and `.start` say what and where.
        raise LauncherInputError(
            f"cannot read the list {list_display_path}: it is not UTF-8 or UTF-16 text "
            f"({decode_error.reason} at byte {decode_error.start}). Save it as UTF-8 and try again."
        )
    # DEBUG CHECK: decoded_text is a str; it does not start with the BOM character "\ufeff".
    return decoded_text


def read_text_list_entries(decoded_text: str, list_name: str, base_folder: str,
                           base_in_windows_form: bool) -> List[ListEntry]:
    """Read a one-path-per-line list. Empty lines and lines starting with # are skipped.

    Parameters
        decoded_text: the whole list as text. list_name: the list's file name, for messages.
        base_folder, base_in_windows_form: see ListEntry.
    Returns
        The entries in file order. Quotes are removed later by clean_path_text().
    """
    # The entries found so far (an empty list to start with).
    entries = []
    # `str.splitlines()` splits at "\n", "\r\n" and "\r" (Unix, Windows and old Mac line ends) and drops
    # them. `enumerate(..., start=1)` gives (1, first line), (2, second line), ... for line numbers.
    for line_number, line_text in enumerate(decoded_text.splitlines(), start=1):
        # Remove spaces at both ends, so "  # note" is a comment and "   " is empty.
        stripped_line = line_text.strip()
        # An empty line: `continue` jumps to the next line.
        if stripped_line == "":
            continue
        # A comment line.
        if stripped_line.startswith("#"):
            continue
        # A path line; `f"..."` is an f-string: the expressions in {} are replaced by their values.
        entries.append(ListEntry(stripped_line, base_folder, base_in_windows_form,
                                 f"list {list_name}, line {line_number}"))
    # DEBUG CHECK: len(entries) == number of non-empty, non-comment lines.
    return entries


def read_csv_list_entries(decoded_text: str, list_name: str, base_folder: str,
                          base_in_windows_form: bool) -> Tuple[List[ListEntry], List[InputProblem]]:
    """Read a CSV list: the header's path / file / filename column, else the first column.

    The first row that is neither empty nor a comment decides: when one of its cells is "path", "file"
    or "filename" (any case, spaces around ignored), it is the header and that column holds the paths
    ("path" is preferred over "file", and "file" over "filename"); otherwise the first column holds the
    paths and that row is already data. Rows whose cells are all empty and rows whose first cell starts
    with # are skipped. A data row whose path cell is empty or absent is reported as a problem.
    Returns
        (entries in file order, problems).
    Raises
        LauncherInputError for broken CSV quoting.
    """
    # The entries and the problems found so far.
    entries = []
    problems = []
    # `io.StringIO(text, newline="")` makes a file-like object over the text without changing line ends;
    # the csv module needs that so that a quoted field may even contain a line break.
    # `csv.reader` yields one list of strings per row; it removes the quotes of quoted fields, so
    # '"a, b.mnc",3' gives ['a, b.mnc', '3'] (the comma inside the quotes is part of the field).
    csv_reader = csv.reader(io.StringIO(decoded_text, newline=""))
    # None = the path column is not known yet (no header or data row seen yet).
    path_column_index = None
    # `try` because csv.reader raises csv.Error for broken quoting while it reads.
    try:
        # One row (a list of cell strings) per turn.
        for row_cells in csv_reader:
            # `csv_reader.line_num` is the number of the last file line read for this row.
            line_number = csv_reader.line_num
            # The cells without spaces around them, built one by one (a "list comprehension" would do
            # the same in one line; the plain loop keeps each step visible in a debugger).
            stripped_cells = []
            # Walk the cells of this row.
            for cell_text in row_cells:
                # Keep the cell without spaces around it.
                stripped_cells.append(cell_text.strip())
            # The row has content when at least one cell is not empty; rows with no content at all are
            # skipped (an empty line in the file gives such a row, or no row at all).
            row_has_content = False
            # Look at every cell.
            for cell_text in stripped_cells:
                # One non-empty cell is enough.
                if cell_text != "":
                    row_has_content = True
            # Skip a row without content.
            if not row_has_content:
                continue
            # A row whose first cell starts with "#" is a comment.
            if stripped_cells[0].startswith("#"):
                continue
            # The first row with content decides between "header" and "no header".
            if path_column_index is None:
                # Lower-case copies of the cells, for a comparison that ignores case.
                lowered_cells = []
                # Walk the cells.
                for cell_text in stripped_cells:
                    # Keep the lower-case copy.
                    lowered_cells.append(cell_text.lower())
                # None = no header name found (yet).
                header_column_index = None
                # Try "path", then "file", then "filename".
                for column_name in CSV_PATH_COLUMN_NAMES:
                    # The first name that is a cell of this row wins.
                    if column_name in lowered_cells:
                        # `.index(value)` gives the position of the first cell equal to value.
                        header_column_index = lowered_cells.index(column_name)
                        # `break` leaves the for loop.
                        break
                # This row is the header.
                if header_column_index is not None:
                    # Remember the column of the paths.
                    path_column_index = header_column_index
                    # The header row itself is not a path: go to the next row.
                    continue
                # No header: the paths are in the first column, and this row is already data.
                path_column_index = 0
            # A short row has no cell in the path column.
            if path_column_index < len(stripped_cells):
                # The cell of the path column.
                path_cell = stripped_cells[path_column_index]
            else:
                # No cell: treated as empty.
                path_cell = ""
            # A data row without a path is reported (it may be a scan that is missing from the table).
            if path_cell == "":
                # One problem for this row.
                problems.append(InputProblem("no path", "(empty path cell)", f"list {list_name}, line {line_number}"))
                # Nothing to open for this row.
                continue
            # A path: one entry, read against the list's folder when relative.
            entries.append(ListEntry(path_cell, base_folder, base_in_windows_form,
                                     f"list {list_name}, line {line_number}"))
    except csv.Error as csv_error:
        # csv.Error is raised for broken quoting, for example a quote that is never closed.
        raise LauncherInputError(f"cannot read the CSV list {list_name}: {csv_error}")
    # DEBUG CHECK: entries hold the path column's values in file order; problems the rows without one.
    return entries, problems


def read_list_file(list_path_text: str, wsl: bool,
                   working_folder: str) -> Tuple[List[ListEntry], List[InputProblem]]:
    """Read one --list file and return its entries (in file order) and its problems.

    Parameters
        list_path_text: the --list value as given (may be K:\\..., quoted, ~, relative).
        wsl:            True under WSL. working_folder: the folder for a relative list path.
    Returns
        (entries, problems). Relative entries are read against the list file's own folder.
    Raises
        LauncherInputError when the list cannot be found, read or decoded.
    """
    # Resolve the list's own path the same way as any other path.
    resolved_list = resolve_path_text(list_path_text, working_folder, wsl)
    # Not a usable path at all.
    if resolved_list is None:
        # `!r` in an f-string shows the value with quotes (its repr), so spaces are visible.
        raise LauncherInputError(f"--list {list_path_text!r}: not a usable path")
    # `os.path.isfile` is True only for an existing regular file (after following links).
    if not os.path.isfile(resolved_list.real_path):
        raise LauncherInputError(f"--list: no such file: {resolved_list.display_path}")
    # `try` because reading can still fail (permission denied).
    try:
        # `mode="rb"` reads raw bytes; decode_list_bytes then picks the text encoding.
        with open(resolved_list.real_path, mode="rb") as list_file:
            # The whole list as bytes (lists are small).
            raw_bytes = list_file.read()
    except OSError as read_error:
        # `.strerror` is the operating system's message, e.g. "Permission denied".
        raise LauncherInputError(f"--list: cannot read {resolved_list.display_path}: {read_error.strerror}")
    # Bytes -> text (UTF-8 or UTF-16).
    decoded_text = decode_list_bytes(raw_bytes, resolved_list.display_path)
    # Relative entries are read against the folder that holds the list as given (before links are
    # followed): os.path.dirname("/lists/subjects.csv") -> "/lists".
    list_folder = os.path.dirname(resolved_list.absolute_path)
    # The list's file name, for messages ("subjects.csv").
    list_name = resolved_list.name
    # `os.path.splitext` splits "subjects.CSV" into ("subjects", ".CSV"); `[1]` takes the extension and
    # `.lower()` makes ".CSV" ".csv".
    extension = os.path.splitext(list_name)[1].lower()
    # A .csv file is read as CSV.
    if extension == ".csv":
        return read_csv_list_entries(decoded_text, list_name, list_folder, resolved_list.windows_form)
    # Every other extension (.txt, .lst, none) is one path per line.
    text_entries = read_text_list_entries(decoded_text, list_name, list_folder, resolved_list.windows_form)
    # Text lists have no "no path" rows, so their problem list is empty.
    return text_entries, []


# =====================================================================================================
# SECTION 5. The command-line order of PATHs, role-flag files and --list files, with per-file options
# =====================================================================================================


class FileOptions:
    """MARVIN 1.1: how the page should open one file given on the command line.

    Attributes
        role:      "auto" (the page decides), "volume", "labels" or "segmentation" (see ROLE_FLAGS).
        flag:      the role flag as typed ("-v", "--labels", ...), or None for a plain PATH.
        lut_text:  the --lut value as typed (resolved later by collect_files), or None.
        colormap:  the --colormap name, or None (the page's default colour map).
        opacity:   the --opacity number in [0, 1], or None (the page's default opacity).
    Example
        "-l aseg.mgz --lut FreeSurferColorLUT.txt" -> FileOptions(role="labels", flag="-l",
        lut_text="FreeSurferColorLUT.txt", colormap=None, opacity=None)
    """

    # The constructor: runs when a new FileOptions object is made. Every value has a default, so
    # FileOptions() alone describes a plain PATH (role "auto", nothing else set).
    def __init__(self, role: str = "auto", flag: Optional[str] = None, lut_text: Optional[str] = None,
                 colormap: Optional[str] = None, opacity: Optional[float] = None) -> None:
        # Store the values on the object (plain assignments).
        self.role = role
        self.flag = flag
        self.lut_text = lut_text
        self.colormap = colormap
        self.opacity = opacity

    def final_role(self) -> str:
        """Return the role sent to the page: a file with no role flag opens as a label map when it has
        --lut, and as a scan when it has --colormap."""
        # A plain PATH with its own colour table can only be a label map.
        if self.role == "auto" and self.lut_text is not None:
            return "labels"
        # A plain PATH with a colour map can only be a scan.
        if self.role == "auto" and self.colormap is not None:
            return "volume"
        # Otherwise the role as given ("auto" when no flag was used).
        return self.role

    def reason(self) -> str:
        """Return the short reason for the role, printed by print_summary (plain words)."""
        # A role flag decided it.
        if self.flag is not None:
            return f"{self.flag} given"
        # A plain PATH with --lut.
        if self.lut_text is not None:
            return "--lut given, so a label map"
        # A plain PATH with --colormap.
        if self.colormap is not None:
            return "--colormap given, so a scan"
        # A plain PATH: the page decides.
        return "no flag: the page decides from the name, then from the contents"

    def is_plain(self) -> bool:
        """Return True when nothing was set (a plain PATH with no per-file option)."""
        # All four settings are at their defaults.
        return (self.flag is None and self.lut_text is None and self.colormap is None
                and self.opacity is None)


def parse_opacity_text(opacity_text: str) -> float:
    """Return the --opacity text as a number in [0, 1]. Raises LauncherInputError otherwise.

    Examples: "0.5" -> 0.5; "1" -> 1.0; "1.5", "-0.1", "nan", "half" -> LauncherInputError.
    """
    # `try`: float() raises ValueError for text that is not a number.
    try:
        opacity_value = float(opacity_text)
    except ValueError:
        raise LauncherInputError(f"--opacity {opacity_text!r}: not a number (use a number from 0 to 1)")
    # `opacity_value == opacity_value` is False only for NaN ("not a number"), which float() accepts.
    # `0.0 <= x <= 1.0` is Python's chained comparison: both parts must hold.
    if not (opacity_value == opacity_value and 0.0 <= opacity_value <= 1.0):
        raise LauncherInputError(f"--opacity {opacity_text!r}: must be from 0 to 1")
    # DEBUG CHECK: 0.0 <= opacity_value <= 1.0.
    return opacity_value


def check_colormap_text(colormap_text: str) -> str:
    """Return the --colormap name when its form is plausible. Raises LauncherInputError otherwise.

    Only the form is checked here (1-64 printable characters): the list of colour-map names lives in the
    page (src/js/02_luts.js), which refuses an unknown name with a message naming the file.
    """
    # Spaces around the name are not part of it.
    cleaned_name = colormap_text.strip()
    # `.isprintable()` is False for control characters such as a newline.
    if len(cleaned_name) == 0 or len(cleaned_name) > 64 or not cleaned_name.isprintable():
        raise LauncherInputError(f"--colormap {colormap_text!r}: not a colour-map name")
    # The cleaned name.
    return cleaned_name


def role_flag_and_value(token: str, next_token: Optional[str]) -> Tuple[Optional[str], Optional[str], int]:
    """Recognise a role flag in `token` (MARVIN 1.1). Returns (flag, value, tokens used).

    The spellings argparse accepts for a role flag:
        "-v FILE", "--volume FILE"  two tokens;
        "--volume=FILE"             one token (the value after "=");
        "-vFILE"                    one token (a short option with its value attached, argparse style).
    Returns (None, None, 0) when the token is not a role flag. A flag whose value is missing returns
    (flag, None, 1); argparse has refused that command line already.
    """
    # "--volume=FILE": the part before the first "=" names the option.
    if token.startswith("--") and "=" in token:
        # `.split("=", 1)` splits only at the first "=": "--volume=a=b.mnc" -> ["--volume", "a=b.mnc"].
        option_name, option_value = token.split("=", 1)
        # A long role flag with its value in the same token.
        if option_name in ROLE_FLAGS:
            return option_name, option_value, 1
        # Some other option.
        return None, None, 0
    # "-v FILE" or "--volume FILE".
    if token in ROLE_FLAGS:
        # The value is the next token (None when the command line ends here).
        return token, next_token, 2
    # "-vFILE": a short flag (2 characters) followed by its value. `token[:2]` = the first two characters.
    if len(token) > 2 and not token.startswith("--") and token[:2] in ROLE_FLAGS:
        return token[:2], token[2:], 1
    # Not a role flag.
    return None, None, 0


def ordered_sources_with_options(argv: List[str],
                                 parsed_values: Dict[str, List[str]]) -> Tuple[List[Tuple[str, str, FileOptions]], bool]:
    """Rebuild the command-line order of PATHs, role-flag files and --list files (MARVIN 1.1).

    Why: `parse_intermixed_args` (main) collects each option's values in its own list, so the order
    "-v T1.mnc -l aseg.mnc b.mnc" and which --opacity belongs to which file are lost. This function walks
    the argument tokens once, the way argparse reads them, keeps the order, and attaches each per-file
    option (--lut, --colormap, --opacity) to the file given just before it.
    It then compares what it found with argparse's lists. When they differ (an unusual command line):
      - with role flags or per-file options: LauncherInputError, because a wrong guess would open a file
        with the wrong role or give an option to the wrong file;
      - without them: argparse's result is used (all PATHs first, then the lists) and the caller prints
        a note, as in MARVIN 1.0.
    Parameters
        argv:          the argument tokens (sys.argv[1:]).
        parsed_values: argparse's lists, by name: "paths", "lists", "volume", "labels", "segmentation",
                       "lut", "colormap", "opacity" (missing names count as empty lists).
    Returns
        (sources, order_kept): sources = [("path", text, FileOptions) or ("list", text, FileOptions()),
        ...] in command-line order; order_kept = False when argparse's order had to be used.
    Raises
        LauncherInputError: a per-file option with no file before it, or after a --list (a list is not
        one file), the same option twice for one file, a bad --opacity or --colormap, or the mismatch
        described above.
    Example
        ["-v", "T1.mnc", "--colormap", "hot", "-l", "aseg.mnc", "--lut", "lut.txt", "b.mnc"] ->
        [("path", "T1.mnc", role volume + colormap hot), ("path", "aseg.mnc", role labels + lut.txt),
         ("path", "b.mnc", role auto)], True
    """
    # The (kind, text, options) triples in command-line order.
    sources = []
    # What the walk found, by argparse's names, for the comparison at the end.
    walked_values = {"paths": [], "lists": [], "volume": [], "labels": [], "segmentation": [],
                     "lut": [], "colormap": [], "opacity": []}
    # The position of the token being read.
    token_index = 0
    # Becomes True after a lone "--".
    options_have_ended = False
    # `while` loop instead of `for`, because some tokens make the walk skip the next token too.
    while token_index < len(argv):
        # The token at the current position, and the one after it (None at the end).
        token = argv[token_index]
        # `x if condition else y` is Python's conditional expression.
        next_token = argv[token_index + 1] if token_index + 1 < len(argv) else None
        # After "--" every token is a PATH, even one that starts with "-".
        if options_have_ended:
            # Record the PATH (role "auto") and move on by one token.
            sources.append(("path", token, FileOptions()))
            walked_values["paths"].append(token)
            token_index = token_index + 1
            continue
        # A lone "--" ends the options.
        if token == "--":
            # Remember it and move on.
            options_have_ended = True
            token_index = token_index + 1
            continue
        # A role flag: -v / -l / -s and their long names.
        flag, flag_value, tokens_used = role_flag_and_value(token, next_token)
        # `tokens_used > 0` means the token was a role flag.
        if tokens_used > 0:
            # argparse refused a missing value already; stop the walk defensively if it is missing.
            if flag_value is None:
                break
            # The role name for this flag ("volume", "labels" or "segmentation").
            role_name = ROLE_FLAGS[flag]
            # Record the file with its role.
            sources.append(("path", flag_value, FileOptions(role=role_name, flag=flag)))
            walked_values[role_name].append(flag_value)
            token_index = token_index + tokens_used
            continue
        # The part before the first "=": "--opacity=0.5" -> "--opacity".
        option_name = token.split("=", 1)[0]
        # "--list l.txt" or "--list=l.txt".
        if option_name == "--list":
            # "=" in the token: the value is in the same token; else it is the next token.
            if "=" in token:
                list_text = token.split("=", 1)[1]
                token_index = token_index + 1
            else:
                # Missing value: argparse refused it already; stop the walk defensively.
                if next_token is None:
                    break
                list_text = next_token
                token_index = token_index + 2
            # Record the list; its files get role "auto" (FileOptions()).
            sources.append(("list", list_text, FileOptions()))
            walked_values["lists"].append(list_text)
            continue
        # A per-file option: --lut, --colormap, --opacity.
        if option_name in PER_FILE_OPTIONS:
            # Its value, as for --list.
            if "=" in token:
                option_value = token.split("=", 1)[1]
                token_index = token_index + 1
            else:
                # Missing value: argparse refused it already; stop the walk defensively.
                if next_token is None:
                    break
                option_value = next_token
                token_index = token_index + 2
            # "lut", "colormap" or "opacity": the option name without the leading "--".
            value_name = option_name[2:]
            # Remember the value as typed, for the comparison with argparse.
            walked_values[value_name].append(option_value)
            # It needs a file before it. `sources[-1]` is the last source recorded so far.
            if len(sources) == 0:
                raise LauncherInputError(f"{option_name} {option_value!r}: give it after the file it is for "
                                         f"(e.g. -v scan.mnc {option_name} ...)")
            # The source it belongs to: (kind, text, options).
            last_kind, last_text, last_options = sources[-1]
            # A list file holds many files; an option for "the file before it" would be ambiguous.
            if last_kind == "list":
                raise LauncherInputError(f"{option_name} {option_value!r} follows --list {last_text!r}: a list "
                                         f"holds several files; give {option_name} after one file")
            # A colour table belongs to a label map, a colour map to a scan: refuse the other mix,
            # because the page would have to ignore the option without a word.
            if value_name == "lut" and last_options.role == "volume":
                raise LauncherInputError(f"--lut is for a label map, but {last_text!r} was given with "
                                         f"{last_options.flag} (a scan); use -l or -s for it")
            if value_name == "colormap" and last_options.role in ("labels", "segmentation"):
                raise LauncherInputError(f"--colormap is for a scan, but {last_text!r} was given with "
                                         f"{last_options.flag} (a label map, coloured by its table); use --lut")
            # Store the value on that file's options, refusing a second value for the same option.
            if value_name == "lut":
                if last_options.lut_text is not None:
                    raise LauncherInputError(f"--lut given twice for {last_text!r}")
                # A plain PATH with --colormap is a scan; a table makes no sense for it.
                if last_options.colormap is not None:
                    raise LauncherInputError(f"--lut and --colormap both given for {last_text!r}: a label map "
                                             f"takes --lut, a scan takes --colormap")
                last_options.lut_text = option_value
            elif value_name == "colormap":
                # A plain PATH with --lut is a label map; a colour map makes no sense for it.
                if last_options.lut_text is not None:
                    raise LauncherInputError(f"--lut and --colormap both given for {last_text!r}: a label map "
                                             f"takes --lut, a scan takes --colormap")
                if last_options.colormap is not None:
                    raise LauncherInputError(f"--colormap given twice for {last_text!r}")
                last_options.colormap = check_colormap_text(option_value)
            else:
                if last_options.opacity is not None:
                    raise LauncherInputError(f"--opacity given twice for {last_text!r}")
                last_options.opacity = parse_opacity_text(option_value)
            continue
        # Another option with a value (--page, --port, --browser, --root, --view, --png).
        if option_name in OPTIONS_WITH_A_VALUE:
            # "--port=0" is one token; "--port 0" is two tokens.
            if "=" in token:
                token_index = token_index + 1
            else:
                token_index = token_index + 2
            continue
        # A flag such as --no-browser. A lone "-" is a PATH for argparse, so it is one here too.
        if token.startswith("-") and token != "-":
            token_index = token_index + 1
            continue
        # Everything else is a plain PATH (role "auto").
        sources.append(("path", token, FileOptions()))
        walked_values["paths"].append(token)
        token_index = token_index + 1
    # Compare with argparse, name by name. `parsed_values.get(name, [])` = [] for a name not given.
    walk_agrees = True
    # One name per turn.
    for value_name in walked_values:
        # `list(...)` turns argparse's value (a list, or None for an option never given) into a list.
        parsed_list = list(parsed_values.get(value_name) or [])
        # Same values in the same order?
        if walked_values[value_name] != parsed_list:
            walk_agrees = False
    # The walk is right.
    if walk_agrees:
        # DEBUG CHECK: [kind for kind, _, _ in sources] follows the command line.
        return sources, True
    # Were role flags or per-file options used? Then a fallback could give a file the wrong role.
    uses_new_options = False
    # The names that only MARVIN 1.1 has.
    for value_name in ("volume", "labels", "segmentation", "lut", "colormap", "opacity"):
        # Any value of them in argparse's result.
        if len(parsed_values.get(value_name) or []) > 0:
            uses_new_options = True
    # Refuse, and say how to make the command line plain.
    if uses_new_options:
        raise LauncherInputError("the command line could not be read in order (a file name that looks like "
                                 "an option?). Put \"./\" before such a file name, or give it after \"--\".")
    # Fallback: argparse's own result, PATHs first, then the lists (MARVIN 1.0 behaviour).
    fallback_sources = []
    # All PATHs, in their order.
    for path_text in parsed_values.get("paths") or []:
        fallback_sources.append(("path", path_text, FileOptions()))
    # All lists, in their order.
    for list_text in parsed_values.get("lists") or []:
        fallback_sources.append(("list", list_text, FileOptions()))
    # DEBUG CHECK: order_kept is False only for unusual command lines (e.g. a PATH that looks like "-5").
    return fallback_sources, False


def ordered_input_sources(argv: List[str], parsed_paths: List[str],
                          parsed_lists: List[str]) -> Tuple[List[Tuple[str, str]], bool]:
    """MARVIN 1.0 interface, kept for src/check_launcher.py: the order of PATHs and --list files only.

    It calls ordered_sources_with_options() with only the PATHs and the lists and drops the FileOptions,
    so the result is [("path" | "list", text), ...] as before.
    Example
        ["a.mnc", "--port", "0", "--list", "l.txt", "b.mnc"] -> [("path","a.mnc"), ("list","l.txt"),
        ("path","b.mnc")], True
    """
    # The new walk, given only the two lists MARVIN 1.0 knew.
    sources_with_options, order_kept = ordered_sources_with_options(
        argv, {"paths": list(parsed_paths), "lists": list(parsed_lists)})
    # The pairs without the options.
    pairs = []
    # One triple per turn: `_` is a name for a value that is not used.
    for source_kind, source_text, _ in sources_with_options:
        pairs.append((source_kind, source_text))
    # DEBUG CHECK: same result as MARVIN 1.0 for every command line without the 1.1 options.
    return pairs, order_kept


# =====================================================================================================
# SECTION 6. Collecting the files and the roots
# =====================================================================================================


class ServedFile:
    """One file that the page may read by its number (/api/file?i=<index>).

    Attributes
        index:         its number, 0 for the first file (the command-line order).
        real_path:     the real path that is opened (str).
        display_path:  the path sent to the page and shown (real path, or Windows form under WSL).
        name:          the file name as given (e.g. "scan.mnc").
        size_at_start: its size in bytes when the program started.
        options:       MARVIN 1.1: its FileOptions (role, colour map, opacity); FileOptions() = role "auto".
        table_index:   MARVIN 1.1: the number of its --lut colour table in LauncherState.tables, or None.
    The last two have defaults, so MARVIN 1.0 callers (src/serve.py) that pass five values still work.
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, index: int, real_path: str, display_path: str, name: str, size_at_start: int,
                 options: Optional[FileOptions] = None, table_index: Optional[int] = None) -> None:
        # Store the values on the object (plain assignments).
        self.index = index
        self.real_path = real_path
        self.display_path = display_path
        self.name = name
        self.size_at_start = size_at_start
        # No options given: a plain PATH (role "auto").
        self.options = options if options is not None else FileOptions()
        self.table_index = table_index


class ServedTable:
    """MARVIN 1.1: one --lut colour table that the page may read by its number (/api/table?i=<index>).

    Attributes
        index: its number in LauncherState.tables (0 for the first table).
        real_path, display_path, name: as for ServedFile.
    The same table given for several label maps is served once (one index).
    """

    # The constructor: store the four values on the object.
    def __init__(self, index: int, real_path: str, display_path: str, name: str) -> None:
        self.index = index
        self.real_path = real_path
        self.display_path = display_path
        self.name = name


class ServedRoot:
    """One --root folder: files below its real path may be asked for by path.

    Attributes
        real_path: the folder's real path. display_path: as shown (Windows form when given that way).
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, real_path: str, display_path: str) -> None:
        # Store the two values on the object (plain assignments).
        self.real_path = real_path
        self.display_path = display_path


def file_problem_kind(real_path: str) -> Optional[str]:
    """Return None when real_path is a readable regular file, else "missing", "not a file" or "not readable"."""
    # `os.path.exists` follows links; a real path has no links left, so False means "nothing there".
    if not os.path.exists(real_path):
        return "missing"
    # A folder, a device or a pipe is not a file to open.
    if not os.path.isfile(real_path):
        return "not a file"
    # `os.access(path, os.R_OK)` asks the operating system whether this user may read the file.
    if not os.access(real_path, os.R_OK):
        return "not readable"
    # A readable regular file.
    return None


def collect_table(lut_text: str, file_text: str, tables: List[ServedTable], wsl: bool,
                  working_folder: str) -> int:
    """MARVIN 1.1: resolve one --lut value and return its index in `tables` (adding it when new).

    Parameters
        lut_text:       the --lut value as typed (relative paths are read against the current folder).
        file_text:      the file it was given for (only for the error message).
        tables:         the tables found so far; a new table is appended to this list.
        wsl, working_folder: as for collect_files.
    Raises
        LauncherInputError when the table is not a readable regular file (a missing colour table is
        always an error, also with --skip-missing: opening the label map without it would show the
        wrong colours without a word).
    """
    # Clean and resolve the path text like a PATH.
    resolved = resolve_path_text(lut_text, working_folder, wsl)
    # Not a usable path.
    if resolved is None:
        raise LauncherInputError(f"--lut {lut_text!r} (for {file_text}): not a usable path")
    # Missing, a folder, or not readable?
    problem_kind = file_problem_kind(resolved.real_path)
    # Any problem stops the program.
    if problem_kind is not None:
        raise LauncherInputError(f"--lut (for {file_text}): {problem_kind}: {resolved.display_path}")
    # The same table given before: reuse its index (compare the comparison forms of the real paths).
    for served_table in tables:
        # Same file?
        if path_comparison_key(served_table.real_path, wsl) == path_comparison_key(resolved.real_path, wsl):
            return served_table.index
    # A new table: its index is the number of tables so far.
    new_index = len(tables)
    tables.append(ServedTable(index=new_index, real_path=resolved.real_path,
                              display_path=resolved.display_path, name=resolved.name))
    # DEBUG CHECK: tables[new_index].real_path is a readable regular file.
    return new_index


def collect_files(sources: List[Tuple[str, str, FileOptions]], wsl: bool,
                  working_folder: str) -> Tuple[List[ServedFile], List[InputProblem], List[ServedTable]]:
    """Turn the ordered sources into ServedFile objects, the list of problems and the colour tables.

    Parameters
        sources: from ordered_sources_with_options(): (kind, text, FileOptions) triples. Pairs
                 (kind, text) from MARVIN 1.0 callers are accepted too (role "auto").
        wsl: True under WSL. working_folder: for relative PATHs.
    Returns
        (files in opening order with index 0, 1, 2, ...; problems in the same order; the --lut tables).
    Raises
        LauncherInputError from read_list_file() when a list file cannot be read, and from
        collect_table() when a --lut table cannot be read.
    """
    # The files that will be served, the paths that cannot be, and the colour tables.
    served_files = []
    problems = []
    tables = []
    # Walk the sources in command-line order.
    for source in sources:
        # A triple (MARVIN 1.1) or a pair (MARVIN 1.0 callers): the options are the third value if any.
        source_kind = source[0]
        source_text = source[1]
        source_options = source[2] if len(source) > 2 else FileOptions()
        # A PATH from the command line ...
        if source_kind == "path":
            # ... is one entry, read against the current folder.
            entries = [ListEntry(source_text, working_folder, False, "command line")]
        # A --list file ...
        else:
            # ... gives its entries in its own order, plus its rows without a path.
            entries, list_problems = read_list_file(source_text, wsl, working_folder)
            # `.extend` appends every element of another list.
            problems.extend(list_problems)
        # Check each entry.
        for entry in entries:
            # Clean and resolve the path text.
            resolved = resolve_path_text(entry.path_text, entry.base_folder, wsl, entry.base_in_windows_form)
            # A text that is no usable path is reported as missing.
            if resolved is None:
                problems.append(InputProblem("missing", repr(entry.path_text), entry.source))
                continue
            # Missing, a folder, or not readable?
            problem_kind = file_problem_kind(resolved.real_path)
            # Report it and go on with the next entry.
            if problem_kind is not None:
                problems.append(InputProblem(problem_kind, resolved.display_path, entry.source))
                continue
            # MARVIN 1.1: a command-line file keeps its options; files of a --list file get role "auto".
            if source_kind == "path":
                entry_options = source_options
            else:
                entry_options = FileOptions()
            # Its colour table, when --lut was given for it (None otherwise).
            table_index = None
            if entry_options.lut_text is not None:
                table_index = collect_table(entry_options.lut_text, resolved.display_path, tables, wsl,
                                            working_folder)
            # `len(served_files)` is the number of files so far, so the first file gets index 0.
            # `os.path.getsize` returns the size in bytes.
            served_files.append(ServedFile(index=len(served_files), real_path=resolved.real_path,
                                           display_path=resolved.display_path, name=resolved.name,
                                           size_at_start=os.path.getsize(resolved.real_path),
                                           options=entry_options, table_index=table_index))
    # DEBUG CHECK: [f.index for f in served_files] == [0, 1, 2, ...].
    return served_files, problems, tables


def collect_roots(root_texts: List[str], wsl: bool, working_folder: str) -> List[ServedRoot]:
    """Resolve the --root folders. Raises LauncherInputError when one is not an existing folder."""
    # The roots found so far.
    roots = []
    # One --root value per turn.
    for root_text in root_texts:
        # Clean and resolve it like any path.
        resolved = resolve_path_text(root_text, working_folder, wsl)
        # Not a usable path.
        if resolved is None:
            raise LauncherInputError(f"--root {root_text!r}: not a usable path")
        # `os.path.isdir` is True only for an existing folder.
        if not os.path.isdir(resolved.real_path):
            raise LauncherInputError(f"--root: not a folder: {resolved.display_path}")
        # A good root.
        roots.append(ServedRoot(real_path=resolved.real_path, display_path=resolved.display_path))
    # DEBUG CHECK: every roots[k].real_path is an existing folder.
    return roots


# =====================================================================================================
# SECTION 7. Finding the page
# =====================================================================================================


def find_page(page_argument: Optional[str], program_folder: str, wsl: bool,
              working_folder: str) -> Tuple[str, Optional[str]]:
    """Return (real path of the page, note or None).

    With --page: that file (it must exist). Without: DEFAULT_PAGE_NAME in program_folder; then, when
    program_folder is <top>/src/launcher (a copy of the source tree, for example a git clone),
    <top>/DEFAULT_PAGE_NAME; when both are missing, the newest file (by modification time; equal times:
    the last name in alphabetical order)
    whose name starts with "marvin" and ends with ".html" (any case), with a note naming it.
    Raises
        LauncherInputError when no page is found.
    """
    # --page was given.
    if page_argument is not None:
        # Resolve it like any path.
        resolved_page = resolve_path_text(page_argument, working_folder, wsl)
        # It must be an existing file.
        if resolved_page is None or not os.path.isfile(resolved_page.real_path):
            raise LauncherInputError(f"--page: no such file: {page_argument}")
        # Use it, without a note.
        return resolved_page.real_path, None
    # The usual case: the page sits beside this program.
    default_page_path = os.path.join(program_folder, DEFAULT_PAGE_NAME)
    # It exists: use it, without a note.
    if os.path.isfile(default_page_path):
        return os.path.realpath(default_page_path), None
    # A copy of the source tree (for example a git clone): this program is <top>/src/launcher/marvin_open.py
    # and the built page is <top>/marvin.html, two folders up. Only this exact layout counts (the folder
    # names "launcher" and "src"), so that a page somewhere above an unrelated folder is never used.
    # `os.path.basename` keeps the last part of a path; `os.path.dirname` drops it.
    # Example: program_folder "/opt/MARVIN/src/launcher" -> source_folder "/opt/MARVIN/src"
    #          -> clone_page_path "/opt/MARVIN/marvin.html".
    source_folder = os.path.dirname(program_folder)
    if os.path.basename(program_folder) == "launcher" and os.path.basename(source_folder) == "src":
        clone_page_path = os.path.join(os.path.dirname(source_folder), DEFAULT_PAGE_NAME)
        # DEBUG CHECK: in a clone, `clone_page_path` is the marvin.html at the top of the clone.
        if os.path.isfile(clone_page_path):
            return os.path.realpath(clone_page_path), None
    # `try` because the folder may not be readable.
    try:
        # `os.listdir` returns the names (not paths) in a folder, in no particular order; sorted() orders
        # them by name so that the choice is the same on every run.
        folder_names = sorted(os.listdir(program_folder))
    except OSError:
        # Unreadable folder: no candidates.
        folder_names = []
    # Other versions of the page beside this program: (time, name, path) tuples.
    candidates = []
    # Look at each name.
    for entry_name in folder_names:
        # Compare without case.
        lowered_name = entry_name.lower()
        # for example "marvin_v1.0_2026-11-16.html"
        if lowered_name.startswith(FALLBACK_PAGE_PREFIX) and lowered_name.endswith(FALLBACK_PAGE_SUFFIX):
            # The full path of the candidate.
            candidate_path = os.path.join(program_folder, entry_name)
            # Only regular files count.
            if os.path.isfile(candidate_path):
                # Sorting (time, name, path) tuples compares the time first, then the name.
                candidates.append((os.path.getmtime(candidate_path), entry_name, candidate_path))
    # No page at all.
    if len(candidates) == 0:
        raise LauncherInputError(
            f"no page found: put {DEFAULT_PAGE_NAME} in {program_folder} (beside this program) "
            f"or give --page FILE"
        )
    # Oldest first, newest last.
    candidates.sort()
    # `candidates[-1]` is the last element (the newest page); `[2]` is its path.
    newest_page_path = candidates[-1][2]
    # The note the terminal shows.
    note = (f"{DEFAULT_PAGE_NAME} is not beside the program; using the newest of {len(candidates)} "
            f"matching page(s): {newest_page_path}")
    # DEBUG CHECK: the note names the file that is served.
    return os.path.realpath(newest_page_path), note


# =====================================================================================================
# SECTION 7b. MARVIN 1.1: the --view file and the --png target
# =====================================================================================================


def read_view_file(view_text: str, wsl: bool, working_folder: str) -> Tuple[bytes, str]:
    """Read and check the --view file; return (its bytes, its shown path). The bytes are sent unchanged
    to the page at /api/view.

    A view file is written by the page's "Save view..." (src/js/36_viewstate.js): JSON with
    "kind": "marvin-view" and "version": 1, the crosshair in world millimetres, the zoom and centre of
    each view and the layout. Only the form is checked here (JSON object, kind, version, size); the page
    checks the values when it applies them.
    Raises
        LauncherInputError: not a readable file, larger than MAX_VIEW_FILE_BYTES, not UTF-8 JSON, not an
        object, or another kind or version.
    """
    # Clean and resolve the path text like a PATH.
    resolved = resolve_path_text(view_text, working_folder, wsl)
    # Not a usable path.
    if resolved is None:
        raise LauncherInputError(f"--view {view_text!r}: not a usable path")
    # Missing, a folder, or not readable?
    problem_kind = file_problem_kind(resolved.real_path)
    if problem_kind is not None:
        raise LauncherInputError(f"--view: {problem_kind}: {resolved.display_path}")
    # Too large to be a saved view (a scan given by mistake).
    if os.path.getsize(resolved.real_path) > MAX_VIEW_FILE_BYTES:
        raise LauncherInputError(f"--view: larger than {MAX_VIEW_FILE_BYTES} bytes, not a saved view: "
                                 f"{resolved.display_path}")
    # `open(..., "rb")` reads bytes; `with` closes the file at the end of the block.
    with open(resolved.real_path, "rb") as view_file:
        # At most one byte more than the limit, so a file that grew since the size check is noticed.
        view_bytes = view_file.read(MAX_VIEW_FILE_BYTES + 1)
    # It grew past the limit after the check.
    if len(view_bytes) > MAX_VIEW_FILE_BYTES:
        raise LauncherInputError(f"--view: larger than {MAX_VIEW_FILE_BYTES} bytes: {resolved.display_path}")
    # `try`: decoding fails for bytes that are not UTF-8; json.loads fails for text that is not JSON.
    try:
        # "utf-8-sig" also accepts a UTF-8 byte-order mark at the start (some Windows editors add one).
        view_document = json.loads(view_bytes.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        raise LauncherInputError(f"--view: not a JSON file: {resolved.display_path}")
    # `isinstance(x, dict)`: the JSON text must be an object {...}, not a list or a number.
    if not isinstance(view_document, dict):
        raise LauncherInputError(f"--view: not a MARVIN view file (no JSON object): {resolved.display_path}")
    # The kind and version written by Save view.
    if view_document.get("kind") != VIEW_FILE_KIND or view_document.get("version") != VIEW_FILE_VERSION:
        raise LauncherInputError(f"--view: not a MARVIN view file (kind {VIEW_FILE_KIND!r}, version "
                                 f"{VIEW_FILE_VERSION} expected): {resolved.display_path}")
    # DEBUG CHECK: json.loads(view_bytes)["kind"] == "marvin-view".
    return view_bytes, resolved.display_path


class PngTarget:
    """MARVIN 1.1: where --png writes the picture.

    Attributes
        real_path:    the absolute path of the picture file (its folder is a real path; the file need not
                      exist yet).
        display_path: as shown in the terminal.
        overwrite:    True with --overwrite: an existing file is replaced.
    """

    # The constructor: store the three values on the object.
    def __init__(self, real_path: str, display_path: str, overwrite: bool) -> None:
        self.real_path = real_path
        self.display_path = display_path
        self.overwrite = overwrite


def check_png_target(png_text: str, overwrite: bool, wsl: bool, working_folder: str) -> PngTarget:
    """Check the --png path at the start (refuse an existing file unless --overwrite).

    Rules: the name must end with ".png" (any case); its folder must exist; an existing file is refused
    unless --overwrite; an existing folder, link or other non-file of that name is always refused.
    Raises
        LauncherInputError for each rule above.
    """
    # Clean the text (quotes, file:///, ~, Windows drive letters) and make it absolute.
    cleaned_text = clean_path_text(png_text)
    # Under WSL a Windows path (K:\a\b.png) becomes /mnt/k/a/b.png; None when it is not one.
    converted_text = windows_drive_path_to_wsl(cleaned_text) if wsl else None
    if converted_text is not None:
        cleaned_text = converted_text
    # `os.path.expanduser` turns "~/a.png" into "/home/<user>/a.png".
    expanded_text = os.path.expanduser(cleaned_text)
    # An empty text names no file.
    if expanded_text == "":
        raise LauncherInputError("--png: no file name given")
    # Relative paths are read against the current folder.
    absolute_path = os.path.abspath(os.path.join(working_folder, expanded_text))
    # The ending must be .png; `.lower()` makes ".PNG" count too.
    if not absolute_path.lower().endswith(".png"):
        raise LauncherInputError(f"--png: the file name must end with .png: {absolute_path}")
    # The folder must exist. `os.path.realpath` follows links in the folder part only (the file may not
    # exist yet), so the file is created in the real folder.
    folder_path = os.path.realpath(os.path.dirname(absolute_path))
    if not os.path.isdir(folder_path):
        raise LauncherInputError(f"--png: the folder does not exist: {os.path.dirname(absolute_path)}")
    # The final path: real folder + the file name.
    real_path = os.path.join(folder_path, os.path.basename(absolute_path))
    # `os.path.lexists` is True also for a broken symbolic link.
    if os.path.lexists(real_path):
        # Only a regular file (not a link) may be replaced, and only with --overwrite.
        if os.path.islink(real_path) or not os.path.isfile(real_path):
            raise LauncherInputError(f"--png: exists and is not a regular file: {real_path}")
        if not overwrite:
            raise LauncherInputError(f"--png: the file exists: {real_path} (add --overwrite to replace it)")
    # DEBUG CHECK: os.path.isdir(os.path.dirname(real_path)).
    return PngTarget(real_path=real_path, display_path=absolute_path, overwrite=overwrite)


def write_png_file(target: PngTarget, png_bytes: bytes) -> Optional[str]:
    """Write the picture. Returns None when written, else the reason (a short text) it was not.

    Without --overwrite the file is created with O_EXCL (fails when it exists, also when it appeared
    after the start check) and mode 600 (only this user can read it: a picture can show participant
    data). With --overwrite the bytes go to a new temporary file in the same folder first, which then
    replaces the old file in one step (os.replace), so a half-written picture is never left behind.
    """
    # Without --overwrite: create the file, refusing an existing one.
    if not target.overwrite:
        # `try`: os.open raises FileExistsError for an existing file, OSError for other problems.
        try:
            file_descriptor = os.open(target.real_path, OPEN_FLAGS_FOR_NEW_FILE, 0o600)
        except FileExistsError:
            return "the file exists now (it appeared after the start); add --overwrite to replace it"
        except OSError as open_error:
            return f"cannot create the file: {open_error.strerror}"
        # `os.fdopen(fd, "wb")` wraps the descriptor in a Python file for writing bytes.
        with os.fdopen(file_descriptor, "wb") as png_file:
            png_file.write(png_bytes)
        # Written.
        return None
    # With --overwrite: `tempfile.mkstemp` creates a new file with mode 600 in the given folder and
    # returns (descriptor, path); the ".part" ending marks it as unfinished.
    try:
        temporary_descriptor, temporary_path = tempfile.mkstemp(
            prefix=".marvin_png_", suffix=".part", dir=os.path.dirname(target.real_path))
    except OSError as create_error:
        return f"cannot create a file in the folder: {create_error.strerror}"
    # `try ... except`: remove the temporary file again when anything fails.
    try:
        # Write the bytes and close the file.
        with os.fdopen(temporary_descriptor, "wb") as png_file:
            png_file.write(png_bytes)
        # `os.replace(a, b)` renames a to b, replacing b in one step.
        os.replace(temporary_path, target.real_path)
    except OSError as write_error:
        # Clean up the temporary file (it may already be gone).
        try:
            os.remove(temporary_path)
        except OSError:
            pass
        return f"cannot write the file: {write_error.strerror}"
    # Written.
    return None


# =====================================================================================================
# SECTION 8. The server's state (everything respond() needs)
# =====================================================================================================


class LauncherState:
    """What the server knows: the files, the roots, the key, the page and the port.

    Parameters
        files:     list of ServedFile, in opening order (index 0, 1, ...).
        roots:     list of ServedRoot.
        key:       the secret key (text); every request must carry it.
        page_path: real path of the page file.
        port:      the port the server listens on (set it after binding when port 0 was asked for);
                   the Host check needs it.
        wsl:       True under WSL (K:\\ paths from the page become /mnt/k/); None = detect it.
        tables:    MARVIN 1.1: list of ServedTable (the --lut colour tables), or None for none.
        view_bytes: MARVIN 1.1: the --view file's bytes (checked JSON, see read_view_file), or None.
        png_target: MARVIN 1.1: a PngTarget (where --png writes the picture), or None (no --png: the
                   server then refuses every POST with 405, as in MARVIN 1.0).
    Nothing in the state changes while the server runs except `port` before the first request, the
    --png bookkeeping (guarded by png_lock) and last_request_time (one float, written whole), so the
    request threads can read the rest without locks.
    Example (as src/serve.py could use it)
        state = LauncherState(files=[], roots=[ServedRoot(td, td)], key="abc", page_path=page, port=8766)
        status, headers, body = respond(state, "GET", "/api/ping?key=abc", {"Host": "127.0.0.1:8766"})
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, files: List[ServedFile], roots: List[ServedRoot], key: str, page_path: str,
                 port: int, wsl: Optional[bool] = None, tables: Optional[List[ServedTable]] = None,
                 view_bytes: Optional[bytes] = None, png_target: Optional["PngTarget"] = None,
                 allow_save: bool = True, allow_processing: bool = True,
                 proc_tools_dirs: Optional[List[str]] = None, strict_roots: bool = False,
                 proc_working_dir: str = "") -> None:
        # `list(...)` copies each list, so later changes to the caller's lists do not change the state.
        self.files = list(files)
        self.roots = list(roots)
        # The secret key, the page and the port, stored as given.
        self.key = key
        self.page_path = page_path
        self.port = port
        # `x if condition else y` is Python's conditional expression: detect WSL only when not given.
        self.wsl = detect_wsl() if wsl is None else wsl
        # MARVIN 1.1: the colour tables (a copy of the list, or an empty list), the saved view, the picture.
        self.tables = list(tables) if tables is not None else []
        self.view_bytes = view_bytes
        self.png_target = png_target
        # MARVIN 1.2: allow POST /api/save into opened-file directories or --root folders.
        self.allow_save = bool(allow_save)
        # MARVIN 1.6: Processing Tools tab & local container runner (enabled by default in terminal launcher;
        # disabled with --no-processing). `proc_tools_dirs` holds extra search folders from --tools-dir.
        self.allow_processing = bool(allow_processing)
        self.proc_tools_dirs: List[str] = list(proc_tools_dirs) if proc_tools_dirs is not None else []
        # When True (--strict-roots), Processing Tools output/browse paths stay confined strictly to --root folders.
        # By default (False), the local workstation user may browse and write outputs to any existing writable folder.
        self.strict_roots = bool(strict_roots)
        # Default working directory used as fallback output folder when processing browser-dropped files.
        self.proc_working_dir = proc_working_dir or os.getcwd()
        # Private mode-700 session folder created lazily for staging browser-dropped volumes, cleaned up on exit.
        self.proc_staging_dir: Optional[str] = None
        self.proc_staging_lock = threading.Lock()
        # Lazily initialized ProcessingManager holding background job state and thread lock.
        self.proc_manager: Optional["ProcessingManager"] = None
        # Verified output files written by completed MARVIN 1.6 processing jobs (comparison key -> real path),
        # allowing GET /api/stat and GET /api/path to load finished outputs back into MARVIN immediately.
        self.proc_outputs_by_real_path: Dict[str, str] = {}
        self.proc_outputs_lock = threading.Lock()
        # MARVIN 1.1 (--png): `threading.Lock()` makes a lock; `with self.png_lock:` lets one request thread
        # at a time decide about a picture, so two pictures sent at once cannot both be written.
        self.png_lock = threading.Lock()
        # True once the picture is written (read and written only while holding png_lock), and the number
        # of the thread that wrote it (threading.get_ident(); None before).
        self.png_written = False
        self.png_writer_thread: Optional[int] = None
        # `threading.Event()` is a flag that starts unset; the request handler sets it after the answer to
        # the picture has been sent, and run_server's watcher thread waits for it.
        self.png_done = threading.Event()
        # The time of the last request (time.monotonic seconds), or None before the first one; the
        # --png idle timeout reads it.
        self.last_request_time: Optional[float] = None
        # A dictionary from a file's comparison key (path_comparison_key) to the first file with that
        # path, for a quick "is this path a listed file?" test.
        self.listed_by_real_path: Dict[str, ServedFile] = {}
        # Fill the dictionary.
        for served_file in self.files:
            # The comparison form of this file's real path.
            lookup_key = path_comparison_key(served_file.real_path, self.wsl)
            # Keep the first file when the same file was listed twice.
            if lookup_key not in self.listed_by_real_path:
                self.listed_by_real_path[lookup_key] = served_file

    def is_below_a_root(self, real_path: str) -> bool:
        """Return True when real_path lies strictly below the real path of at least one root."""
        # Try each root.
        for served_root in self.roots:
            # One root that contains the path is enough.
            if is_inside_folder(real_path, served_root.real_path, self.wsl):
                return True
        # No root contains it.
        return False

    def check_requested_path(self, path_text: str) -> Tuple[str, Optional[ResolvedPath]]:
        """Decide whether the page may read the file at path_text.

        Returns (verdict, resolved):
            "allowed"    + resolved: a listed file or below a root, and a regular file now;
            "outside"    + None or resolved: not listed and not below a root (also: relative paths and
                         unusable text); nothing is said about whether such a file exists;
            "missing"    + resolved: allowed place, but nothing there (or an empty path text);
            "not a file" + resolved: allowed place, but a folder, pipe or device.
        """
        # An empty request names nothing.
        if clean_path_text(path_text) == "":
            return "missing", None
        # base_folder=None: a relative path from the page is refused as "outside".
        resolved = resolve_path_text(path_text, None, self.wsl)
        # Relative or unusable.
        if resolved is None:
            return "outside", None
        # All decisions use the real path (links followed, ".." applied).
        real_path = resolved.real_path
        # Is it one of the listed files or a verified output written by MARVIN 1.6 Processing Tools?
        path_key = path_comparison_key(real_path, self.wsl)
        is_listed = path_key in self.listed_by_real_path
        with self.proc_outputs_lock:
            is_proc_output = path_key in self.proc_outputs_by_real_path
        # Listed files and verified processing outputs are allowed wherever they are; everything else must be below a root.
        if not is_listed and not is_proc_output and not self.is_below_a_root(real_path):
            return "outside", resolved
        # Allowed place, but nothing there.
        if not os.path.exists(real_path):
            return "missing", resolved
        # Allowed place, but a folder (never listed), pipe or device.
        if not os.path.isfile(real_path):
            return "not a file", resolved
        # DEBUG CHECK: verdict "allowed" only for a listed file or a regular file below a root.
        return "allowed", resolved

    def cleanup_proc_staging(self) -> None:
        """Remove the private session staging directory created for browser-dropped volumes (if any)."""
        with self.proc_staging_lock:
            staging_dir = self.proc_staging_dir
            self.proc_staging_dir = None
        if staging_dir and os.path.isdir(staging_dir):
            shutil.rmtree(staging_dir, ignore_errors=True)


def new_launcher_key() -> str:
    """Return a new random key: 32 random bytes as URL-safe text (43 characters of A-Z a-z 0-9 _ -)."""
    # `secrets.token_urlsafe(32)` reads 32 bytes from the operating system's secure random source and
    # writes them in base64 with "-" and "_" instead of "+" and "/", so the key needs no escaping in an
    # address.
    return secrets.token_urlsafe(32)


# =====================================================================================================
# SECTION 9. Building answers: text, JSON, files with byte ranges
# =====================================================================================================


class FileChunks:
    """The body of a file answer: yields the bytes [start, start + length) in CHUNK_SIZE_BYTES pieces.

    Why a class and not a plain generator function: the file must be closed even when the body is never
    read (for example when the browser goes away before the first byte). The caller (send_launcher_response)
    therefore always calls close(), which a plain generator would ignore before it started.
    """

    # The constructor (see ResolvedPath.__init__): runs when a new object of this class is made.
    def __init__(self, file_object, start: int, length: int) -> None:
        # The open file (binary mode), the first byte to send, and how many bytes to send.
        self.file_object = file_object
        self.start = start
        self.length = length

    def __iter__(self):
        """Yield the bytes piece by piece. `yield` makes this method a generator: each `for chunk in body`
        step runs the code up to the next `yield` and hands over that chunk."""
        # `seek(n)` moves the read position to byte n.
        self.file_object.seek(self.start)
        # Bytes still to send.
        remaining_bytes = self.length
        # Until everything is sent.
        while remaining_bytes > 0:
            # `min(a, b)` is the smaller: never read past the requested end.
            chunk = self.file_object.read(min(CHUNK_SIZE_BYTES, remaining_bytes))
            # An empty result means the file ended early (it was shortened while being sent).
            if chunk == b"":
                break
            # Count what is being sent.
            remaining_bytes = remaining_bytes - len(chunk)
            # Hand this piece to the caller; the loop continues at the next request for a piece.
            yield chunk

    def close(self) -> None:
        """Close the file (safe to call more than once)."""
        # Closing an already closed Python file does nothing.
        self.file_object.close()


def text_response(status: int, message: str,
                  extra_headers: Optional[List[Tuple[str, str]]] = None) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """Return a short plain-text answer (used for refusals and errors).

    The message never repeats text from the request, so nothing a request sends is echoed back.
    """
    # `.encode("utf-8")` turns the text into bytes; a newline at the end reads well in a terminal (curl).
    body_bytes = (message + "\n").encode("utf-8")
    # Content-Length must be the number of BYTES (not characters) of the body.
    headers = [("Content-Type", "text/plain; charset=utf-8"), ("Content-Length", str(len(body_bytes)))]
    # `list + list` joins two lists into a new one.
    headers = headers + COMMON_HEADERS
    # Extra headers such as "Allow" (405) or "Content-Range" (416).
    if extra_headers is not None:
        headers = headers + extra_headers
    # The body is a list with one bytes object: any iterable of bytes is a valid body.
    return status, headers, [body_bytes]


def json_response(document: dict) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """Return a 200 answer whose body is `document` as JSON (UTF-8)."""
    # `json.dumps` writes the dictionary as JSON text; ensure_ascii=False keeps "é" as is instead of
    # "\\u00e9" (both are valid JSON); the text is then encoded as UTF-8 bytes.
    body_bytes = json.dumps(document, ensure_ascii=False).encode("utf-8")
    # The JSON type and the byte count.
    headers = [("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(body_bytes)))]
    # Status 200, with the common headers.
    return 200, headers + COMMON_HEADERS, [body_bytes]


def parse_byte_range(range_header: Optional[str], file_size: int) -> Tuple[str, int, int]:
    """Read a Range header (RFC 9110) for a file of file_size bytes.

    Accepted (one range only):
        "bytes=a-b"  bytes a to b, both included (b is cut back to the last byte);
        "bytes=a-"   from byte a to the end;
        "bytes=-n"   the last n bytes (the whole file when n >= file_size).
    Returns (kind, start, end_included):
        ("full", 0, file_size - 1)    no Range header, or one that is malformed or asks for several
                                      ranges: the standard lets a server ignore those and send everything;
        ("partial", a, b)             send bytes a..b with status 206;
        ("unsatisfiable", 0, -1)      the range starts at or after the end (or asks for 0 bytes): 416.
    Examples for a 1000-byte file
        "bytes=100-199" -> ("partial", 100, 199)    "bytes=900-" -> ("partial", 900, 999)
        "bytes=-50"     -> ("partial", 950, 999)    "bytes=1000-" -> ("unsatisfiable", 0, -1)
    """
    # The answer for "send everything".
    full_answer = ("full", 0, file_size - 1)
    # No Range header: everything.
    if range_header is None:
        return full_answer
    # The header without spaces around it.
    header_text = range_header.strip()
    # Only the unit "bytes" exists in practice; other units are ignored.
    if not header_text.lower().startswith("bytes="):
        return full_answer
    # The part after "bytes=", e.g. "100-199".
    range_text = header_text[len("bytes="):].strip()
    # A comma means several ranges: ignored (the page never asks for them).
    if "," in range_text:
        return full_answer
    # `.partition("-")` splits at the first "-": "100-199" -> ("100", "-", "199"); "-50" -> ("", "-", "50").
    first_text, dash, last_text = range_text.partition("-")
    # No "-" at all: malformed, ignored.
    if dash == "":
        return full_answer
    # The two numbers as text, without spaces.
    first_text = first_text.strip()
    last_text = last_text.strip()
    # Suffix form "bytes=-n": the last n bytes.
    if first_text == "":
        # n must be a plain number.
        if not is_ascii_decimal(last_text):
            return full_answer
        # `int(text)` turns "50" into the number 50.
        suffix_length = int(last_text)
        # "the last 0 bytes", or any suffix of an empty file, cannot be sent (RFC 9110).
        if suffix_length == 0 or file_size == 0:
            return ("unsatisfiable", 0, -1)
        # `max(0, ...)` keeps the start at byte 0 when n is larger than the file.
        start_byte = max(0, file_size - suffix_length)
        # From there to the last byte.
        return ("partial", start_byte, file_size - 1)
    # The first byte must be a plain number.
    if not is_ascii_decimal(first_text):
        return full_answer
    # The first byte as a number.
    start_byte = int(first_text)
    # "bytes=a-": to the end.
    if last_text == "":
        end_byte = file_size - 1
    # "bytes=a-b".
    else:
        # The last byte must be a plain number.
        if not is_ascii_decimal(last_text):
            return full_answer
        # The last byte as a number.
        end_byte = int(last_text)
        # "bytes=5-2" is not a valid range: ignore the header.
        if end_byte < start_byte:
            return full_answer
        # The end may lie past the file: cut it back to the last byte.
        end_byte = min(end_byte, file_size - 1)
    # A start at or after the end of the file cannot be sent.
    if start_byte >= file_size:
        return ("unsatisfiable", 0, -1)
    # DEBUG CHECK: 0 <= start_byte <= end_byte <= file_size - 1.
    return ("partial", start_byte, end_byte)


def content_disposition_value(file_name: str) -> str:
    """Return a Content-Disposition value that carries the file name, also when it is not ASCII.

    HTTP headers must be plain ASCII (the server writes them as Latin-1), so two forms are sent:
        filename="..."            an ASCII copy: other characters, quotes and backslashes become "_";
        filename*=UTF-8''...      the exact name, UTF-8 and %XX-escaped (RFC 6266 / RFC 8187).
    "attachment" tells a browser that opens the address directly to save the file, never to show it.
    Example: "scan é.mnc" -> 'attachment; filename="scan _.mnc"; filename*=UTF-8\\'\\'scan%20%C3%A9.mnc'
    """
    # The characters of the ASCII copy.
    ascii_characters = []
    # Walk the name character by character.
    for character in file_name:
        # `ord` gives the character's code; 32-126 are the printable ASCII characters.
        character_code = ord(character)
        # Printable ASCII, but not a quote or a backslash (they would break the quoted form).
        if 32 <= character_code <= 126 and character not in "\"\\":
            ascii_characters.append(character)
        # Anything else becomes "_".
        else:
            ascii_characters.append("_")
    # `"".join(list)` glues the characters back into one string.
    ascii_name = "".join(ascii_characters)
    # `urllib.parse.quote(text, safe="")` %XX-escapes every character except letters, digits and "_.-~".
    encoded_name = urllib.parse.quote(file_name, safe="")
    # Both forms in one header value; `\"` is a quote character inside the f-string.
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded_name}"


def file_response(real_path: str, content_type: str, download_name: Optional[str],
                  range_header: Optional[str]) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """Open the file and return its answer: 200 (whole), 206 (one byte range) or 416, else 404.

    The file is opened HERE, before any header is sent, so that a file that vanished becomes a clean 404.
    The body (FileChunks) reads it piece by piece and is closed by send_launcher_response.
    Parameters
        real_path:     the real path to open (already allowed by the caller).
        content_type:  e.g. "application/octet-stream" or "text/html; charset=utf-8".
        download_name: the name for Content-Disposition, or None for no such header (the page).
        range_header:  the request's Range header, or None.
    """
    # `try` because the file may have vanished, or may be a link put in after the check (O_NOFOLLOW).
    try:
        # `os.open` returns a number (a file descriptor) for the opened file; see OPEN_FLAGS_FOR_READING.
        file_descriptor = os.open(real_path, OPEN_FLAGS_FOR_READING)
    except (OSError, ValueError):
        # Cannot be opened: 404.
        return text_response(404, "Not found: the file is missing or cannot be opened.")
    # `os.fdopen(fd, "rb")` wraps the descriptor in a normal Python file object (binary reading); closing
    # the file object closes the descriptor.
    file_object = os.fdopen(file_descriptor, "rb")
    # `os.fstat` reads the status of the file that is open now (not of a path that might change).
    file_status = os.fstat(file_object.fileno())
    # `stat.S_ISREG(mode)` is True for a regular file; folders, pipes and devices are refused.
    if not stat.S_ISREG(file_status.st_mode):
        # Close it again and answer 404.
        file_object.close()
        return text_response(404, "Not found: this is not a regular file.")
    # The size in bytes of the open file.
    file_size = file_status.st_size
    # Which bytes to send.
    range_kind, start_byte, end_byte = parse_byte_range(range_header, file_size)
    # A range past the end.
    if range_kind == "unsatisfiable":
        # Nothing is sent: close the file.
        file_object.close()
        # "bytes */<size>" tells the browser the real size (RFC 9110, section 15.5.17).
        return text_response(416, "Range not satisfiable.", [("Content-Range", f"bytes */{file_size}")])
    # The number of bytes that will be sent: end - start + 1 (both ends included); 0 for an empty file.
    length_to_send = end_byte - start_byte + 1
    # The headers every file answer has.
    headers = [("Content-Type", content_type), ("Content-Length", str(length_to_send)),
               ("Accept-Ranges", "bytes")]
    # The API answers carry the file name; the page does not need one.
    if download_name is not None:
        headers.append(("Content-Disposition", content_disposition_value(download_name)))
    # One byte range: status 206 with Content-Range "bytes start-end/size".
    if range_kind == "partial":
        status = 206
        headers.append(("Content-Range", f"bytes {start_byte}-{end_byte}/{file_size}"))
    # The whole file: status 200.
    else:
        status = 200
    # DEBUG CHECK: for status 206, Content-Length == end_byte - start_byte + 1.
    return status, headers + COMMON_HEADERS, FileChunks(file_object, start_byte, length_to_send)


# =====================================================================================================
# SECTION 10. respond(): one request in, one answer out (no socket needed)
# =====================================================================================================


def lowercase_header_mapping(headers) -> Dict[str, str]:
    """Return {lower-case header name: value} from a dict or an http.server header object.

    Header names are case-insensitive ("Host" = "host"). http.server's object already ignores case, but
    a plain dict from a test does not, so both are turned into one lower-case dictionary first.
    """
    # The new dictionary.
    lowered = {}
    # `.items()` gives (name, value) pairs for a dict and for email.message.Message (http.server's type).
    for header_name, header_value in headers.items():
        # The name in lower case.
        lowered_name = header_name.lower()
        # Keep the first value when a header appears twice.
        if lowered_name not in lowered:
            lowered[lowered_name] = header_value
    # DEBUG CHECK: lowered.get("host") gives the Host header whatever its spelling was.
    return lowered


def first_query_value(query: Dict[str, List[str]], parameter_name: str) -> Optional[str]:
    """Return the first value of a query parameter, or None when it is absent.

    `urllib.parse.parse_qs` gives {"key": ["abc"], "p": ["/a b"]}: a list per name, because a name may
    repeat (?p=a&p=b). Only the first value counts.
    """
    # `.get(name)` returns None when the name is absent.
    values = query.get(parameter_name)
    # Absent (or, defensively, an empty list).
    if values is None or len(values) == 0:
        return None
    # The first value.
    return values[0]


def key_is_correct(given_key: Optional[str], expected_key: str) -> bool:
    """Compare the request's key with the secret key in constant time (hmac.compare_digest)."""
    # No key in the request.
    if given_key is None:
        return False
    # compare_digest needs two bytes objects (or two ASCII-only strings); encoding both as UTF-8 also
    # handles a request that sends non-ASCII characters.
    return hmac.compare_digest(given_key.encode("utf-8"), expected_key.encode("utf-8"))


def host_is_allowed(host_header: Optional[str], port: int) -> bool:
    """Return True when the Host header is exactly 127.0.0.1:<port> or localhost:<port> (any case).

    Why: a web page from the internet can make its own name point to 127.0.0.1 ("DNS rebinding"); its
    requests then reach this server but carry that other name in Host, so they are refused.
    """
    # No Host header.
    if host_header is None:
        return False
    # Without spaces, in lower case ("LOCALHOST:8765" is the same name).
    host_text = host_header.strip().lower()
    # Exactly one of the two allowed forms.
    return host_text == f"127.0.0.1:{port}" or host_text == f"localhost:{port}"


def picture_response(state: LauncherState, lowered_headers: Dict[str, str],
                     read_body: Optional[Callable[[int], bytes]]) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.1: answer POST /api/png (method, Host and key already checked by respond()).

    Checks, in order: Content-Type image/png (415), Content-Length present (411) and at most
    MAX_PNG_BYTES (413), a picture not written yet (409), the body read in full (400), the PNG signature
    (400); then the file is written (500 with the reason when that fails).
    Requiring Content-Type image/png also means a page from another site cannot send a picture without
    the browser first asking with OPTIONS (a "preflight"), which this server refuses with 405.
    Returns {"ok": true, "path": <shown path>, "bytes": <n>} on success.
    """
    # Content-Type without parameters (";..."), in lower case.
    content_type = (lowered_headers.get("content-type") or "").split(";", 1)[0].strip().lower()
    if content_type != "image/png":
        return text_response(415, "Unsupported media type: send the picture as image/png.")
    # The body's length in bytes, from Content-Length.
    length_text = (lowered_headers.get("content-length") or "").strip()
    if not is_ascii_decimal(length_text):
        return text_response(411, "Length required: send Content-Length.")
    body_length = int(length_text)
    if body_length > MAX_PNG_BYTES:
        return text_response(413, f"Payload too large: at most {MAX_PNG_BYTES} bytes.")
    # `with state.png_lock:` holds the lock until the end of the block, so one picture at a time.
    with state.png_lock:
        # Only the first picture is accepted.
        if state.png_written:
            return text_response(409, "Conflict: the picture was written already.")
        # No way to read the body (a caller without read_body).
        if read_body is None:
            return text_response(400, "Bad request: no body.")
        # Read exactly body_length bytes.
        png_bytes = read_body(body_length)
        # A short body (the browser went away) or a body that is no PNG.
        if len(png_bytes) != body_length or not png_bytes.startswith(PNG_SIGNATURE):
            return text_response(400, "Bad request: the body is not a complete PNG file.")
        # Write it; None = written.
        failure_reason = write_png_file(state.png_target, png_bytes)
        if failure_reason is not None:
            # Say it in the terminal too: the person waits for the picture there.
            print(f"marvin_open: the picture was not written: {failure_reason}", file=sys.stderr, flush=True)
            return text_response(500, f"The picture was not written: {failure_reason}")
        # Remember it, and which thread wrote it: only that thread's request handler sets png_done,
        # after this answer has been sent (a GET that ends meanwhile in another thread must not stop
        # the server before the page has its answer). `threading.get_ident()` = this thread's number.
        state.png_written = True
        state.png_writer_thread = threading.get_ident()
    # Tell the terminal, then the page.
    print(f"marvin_open: picture written: {state.png_target.display_path} ({len(png_bytes)} bytes)", flush=True)
    # DEBUG CHECK: the file exists and starts with PNG_SIGNATURE.
    return json_response({"ok": True, "path": state.png_target.display_path, "bytes": len(png_bytes)})


def save_folder_is_allowed(state: LauncherState, real_folder: str) -> bool:
    """MARVIN 1.2 / 1.3: True only when `real_folder` is an opened file's own parent folder, equals a --root,
    or lies inside a --root. Fixed MARVIN 1.2 NameError (`path_is_inside_root` -> `is_inside_folder`)."""
    if not os.path.isdir(real_folder):
        return False
    folder_key = path_comparison_key(real_folder, state.wsl)
    for served in state.files:
        if path_comparison_key(os.path.dirname(served.real_path), state.wsl) == folder_key:
            return True
    for served_root in state.roots:
        root_key = path_comparison_key(served_root.real_path, state.wsl)
        if folder_key == root_key or is_inside_folder(real_folder, served_root.real_path, state.wsl):
            return True
    return False


def resolve_folder_param(raw_dir: str, wsl: bool) -> Optional[str]:
    """MARVIN 1.3: clean a `dir` query parameter (quotes, host:/ prefix, ~, WSL K:\\ -> /mnt/k/) and
    return its real local path, or None if invalid/empty."""
    cleaned = clean_path_text(raw_dir)
    if not cleaned or "\x00" in cleaned:
        return None
    local_dir = cleaned
    if wsl:
        converted = windows_drive_path_to_wsl(cleaned)
        if converted is not None:
            local_dir = converted
    elif os.name == "nt":
        converted = wsl_path_to_windows(cleaned)
        if converted is not None:
            local_dir = converted
    expanded = os.path.expanduser(local_dir)
    if not os.path.isabs(expanded):
        return None
    try:
        return os.path.realpath(expanded)
    except ValueError:
        return None


def validate_save_filename(raw_name: str) -> Optional[str]:
    """MARVIN 1.3: return None when `raw_name` is a safe plain filename with an allowed MARVIN extension,
    otherwise return a clear human-readable refusal reason."""
    if not raw_name or raw_name.strip() != raw_name:
        return "File name must not be empty or have leading/trailing spaces."
    if "\x00" in raw_name or "/" in raw_name or "\\" in raw_name or raw_name in (".", "..") or raw_name.startswith("."):
        return "File name must be a plain name without path separators or leading dots."
    if not raw_name.lower().endswith(ALLOWED_SAVE_EXTENSIONS):
        return (
            "File name must end with an allowed MARVIN format "
            "(.mnc, .mnc.gz, .nii, .nii.gz, .png, .json, .xfm, .lta, .mat, .txt, .tsv, .csv, .tag, .obj, .surf, .stl, .zip)."
        )
    return None


def allowed_browse_roots(state: LauncherState) -> List[str]:
    """MARVIN 1.3: deduplicated list of allowed starting folders (configured --root folders plus parent
    folders of opened files) shown by GET /api/browse."""
    seen = set()
    folders: List[str] = []
    for served_root in state.roots:
        key = path_comparison_key(served_root.real_path, state.wsl)
        if key not in seen and os.path.isdir(served_root.real_path):
            seen.add(key)
            folders.append(served_root.display_path)
    for served in state.files:
        parent = os.path.dirname(served.real_path)
        key = path_comparison_key(parent, state.wsl)
        if key not in seen and os.path.isdir(parent):
            seen.add(key)
            shown_parent = os.path.dirname(served.display_path) if served.display_path else parent
            folders.append(shown_parent or parent)
    return folders


def save_check_response(
    state: LauncherState,
    query: Dict[str, List[str]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.3: answer GET /api/save_check?dir=...&name=...&bytes=...&key=...

    Pre-flight check run BEFORE writing any file: verifies that the destination folder exists, lies inside
    an allowed root or opened-file parent folder, is writable (os.W_OK | os.X_OK), has enough free disk
    space (when `bytes` is provided), has a valid MARVIN filename/extension, and reports whether the target
    file already exists (and its size). Always returns 200 JSON so the Save Destination dialog can show an
    exact, actionable status badge.
    """
    raw_dir = first_query_value(query, "dir") or ""
    raw_name = first_query_value(query, "name") or ""
    bytes_text = first_query_value(query, "bytes") or ""
    requested_bytes = int(bytes_text) if is_ascii_decimal(bytes_text) else 0

    name_error = validate_save_filename(raw_name)
    if name_error is not None:
        return json_response({
            "ok": False, "allowed": False, "dir_exists": False, "writable": False,
            "exists": False, "existing_bytes": None, "free_bytes": None,
            "folder": raw_dir, "name": raw_name, "path": "", "reason": name_error,
        })

    real_dir = resolve_folder_param(raw_dir, state.wsl)
    if real_dir is None:
        return json_response({
            "ok": False, "allowed": False, "dir_exists": False, "writable": False,
            "exists": False, "existing_bytes": None, "free_bytes": None,
            "folder": raw_dir, "name": raw_name, "path": "",
            "reason": "Destination folder must be an absolute path.",
        })

    dir_exists = os.path.isdir(real_dir)
    if not dir_exists:
        return json_response({
            "ok": False, "allowed": False, "dir_exists": False, "writable": False,
            "exists": False, "existing_bytes": None, "free_bytes": None,
            "folder": real_dir, "name": raw_name, "path": os.path.join(real_dir, raw_name),
            "reason": f"Folder does not exist: {real_dir}",
        })

    allowed = save_folder_is_allowed(state, real_dir)
    if not allowed:
        return json_response({
            "ok": False, "allowed": False, "dir_exists": True, "writable": False,
            "exists": False, "existing_bytes": None, "free_bytes": None,
            "folder": real_dir, "name": raw_name, "path": os.path.join(real_dir, raw_name),
            "reason": "Folder is outside opened file folders and --root folders. Restart marvin_open.py with --root <folder>.",
        })

    writable = os.access(real_dir, os.W_OK | os.X_OK)
    free_bytes: Optional[int] = None
    try:
        free_bytes = shutil.disk_usage(real_dir).free
    except OSError:
        free_bytes = None

    target_path = os.path.join(real_dir, raw_name)
    exists = os.path.lexists(target_path)
    existing_bytes: Optional[int] = None
    target_is_dir = False
    target_writable = True
    if exists:
        target_is_dir = os.path.isdir(target_path)
        try:
            if not target_is_dir:
                existing_bytes = os.path.getsize(target_path)
                target_writable = os.access(target_path, os.W_OK)
            else:
                target_writable = False
        except OSError:
            target_writable = False

    shown_dir = clean_path_text(raw_dir).rstrip("/\\") or real_dir
    if state.wsl and windows_drive_path_to_wsl(shown_dir) is not None:
        shown_path = shown_dir + "\\" + raw_name
    else:
        shown_path = os.path.join(real_dir, raw_name)

    reason = ""
    ok = True
    if not writable:
        ok = False
        reason = f"No write permission in folder: {real_dir}"
    elif target_is_dir:
        ok = False
        reason = f"Target is an existing folder, not a file: {shown_path}"
    elif exists and not target_writable:
        ok = False
        reason = f"Existing file is read-only: {shown_path}"
    elif requested_bytes > MAX_SAVE_BYTES:
        ok = False
        reason = f"File exceeds the {MAX_SAVE_BYTES // (1 << 20)} MiB launcher save limit."
    elif free_bytes is not None and requested_bytes > 0 and free_bytes < requested_bytes:
        ok = False
        reason = f"Not enough free disk space ({free_bytes} bytes free, need {requested_bytes} bytes)."

    return json_response({
        "ok": ok,
        "allowed": allowed,
        "dir_exists": dir_exists,
        "writable": writable and target_writable,
        "exists": exists,
        "existing_bytes": existing_bytes,
        "free_bytes": free_bytes,
        "folder": real_dir,
        "name": raw_name,
        "path": shown_path,
        "reason": reason,
    })


def browse_folder_response(
    state: LauncherState,
    query: Dict[str, List[str]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.3: answer GET /api/browse?dir=...&key=...

    Safe folder listing strictly limited to allowed --root folders and opened-file parent folders.
    Outward symbolic links and hidden dotfiles are never exposed.
    """
    raw_dir = first_query_value(query, "dir") or ""
    roots_list = allowed_browse_roots(state)
    if not raw_dir.strip():
        return json_response({
            "ok": True,
            "dir": "",
            "parent": None,
            "roots": roots_list,
            "entries": [],
        })
    real_dir = resolve_folder_param(raw_dir, state.wsl)
    if real_dir is None or not os.path.isdir(real_dir):
        return text_response(404, "Not found: folder does not exist.")
    if not save_folder_is_allowed(state, real_dir):
        return text_response(403, "Forbidden: folder is outside the opened files and --root folders.")

    parent_dir = os.path.dirname(real_dir)
    allowed_parent = parent_dir if (parent_dir != real_dir and save_folder_is_allowed(state, parent_dir)) else None

    entries = []
    try:
        names = sorted(os.listdir(real_dir), key=lambda item: item.lower())
    except OSError as exc:
        return text_response(403, f"Forbidden: cannot read folder ({exc.strerror or exc}).")

    for entry_name in names:
        if entry_name.startswith("."):
            continue
        full_path = os.path.join(real_dir, entry_name)
        try:
            real_entry = os.path.realpath(full_path)
            is_dir = os.path.isdir(real_entry)
            if is_dir:
                # Never expose a symlinked subfolder pointing outside allowed roots.
                if not save_folder_is_allowed(state, real_entry):
                    continue
                entries.append({
                    "name": entry_name,
                    "path": real_entry,
                    "is_dir": True,
                    "size": None,
                    "is_neuro": False,
                })
            elif os.path.isfile(real_entry):
                # Never expose a symlinked file pointing outside allowed roots / listed files.
                entry_key = path_comparison_key(real_entry, state.wsl)
                is_listed = entry_key in state.listed_by_real_path
                entry_parent_ok = save_folder_is_allowed(state, os.path.dirname(real_entry))
                if not is_listed and not state.is_below_a_root(real_entry) and not entry_parent_ok:
                    continue
                size_bytes = os.path.getsize(real_entry)
                is_neuro = entry_name.lower().endswith(BROWSE_NEURO_EXTENSIONS)
                entries.append({
                    "name": entry_name,
                    "path": real_entry,
                    "is_dir": False,
                    "size": size_bytes,
                    "is_neuro": is_neuro,
                })
        except OSError:
            continue

    # Sort directories first, then neuroimaging files, then other files (alphabetical within each group).
    entries.sort(key=lambda item: (0 if item["is_dir"] else (1 if item["is_neuro"] else 2), item["name"].lower()))
    return json_response({
        "ok": True,
        "dir": real_dir,
        "parent": allowed_parent,
        "roots": roots_list,
        "writable": os.access(real_dir, os.W_OK | os.X_OK),
        "entries": entries,
    })


def save_volume_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.2 / 1.3: answer POST /api/save?dir=...&name=...&overwrite=0|1&key=...

    Writes any allowed MARVIN output file atomically into an allowed folder (the parent folder of an
    opened file, or a folder equal to / inside a --root). Checks folder existence, write permission,
    free space, safe filename/extension, overwrite confirmation, writes via temp file + fsync + mode 600,
    and verifies the final file size on disk before returning ok=True.
    """
    raw_dir = first_query_value(query, "dir")
    raw_name = first_query_value(query, "name")
    overwrite_flag = first_query_value(query, "overwrite") == "1"
    if not raw_dir or not raw_name:
        return text_response(400, "Bad request: dir and name parameters are required.")
    name_error = validate_save_filename(raw_name)
    if name_error is not None:
        return text_response(400, f"Bad request: {name_error}")
    real_dir = resolve_folder_param(raw_dir, state.wsl)
    if real_dir is None:
        return text_response(400, "Bad request: invalid folder path.")
    if not os.path.isdir(real_dir):
        return text_response(404, "Not found: destination folder does not exist.")
    if not save_folder_is_allowed(state, real_dir):
        return text_response(403, "Forbidden: folder is outside the opened files and --root folders.")
    if not os.access(real_dir, os.W_OK | os.X_OK):
        return text_response(403, "Forbidden: no write permission in destination folder.")
    length_text = lowered_headers.get("content-length")
    if length_text is None or not is_ascii_decimal(length_text):
        return text_response(411, "Length required: Content-Length must be a decimal byte count.")
    byte_count = int(length_text)
    if byte_count <= 0:
        return text_response(400, "Bad request: empty file body.")
    if byte_count > MAX_SAVE_BYTES:
        return text_response(413, f"Payload too large: at most {MAX_SAVE_BYTES} bytes.")
    if read_body is None:
        return text_response(400, "Bad request: body reader missing.")
    try:
        free_bytes = shutil.disk_usage(real_dir).free
        if free_bytes < byte_count:
            return text_response(507, f"Insufficient storage: only {free_bytes} bytes free.")
    except OSError:
        pass
    target_path = os.path.join(real_dir, raw_name)
    if os.path.isdir(target_path):
        return text_response(409, f"Conflict: {raw_name} is a folder.")
    if os.path.lexists(target_path) and not overwrite_flag:
        return text_response(409, f"Conflict: {raw_name} already exists (enable Overwrite to replace it).")
    body_bytes = read_body(byte_count)
    if len(body_bytes) != byte_count:
        return text_response(400, "Bad request: body was shorter than Content-Length.")
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=".marvin_save_", suffix=".part", dir=real_dir)
        try:
            view = memoryview(body_bytes)
            written = 0
            while written < len(body_bytes):
                chunk_written = os.write(fd, view[written:])
                if chunk_written <= 0:
                    raise OSError("short write while saving file")
                written += chunk_written
            os.fsync(fd)
            if os.name == "posix":
                os.fchmod(fd, 0o600)
        finally:
            os.close(fd)
        if not overwrite_flag:
            # Atomic non-overwriting publish via hard link (falls back to check+replace if filesystem lacks link).
            try:
                os.link(tmp_path, target_path)
                os.unlink(tmp_path)
                tmp_path = None
            except FileExistsError:
                os.unlink(tmp_path)
                tmp_path = None
                return text_response(409, f"Conflict: {raw_name} already exists.")
            except OSError:
                if os.path.lexists(target_path):
                    os.unlink(tmp_path)
                    tmp_path = None
                    return text_response(409, f"Conflict: {raw_name} already exists.")
                os.replace(tmp_path, target_path)
                tmp_path = None
        else:
            os.replace(tmp_path, target_path)
            tmp_path = None
        # Post-write disk verification: confirm target exists as a regular file with the exact byte count.
        final_stat = os.stat(target_path)
        if not stat.S_ISREG(final_stat.st_mode) or final_stat.st_size != byte_count:
            return text_response(500, f"Verification failed for {raw_name}: expected {byte_count} bytes, got {final_stat.st_size}.")
    except OSError as exc:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
        return text_response(500, f"Could not write {raw_name}: {exc}")
    shown_dir = clean_path_text(raw_dir).rstrip("/\\") or real_dir
    if state.wsl and windows_drive_path_to_wsl(shown_dir) is not None:
        shown_path = shown_dir + "\\" + raw_name
    else:
        shown_path = os.path.join(real_dir, raw_name)
    file_mode = oct(stat.S_IMODE(final_stat.st_mode))[-3:] if os.name == "posix" else "600"
    print(f"marvin_open: verified save: {shown_path} ({final_stat.st_size} bytes, mode {file_mode})", flush=True)
    return json_response({
        "ok": True,
        "path": shown_path,
        "real_path": target_path,
        "name": raw_name,
        "bytes": final_stat.st_size,
        "mode": file_mode,
        "verified": True,
    })


# =====================================================================================================
# SECTION 10c. MARVIN 1.4 — Verified On-Disk History API (/api/history_probe, _write, _discover, _read)
# =====================================================================================================


def history_index_path() -> str:
    """Return the path to the persistent registration history index (~/.config/marvin/history_index.json).

    Overridden by environment variable MARVIN_HISTORY_INDEX in automated tests so tests never touch
    the user's real home config directory.
    """
    override = os.environ.get("MARVIN_HISTORY_INDEX", "").strip()
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), DEFAULT_HISTORY_INDEX_REL)


def load_history_index() -> List[dict]:
    """Load saved history session index records (returns [] if missing or unreadable)."""
    idx_path = history_index_path()
    if not os.path.isfile(idx_path):
        return []
    try:
        with open(idx_path, mode="r", encoding="utf-8") as idx_file:
            data = json.load(idx_file)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        entries = data.get("sessions", [])
    elif isinstance(data, list):
        entries = data
    else:
        return []
    return [item for item in entries if isinstance(item, dict) and isinstance(item.get("session_dir"), str)]


def history_sort_timestamp(value: object) -> float:
    """Convert an epoch-ms number or ISO-8601 UTC string into a sortable float timestamp."""
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str) and value.strip():
        text = value.strip()
        try:
            return float(text)
        except ValueError:
            pass
        try:
            from datetime import datetime
            iso = text[:-1] + "+00:00" if text.endswith("Z") else text
            return datetime.fromisoformat(iso).timestamp() * 1000.0
        except ValueError:
            return 0.0
    return 0.0


def save_history_index(entries: List[dict]) -> None:
    """Atomically save the history session index (mode 700 dir, mode 600 file)."""
    idx_path = history_index_path()
    idx_dir = os.path.dirname(os.path.abspath(idx_path))
    try:
        os.makedirs(idx_dir, exist_ok=True)
        if os.name == "posix":
            try:
                os.chmod(idx_dir, 0o700)
            except OSError:
                pass
        # Keep the 200 most recently updated sessions so the index stays small and fast.
        trimmed = sorted(entries, key=lambda item: history_sort_timestamp(item.get("updated")), reverse=True)[:200]
        tmp_fd, tmp_path = tempfile.mkstemp(prefix=".history_index_", suffix=".tmp", dir=idx_dir)
        try:
            payload = (json.dumps({"sessions": trimmed}, indent=2) + "\n").encode("utf-8")
            os.write(tmp_fd, payload)
            os.fsync(tmp_fd)
            if os.name == "posix":
                os.fchmod(tmp_fd, 0o600)
        finally:
            os.close(tmp_fd)
        os.replace(tmp_path, idx_path)
    except OSError:
        # Index maintenance is best-effort and must never fail an already-verified disk checkpoint.
        pass


def record_history_index_entry(session_dir: str, base_dir: str, folder_name: str, registration_doc: dict) -> None:
    """Upsert one registration or Display-tag history session entry in ~/.config/marvin/history_index.json."""
    real_session = os.path.realpath(session_dir)
    entries = load_history_index()
    is_tags = folder_name.endswith("_marvin_tags")
    moving = registration_doc.get("moving") if isinstance(registration_doc.get("moving"), dict) else {}
    target = registration_doc.get("target") if isinstance(registration_doc.get("target"), dict) else {}
    scan = registration_doc.get("scan") if isinstance(registration_doc.get("scan"), dict) else {}
    files_meta = registration_doc.get("files") if isinstance(registration_doc.get("files"), list) else []
    fingerprints = []
    file_paths = []
    for item in [moving, target, scan] + [x for x in files_meta if isinstance(x, dict)]:
        fp = item.get("fingerprint")
        if isinstance(fp, str) and fp and fp not in fingerprints:
            fingerprints.append(fp)
        p = item.get("path")
        if isinstance(p, str) and p and p not in file_paths:
            file_paths.append(p)
    updated_val = registration_doc.get("updated")
    if not isinstance(updated_val, (int, float)):
        updated_val = time.time() * 1000.0
    record = {
        "kind": "tags" if is_tags else "reg",
        "session_dir": real_session,
        "base_dir": os.path.realpath(base_dir),
        "folder": folder_name,
        "id": str(registration_doc.get("id") or folder_name),
        "pair_key": str(registration_doc.get("pairKey") or registration_doc.get("pair_key") or folder_name),
        "moving_name": str(moving.get("fileName") or moving.get("name") or ""),
        "target_name": str(target.get("fileName") or target.get("name") or ""),
        "scan_name": str(scan.get("fileName") or scan.get("name") or ""),
        "fingerprints": fingerprints,
        "file_paths": file_paths,
        "updated": updated_val,
    }
    kept = [item for item in entries if os.path.realpath(item.get("session_dir", "")) != real_session]
    kept.insert(0, record)
    save_history_index(kept)


def history_session_is_allowed(state: LauncherState, real_base: str, folder_name: Optional[str] = None) -> bool:
    """Return True when `real_base` (and optional `folder_name`) is writable by MARVIN history.

    Allows:
      1. Any folder allowed by `save_folder_is_allowed(state, real_base)` (opened file folders or `--root`).
      2. MARVIN 1.5 fix: an existing session already registered in `~/.config/marvin/history_index.json`
         (so clicking Continue on a session saved earlier in a custom folder never hits HTTP 403 on write).
    """
    if save_folder_is_allowed(state, real_base):
        return True
    entries = load_history_index()
    if folder_name:
        want_session = path_comparison_key(os.path.realpath(os.path.join(real_base, folder_name)), state.wsl)
        for item in entries:
            sdir = item.get("session_dir", "")
            if sdir and path_comparison_key(os.path.realpath(sdir), state.wsl) == want_session:
                return True
        return False
    want_base = path_comparison_key(os.path.realpath(real_base), state.wsl)
    for item in entries:
        bdir = item.get("base_dir", "")
        if bdir and path_comparison_key(os.path.realpath(bdir), state.wsl) == want_base:
            return True
    return False


def validate_history_folder_name(folder_name: str) -> Optional[str]:
    """Validate that `folder_name` is a single safe MARVIN history folder (*_marvin_reg, *_marvin_tags, or *_seg)."""
    if not folder_name or folder_name.strip() != folder_name:
        return "History folder name must not be empty or have leading/trailing spaces."
    if len(folder_name) > 180:
        return "History folder name is too long."
    if "\x00" in folder_name or "/" in folder_name or "\\" in folder_name or folder_name.startswith("."):
        return "History folder name must be a single plain directory name."
    if not folder_name.endswith(HISTORY_FOLDER_SUFFIXES):
        return "History folder name must end with _marvin_reg, _marvin_tags, or _seg."
    for ch in folder_name:
        if not (ch.isalnum() or ch in ("_", "-", ".")):
            return "History folder name contains disallowed characters."
    return None


def validate_history_rel_path(rel_path: str) -> Optional[str]:
    """Validate a relative file path inside a MARVIN history folder (at most 2 levels deep)."""
    if not rel_path or rel_path.strip() != rel_path:
        return "Relative history file path must not be empty."
    if "\x00" in rel_path or "\\" in rel_path or rel_path.startswith("/"):
        return "Relative history file path must use forward slashes and be relative."
    parts = rel_path.split("/")
    if len(parts) > 2:
        return "Relative history file path may be at most one subfolder deep."
    for part in parts:
        if not part or part in (".", "..") or part.startswith("."):
            return "Relative history file path contains invalid segment."
        for ch in part:
            if not (ch.isalnum() or ch in ("_", "-", ".")):
                return "Relative history file path contains disallowed characters."
    if not parts[-1].lower().endswith(ALLOWED_HISTORY_EXTENSIONS):
        return "Relative history file path does not have an allowed history extension."
    return None


def real_folder_write_probe(real_dir: str) -> Tuple[bool, str]:
    """Perform a REAL atomic write + fsync + stat + unlink test in `real_dir`.

    Why: os.access(dir, W_OK) can misreport on NFSv4 ACLs, read-only mounts, or full disks.
    Creating and fsyncing a tiny hidden probe file proves actual write capability right now.
    """
    probe_path = None
    try:
        fd, probe_path = tempfile.mkstemp(prefix=".marvin_write_probe_", suffix=".tmp", dir=real_dir)
        try:
            os.write(fd, b"marvin_write_probe\n")
            os.fsync(fd)
            if os.name == "posix":
                os.fchmod(fd, 0o600)
        finally:
            os.close(fd)
        st = os.stat(probe_path)
        if st.st_size <= 0:
            return False, f"Write probe produced empty file in {real_dir}"
        os.unlink(probe_path)
        probe_path = None
        return True, ""
    except OSError as exc:
        if probe_path and os.path.exists(probe_path):
            try:
                os.unlink(probe_path)
            except OSError:
                pass
        return False, f"Folder is not writable ({exc.strerror or exc}): {real_dir}"


def history_probe_response(
    state: LauncherState,
    query: Dict[str, List[str]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.4: answer POST /api/history_probe?dir=...&key=... with a real write-permission probe."""
    raw_dir = first_query_value(query, "dir") or ""
    real_dir = resolve_folder_param(raw_dir, state.wsl)
    if real_dir is None:
        return json_response({"ok": False, "writable": False, "dir": raw_dir, "free_bytes": None,
                              "reason": "History folder path must be an absolute path."})
    if not os.path.isdir(real_dir):
        return json_response({"ok": False, "writable": False, "dir": real_dir, "free_bytes": None,
                              "reason": f"Folder does not exist: {real_dir}"})
    if not history_session_is_allowed(state, real_dir):
        return json_response({"ok": False, "writable": False, "dir": real_dir, "free_bytes": None,
                              "reason": "Folder is outside opened file folders and --root folders."})
    free_bytes: Optional[int] = None
    try:
        free_bytes = shutil.disk_usage(real_dir).free
    except OSError:
        free_bytes = None
    writable, reason = real_folder_write_probe(real_dir)
    return json_response({
        "ok": writable,
        "writable": writable,
        "dir": real_dir,
        "free_bytes": free_bytes,
        "reason": reason,
    })


def history_write_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.4 / 1.5: answer POST /api/history_write?dir=...&folder=...&rel=...&mode=replace|append|delete&key=...

    Writes, appends, or safely unlinks a file inside `<dir>/<folder>/<rel>` where `<dir>` is an
    allowed folder (or indexed history session folder) and `<folder>` ends with `_marvin_reg`,
    `_marvin_tags`, or `_seg`. Uses mode 700 directories, mode 600 files, atomic write+fsync+rename
    for replace mode, and post-write byte verification.
    """
    raw_dir = first_query_value(query, "dir") or ""
    folder_name = first_query_value(query, "folder") or ""
    rel_path = first_query_value(query, "rel") or ""
    write_mode = (first_query_value(query, "mode") or "replace").strip().lower()
    if write_mode not in ("replace", "append", "delete"):
        return text_response(400, "Bad request: mode must be replace, append, or delete.")
    folder_err = validate_history_folder_name(folder_name)
    if folder_err is not None:
        return text_response(400, f"Bad request: {folder_err}")
    rel_err = validate_history_rel_path(rel_path)
    if rel_err is not None:
        return text_response(400, f"Bad request: {rel_err}")
    real_base = resolve_folder_param(raw_dir, state.wsl)
    if real_base is None or not os.path.isdir(real_base):
        return text_response(404, "Not found: base history folder does not exist.")
    if not history_session_is_allowed(state, real_base, folder_name):
        return text_response(403, "Forbidden: base history folder is outside allowed roots.")

    session_dir = os.path.join(real_base, folder_name)
    target_path = os.path.join(session_dir, *rel_path.split("/"))

    # MARVIN 1.5: safe idempotent delete inside validated history session folder (clears stale .tag files).
    if write_mode == "delete":
        length_text = lowered_headers.get("content-length")
        if length_text is not None and is_ascii_decimal(length_text):
            byte_count = int(length_text)
            if byte_count > 0 and read_body is not None:
                read_body(min(byte_count, 4096))
        if not os.path.isdir(session_dir):
            return json_response({
                "ok": True,
                "deleted": False,
                "path": target_path,
                "session_dir": session_dir,
                "folder": folder_name,
                "rel": rel_path,
                "bytes": 0,
                "verified": True,
            })
        real_session = os.path.realpath(session_dir)
        if not is_inside_folder(real_session, real_base, state.wsl):
            return text_response(403, "Forbidden: history folder escapes base folder.")
        if os.path.islink(target_path):
            return text_response(403, "Forbidden: refusing to delete symlink inside history folder.")
        real_parent = os.path.realpath(os.path.dirname(target_path))
        if real_parent != real_session and not is_inside_folder(real_parent, real_session, state.wsl):
            return text_response(403, "Forbidden: history subfolder escapes session folder.")
        deleted = False
        try:
            if os.path.isfile(target_path):
                os.unlink(target_path)
                deleted = True
        except OSError as exc:
            return text_response(500, f"Could not remove stale history file ({exc.strerror or exc}).")
        return json_response({
            "ok": True,
            "deleted": deleted,
            "path": target_path,
            "session_dir": session_dir,
            "folder": folder_name,
            "rel": rel_path,
            "bytes": 0,
            "verified": True,
        })

    length_text = lowered_headers.get("content-length")
    if length_text is None or not is_ascii_decimal(length_text):
        return text_response(411, "Length required: Content-Length must be a decimal byte count.")
    byte_count = int(length_text)
    if byte_count <= 0 or byte_count > MAX_HISTORY_WRITE_BYTES:
        return text_response(413 if byte_count > MAX_HISTORY_WRITE_BYTES else 400,
                             f"Invalid history payload size: {byte_count} bytes.")
    if read_body is None:
        return text_response(400, "Bad request: body reader missing.")
    body_bytes = read_body(byte_count)
    if len(body_bytes) != byte_count:
        return text_response(400, "Bad request: body shorter than Content-Length.")

    parent_dir = os.path.dirname(target_path)
    tmp_path = None
    try:
        os.makedirs(parent_dir, exist_ok=True)
        if os.name == "posix":
            for dpath in (session_dir, parent_dir):
                try:
                    os.chmod(dpath, 0o700)
                except OSError:
                    pass
        real_session = os.path.realpath(session_dir)
        real_parent = os.path.realpath(parent_dir)
        if not is_inside_folder(real_session, real_base, state.wsl):
            return text_response(403, "Forbidden: history folder escapes base folder.")
        if real_parent != real_session and not is_inside_folder(real_parent, real_session, state.wsl):
            return text_response(403, "Forbidden: history subfolder escapes session folder.")

        if write_mode == "append":
            flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND
            if hasattr(os, "O_NOFOLLOW"):
                flags |= os.O_NOFOLLOW
            fd = os.open(target_path, flags, 0o600)
            try:
                view = memoryview(body_bytes)
                written = 0
                while written < len(body_bytes):
                    n = os.write(fd, view[written:])
                    if n <= 0:
                        raise OSError("short append write")
                    written += n
                os.fsync(fd)
                if os.name == "posix":
                    os.fchmod(fd, 0o600)
            finally:
                os.close(fd)
            final_stat = os.stat(target_path)
        else:
            fd, tmp_path = tempfile.mkstemp(prefix=".marvin_hist_", suffix=".part", dir=real_parent)
            try:
                view = memoryview(body_bytes)
                written = 0
                while written < len(body_bytes):
                    n = os.write(fd, view[written:])
                    if n <= 0:
                        raise OSError("short write")
                    written += n
                os.fsync(fd)
                if os.name == "posix":
                    os.fchmod(fd, 0o600)
            finally:
                os.close(fd)
            os.replace(tmp_path, target_path)
            tmp_path = None
            final_stat = os.stat(target_path)
            if final_stat.st_size != byte_count:
                return text_response(500, f"History write verification failed ({final_stat.st_size} != {byte_count}).")
    except OSError as exc:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
        return text_response(500, f"Could not write history file ({exc.strerror or exc}).")

    # Keep ~/.config/marvin/history_index.json synced when registration.json or tags.json is written.
    if (rel_path == "registration.json" and folder_name.endswith("_marvin_reg")) or (
        rel_path == "tags.json" and folder_name.endswith("_marvin_tags")
    ):
        try:
            reg_doc = json.loads(body_bytes.decode("utf-8"))
            if isinstance(reg_doc, dict):
                record_history_index_entry(session_dir, real_base, folder_name, reg_doc)
        except (ValueError, UnicodeDecodeError):
            pass

    return json_response({
        "ok": True,
        "path": target_path,
        "session_dir": session_dir,
        "folder": folder_name,
        "rel": rel_path,
        "bytes": final_stat.st_size,
        "verified": True,
    })


def history_discover_response(
    state: LauncherState,
    query: Dict[str, List[str]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.4 / 1.5: answer GET /api/history_discover?key=...

    Discovers existing *_marvin_reg/registration.json and *_marvin_tags/tags.json folders in all
    allowed roots / opened-file parent folders plus ~/.config/marvin/history_index.json so reopening
    any subset of images can automatically offer to resume saved Registration cards and Display tags.
    """
    del query
    seen_dirs = set()
    sessions = []
    tag_sessions = []

    def try_add_session(session_dir: str, base_dir: str) -> None:
        real_session = os.path.realpath(session_dir)
        key = path_comparison_key(real_session, state.wsl)
        if key in seen_dirs:
            return
        folder_name = os.path.basename(real_session)
        if validate_history_folder_name(folder_name) is not None:
            return
        if folder_name.endswith("_marvin_reg"):
            manifest_path = os.path.join(real_session, "registration.json")
            if not os.path.isfile(manifest_path):
                return
            try:
                with open(manifest_path, mode="r", encoding="utf-8") as reg_file:
                    reg_doc = json.load(reg_file)
                if not isinstance(reg_doc, dict):
                    return
                mtime_ms = os.path.getmtime(manifest_path) * 1000.0
            except (OSError, ValueError):
                return
            seen_dirs.add(key)
            sessions.append({
                "session_dir": real_session,
                "base_dir": os.path.realpath(base_dir),
                "folder": folder_name,
                "updated": reg_doc.get("updated") or mtime_ms,
                "registration": reg_doc,
            })
        elif folder_name.endswith("_marvin_tags"):
            manifest_path = os.path.join(real_session, "tags.json")
            if not os.path.isfile(manifest_path):
                return
            try:
                with open(manifest_path, mode="r", encoding="utf-8") as tag_file:
                    tag_doc = json.load(tag_file)
                if not isinstance(tag_doc, dict):
                    return
                mtime_ms = os.path.getmtime(manifest_path) * 1000.0
            except (OSError, ValueError):
                return
            seen_dirs.add(key)
            tag_sessions.append({
                "session_dir": real_session,
                "base_dir": os.path.realpath(base_dir),
                "folder": folder_name,
                "updated": tag_doc.get("updated") or mtime_ms,
                "tags": tag_doc,
            })

    # 1. Scan all allowed roots and opened-file parent directories.
    scan_dirs = []
    seen_scan = set()
    for root in state.roots:
        k = path_comparison_key(root.real_path, state.wsl)
        if k not in seen_scan and os.path.isdir(root.real_path):
            seen_scan.add(k)
            scan_dirs.append(root.real_path)
    for served in state.files:
        pdir = os.path.dirname(served.real_path)
        k = path_comparison_key(pdir, state.wsl)
        if k not in seen_scan and os.path.isdir(pdir):
            seen_scan.add(k)
            scan_dirs.append(pdir)
    for base_dir in scan_dirs:
        try:
            for entry in sorted(os.listdir(base_dir)):
                if entry.endswith("_marvin_reg") or entry.endswith("_marvin_tags"):
                    cand = os.path.join(base_dir, entry)
                    if os.path.isdir(cand):
                        try_add_session(cand, base_dir)
        except OSError:
            continue

    # 2. Check ~/.config/marvin/history_index.json for sessions saved in custom writable folders (R1 A).
    opened_paths = {path_comparison_key(f.real_path, state.wsl) for f in state.files}
    opened_names = {f.name for f in state.files}
    for idx_entry in load_history_index():
        if not isinstance(idx_entry, dict):
            continue
        sdir = str(idx_entry.get("session_dir") or "").strip()
        bdir = str(idx_entry.get("base_dir") or "").strip() or os.path.dirname(sdir)
        if not sdir or not os.path.isdir(sdir) or not bdir:
            continue
        allowed = save_folder_is_allowed(state, bdir)
        if not allowed:
            # Allow discovery if it directly references one of this session's opened files.
            idx_paths = {path_comparison_key(os.path.realpath(p), state.wsl)
                         for p in (idx_entry.get("file_paths") or []) if isinstance(p, str) and p}
            idx_names = {n for n in (idx_entry.get("moving_name"), idx_entry.get("target_name"), idx_entry.get("scan_name")) if n}
            if idx_paths:
                if not (idx_paths & opened_paths):
                    continue
            elif not (idx_names & opened_names):
                continue
        try_add_session(sdir, bdir)

    sessions.sort(key=lambda item: history_sort_timestamp(item.get("updated")), reverse=True)
    tag_sessions.sort(key=lambda item: history_sort_timestamp(item.get("updated")), reverse=True)
    return json_response({"ok": True, "sessions": sessions, "tag_sessions": tag_sessions})


def history_read_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.4: answer GET /api/history_read?dir=<session_dir>&rel=<rel>&key=..."""
    raw_dir = first_query_value(query, "dir") or ""
    rel_path = first_query_value(query, "rel") or ""
    rel_err = validate_history_rel_path(rel_path)
    if rel_err is not None:
        return text_response(400, f"Bad request: {rel_err}")
    real_session = resolve_folder_param(raw_dir, state.wsl)
    if real_session is None or not os.path.isdir(real_session):
        return text_response(404, "Not found: history session folder does not exist.")
    folder_name = os.path.basename(real_session)
    if validate_history_folder_name(folder_name) is not None:
        return text_response(403, "Forbidden: not a MARVIN history folder.")
    base_dir = os.path.dirname(real_session)
    allowed = save_folder_is_allowed(state, base_dir)
    if not allowed:
        idx_dirs = {path_comparison_key(os.path.realpath(e.get("session_dir", "")), state.wsl)
                    for e in load_history_index() if e.get("session_dir")}
        if path_comparison_key(real_session, state.wsl) not in idx_dirs:
            return text_response(403, "Forbidden: history folder is outside allowed roots.")
    target_path = os.path.realpath(os.path.join(real_session, *rel_path.split("/")))
    if not is_inside_folder(target_path, real_session, state.wsl):
        return text_response(403, "Forbidden: requested history file escapes session folder.")
    ctype = "application/json; charset=utf-8" if target_path.lower().endswith(".json") else "text/plain; charset=utf-8"
    return file_response(target_path, ctype, os.path.basename(target_path), lowered_headers.get("range"))


# =====================================================================================================
# SECTION 10d. MARVIN 1.6 — Deep-Learning Processing Tools Catalog, Manual CLI & Container Runner
# =====================================================================================================
#
# PURPOSE
#   Provide an on-demand, local Apptainer/Singularity deep-learning processing backend inside
#   `marvin_open.py` (preserving the 7-file MARVIN self-updater archive contract):
#     - Hybrid tool catalog (Option A): pulls third-party tools directly from their original authors'
#       official registries / Zenodo DOIs on explicit manual user request (`marvin --download-tools`),
#       hosts cleared lab tools via GHCR/Zenodo recipes, and resolves private/lab-local containers
#       and checkpoints strictly from local paths (`~/.config/marvin/tools.json`, `--tools-dir`,
#       `$MARVIN_TOOLS_DIR`) without ever uploading private files or forcing automatic downloads.
#     - Exact 7 initial methods: FONDUE v1.6, RAVEN v1.6 (histogram matching disabled), GOUHFI,
#       FastSurferVINN (`--seg_only`, no FreeSurfer license key required), SynthSeg (standalone
#       Apache-2.0), BISON, and microSAM (`.mnc` inputs with optional local `.pt` checkpoint).
#     - GPU auto-detection (`nvidia-smi` + `--nv`) with safe CPU fallback, `--cleanenv`, minimal
#       read-only/read-write `-B` bind mounts, `shell=False` fixed argv lists, mode-600 logs and
#       `.marvin_proc.json` provenance sidecars, live log streaming, and process-group cancellation.
#
# PRIVACY & LICENSING
#   - Never bundles third-party models, weights, or restricted binaries inside MARVIN.
#   - Never auto-downloads containers during installation or normal viewer startup.
#   - Every tool exposes authors, license identifier, repository link, and paper citations/BibTeX.

# Exact built-in tool catalog (7 tools). Each entry is plain JSON-serializable data so `/api/proc/tools`
# and `marvin --list-tools` share one single source of truth.
PROCESSING_TOOLS_CATALOG: Tuple[Dict[str, Any], ...] = (
    {
        "id": "fondue",
        "name": "FONDUE v1.6.1",
        "category": "Denoising",
        "modality": "MRI",
        "description": "Resolution-invariant anatomical MRI denoising using Nested UNets (v1.6.1: RAVEN v1.6 local affine intensity matching enabled by default; fixed 7-slice stack loader).",
        "output_role": "volume",
        "output_suffix": "_fondue",
        "native_extensions": [".mnc", ".mnc.gz", ".nii", ".nii.gz"],
        "minc_bridge_supported": False,
        "sif_filenames": ["fondue_v1_6_1.sif", "fondue_v1_6.sif", "fondue*.sif"],
        "estimated_gb": "~4.4 GB",
        "license": "Check waadgo/FONDUE repository (MIT/Apache-2.0 planned; FastSurfer loader notice applies)",
        "license_url": "https://github.com/waadgo/FONDUE",
        "repo_url": "https://github.com/waadgo/FONDUE",
        "authors": "Walter Adame-Gonzalez, Aliza Brzezinski-Rittner, Yashar Zeighami, M. Mallar Chakravarty, Reza Farivar, Mahsa Dadar",
        "citations": [
            {
                "text": "Adame-Gonzalez W, Brzezinski-Rittner A, Zeighami Y, Chakravarty MM, Farivar R, Dadar M. FONDUE: Robust resolution-invariant denoising of MR images using Nested UNets. Imaging Neuroscience. 2024.",
                "doi": "https://doi.org/10.1162/imag_a_00374",
                "bibtex": (
                    "@article{adamegonzalez2024fondue,\n"
                    "  title={FONDUE: Robust resolution-invariant denoising of MR images using Nested UNets},\n"
                    "  author={Adame-Gonzalez, Walter and Brzezinski-Rittner, Aliza and Zeighami, Yashar and Chakravarty, M. Mallar and Farivar, Reza and Dadar, Mahsa},\n"
                    "  journal={Imaging Neuroscience},\n"
                    "  year={2024},\n"
                    "  doi={10.1162/imag_a_00374}\n"
                    "}"
                ),
            }
        ],
        "download_spec": {
            "kind": "local_or_uri",
            "uri": "",
            "target_filename": "fondue_v1_6_1.sif",
            "notes": (
                "Register an existing local fondue_v1_6_1.sif (or fondue_v1_6.sif) via "
                "`marvin --register-tool fondue /path/to/fondue_v1_6_1.sif` or `--tools-dir /path/to/containers`. "
                "Official weights live at https://zenodo.org/records/11403900."
            ),
        },
        "params": [
            {
                "id": "name",
                "label": "Model",
                "type": "select",
                "default": "FONDUE_LT",
                "options": ["FONDUE_LT", "FONDUE_A_BN", "FONDUE_B_BN", "FONDUE_LT_X2"],
                "help": "FONDUE_LT is embedded in fondue_v1_6_1.sif; other architectures require a matching local .pt checkpoint below.",
            },
            {
                "id": "model_path",
                "label": "Custom weights (.pt, optional)",
                "type": "file_optional",
                "default": "",
                "help": "Leave blank for embedded FONDUE_LT.pt; pick a local .pt file from Zenodo 11403900 for other FONDUE models.",
            },
            {
                "id": "axis",
                "label": "Denoising planes (--axis)",
                "type": "select",
                "default": "all",
                "options": ["all", "first", "second", "third", "first second", "first third", "second third"],
                "option_labels": {
                    "all": "all (all 3 orthogonal planes, default)",
                    "first": "first (1st plane only)",
                    "second": "second (2nd plane only)",
                    "third": "third (3rd plane only)",
                    "first second": "first + second planes",
                    "first third": "first + third planes",
                    "second third": "second + third planes",
                },
                "help": "Which anatomical planes FONDUE processes and averages (--axis).",
            },
            {
                "id": "batch_size",
                "label": "Batch size (--batch_size)",
                "type": "int",
                "default": 1,
                "min": 1,
                "max": 64,
                "help": "Slices processed per forward pass (default 1; higher values speed up GPU inference if VRAM allows).",
            },
            {
                "id": "intensity_matching",
                "label": "Local affine matching (RAVEN v1.6)",
                "type": "select",
                "default": "local_affine",
                "options": ["local_affine", "none"],
                "option_labels": {
                    "local_affine": "Local affine matching (RAVEN v1.6, default)",
                    "none": "None (raw network intensity scaling)",
                },
                "help": "Matches local brightness and contrast to the original input before optional range normalization (requires fondue_v1_6_1.sif).",
            },
            {
                "id": "affine_sigma_mm",
                "label": "Local affine sigma (mm)",
                "type": "float",
                "default": 2.0,
                "min": 0.2,
                "max": 20.0,
                "help": "Gaussian neighbourhood width in mm used by local affine matching (RAVEN v1.6 default: 2.0 mm).",
            },
            {
                "id": "intensity_range_mode",
                "label": "Output intensity range",
                "type": "select",
                "default": "2",
                "options": ["2", "1", "0"],
                "option_labels": {
                    "2": "2: Original input range (default)",
                    "1": "1: [0-1] normalized after matching",
                    "0": "0: [0-255] normalized after matching",
                },
                "help": "Applied after local affine matching (2 keeps original input range; 1 normalizes to [0-1]; 0 normalizes to [0-255]).",
            },
            {
                "id": "robust_rescale_input",
                "label": "Robust input rescaling",
                "type": "bool",
                "default": True,
                "help": "Use histogram-based robust intensity rescaling before denoising.",
            },
        ],
    },
    {
        "id": "raven",
        "name": "RAVEN v1.6",
        "category": "Super-Resolution",
        "modality": "MRI",
        "description": "Multi-resolution structural MRI super-resolution (RAVEN v1.6) with two-step local affine intensity correction and histogram matching disabled.",
        "output_role": "volume",
        "output_suffix": "_raven",
        "native_extensions": [".mnc", ".mnc.gz", ".nii", ".nii.gz"],
        "minc_bridge_supported": False,
        "sif_filenames": ["raven_v1_6.sif", "raven_v1_*.sif"],
        "estimated_gb": "~5.5 GB",
        "license": "Academic research (RAVEN v1.6; register your local .sif container)",
        "license_url": "https://github.com/waadgo/RAVEN",
        "repo_url": "https://github.com/waadgo/RAVEN",
        "authors": "Walter Adame-Gonzalez, Roqaie Moqadam, Yashar Zeighami, Mahsa Dadar",
        "citations": [
            {
                "text": "Adame-Gonzalez W, Moqadam R, Zeighami Y, Dadar M. RAVEN: Robust, generalizable, multi-resolution structural MRI upsampling using Autoencoders. bioRxiv. 2025.",
                "doi": "https://doi.org/10.1101/2025.09.22.677945",
                "bibtex": (
                    "@article{adamegonzalez2025raven,\n"
                    "  title={RAVEN: Robust, generalizable, multi-resolution structural MRI upsampling using Autoencoders},\n"
                    "  author={Adame-Gonzalez, Walter and Moqadam, Roqaie and Zeighami, Yashar and Dadar, Mahsa},\n"
                    "  journal={bioRxiv},\n"
                    "  year={2025},\n"
                    "  doi={10.1101/2025.09.22.677945}\n"
                    "}"
                ),
            }
        ],
        "download_spec": {
            "kind": "local_or_uri",
            "uri": "",
            "target_filename": "raven_v1_6.sif",
            "notes": (
                "Register your local RAVEN v1.6 container via `marvin --register-tool raven /path/to/raven_v1_6.sif` "
                "or `--tools-dir /path/to/containers`."
            ),
        },
        "params": [
            {
                "id": "target_voxel_size_xyz",
                "label": "Target voxel size (mm)",
                "type": "text",
                "default": "0.5",
                "help": "Isotropic mm (e.g. 0.5 or 0.3) or X,Y,Z (e.g. 0.5,0.5,0.5). Histogram matching is always kept off.",
            },
            {
                "id": "intensity_correction",
                "label": "Intensity correction",
                "type": "select",
                "default": "local_affine",
                "options": ["local_affine", "none"],
                "option_labels": {"local_affine": "local_affine (v1.6 blended patch + 2 mm local affine default)", "none": "none (raw network output, disables both steps)"},
                "help": "v1.6 applies post-hoc per-patch blended correction (--affine_patch_mode blended) + 2 mm smooth local affine by default.",
            },
            {
                "id": "save_uncorrected",
                "label": "Also save uncorrected SR",
                "type": "bool",
                "default": False,
                "help": "Write <out>_uncorrected beside the corrected super-resolved output.",
            },
        ],
    },
    {
        "id": "gouhfi",
        "name": "GOUHFI",
        "category": "MRI Segmentation",
        "modality": "MRI",
        "description": "Contrast- and resolution-agnostic whole-brain subcortical & cortical (DKT) MRI segmentation optimized for 1.5T–9.4T scans (nnU-Netv2).",
        "output_role": "labels",
        "output_suffix": "_gouhfi",
        "native_extensions": [".nii", ".nii.gz"],
        "minc_bridge_supported": True,
        "sif_filenames": ["gouhfi.sif", "gouhfi*.sif"],
        "estimated_gb": "~6.5 GB (container + Zenodo weights)",
        "license": "Apache-2.0 (mafortin/GOUHFI; ANTsPyNet cache stored separately)",
        "license_url": "https://github.com/mafortin/GOUHFI",
        "repo_url": "https://github.com/mafortin/GOUHFI",
        "authors": "Marc-Antoine Fortin, Anne Louise Kristoffersen, Michael Staff Larsen, Laurent Lamalle, Rüdiger Stirnberg, Pål Erik Goa",
        "citations": [
            {
                "text": "Fortin M-A, Kristoffersen AL, Larsen MS, Lamalle L, Stirnberg R, Goa PE. GOUHFI: A novel contrast- and resolution-agnostic segmentation tool for ultra-high-field MRI. Imaging Neuroscience. 2025;3:IMAG.a.960.",
                "doi": "https://doi.org/10.1162/IMAG.a.960",
                "bibtex": (
                    "@article{fortin2025gouhfi,\n"
                    "  title={GOUHFI: A novel contrast- and resolution-agnostic segmentation tool for ultra-high-field MRI},\n"
                    "  author={Fortin, Marc-Antoine and Kristoffersen, Anne Louise and Larsen, Michael Staff and Lamalle, Laurent and Stirnberg, R{\\\"u}diger and Goa, P{\\aa}l Erik},\n"
                    "  journal={Imaging Neuroscience},\n"
                    "  volume={3},\n"
                    "  year={2025},\n"
                    "  doi={10.1162/IMAG.a.960}\n"
                    "}"
                ),
            },
            {
                "text": "Fortin M-A, Kristoffersen AL, Goa PE. GOUHFI 2.0: A Next-Generation Toolbox for Brain Segmentation and Cortex Parcellation at Ultra-High Field MRI. arXiv. 2026.",
                "doi": "https://doi.org/10.48550/arXiv.2601.09006",
                "bibtex": (
                    "@article{fortin2026gouhfi2,\n"
                    "  title={GOUHFI 2.0: A Next-Generation Toolbox for Brain Segmentation and Cortex Parcellation at Ultra-High Field MRI},\n"
                    "  author={Fortin, Marc-Antoine and Kristoffersen, Anne Louise and Goa, P{\\aa}l Erik},\n"
                    "  journal={arXiv preprint arXiv:2601.09006},\n"
                    "  year={2026},\n"
                    "  doi={10.48550/arXiv.2601.09006}\n"
                    "}"
                ),
            },
            {
                "text": "Fortin M-A, Larsen MS, Kristoffersen AL, Goa PE. GOUHFI: Generalized and Optimized segmentation tool for Ultra-High Field Images. Zenodo. 2025.",
                "doi": "https://doi.org/10.5281/zenodo.15255556",
                "bibtex": (
                    "@software{fortin2025gouhfi_zenodo,\n"
                    "  title={GOUHFI: Generalized and Optimized segmentation tool for Ultra-High Field Images},\n"
                    "  author={Fortin, Marc-Antoine and Larsen, Michael Staff and Kristoffersen, Anne Louise and Goa, P{\\aa}l Erik},\n"
                    "  year={2025},\n"
                    "  url={https://github.com/mafortin/GOUHFI},\n"
                    "  doi={10.5281/zenodo.15255556}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "docker",
            "uri": "docker://mafortin30/gouhfi:2.0.1",
            "target_filename": "gouhfi_2_0_1.sif",
            "weights_downloads": [
                {
                    "url": "https://huggingface.co/mafortin/GOUHFI2p0/resolve/main/gouhfi_2p0_brain_seg.zip",
                    "filename": "gouhfi_2p0_brain_seg.zip",
                    "md5": "ea3a48b59603eb8d902a4463e0db6955",
                },
                {
                    "url": "https://huggingface.co/mafortin/GOUHFI2p0/resolve/main/gouhfi_2p0_parc.zip",
                    "filename": "gouhfi_2p0_parc.zip",
                    "md5": "c57abf0378271987f779d68003d47606",
                },
            ],
            "weights_subdir": "gouhfi",
            "weights_info": "Official GOUHFI 2.0 weights (subcortical + cortical, ~14.9 GB total, MD5-verified against Zenodo 17920473) from https://huggingface.co/mafortin/GOUHFI2p0 unpacked into ~/.cache/marvin/weights/gouhfi",
            "notes": "Pulled directly from Marc-Antoine Fortin's official Docker Hub image (mafortin30/gouhfi:2.0.1).",
        },
        "params": [
            {
                "id": "weights_dir",
                "label": "Trained model folder",
                "type": "dir_optional",
                "default": "",
                "help": "Folder containing GOUHFI trained_model weights (defaults to ~/.cache/marvin/weights/gouhfi/trained_model).",
            },
        ],
    },
    {
        "id": "fastsurfervinn",
        "name": "FastSurferVINN",
        "category": "MRI Segmentation",
        "modality": "MRI",
        "description": "Fast whole-brain T1-weighted MRI anatomical segmentation (95 structures, DKT atlas) at 0.7–1.0 mm via --seg_only with OOM-safe CPU view aggregation (for T2*/FLAIR/other contrasts, use GOUHFI or SynthSeg).",
        "output_role": "labels",
        "output_suffix": "_fastsurfervinn",
        "native_extensions": [".nii", ".nii.gz", ".mgz", ".mgh"],
        "minc_bridge_supported": True,
        "sif_filenames": ["fastsurfervinn.sif", "fastsurfer*.sif"],
        "estimated_gb": "~7.5 GB",
        "license": "Apache-2.0 (FastSurfer code; official Deep-MI container pulled directly from deepmi/fastsurfer, run strictly with --seg_only)",
        "license_url": "https://github.com/Deep-MI/FastSurfer/blob/stable/LICENSE",
        "repo_url": "https://github.com/Deep-MI/FastSurfer",
        "authors": "Leonie Henschel, Sailesh Conjeti, Santiago Estrada, Kersten Diers, Bruce Fischl, Martin Reuter (Deep-MI Lab)",
        "citations": [
            {
                "text": "Henschel L, Kuegler D, Reuter M. FastSurferVINN: Building resolution-independence into deep learning segmentation methods — A solution for HighRes brain MRI. NeuroImage. 2022;251:118933.",
                "doi": "https://doi.org/10.1016/j.neuroimage.2022.118933",
                "bibtex": (
                    "@article{henschel2022fastsurfervinn,\n"
                    "  title={FastSurferVINN: Building resolution-independence into deep learning segmentation methods -- A solution for HighRes brain MRI},\n"
                    "  author={Henschel, Leonie and K{\\\"u}gler, David and Reuter, Martin},\n"
                    "  journal={NeuroImage},\n"
                    "  volume={251},\n"
                    "  pages={118933},\n"
                    "  year={2022},\n"
                    "  doi={10.1016/j.neuroimage.2022.118933}\n"
                    "}"
                ),
            },
            {
                "text": "Henschel L, Conjeti S, Estrada S, Diers K, Fischl B, Reuter M. FastSurfer — A fast and accurate deep learning based neuroimaging pipeline. NeuroImage. 2020;219:117012.",
                "doi": "https://doi.org/10.1016/j.neuroimage.2020.117012",
                "bibtex": (
                    "@article{henschel2020fastsurfer,\n"
                    "  title={FastSurfer -- A fast and accurate deep learning based neuroimaging pipeline},\n"
                    "  author={Henschel, Leonie and Conjeti, Sailesh and Estrada, Santiago and Diers, Kersten and Fischl, Bruce and Reuter, Martin},\n"
                    "  journal={NeuroImage},\n"
                    "  volume={219},\n"
                    "  pages={117012},\n"
                    "  year={2020},\n"
                    "  doi={10.1016/j.neuroimage.2020.117012}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "docker",
            "uri": "docker://deepmi/fastsurfer:cu126-v2.6.1",
            "target_filename": "fastsurfervinn_cu126_v2_6_1.sif",
            "notes": "Pulled directly from the official Deep-MI Docker Hub image (deepmi/fastsurfer:cu126-v2.6.1, compatible with NVIDIA driver >= 525). MARVIN always passes --seg_only.",
        },
        "params": [
            {
                "id": "vox_size",
                "label": "Voxel resolution",
                "type": "select",
                "default": "min",
                "options": ["min", "0.7", "0.8", "1.0", "min_native"],
                "option_labels": {
                    "min": "min (native down to 0.7 mm, default)",
                    "0.7": "0.7 mm isotropic",
                    "0.8": "0.8 mm isotropic",
                    "1.0": "1.0 mm isotropic",
                    "min_native": "Exact native (experimental < 0.7 mm, high RAM)",
                },
                "help": "Internal FastSurferVINN resolution (--vox_size). Default 'min' preserves 0.7–1.0 mm and clamps scans below 0.7 mm to 0.7 mm (FastSurferVINN's validated training range).",
            },
            {
                "id": "viewagg_device",
                "label": "View aggregation device",
                "type": "select",
                "default": "cpu",
                "options": ["cpu", "auto", "cuda"],
                "option_labels": {
                    "cpu": "CPU RAM (default — prevents GPU OOM on sub-mm scans)",
                    "auto": "Auto (FastSurfer default; may OOM GPU below 0.8 mm)",
                    "cuda": "GPU VRAM (fastest on 1 mm; needs >24 GiB for sub-mm)",
                },
                "help": "2D CNN inference still runs on GPU (--device cuda); aggregating the 3D probability tensor in CPU RAM avoids CUDA OOM errors.",
            },
            {
                "id": "batch_size",
                "label": "Batch size (--batch_size)",
                "type": "int",
                "default": 1,
                "min": 1,
                "max": 16,
                "help": "Slices per forward pass (default 1 keeps peak GPU memory minimal).",
            },
            {
                "id": "threads",
                "label": "CPU threads",
                "type": "int",
                "default": 4,
                "min": 1,
                "max": 32,
                "help": "Number of CPU threads passed to --threads.",
            },
        ],
    },
    {
        "id": "synthseg",
        "name": "SynthSeg (Apache 2.0)",
        "category": "MRI Segmentation",
        "modality": "MRI",
        "description": "Contrast- and resolution-agnostic brain MRI segmentation built from standalone Apache-2.0 BBillot/SynthSeg (no MGH binary license required).",
        "output_role": "labels",
        "output_suffix": "_synthseg",
        "native_extensions": [".nii", ".nii.gz"],
        "minc_bridge_supported": True,
        "sif_filenames": ["synthseg_apache.sif", "synthseg*.sif"],
        "estimated_gb": "~4.8 GB",
        "license": "Apache-2.0 (BBillot/SynthSeg standalone code and weights)",
        "license_url": "https://github.com/BBillot/SynthSeg/blob/master/LICENSE.txt",
        "repo_url": "https://github.com/BBillot/SynthSeg",
        "authors": "Benjamin Billot, Douglas N. Greve, Oula Puonti, Axel Thielscher, Koen Van Leemput, Bruce Fischl, Adrian V. Dalca, Juan Eugenio Iglesias",
        "citations": [
            {
                "text": "Billot B, Greve DN, Puonti O, Thielscher A, Van Leemput K, Fischl B, Dalca AV, Iglesias JE. SynthSeg: Segmentation of brain MRI scans of any contrast and resolution without retraining. Medical Image Analysis. 2023;86:102789.",
                "doi": "https://doi.org/10.1016/j.media.2023.102789",
                "bibtex": (
                    "@article{billot2023synthseg,\n"
                    "  title={SynthSeg: Segmentation of brain MRI scans of any contrast and resolution without retraining},\n"
                    "  author={Billot, Benjamin and Greve, Douglas N. and Puonti, Oula and Thielscher, Axel and Van Leemput, Koen and Fischl, Bruce and Dalca, Adrian V. and Iglesias, Juan Eugenio},\n"
                    "  journal={Medical Image Analysis},\n"
                    "  volume={86},\n"
                    "  pages={102789},\n"
                    "  year={2023},\n"
                    "  doi={10.1016/j.media.2023.102789}\n"
                    "}"
                ),
            },
            {
                "text": "Billot B, Magdamo C, Cheng Y, Arnold SE, Das S, Iglesias JE. Robust machine learning segmentation for large-scale analysis of heterogeneous clinical brain MRI datasets. PNAS. 2023;120(9):e2216399120.",
                "doi": "https://doi.org/10.1073/pnas.2216399120",
                "bibtex": (
                    "@article{billot2023synthseg_robust,\n"
                    "  title={Robust machine learning segmentation for large-scale analysis of heterogeneous clinical brain MRI datasets},\n"
                    "  author={Billot, Benjamin and Magdamo, Colin and Cheng, You and Arnold, Steven E. and Das, Sudeshna and Iglesias, Juan Eugenio},\n"
                    "  journal={Proceedings of the National Academy of Sciences},\n"
                    "  volume={120},\n"
                    "  number={9},\n"
                    "  pages={e2216399120},\n"
                    "  year={2023},\n"
                    "  doi={10.1073/pnas.2216399120}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "recipe",
            "uri": "",
            "recipe_rel": os.path.join("recipes", "synthseg_apache.def"),
            "target_filename": "synthseg_apache.sif",
            "notes": (
                "Build locally from the Apache-2.0 recipe `recipes/synthseg_apache.def` with "
                "`env -u SINGULARITY_BINDPATH -u APPTAINER_BINDPATH apptainer build --fakeroot --ignore-fakeroot-command "
                "~/.cache/marvin/containers/synthseg_apache.sif recipes/synthseg_apache.def`, "
                "or register an existing standalone SynthSeg .sif via `marvin --register-tool synthseg /path/to/synthseg.sif`."
            ),
        },
        "params": [
            {
                "id": "robust",
                "label": "Robust mode (SynthSeg 2.0)",
                "type": "bool",
                "default": True,
                "help": "Higher robustness on clinical / low-resolution scans (--robust).",
            },
            {
                "id": "parc",
                "label": "Include cortical parcellation",
                "type": "bool",
                "default": True,
                "help": "Add cortical parcellation labels (--parc).",
            },
            {
                "id": "fast",
                "label": "Fast mode",
                "type": "bool",
                "default": False,
                "help": "Faster inference with slightly reduced precision (--fast).",
            },
            {
                "id": "threads",
                "label": "CPU threads",
                "type": "int",
                "default": 4,
                "min": 1,
                "max": 32,
                "help": "CPU threads used when running on CPU (--threads).",
            },
        ],
    },
    {
        "id": "bison",
        "name": "BISON",
        "category": "MRI Segmentation",
        "modality": "MRI",
        "description": "Brain tissue (GM/WM/CSF) and white matter hyperintensity (WMH) segmentation from structural MRI (VANDAlab / MNI).",
        "output_role": "labels",
        "output_suffix": "_bison",
        "native_extensions": [".mnc", ".mnc.gz", ".nii", ".nii.gz"],
        "minc_bridge_supported": False,
        "sif_filenames": ["bison.sif", "bison*.sif"],
        "estimated_gb": "~2.5 GB",
        "license": "BSD-style academic license (LICENCE, VANDAlab)",
        "license_url": "https://github.com/VANDAlab/BISON/blob/master/LICENCE",
        "repo_url": "https://github.com/VANDAlab/BISON",
        "authors": "Mahsa Dadar, D. Louis Collins (VANDAlab, McGill University)",
        "citations": [
            {
                "text": "Dadar M, Collins DL. BISON: Brain tISsue segmentatiON pipeline using T1-weighted magnetic resonance images and a random forest classifier. Magnetic Resonance in Medicine. 2021;85(4):1881-1894.",
                "doi": "https://doi.org/10.1002/mrm.28547",
                "bibtex": (
                    "@article{dadar2021bison,\n"
                    "  title={BISON: Brain tISsue segmentatiON pipeline using T1-weighted magnetic resonance images and a random forest classifier},\n"
                    "  author={Dadar, Mahsa and Collins, D. Louis},\n"
                    "  journal={Magnetic Resonance in Medicine},\n"
                    "  volume={85},\n"
                    "  number={4},\n"
                    "  pages={1881--1894},\n"
                    "  year={2021},\n"
                    "  doi={10.1002/mrm.28547}\n"
                    "}"
                ),
            },
            {
                "text": "Dadar M, Pascoal TA, Manitsirikul S, Misquitta K, Fonov VS, Tartaglia MC, Breitner J, Rosa-Neto P, Carmichael OT, Decarli C, Collins DL. Validation of a regression technique for segmentation of white matter hyperintensities in Alzheimer's disease. IEEE TMI. 2017;36(8):1758-1768.",
                "doi": "https://doi.org/10.1109/TMI.2017.2693978",
                "bibtex": (
                    "@article{dadar2017wmh,\n"
                    "  title={Validation of a regression technique for segmentation of white matter hyperintensities in Alzheimer's disease},\n"
                    "  author={Dadar, Mahsa and Pascoal, Tharick A. and Manitsirikul, Sulantha and Misquitta, Karen and Fonov, Vladimir S. and Tartaglia, M. Carmela and Breitner, John and Rosa-Neto, Pedro and Carmichael, Owen T. and Decarli, Charles and Collins, D. Louis},\n"
                    "  journal={IEEE Transactions on Medical Imaging},\n"
                    "  volume={36},\n"
                    "  number={8},\n"
                    "  pages={1758--1768},\n"
                    "  year={2017},\n"
                    "  doi={10.1109/TMI.2017.2693978}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "recipe",
            "uri": "",
            "recipe_rel": os.path.join("recipes", "bison.def"),
            "target_filename": "bison.sif",
            "notes": (
                "Build standalone VANDAlab/BISON locally from `recipes/bison.def` with "
                "`env -u SINGULARITY_BINDPATH -u APPTAINER_BINDPATH apptainer build --fakeroot --ignore-fakeroot-command "
                "~/.cache/marvin/containers/bison.sif recipes/bison.def`, "
                "or register an existing local BISON .sif via `marvin --register-tool bison /path/to/bison.sif`."
            ),
        },
        "params": [
            {
                "id": "mode",
                "label": "Classification mode",
                "type": "select",
                "default": "t1w",
                "options": ["t1w", "t1w_wmh"],
                "option_labels": {"t1w": "Tissue (GM / WM / CSF)", "t1w_wmh": "Tissue + WMH"},
                "help": "Tissue-only or Tissue + White Matter Hyperintensities.",
            },
        ],
    },
    {
        "id": "microsam",
        "name": "microSAM (.mnc)",
        "category": "Microscopy Segmentation",
        "modality": "Microscopy (.mnc)",
        "description": "Automatic cell segmentation on MINC (.mnc) microscopy stacks using micro-sam (supports released public models or any local fine-tuned .pt checkpoint, such as NeuN weights).",
        "output_role": "labels",
        "output_suffix": "_microsam",
        "native_extensions": [".mnc", ".mnc.gz"],
        "minc_bridge_supported": False,
        "sif_filenames": ["microsam_minc.sif", "microsam*.sif", "micro-sam*.sif"],
        "estimated_gb": "~5.2 GB",
        "license": "MIT (computational-cell-analytics/micro-sam) + Apache-2.0 (Meta Segment Anything)",
        "license_url": "https://github.com/computational-cell-analytics/micro-sam/blob/master/LICENSE",
        "repo_url": "https://github.com/computational-cell-analytics/micro-sam",
        "authors": "Anwai Archit, Luca Freckmann, Sushmita Nair, Nabeel Khalid, Paul Hilt, Vikas Rajashekar, Marei Freitag, Constantin Pape (and local fine-tuned weights if selected)",
        "citations": [
            {
                "text": "Archit A, Freckmann L, Nair S, Khalid N, Hilt P, Rajashekar V, Freitag M, Teuber C, Buckley G, von Haaren S, Gupta S, Dengel A, Ahmed S, Pape C. Segment Anything for Microscopy. Nature Methods. 2025.",
                "doi": "https://doi.org/10.1038/s41592-024-02580-4",
                "bibtex": (
                    "@article{archit2025microsam,\n"
                    "  title={Segment Anything for Microscopy},\n"
                    "  author={Archit, Anwai and Freckmann, Luca and Nair, Sushmita and Khalid, Nabeel and Hilt, Paul and Rajashekar, Vikas and Freitag, Marei and Pape, Constantin},\n"
                    "  journal={Nature Methods},\n"
                    "  year={2025},\n"
                    "  doi={10.1038/s41592-024-02580-4}\n"
                    "}"
                ),
            },
            {
                "text": "Kirillov A, Mintun E, Ravi N, Mao H, Rolland C, Gustafson L, Xiao T, Whitehead S, Berg AC, Lo W-Y, Dollár P, Girshick R. Segment Anything. ICCV. 2023.",
                "doi": "https://doi.org/10.1109/ICCV51070.2023.00371",
                "repo_url": "https://github.com/facebookresearch/segment-anything",
                "bibtex": (
                    "@inproceedings{kirillov2023sam,\n"
                    "  title={Segment Anything},\n"
                    "  author={Kirillov, Alexander and Mintun, Eric and Ravi, Nikhila and Mao, Hanzi and Rolland, Chloe and Gustafson, Laura and Xiao, Tete and Whitehead, Spencer and Berg, Alexander C. and Lo, Wan-Yen and Doll{\\'a}r, Piotr and Girshick, Ross},\n"
                    "  booktitle={IEEE/CVF International Conference on Computer Vision (ICCV)},\n"
                    "  year={2023},\n"
                    "  doi={10.1109/ICCV51070.2023.00371}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "recipe",
            "uri": "",
            "recipe_rel": os.path.join("recipes", "microsam_minc.def"),
            "target_filename": "microsam_minc.sif",
            "notes": (
                "Build the public micro-sam + .mnc wrapper container locally from `recipes/microsam_minc.def` with "
                "`env -u SINGULARITY_BINDPATH -u APPTAINER_BINDPATH apptainer build --fakeroot --ignore-fakeroot-command "
                "~/.cache/marvin/containers/microsam_minc.sif recipes/microsam_minc.def` "
                "(MIT + Apache-2.0, zero private weights embedded). Select any private/local fine-tuned `.pt` "
                "checkpoint at runtime without ever uploading it."
            ),
        },
        "params": [
            {
                "id": "model_type",
                "label": "Backbone model",
                "type": "select",
                "default": "vit_b_lm",
                "options": ["vit_b_lm", "vit_l_lm", "vit_t_lm"],
                "option_labels": {"vit_b_lm": "vit_b_lm (default NeuN backbone)", "vit_l_lm": "vit_l_lm (larger)", "vit_t_lm": "vit_t_lm (fast/light)"},
                "help": "micro-sam model architecture (must match the custom checkpoint if one is chosen).",
            },
            {
                "id": "plane_mode",
                "label": "Focal planes",
                "type": "select",
                "default": "middle",
                "options": ["middle", "all_planes"],
                "option_labels": {"middle": "Middle plane only (standard 3-plane NeuN .mnc)", "all_planes": "Segment every slice in stack"},
                "help": "For 3-plane NeuN MINC stacks, 'middle' segments plane 1 and preserves exact 3D MINC header.",
            },
            {
                "id": "scale",
                "label": "Inference scale",
                "type": "float",
                "default": 0.5,
                "min": 0.1,
                "max": 2.0,
                "help": "Resize factor before tiling (0.5 matches standard 60X/100X NeuN histology pipelines; mask resized back).",
            },
            {
                "id": "checkpoint_path",
                "label": "Local custom checkpoint (.pt, optional)",
                "type": "file_checkpoint",
                "default": "",
                "help": "Optional local fine-tuned .pt file on disk (leave blank for native released micro-sam). Mounted read-only; never uploaded.",
            },
        ],
    },
    {
        "id": "microsam_neun",
        "name": "microSAM_neun (.mnc, 5-fold)",
        "category": "Microscopy Segmentation",
        "modality": "Microscopy (.mnc)",
        "description": "5-fold fine-tuned human NeuN micro-sam ensemble (vit_b_lm): averages all 5 fold UNETR decoder maps and opens BOTH the binary thresholded raw ensemble prediction and the AIS watershed-separated instance mask.",
        "output_role": "labels",
        "output_suffix": "_microsam_neun_ais",
        "native_extensions": [".mnc", ".mnc.gz"],
        "minc_bridge_supported": False,
        "sif_filenames": ["microsam_minc.sif", "microsam*.sif", "micro-sam*.sif"],
        "shared_sif_tool_id": "microsam",
        "estimated_gb": "~5.2 GB (shared microsam_minc.sif + local 5-fold .pt weights)",
        "license": "MIT (computational-cell-analytics/micro-sam) + Apache-2.0 (Meta Segment Anything); local fine-tuned NeuN checkpoints stay private",
        "license_url": "https://github.com/computational-cell-analytics/micro-sam/blob/master/LICENSE",
        "repo_url": "https://github.com/computational-cell-analytics/micro-sam",
        "authors": "Walter Adame-Gonzalez et al. (human NeuN 5-fold fine-tuning); Archit et al. (micro-sam, Nature Methods 2025)",
        "citations": [
            {
                "text": "Archit A, Freckmann L, Nair S, Khalid N, Hilt P, Rajashekar V, Freitag M, Teuber C, Buckley G, von Haaren S, Gupta S, Dengel A, Ahmed S, Pape C. Segment Anything for Microscopy. Nature Methods. 2025.",
                "doi": "https://doi.org/10.1038/s41592-024-02580-4",
                "bibtex": (
                    "@article{archit2025microsam,\n"
                    "  title={Segment Anything for Microscopy},\n"
                    "  author={Archit, Anwai and Freckmann, Luca and Nair, Sushmita and Khalid, Nabeel and Hilt, Paul and Rajashekar, Vikas and Freitag, Marei and Pape, Constantin},\n"
                    "  journal={Nature Methods},\n"
                    "  year={2025},\n"
                    "  doi={10.1038/s41592-024-02580-4}\n"
                    "}"
                ),
            },
            {
                "text": "Kirillov A, Mintun E, Ravi N, Mao H, Rolland C, Gustafson L, Xiao T, Whitehead S, Berg AC, Lo W-Y, Dollár P, Girshick R. Segment Anything. ICCV. 2023.",
                "doi": "https://doi.org/10.1109/ICCV51070.2023.00371",
                "repo_url": "https://github.com/facebookresearch/segment-anything",
                "bibtex": (
                    "@inproceedings{kirillov2023sam,\n"
                    "  title={Segment Anything},\n"
                    "  author={Kirillov, Alexander and Mintun, Eric and Ravi, Nikhila and Mao, Hanzi and Rolland, Chloe and Gustafson, Laura and Xiao, Tete and Whitehead, Spencer and Berg, Alexander C. and Lo, Wan-Yen and Doll{\\'a}r, Piotr and Girshick, Ross},\n"
                    "  booktitle={IEEE/CVF International Conference on Computer Vision (ICCV)},\n"
                    "  year={2023},\n"
                    "  doi={10.1109/ICCV51070.2023.00371}\n"
                    "}"
                ),
            },
        ],
        "download_spec": {
            "kind": "recipe",
            "uri": "",
            "recipe_rel": os.path.join("recipes", "microsam_minc.def"),
            "target_filename": "microsam_minc.sif",
            "notes": (
                "Shares the weight-free `microsam_minc.sif` container built from `recipes/microsam_minc.def`. "
                "Point the 5-fold checkpoints folder (or private `tools.json` checkpoints list) at your 5 local "
                "fine-tuned NeuN `best.pt` folds; MARVIN mounts them read-only and auto-opens both binary raw "
                "ensemble and AIS watershed outputs."
            ),
        },
        "params": [
            {
                "id": "folds_dir",
                "label": "5-fold checkpoints folder",
                "type": "dir_optional",
                "default": "",
                "help": "Folder containing the 5 fine-tuned fold .pt checkpoints (fold0..fold4), mounted read-only. Leave blank if checkpoints are configured in ~/.config/marvin/tools.json.",
            },
            {
                "id": "plane_mode",
                "label": "Focal planes",
                "type": "select",
                "default": "middle",
                "options": ["middle", "all_planes"],
                "option_labels": {"middle": "Middle plane only (standard 3-plane NeuN .mnc)", "all_planes": "Segment every slice in stack"},
                "help": "Matches the 5-fold NeuN human training pipeline (middle focal plane by default).",
            },
            {
                "id": "scale",
                "label": "Inference scale",
                "type": "float",
                "default": 0.5,
                "min": 0.1,
                "max": 2.0,
                "help": "Anti-aliased resize factor before 768+128 tiled inference (0.5 matches human 60X NeuN training).",
            },
            {
                "id": "foreground_threshold",
                "label": "Foreground threshold",
                "type": "float",
                "default": 0.5,
                "min": 0.05,
                "max": 0.95,
                "help": "Probability threshold for BOTH the binary raw ensemble mask (_raw) and AIS watershed (_ais). Default 0.5.",
            },
        ],
    },
)

# Fast O(1) lookup table from tool_id -> catalog dictionary.
PROCESSING_TOOLS_BY_ID: Dict[str, Dict[str, Any]] = {tool["id"]: tool for tool in PROCESSING_TOOLS_CATALOG}


def json_status_response(status: int, document: dict) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """Return an HTTP response with custom `status` and a UTF-8 JSON body (MARVIN 1.6)."""
    # Encode the dictionary as UTF-8 JSON bytes while keeping Unicode characters readable.
    body_bytes = json.dumps(document, ensure_ascii=False).encode("utf-8")
    # Standard JSON headers plus MARVIN's security COMMON_HEADERS (no CORS, no sniffing).
    headers = [("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(body_bytes)))]
    return status, headers + COMMON_HEADERS, [body_bytes]


def tools_config_path() -> str:
    """Return the path to the persistent user/lab Processing Tools JSON config (~/.config/marvin/tools.json).

    Overridden by environment variable `MARVIN_TOOLS_CONFIG` for isolated unit and browser tests.
    """
    # Explicit environment override takes precedence so tests never touch the user's real config.
    override = os.environ.get("MARVIN_TOOLS_CONFIG", "").strip()
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), DEFAULT_TOOLS_CONFIG_REL)


def tools_cache_dir() -> str:
    """Return the default directory where `marvin --download-tools` saves pulled `.sif` containers.

    Overridden by environment variable `MARVIN_TOOLS_CACHE` for isolated tests.
    """
    override = os.environ.get("MARVIN_TOOLS_CACHE", "").strip()
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), DEFAULT_TOOLS_CACHE_REL)


def weights_cache_dir() -> str:
    """Return the default directory where external model weights (e.g. GOUHFI Zenodo weights) are cached."""
    override = os.environ.get("MARVIN_WEIGHTS_CACHE", "").strip()
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), DEFAULT_WEIGHTS_CACHE_REL)


def _parse_tools_config_file(cfg_path: str) -> Dict[str, Any]:
    """Read one JSON tools config file (user or site), returning normalized keys or clean empty defaults."""
    default_cfg: Dict[str, Any] = {
        "version": 1,
        "site_config": "",
        "site_config_source": "",
        "site_config_declined": [],
        "search_dirs": [],
        "tools": {},
    }
    if not cfg_path or not os.path.isfile(cfg_path):
        return default_cfg
    try:
        with open(cfg_path, mode="r", encoding="utf-8") as cfg_file:
            raw = json.load(cfg_file)
    except (OSError, ValueError):
        return default_cfg
    if not isinstance(raw, dict):
        return default_cfg
    site_cfg_raw = raw.get("site_config", "")
    site_cfg = str(site_cfg_raw).strip() if isinstance(site_cfg_raw, str) else ""
    site_src_raw = raw.get("site_config_source", "")
    site_src = str(site_src_raw).strip() if isinstance(site_src_raw, str) else ""
    declined_raw = raw.get("site_config_declined", [])
    declined = [str(p).strip() for p in declined_raw if isinstance(p, str) and p.strip()] if isinstance(declined_raw, list) else []
    search_dirs = [str(p).strip() for p in raw.get("search_dirs", []) if isinstance(p, str) and p.strip()]
    tools_map: Dict[str, Dict[str, Any]] = {}
    raw_tools = raw.get("tools", {})
    if isinstance(raw_tools, dict):
        for tool_id, entry in raw_tools.items():
            if isinstance(tool_id, str) and isinstance(entry, dict):
                tools_map[tool_id] = dict(entry)
    return {
        "version": 1,
        "site_config": site_cfg,
        "site_config_source": site_src,
        "site_config_declined": declined,
        "search_dirs": search_dirs,
        "tools": tools_map,
    }


def load_user_tools_config() -> Dict[str, Any]:
    """Read ONLY the user's own `~/.config/marvin/tools.json` (without site overlay) for safe editing/saving."""
    return _parse_tools_config_file(tools_config_path())


def resolve_site_tools_config_path(user_config: Dict[str, Any]) -> str:
    """Locate an optional shared lab/site `site_tools.json` without hardcoding any site paths in MARVIN.

    Priority order:
      1. `MARVIN_SITE_TOOLS_CONFIG` environment variable (useful for HPC modules and isolated tests);
      2. `"site_config"` saved in `~/.config/marvin/tools.json` (set by `install_marvin.sh` from a shared
         lab folder or manually via `marvin --set-site-config /path/to/site_tools.json`);
      3. An optional `site_tools.json` sitting right beside `marvin_open.py`;
      4. Standard system-wide Linux admin drop-in `/etc/marvin/site_tools.json` (when present).
    If the resolved JSON file itself is a thin pointer containing `"site_config": "/other/site_tools.json"`,
    follow one hop to the target shared config file.
    """
    candidates: List[str] = []
    env_override = os.environ.get("MARVIN_SITE_TOOLS_CONFIG", "").strip()
    if env_override:
        if env_override.lower() in ("none", "off", "0"):
            return ""
        candidates.append(env_override)
    else:
        user_site = str(user_config.get("site_config", "")).strip()
        if user_site:
            candidates.append(user_site)
        beside_program = os.path.join(PROGRAM_FOLDER, "site_tools.json")
        if os.path.isfile(beside_program):
            candidates.append(beside_program)
        if os.name == "posix" and os.path.isfile("/etc/marvin/site_tools.json"):
            candidates.append("/etc/marvin/site_tools.json")
        if os.name == "posix" and os.path.isfile("/usr/local/share/marvin/site_tools.json"):
            candidates.append("/usr/local/share/marvin/site_tools.json")
        if os.name == "posix" and os.path.isfile("/opt/marvin/site_tools.json"):
            candidates.append("/opt/marvin/site_tools.json")

    for raw_cand in candidates:
        expanded = os.path.realpath(os.path.expanduser(raw_cand))
        if not os.path.isfile(expanded):
            continue
        parsed = _parse_tools_config_file(expanded)
        pointer = str(parsed.get("site_config", "")).strip()
        if pointer:
            target = os.path.realpath(os.path.expanduser(pointer))
            if os.path.isfile(target):
                return target
        return expanded
    return ""


def _describe_site_config_candidate(cand_path: str) -> Optional[Dict[str, Any]]:
    """Validate one readable `site_tools.json` candidate and summarize its owner and ready tool count."""
    real_cand = os.path.realpath(os.path.expanduser(cand_path))
    if not os.path.isfile(real_cand):
        return None
    parsed = _parse_tools_config_file(real_cand)
    pointer = str(parsed.get("site_config", "")).strip()
    source_path = ""
    target_path = real_cand
    if pointer:
        ptr_real = os.path.realpath(os.path.expanduser(pointer))
        if not os.path.isfile(ptr_real):
            return None
        source_path = real_cand
        target_path = ptr_real
        parsed = _parse_tools_config_file(target_path)
    if not parsed.get("tools"):
        return None
    try:
        st = os.stat(target_path)
    except OSError:
        return None
    # Multi-user safety: never auto-suggest a world-writable site_tools.json.
    if os.name == "posix" and (st.st_mode & 0o002):
        return None
    owner_name = str(st.st_uid)
    group_name = str(st.st_gid)
    if os.name == "posix":
        try:
            import grp as _grp
            import pwd as _pwd
            owner_name = _pwd.getpwuid(st.st_uid).pw_name
            group_name = _grp.getgrgid(st.st_gid).gr_name
        except (ImportError, KeyError):
            pass
    # Evaluate how many catalog tools are actually readable by the current user via this site config.
    probe_cfg: Dict[str, Any] = {
        "version": 1,
        "site_config": target_path,
        "site_config_active": target_path,
        "search_dirs": list(parsed.get("search_dirs", [])),
        "tools": dict(parsed.get("tools", {})),
    }
    probe_dirs = collect_tool_search_dirs([], probe_cfg)
    ready_names: List[str] = []
    for spec in PROCESSING_TOOLS_CATALOG:
        info = resolve_tool_descriptor(spec, probe_cfg, probe_dirs)
        if info["available"]:
            ready_names.append(info["name"])
    if not ready_names:
        return None
    return {
        "path": target_path,
        "source_path": source_path,
        "owner": owner_name,
        "group": group_name,
        "ready_count": len(ready_names),
        "total_count": len(PROCESSING_TOOLS_CATALOG),
        "tool_names": ready_names,
    }


def discover_shared_site_configs(
    search_roots: Optional[Sequence[str]] = None,
    max_seconds: float = 2.5,
) -> List[Dict[str, Any]]:
    """Safely discover readable shared `marvin_containers/site_tools.json` configs on local shared mounts.

    Strictly read-only, bounded in depth (0..2), directory fan-out (<= 400 entries), and wall-clock time
    (default 2.5 s). Contains zero hardcoded lab or user paths, never follows directory symlinks, ignores
    world-writable files, and returns candidates sorted by ready tool count so the caller can show the
    owner/group and ask the user for explicit yes/no confirmation before linking.
    """
    env_override = os.environ.get("MARVIN_SITE_TOOLS_CONFIG", "").strip().lower()
    if env_override in ("none", "off", "0"):
        return []
    if os.environ.get("MARVIN_NO_SITE_DISCOVERY", "").strip().lower() in ("1", "true", "yes"):
        return []
    if search_roots is None:
        if os.name != "posix":
            return []
        roots: Sequence[str] = ("/data", "/shared", "/projects", "/opt")
    else:
        roots = search_roots

    deadline = time.monotonic() + max(0.2, float(max_seconds))
    raw_paths: List[str] = []
    for base in roots:
        if time.monotonic() > deadline:
            break
        if not base or not os.path.isdir(base):
            continue
        c0 = os.path.join(base, "marvin_containers", "site_tools.json")
        if os.path.isfile(c0):
            raw_paths.append(c0)
        try:
            level1 = list(os.scandir(base))
        except OSError:
            continue
        if len(level1) > 400:
            continue
        for e1 in level1:
            if time.monotonic() > deadline:
                break
            if e1.name.startswith("."):
                continue
            try:
                if not e1.is_dir(follow_symlinks=False):
                    continue
            except OSError:
                continue
            c1 = os.path.join(e1.path, "marvin_containers", "site_tools.json")
            if os.path.isfile(c1):
                raw_paths.append(c1)
            try:
                level2 = list(os.scandir(e1.path))
            except OSError:
                continue
            if len(level2) > 400:
                continue
            for e2 in level2:
                if time.monotonic() > deadline:
                    break
                if e2.name.startswith("."):
                    continue
                try:
                    if not e2.is_dir(follow_symlinks=False):
                        continue
                except OSError:
                    continue
                c2 = os.path.join(e2.path, "marvin_containers", "site_tools.json")
                if os.path.isfile(c2):
                    raw_paths.append(c2)

    seen_real: set = set()
    results: List[Dict[str, Any]] = []
    for cand in raw_paths:
        desc = _describe_site_config_candidate(cand)
        if desc is None or desc["path"] in seen_real:
            continue
        seen_real.add(desc["path"])
        results.append(desc)
    results.sort(key=lambda item: (-item["ready_count"], item["path"]))
    return results


def load_tools_config() -> Dict[str, Any]:
    """Read `~/.config/marvin/tools.json` overlaid on top of any active read-only `site_tools.json`.

    User overrides always take precedence over shared site defaults, while updates to the shared
    `site_tools.json` take effect immediately for all lab members without reinstalling MARVIN.
    """
    user_cfg = load_user_tools_config()
    site_path = resolve_site_tools_config_path(user_cfg)
    if not site_path:
        result = dict(user_cfg)
        result["site_config_active"] = ""
        return result

    site_cfg = _parse_tools_config_file(site_path)
    merged_dirs: List[str] = []
    for folder in list(user_cfg.get("search_dirs", [])) + list(site_cfg.get("search_dirs", [])):
        if folder and folder not in merged_dirs:
            merged_dirs.append(folder)

    merged_tools: Dict[str, Dict[str, Any]] = {}
    all_tool_ids = set(site_cfg.get("tools", {}).keys()) | set(user_cfg.get("tools", {}).keys())
    for tool_id in all_tool_ids:
        site_entry = dict(site_cfg.get("tools", {}).get(tool_id, {}))
        user_entry = dict(user_cfg.get("tools", {}).get(tool_id, {}))
        # User fields override site defaults, ignoring empty strings so site defaults remain active.
        combined = dict(site_entry)
        for key, val in user_entry.items():
            if val not in ("", None, []):
                combined[key] = val
        merged_tools[tool_id] = combined

    return {
        "version": 1,
        "site_config": user_cfg.get("site_config", ""),
        "site_config_source": user_cfg.get("site_config_source", ""),
        "site_config_active": site_path,
        "search_dirs": merged_dirs,
        "tools": merged_tools,
    }


def save_tools_config(config: Dict[str, Any]) -> str:
    """Atomically save user config to `~/.config/marvin/tools.json` with mode 700/600 privacy permissions."""
    cfg_path = tools_config_path()
    cfg_dir = os.path.dirname(os.path.abspath(cfg_path))
    os.makedirs(cfg_dir, exist_ok=True)
    if os.name == "posix":
        try:
            os.chmod(cfg_dir, 0o700)
        except OSError:
            pass
    # Persist only clean user keys (never transient runtime fields like `site_config_active`).
    to_save: Dict[str, Any] = {
        "version": 1,
        "search_dirs": list(config.get("search_dirs", [])),
        "tools": dict(config.get("tools", {})),
    }
    site_ptr = str(config.get("site_config", "")).strip()
    if site_ptr:
        to_save["site_config"] = site_ptr
    site_src = str(config.get("site_config_source", "")).strip()
    if site_src:
        to_save["site_config_source"] = site_src
    declined = [str(p).strip() for p in config.get("site_config_declined", []) if isinstance(p, str) and p.strip()]
    if declined:
        to_save["site_config_declined"] = declined
    tmp_path = f"{cfg_path}.tmp.{os.getpid()}.{threading.get_ident()}"
    with open(tmp_path, mode="w", encoding="utf-8") as out_file:
        json.dump(to_save, out_file, indent=2, ensure_ascii=False)
        out_file.write("\n")
        out_file.flush()
        os.fsync(out_file.fileno())
    if os.name == "posix":
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
    os.replace(tmp_path, cfg_path)
    return cfg_path


def collect_tool_search_dirs(extra_dirs: Optional[List[str]] = None,
                             config: Optional[Dict[str, Any]] = None) -> List[str]:
    """Return deduplicated real paths of folders searched for local `.sif` container files.

    Search priority order:
      1. `--tools-dir` command-line folders passed to this `marvin` launch;
      2. `$MARVIN_TOOLS_DIR` environment variable (colon-separated on Linux/macOS);
      3. `search_dirs` saved in `~/.config/marvin/tools.json`;
      4. Default user cache `~/.cache/marvin/containers`.
    """
    candidates: List[str] = []
    if extra_dirs:
        candidates.extend(extra_dirs)
    env_dirs_raw = os.environ.get("MARVIN_TOOLS_DIR", "").strip()
    if env_dirs_raw:
        for item in env_dirs_raw.split(os.pathsep):
            if item.strip():
                candidates.append(item.strip())
    if config is None:
        config = load_tools_config()
    candidates.extend(config.get("search_dirs", []))
    candidates.append(tools_cache_dir())

    resolved_dirs: List[str] = []
    seen: set = set()
    for raw_dir in candidates:
        expanded = os.path.expanduser(str(raw_dir).strip())
        if not expanded:
            continue
        real_dir = os.path.realpath(expanded)
        if real_dir not in seen and os.path.isdir(real_dir):
            seen.add(real_dir)
            resolved_dirs.append(real_dir)
    return resolved_dirs


def detect_container_runtime() -> Dict[str, Any]:
    """Detect Apptainer or Singularity (or test override `MARVIN_PROC_RUNTIME`) without blocking.

    Returns a dictionary:
      {"available": bool, "kind": "apptainer"|"singularity"|"mock"|"none", "path": str, "version": str}
    """
    # Deterministic override for unit tests and offline browser tests (never used unless explicitly set).
    override = os.environ.get("MARVIN_PROC_RUNTIME", "").strip()
    if override:
        if override.lower() == "none":
            return {"available": False, "kind": "none", "path": "", "version": ""}
        if os.path.isfile(override) and os.access(override, os.X_OK):
            return {"available": True, "kind": "mock", "path": os.path.realpath(override), "version": "mock-test-runtime"}
    for kind in ("apptainer", "singularity"):
        binary = shutil.which(kind)
        if not binary:
            continue
        version_text = kind
        try:
            completed = subprocess.run(
                [binary, "--version"],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                timeout=3.0,
                check=False,
            )
            first_line = (completed.stdout or "").strip().splitlines()
            if first_line:
                version_text = first_line[0].strip()
        except (OSError, subprocess.SubprocessError):
            pass
        return {"available": True, "kind": kind, "path": binary, "version": version_text}
    return {"available": False, "kind": "none", "path": "", "version": ""}


def parse_nvidia_smi_csv(csv_text: str) -> List[Dict[str, Any]]:
    """Parse `nvidia-smi --query-gpu=index,name,memory.total,memory.free,utilization.gpu --format=csv,noheader,nounits`."""
    gpus: List[Dict[str, Any]] = []
    for raw_line in csv_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = [part.strip() for part in line.split(",")]
        if len(parts) < 5:
            continue
        try:
            gpu_index = int(parts[0])
            gpu_name = parts[1]
            mem_total = int(float(parts[2]))
            mem_free = int(float(parts[3]))
            util_pct = int(float(parts[4])) if parts[4].replace(".", "", 1).isdigit() else 0
        except ValueError:
            continue
        gpus.append({
            "index": gpu_index,
            "name": gpu_name,
            "memory_total_mib": mem_total,
            "memory_free_mib": mem_free,
            "utilization_pct": util_pct,
        })
    return gpus


def detect_nvidia_gpus() -> List[Dict[str, Any]]:
    """Detect local NVIDIA GPUs via `nvidia-smi` (3 s timeout; returns [] cleanly when unavailable)."""
    # Test override: MARVIN_PROC_FAKE_GPU="none" forces CPU-only; JSON list injects mock GPUs for CI.
    fake_gpu = os.environ.get("MARVIN_PROC_FAKE_GPU", "").strip()
    if fake_gpu:
        if fake_gpu.lower() == "none":
            return []
        try:
            parsed = json.loads(fake_gpu)
            if isinstance(parsed, list):
                return parsed
        except ValueError:
            return []
    nvidia_smi = shutil.which("nvidia-smi")
    if not nvidia_smi:
        return []
    try:
        completed = subprocess.run(
            [
                nvidia_smi,
                "--query-gpu=index,name,memory.total,memory.free,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=3.0,
            check=False,
        )
        if completed.returncode != 0:
            return []
        return parse_nvidia_smi_csv(completed.stdout)
    except (OSError, subprocess.SubprocessError):
        return []


def discover_sif_for_tool(tool_spec: Dict[str, Any], config: Dict[str, Any],
                          search_dirs: List[str]) -> Tuple[Optional[str], str]:
    """Find the local `.sif` path for `tool_spec`, returning `(real_path_or_None, source_label)`.

    Priority:
      1. Explicit `sif_path` registered in `~/.config/marvin/tools.json`;
      2. First matching filename pattern (`sif_filenames`) inside `search_dirs` in priority order.
    """
    tool_id = tool_spec["id"]
    cfg_entry = config.get("tools", {}).get(tool_id, {})
    registered_path = str(cfg_entry.get("sif_path", "")).strip()
    if registered_path:
        expanded = os.path.realpath(os.path.expanduser(registered_path))
        if os.path.isfile(expanded):
            return expanded, "registered"
    # Optional shared container fallback (e.g. `microsam_neun` reuses `microsam`'s registered `microsam_minc.sif`).
    shared_id = str(tool_spec.get("shared_sif_tool_id", "")).strip()
    if shared_id:
        shared_entry = config.get("tools", {}).get(shared_id, {})
        shared_path = str(shared_entry.get("sif_path", "")).strip()
        if shared_path:
            expanded_shared = os.path.realpath(os.path.expanduser(shared_path))
            if os.path.isfile(expanded_shared):
                return expanded_shared, "registered"
    patterns = tool_spec.get("sif_filenames", [])
    for folder in search_dirs:
        try:
            entries = sorted(os.listdir(folder), reverse=True)
        except OSError:
            continue
        for pattern in patterns:
            for entry_name in entries:
                if entry_name.startswith("."):
                    continue
                if fnmatch.fnmatch(entry_name.lower(), pattern.lower()):
                    candidate = os.path.realpath(os.path.join(folder, entry_name))
                    if os.path.isfile(candidate):
                        return candidate, "discovered"
    return None, "missing"


def resolve_tool_descriptor(tool_spec: Dict[str, Any], config: Dict[str, Any],
                            search_dirs: List[str]) -> Dict[str, Any]:
    """Merge static catalog metadata with live local availability and manual CLI hints."""
    tool_id = tool_spec["id"]
    sif_path, source_kind = discover_sif_for_tool(tool_spec, config, search_dirs)
    cfg_entry = config.get("tools", {}).get(tool_id, {})
    default_ckpt = str(cfg_entry.get("default_checkpoint", "")).strip()
    if default_ckpt and not os.path.isfile(os.path.realpath(os.path.expanduser(default_ckpt))):
        default_ckpt = ""
    weights_dir = str(cfg_entry.get("weights_dir", "")).strip()
    if not weights_dir and tool_id == "gouhfi":
        for candidate_weights in (
            os.path.join(weights_cache_dir(), "gouhfi"),
            os.path.join(weights_cache_dir(), "gouhfi", "trained_model"),
        ):
            if os.path.isdir(candidate_weights) and any(
                os.path.isdir(os.path.join(candidate_weights, ds))
                for ds in ("Dataset020_gouhfi_2p0n2", "Dataset014_gouhfi", "trained_model")
            ):
                weights_dir = candidate_weights
                break
    # Optional explicit multi-fold checkpoint list (used by `microsam_neun` when stored in private `tools.json`).
    raw_ckpts = cfg_entry.get("checkpoints", [])
    configured_ckpts: List[str] = []
    if isinstance(raw_ckpts, list):
        for item in raw_ckpts:
            expanded = os.path.realpath(os.path.expanduser(str(item).strip())) if str(item).strip() else ""
            if expanded and os.path.isfile(expanded):
                configured_ckpts.append(expanded)
    sif_size = None
    if sif_path is not None:
        try:
            sif_size = os.path.getsize(sif_path)
        except OSError:
            sif_size = None
    descriptor = dict(tool_spec)
    descriptor["available"] = sif_path is not None
    descriptor["sif_path"] = sif_path or ""
    descriptor["sif_source"] = source_kind
    descriptor["sif_size_bytes"] = sif_size
    descriptor["default_checkpoint"] = default_ckpt
    descriptor["weights_dir"] = weights_dir
    descriptor["configured_checkpoints"] = configured_ckpts
    descriptor["download_command"] = f"marvin --download-tools {tool_id}"
    descriptor["register_command"] = (
        f"marvin --register-tool {tool_id} /path/to/{tool_spec['download_spec']['target_filename']}"
    )
    return descriptor


def derive_microsam_neun_raw_path(ais_output_path: str) -> str:
    """Derive the companion binary raw-ensemble output path next to a `microSAM_neun` AIS output path.

    Examples:
        `/data/slide_microsam_neun_ais.mnc` -> `/data/slide_microsam_neun_raw.mnc`
        `/data/slide_microsam_neun.mnc`     -> `/data/slide_microsam_neun_raw.mnc`
    """
    parent_dir = os.path.dirname(ais_output_path)
    base_name = os.path.basename(ais_output_path)
    stem, ext = split_neuro_stem_and_ext(base_name)
    if stem.lower().endswith("_ais"):
        raw_stem = stem[:-4] + "_raw"
    else:
        raw_stem = stem + "_raw"
    return os.path.join(parent_dir, f"{raw_stem}{ext}")


def split_neuro_stem_and_ext(filename: str) -> Tuple[str, str]:
    """Split a neuroimaging filename into `(stem, ext)`, preserving double extensions like `.nii.gz` and `.mnc.gz`."""
    lower = filename.lower()
    for ext in (".nii.gz", ".mnc.gz", ".nii", ".mnc", ".mgz", ".mgh"):
        if lower.endswith(ext):
            return filename[: len(filename) - len(ext)], filename[len(filename) - len(ext) :]
    stem, ext = os.path.splitext(filename)
    return stem, ext


def validate_proc_output_filename(raw_name: str) -> Optional[str]:
    """Return None if `raw_name` is a safe plain neuroimaging output filename, else a plain error reason."""
    if not raw_name or raw_name.strip() != raw_name:
        return "Output filename must not be empty or have leading/trailing spaces."
    if "\x00" in raw_name or "/" in raw_name or "\\" in raw_name or raw_name in (".", "..") or raw_name.startswith("."):
        return "Output filename must be a plain filename without path separators or leading dots."
    if not raw_name.lower().endswith(PROC_ALLOWED_VOLUME_EXTENSIONS):
        return "Output filename must end with .mnc, .mnc.gz, .nii, .nii.gz, .mgz, or .mgh."
    return None


def validate_voxel_size_xyz(raw_value: Any) -> Tuple[Optional[str], Optional[str]]:
    """Validate RAVEN target voxel size (`'0.5'` or `'0.5,0.5,0.5'`) and return `(normalized_xyz, error)`."""
    text = str(raw_value or "").strip()
    if not text:
        return None, "Target voxel size must not be empty (example: 0.5 or 0.5,0.5,0.5)."
    parts = [p.strip() for p in text.split(",")]
    if len(parts) == 1:
        parts = [parts[0], parts[0], parts[0]]
    if len(parts) != 3:
        return None, "Target voxel size must be 1 number (isotropic) or 3 comma-separated numbers (X,Y,Z)."
    nums: List[str] = []
    for part in parts:
        try:
            val = float(part)
        except ValueError:
            return None, f"Invalid voxel size number: {part!r}."
        if not (0.05 <= val <= 10.0):
            return None, f"Voxel size must be between 0.05 and 10.0 mm (got {val})."
        nums.append(f"{val:g}")
    return ",".join(nums), None


def detect_minc_format(file_path: str) -> str:
    """Inspect the magic bytes of a `.mnc` or `.mnc.gz` file and return `'minc2'`, `'minc1'`, or `'unknown'`.

    Parameters:
        file_path: absolute path to a MINC file (uncompressed `.mnc` or gzip-compressed `.mnc.gz`).
    Returns:
        `'minc2'` when the header starts with HDF5 magic bytes (`\\x89HDF`),
        `'minc1'` when the header starts with NetCDF classic/64-bit magic (`CDF\\x01` or `CDF\\x02`),
        or `'unknown'` if unreadable or unrecognized.

    MINC 2 files use HDF5 and are readable natively by SimpleITK inside FONDUE, RAVEN, and microSAM
    containers. Legacy MINC 1 files use NetCDF, which ITK/SimpleITK's `MINCImageIO` cannot open directly
    without converting a temporary copy to MINC 2 first.
    """
    # `try ... except OSError` safely returns "unknown" if the file vanished or is unreadable.
    try:
        # Open the file in binary read mode (`"rb"`) so raw header bytes are read without UTF-8 decoding.
        with open(file_path, mode="rb") as raw_file:
            # Read only the first 8 bytes (enough for gzip 2-byte magic, HDF5 4-byte magic, and NetCDF 4-byte magic).
            head = raw_file.read(8)
        # `b"\x1f\x8b"` is the standard gzip header magic; if present, peek inside the compressed stream.
        if head.startswith(b"\x1f\x8b"):
            # `gzip` is Python's standard-library gzip decompressor (imported lazily so non-MINC runs pay zero cost).
            import gzip
            # `gzip.open(..., mode="rb")` streams the uncompressed leading bytes without writing a temporary file.
            with gzip.open(file_path, mode="rb") as gz_file:
                head = gz_file.read(8)
    except OSError:
        return "unknown"
    # HDF5 (MINC 2) files always begin with the 4 bytes `\x89HDF`.
    if head.startswith(b"\x89HDF"):
        return "minc2"
    # NetCDF v1 (`CDF\x01`) and v2 (`CDF\x02`) identify legacy MINC 1 files.
    if head.startswith((b"CDF\x01", b"CDF\x02")):
        return "minc1"
    # DEBUG CHECK: valid MINC files return either "minc1" or "minc2"; any other format returns "unknown".
    return "unknown"


def find_minc_binary(binary_name: str) -> Optional[str]:
    """Locate a minc-toolkit binary (`mincconvert`, `mnc2nii`, `nii2mnc`) via PATH or portable env/standard dirs.

    Parameters:
        binary_name: executable name without directory prefix (e.g. `"mincconvert"`).
    Returns:
        Absolute path to an executable binary if found, or `None`.
    """
    # Check `$PATH` first via `shutil.which` so module-loaded or user-preferred toolkits always win.
    found = shutil.which(binary_name)
    if found:
        return found
    # Build a portable list of standard and environment-configured MINC binary folders (never hardcoding site paths).
    candidate_dirs: List[str] = []
    # Check optional user-defined environment variables that point directly to a MINC `bin/` folder.
    for env_key in ("MINC_BIN_DIR", "DP_MINC_BIN"):
        env_val = os.environ.get(env_key, "").strip()
        if env_val:
            candidate_dirs.append(env_val)
    # `$MINC_TOOLKIT` is the standard environment variable exported by `minc-toolkit-config.sh`.
    toolkit_root = os.environ.get("MINC_TOOLKIT", "").strip()
    if toolkit_root:
        candidate_dirs.append(os.path.join(toolkit_root, "bin"))
    # Standard system installation paths on Linux and macOS workstations.
    candidate_dirs.extend(["/opt/minc/bin", "/usr/local/minc/bin"])
    # Also check versioned subdirectories under `/opt/minc/<version>/bin` (newest lexical version first).
    for root in ("/opt/minc",):
        if os.path.isdir(root):
            try:
                for sub in sorted(os.listdir(root), reverse=True):
                    candidate_dirs.append(os.path.join(root, sub, "bin"))
            except OSError:
                pass
    # Return the first candidate path that is both an existing file and executable (`os.X_OK`).
    for folder in candidate_dirs:
        cand = os.path.join(folder, binary_name)
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


# Verified RAS-preserving Python converter from legacy MINC 1 (NetCDF, optionally gzipped) to MINC 2 (HDF5).
# Action: reads voxel data + RAS affine via `nibabel.load` (native NetCDF MINC 1 support), converts big-endian
# NetCDF arrays to native contiguous float32, preserves exact RAS physical world coordinates (and flips the last
# axis when `det(direction) < 0` so ITK keeps a right-handed direction matrix), and writes MINC 2 via `SimpleITK`.
# Scientific verification on ref.mnc, ref_PSR.mnc (det=-1, negative step), mov.mnc, and tps_moving.mnc confirmed
# 0.0 max physical-space voxel difference against official `mincconvert -2`.
MINC1_TO_MINC2_PYTHON_SCRIPT = (
    "import gzip, os, shutil, sys, tempfile, numpy as np, nibabel as nib, SimpleITK as sitk\n"
    "src, dst = sys.argv[1], sys.argv[2]\n"
    "tmp_unpacked = None\n"
    "try:\n"
    "    # Decompress gzipped .mnc.gz MINC 1 inputs into a temporary .mnc so scipy.io.netcdf_file can seek freely.\n"
    "    with open(src, 'rb') as fh:\n"
    "        is_gz = fh.read(2) == b'\\x1f\\x8b'\n"
    "    load_path = src\n"
    "    if is_gz:\n"
    "        fd, tmp_unpacked = tempfile.mkstemp(suffix='.mnc', dir=os.path.dirname(os.path.realpath(dst)))\n"
    "        os.close(fd)\n"
    "        with gzip.open(src, 'rb') as gz_in, open(tmp_unpacked, 'wb') as raw_out:\n"
    "            shutil.copyfileobj(gz_in, raw_out)\n"
    "        load_path = tmp_unpacked\n"
    "    # Load MINC 1 volume and convert from big-endian NetCDF storage to native contiguous float32.\n"
    "    nb = nib.load(load_path)\n"
    "    data = np.ascontiguousarray(np.asarray(nb.dataobj, dtype=np.float32))\n"
    "    if data.ndim != 3:\n"
    "        raise ValueError(f'Expected 3D MINC 1 volume, got shape {data.shape}')\n"
    "    # nibabel Minc1Image stores data in file order (n0, n1, n2) and affine maps (i0, i1, i2, 1) -> RAS mm.\n"
    "    # SimpleITK GetImageFromArray interprets array axes as (k, j, i), and ITK MINCImageIO uses RAS directly.\n"
    "    aff_ras_ijk = nb.affine.astype(np.float64)[:, [2, 1, 0, 3]]\n"
    "    spacing = np.linalg.norm(aff_ras_ijk[:3, :3], axis=0)\n"
    "    direction = aff_ras_ijk[:3, :3] / spacing[None, :]\n"
    "    origin = aff_ras_ijk[:3, 3]\n"
    "    # Keep a right-handed direction cosine matrix (det > 0) for ITK while preserving exact world coordinates.\n"
    "    if float(np.linalg.det(direction)) < 0.0:\n"
    "        data = np.ascontiguousarray(data[:, :, ::-1])\n"
    "        origin = origin + (data.shape[2] - 1) * aff_ras_ijk[:3, 0]\n"
    "        direction[:, 0] = -direction[:, 0]\n"
    "    img = sitk.GetImageFromArray(data)\n"
    "    img.SetSpacing(tuple(float(x) for x in spacing))\n"
    "    img.SetOrigin(tuple(float(x) for x in origin))\n"
    "    img.SetDirection(tuple(float(x) for x in direction.reshape(-1)))\n"
    "    sitk.WriteImage(img, dst)\n"
    "finally:\n"
    "    if tmp_unpacked and os.path.exists(tmp_unpacked):\n"
    "        try:\n"
    "            os.remove(tmp_unpacked)\n"
    "        except OSError:\n"
    "            pass\n"
)


def convert_minc1_to_minc2(
    src_path: str,
    dst_path: str,
    runtime: Dict[str, Any],
    sif_path: str,
    log_cb: Callable[[str], None],
) -> Dict[str, Any]:
    """Convert a legacy MINC 1 (NetCDF) volume into a temporary MINC 2 (HDF5) file transparently.

    Parameters:
        src_path: absolute path to the user's original MINC 1 input (mounted/read strictly read-only).
        dst_path: absolute path inside the temporary job working folder where the MINC 2 copy is written.
        runtime:  container runtime descriptor dict from `detect_container_runtime()`.
        sif_path: absolute path to the selected Apptainer/Singularity `.sif` image.
        log_cb:   callback invoked with every `[marvin] NOTICE:` log line for live transparency.
    Returns:
        Metadata dictionary describing the conversion (`converted`, `method`, `source_format`,
        `target_format`, `original_input_modified`, `summary`), recorded in job notices and provenance.
    Raises:
        RuntimeError if none of the three conversion strategies succeeds.

    Strategy (in order of preference, always leaving the original MINC 1 file untouched):
      1. Official `mincconvert -2` on host PATH / `$MINC_BIN_DIR` / `$MINC_TOOLKIT` (preserves all MINC history).
      2. Verified Python `nibabel -> SimpleITK` converter executed inside the tool's own Apptainer `.sif`
         container (zero extra installs needed for `fondue_v1_6.sif`, `raven_v1_6.sif`, `microsam_minc.sif`).
      3. Host Python `nibabel -> SimpleITK` fallback if installed in the host interpreter.
    """
    # Strategy 1: Official MNI `mincconvert -2` if available on the host.
    mincconvert_bin = find_minc_binary("mincconvert")
    if mincconvert_bin:
        # Log two explicit NOTICE lines so the user sees the exact converter and knows the original stays untouched.
        log_cb(f"[marvin] NOTICE: Input '{os.path.basename(src_path)}' is legacy MINC 1 (NetCDF).")
        log_cb(f"[marvin] NOTICE: Converting temporary copy to MINC 2 (HDF5) via `{mincconvert_bin} -2` (original file is NOT modified).")
        # Run `mincconvert -2 <src> <dst>` directly without a shell (`shell=False`) so spaces/special chars are safe.
        conv_res = subprocess.run(
            [mincconvert_bin, "-2", src_path, dst_path],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            check=False,
        )
        # Verify both exit code 0 and a non-empty MINC 2 output file before returning success metadata.
        if conv_res.returncode == 0 and os.path.isfile(dst_path) and os.path.getsize(dst_path) > 0:
            # DEBUG CHECK: `detect_minc_format(dst_path)` should now return "minc2".
            return {
                "converted": True,
                "method": "mincconvert -2",
                "source_format": "minc1",
                "target_format": "minc2",
                "original_input_modified": False,
                "summary": "Converted legacy MINC 1 (NetCDF) input to temporary MINC 2 (HDF5) via mincconvert -2 (original untouched; output saved as MINC 2).",
            }
        # If host `mincconvert` failed (e.g. missing shared library), record a short note and fall through cleanly.
        log_cb(f"[marvin] Note: host mincconvert failed (exit {conv_res.returncode}); trying built-in Python nibabel+SimpleITK converter.")

    # Strategy 2: Built-in verified Python `nibabel -> SimpleITK` converter inside the tool's Apptainer container.
    if runtime.get("available") and runtime.get("kind") in ("apptainer", "singularity") and sif_path and os.path.isfile(sif_path):
        # Resolve parent folders for minimal read-only input bind and read-write temporary output bind.
        src_dir = os.path.dirname(os.path.realpath(src_path))
        dst_dir = os.path.dirname(os.path.realpath(dst_path))
        # Deduplicate bind mounts so same-directory binds upgrade cleanly to `:rw`.
        conv_binds = deduplicate_bind_mounts([f"{src_dir}:{src_dir}:ro", f"{dst_dir}:{dst_dir}:rw"])
        # Use `apptainer exec --cleanenv` (not `run`) so we invoke the container's `python3` directly.
        cmd = [runtime["path"], "exec", "--cleanenv"]
        for bspec in conv_binds:
            cmd.extend(["--bind", bspec])
        cmd.extend([sif_path, "python3", "-c", MINC1_TO_MINC2_PYTHON_SCRIPT, src_path, dst_path])
        # Emit explicit NOTICE lines into both live UI log and `.marvin_proc.log`.
        log_cb(f"[marvin] NOTICE: Input '{os.path.basename(src_path)}' is legacy MINC 1 (NetCDF).")
        log_cb(
            f"[marvin] NOTICE: Converting temporary copy to MINC 2 (HDF5) via Python (nibabel -> SimpleITK) "
            f"inside {os.path.basename(sif_path)} (original file is NOT modified)."
        )
        # Execute the conversion synchronously before launching the main processing container.
        conv_res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
        if conv_res.returncode == 0 and os.path.isfile(dst_path) and os.path.getsize(dst_path) > 0:
            # DEBUG CHECK: `detect_minc_format(dst_path)` should now return "minc2".
            return {
                "converted": True,
                "method": f"python_nibabel_simpleitk ({os.path.basename(sif_path)})",
                "source_format": "minc1",
                "target_format": "minc2",
                "original_input_modified": False,
                "summary": (
                    f"Converted legacy MINC 1 (NetCDF) input to temporary MINC 2 (HDF5) via Python "
                    f"(nibabel -> SimpleITK inside {os.path.basename(sif_path)}); original file untouched; output saved as MINC 2."
                ),
            }
        # Capture only the last diagnostic line to keep logs readable before trying Strategy 3.
        container_err = (conv_res.stdout or "").strip().splitlines()
        tail = container_err[-1] if container_err else f"exit {conv_res.returncode}"
        log_cb(f"[marvin] Note: in-container MINC 1 -> MINC 2 converter unavailable ({tail}); trying host Python.")

    # Strategy 3: Host Python fallback (when `nibabel` and `SimpleITK` exist in the host Python environment).
    host_res = subprocess.run(
        [sys.executable, "-c", MINC1_TO_MINC2_PYTHON_SCRIPT, src_path, dst_path],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    if host_res.returncode == 0 and os.path.isfile(dst_path) and os.path.getsize(dst_path) > 0:
        log_cb(f"[marvin] NOTICE: Converted legacy MINC 1 (NetCDF) input to temporary MINC 2 (HDF5) via host Python (nibabel -> SimpleITK).")
        return {
            "converted": True,
            "method": "python_nibabel_simpleitk (host)",
            "source_format": "minc1",
            "target_format": "minc2",
            "original_input_modified": False,
            "summary": "Converted legacy MINC 1 (NetCDF) input to temporary MINC 2 (HDF5) via host Python (nibabel -> SimpleITK); original file untouched; output saved as MINC 2.",
        }

    # All three strategies failed: raise an actionable error explaining the exact manual `mincconvert -2` command.
    raise RuntimeError(
        f"Input '{os.path.basename(src_path)}' is a legacy MINC 1 (NetCDF) file, which SimpleITK cannot open directly, "
        "and neither `mincconvert` nor `nibabel + SimpleITK` succeeded in converting it to MINC 2. "
        "Load minc-toolkit (so `mincconvert` is on PATH) or convert once with: mincconvert -2 input.mnc input_v2.mnc"
    )


def find_minc_nifti_bridge() -> Dict[str, Any]:
    """Detect available host converters for transparent `.mnc <-> .nii.gz` bridging."""
    mnc2nii_bin = find_minc_binary("mnc2nii")
    nii2mnc_bin = find_minc_binary("nii2mnc")
    if mnc2nii_bin and nii2mnc_bin:
        return {"available": True, "kind": "minc-toolkit", "mnc2nii": mnc2nii_bin, "nii2mnc": nii2mnc_bin}
    # Fallback: check if current Python interpreter has SimpleITK installed (reads/writes MINC2 and NIfTI).
    try:
        probe = subprocess.run(
            [sys.executable, "-c", "import SimpleITK"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=3.0,
            check=False,
        )
        if probe.returncode == 0:
            return {"available": True, "kind": "simpleitk", "python": sys.executable}
    except (OSError, subprocess.SubprocessError):
        pass
    return {"available": False, "kind": "none"}


def convert_volume_format(src_path: str, dst_path: str, is_label: bool, bridge: Dict[str, Any],
                          log_cb: Callable[[str], None]) -> None:
    """Convert `src_path` to `dst_path` (`.mnc` <-> `.nii.gz`) preserving spatial headers and integer labels."""
    src_lower = src_path.lower()
    dst_lower = dst_path.lower()
    src_is_mnc = src_lower.endswith((".mnc", ".mnc.gz"))
    dst_is_mnc = dst_lower.endswith((".mnc", ".mnc.gz"))
    log_cb(f"[marvin] Converting volume format ({bridge['kind']}): {os.path.basename(src_path)} -> {os.path.basename(dst_path)}")
    if bridge["kind"] == "minc-toolkit":
        if src_is_mnc and not dst_is_mnc:
            # mnc2nii writes uncompressed .nii cleanly; gzip afterwards if .nii.gz requested.
            raw_nii = dst_path[:-3] if dst_lower.endswith(".nii.gz") else dst_path
            cmd = [bridge["mnc2nii"], "-quiet", src_path, raw_nii]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
            if res.returncode != 0 or not os.path.isfile(raw_nii):
                raise RuntimeError(f"mnc2nii failed (exit {res.returncode}): {(res.stdout or '').strip()}")
            if dst_lower.endswith(".nii.gz"):
                import gzip
                with open(raw_nii, "rb") as f_in, gzip.open(dst_path, "wb") as f_out:
                    shutil.copyfileobj(f_in, f_out)
                try:
                    os.remove(raw_nii)
                except OSError:
                    pass
            return
        if not src_is_mnc and dst_is_mnc:
            cmd = [bridge["nii2mnc"], "-quiet"]
            if is_label:
                cmd.extend(["-unsigned", "-short"])
            cmd.extend([src_path, dst_path])
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
            if res.returncode != 0 or not os.path.isfile(dst_path):
                raise RuntimeError(f"nii2mnc failed (exit {res.returncode}): {(res.stdout or '').strip()}")
            return
    if bridge["kind"] == "simpleitk":
        # MARVIN 1.7.1: `sitk.Round` only supports float32/float64 pixel types (calling it on
        # int32 outputs from SynthSeg throws `RoundImageFilter: 32-bit signed integer is not
        # supported`). Round only floating-point inputs, then inspect the real min/max with
        # `MinimumMaximumImageFilter` so discrete label maps preserve exact integer IDs without
        # clipping or unsigned wraparound.
        script = (
            "import sys, SimpleITK as sitk\n"
            "img = sitk.ReadImage(sys.argv[1])\n"
            "if sys.argv[3] == '1':\n"
            "    if img.GetPixelID() in (sitk.sitkFloat32, sitk.sitkFloat64):\n"
            "        img = sitk.Round(img)\n"
            "    mm = sitk.MinimumMaximumImageFilter()\n"
            "    mm.Execute(img)\n"
            "    vmin = mm.GetMinimum()\n"
            "    vmax = mm.GetMaximum()\n"
            "    target_pid = sitk.sitkUInt16 if (vmin >= 0 and vmax <= 65535) else sitk.sitkInt32\n"
            "    img = sitk.Cast(img, target_pid)\n"
            "sitk.WriteImage(img, sys.argv[2])\n"
        )
        res = subprocess.run(
            [bridge["python"], "-c", script, src_path, dst_path, "1" if is_label else "0"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            check=False,
        )
        if res.returncode != 0 or not os.path.isfile(dst_path):
            raise RuntimeError(f"SimpleITK format conversion failed (exit {res.returncode}): {(res.stdout or '').strip()}")
        return
    raise RuntimeError(
        "MINC <-> NIfTI conversion requires minc-toolkit (mnc2nii/nii2mnc) or SimpleITK on the host."
    )


# Official BioImage.IO Hypha download URLs for released public `micro-sam` LM models (MARVIN 1.7.1).
# Upstream `computational-cell-analytics/micro-sam` migrated from the retired EBI Embassy S3 host
# (`uk1s3.embassy.ebi.ac.uk`, which now resets TLS connections) to `hypha.aicell.io` with identical
# model weights and `xxh128` checksums. Pre-populating `<cache_dir>/micro_sam/models/<key>` lets
# `pooch` inside `microsam_minc.sif` verify the local file hash without touching the retired EBI host.
MICROSAM_PUBLIC_MODEL_URLS: Dict[str, Tuple[Tuple[str, str], ...]] = {
    "vit_b_lm": (
        ("vit_b_lm", "https://hypha.aicell.io/bioimage-io/artifacts/diplomatic-bug/files/vit_b.pt?version=v2"),
        ("vit_b_lm_decoder", "https://hypha.aicell.io/bioimage-io/artifacts/diplomatic-bug/files/vit_b_decoder.pt?version=v2"),
    ),
    "vit_l_lm": (
        ("vit_l_lm", "https://hypha.aicell.io/bioimage-io/artifacts/idealistic-rat/files/vit_l.pt?version=v2"),
        ("vit_l_lm_decoder", "https://hypha.aicell.io/bioimage-io/artifacts/idealistic-rat/files/vit_l_decoder.pt?version=v2"),
    ),
    "vit_t_lm": (
        ("vit_t_lm", "https://hypha.aicell.io/bioimage-io/artifacts/faithful-chicken/files/vit_t.pt?version=v2"),
        ("vit_t_lm_decoder", "https://hypha.aicell.io/bioimage-io/artifacts/faithful-chicken/files/vit_t_decoder.pt?version=v2"),
    ),
}


def read_nifti_min_voxel_spacing_mm(file_path: str) -> Optional[float]:
    """Read the minimum positive spatial voxel spacing (mm) from a NIfTI-1 (`.nii` / `.nii.gz`) header.

    Parameters:
        file_path: path to a NIfTI-1 file on disk (plain or gzip-compressed).
    Returns:
        Minimum positive value across `pixdim[1:4]` in mm (float), or `None` if unreadable / not NIfTI-1.
    Reason:
        FastSurferVINN's validated resolution domain is `0.7–1.0 mm`; passing `--vox_size min` on
        a `0.5 mm` scan conforms to ~480^3 voxels (~21 GB float16 view-aggregation tensor). Reading
        the 348-byte NIfTI-1 header directly in pure Python lets MARVIN detect `< 0.7 mm` inputs
        before launching the container with zero external dependencies.
    """
    # Standard-library `gzip` and `struct` decode the 348-byte NIfTI-1 header without numpy/nibabel.
    import gzip
    import struct

    try:
        # Read the leading 348 bytes (decompressing transparently when gzipped).
        with open(file_path, mode="rb") as raw_fh:
            magic2 = raw_fh.read(2)
        if magic2 == b"\x1f\x8b":
            with gzip.open(file_path, mode="rb") as gz_fh:
                hdr = gz_fh.read(348)
        else:
            with open(file_path, mode="rb") as raw_fh:
                hdr = raw_fh.read(348)
    except OSError:
        return None
    # A valid NIfTI-1 header is at least 348 bytes long and carries `n+1\0` or `ni1\0` at bytes 344..348.
    if len(hdr) < 348 or hdr[344:348] not in (b"n+1\x00", b"ni1\x00"):
        return None
    # `sizeof_hdr` at byte offset 0 equals 348 in either little-endian (`<`) or big-endian (`>`) order.
    if struct.unpack("<i", hdr[0:4])[0] == 348:
        endian = "<"
    elif struct.unpack(">i", hdr[0:4])[0] == 348:
        endian = ">"
    else:
        return None
    # `pixdim[0..7]` is 8 IEEE-754 float32 values starting at byte offset 76; spatial spacings are `pixdim[1..3]`.
    pixdim = struct.unpack(f"{endian}8f", hdr[76:108])
    spatial = [abs(float(v)) for v in pixdim[1:4] if v is not None and abs(float(v)) > 0.0 and abs(float(v)) < 1000.0]
    if not spatial:
        return None
    # DEBUG CHECK: a 0.5 mm isotropic scan returns ~0.5; a 1.0 mm scan returns ~1.0.
    return min(spatial)


def _locate_microsam_model_file(base_dir: str, model_key: str) -> str:
    """Return an existing non-empty cached `micro-sam` weight path under `base_dir` for `model_key`, else `''`."""
    if not base_dir or not os.path.isdir(base_dir):
        return ""
    # Check both `<cache_dir>/micro_sam/models/<key>` (runner layout) and `<weights_dir>/models/<key>` / direct `<key>`.
    candidates = (
        os.path.join(base_dir, "micro_sam", "models", model_key),
        os.path.join(base_dir, "models", model_key),
        os.path.join(base_dir, model_key),
    )
    for cand in candidates:
        real_cand = os.path.realpath(cand)
        if os.path.isfile(real_cand) and os.path.getsize(real_cand) > 0:
            return real_cand
    return ""


def prepare_microsam_public_weights(
    model_type: str,
    user_cache_dir: str,
    shared_weights_dir: str,
    work_dir: str,
    log_cb: Callable[[str], None],
) -> Tuple[str, List[str]]:
    """Ensure released public `micro-sam` weights exist locally before running `microsam_minc.sif`.

    Resolution order for each required file (`model_type` + `{model_type}_decoder`):
      1. Already present in the user's persistent cache (`~/.cache/marvin/weights/microsam/micro_sam/models/`).
      2. Present in an optional shared read-only lab folder (`tools.microsam.weights_dir` in `site_tools.json`):
         mounted `:ro` and symlinked into `work_dir/microsam_cache/micro_sam/models/` (zero bytes copied,
         writable cache dir so `pooch` lock/temp files work cleanly).
      3. Otherwise downloaded from the live official BioImage.IO Hypha mirror (`MICROSAM_PUBLIC_MODEL_URLS`)
         into the user's persistent cache with up to 3 automatic retries, bypassing the retired EBI S3 host.

    Returns:
        `(effective_cache_dir, extra_ro_binds)` to pass to `build_tool_container_command`.
    """
    required_files = MICROSAM_PUBLIC_MODEL_URLS.get(model_type)
    if not required_files:
        return user_cache_dir, []

    real_user_cache = os.path.realpath(user_cache_dir)
    user_models_dir = os.path.join(real_user_cache, "micro_sam", "models")
    os.makedirs(user_models_dir, exist_ok=True)
    real_shared = os.path.realpath(os.path.expanduser(shared_weights_dir)) if shared_weights_dir else ""

    # Determine where each required model file can be served from (user cache vs shared read-only lab dir vs download).
    resolved_sources: Dict[str, str] = {}
    used_shared = False
    for key, _url in required_files:
        hit_user = _locate_microsam_model_file(real_user_cache, key)
        if hit_user:
            resolved_sources[key] = hit_user
            continue
        hit_shared = _locate_microsam_model_file(real_shared, key) if real_shared else ""
        if hit_shared:
            resolved_sources[key] = hit_shared
            used_shared = True

    # Download any missing model file(s) from official BioImage.IO Hypha into the persistent user cache.
    for key, hypha_url in required_files:
        if key in resolved_sources:
            continue
        dest_file = os.path.join(user_models_dir, key)
        log_cb(f"[marvin] Downloading released micro-sam weights '{key}' from official BioImage.IO Hypha mirror...")
        last_exc: Optional[Exception] = None
        for attempt in range(1, 4):
            try:
                buf = io.StringIO()
                nbytes, _sha = _stream_download_verified(hypha_url, dest_file, output_stream=buf)
                log_cb(f"[marvin] Cached micro-sam '{key}' ({nbytes / 1e6:.1f} MB) -> {dest_file}")
                resolved_sources[key] = dest_file
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                log_cb(f"[marvin] Download attempt {attempt}/3 failed for '{key}': {exc}")
                if attempt < 3:
                    time.sleep(2.0 * attempt)
        if last_exc is not None:
            raise RuntimeError(
                f"Could not download released micro-sam model '{key}' from official BioImage.IO Hypha ({hypha_url}): "
                f"{last_exc}. Check internet access, or place the pre-downloaded weights under {user_models_dir} "
                f"(or select a local custom .pt checkpoint)."
            )

    # If any file came from a shared read-only lab folder, symlink all resolved files into a writable per-job cache.
    if used_shared and real_shared:
        staged_cache = os.path.realpath(os.path.join(work_dir, "microsam_cache"))
        staged_models = os.path.join(staged_cache, "micro_sam", "models")
        os.makedirs(staged_models, exist_ok=True)
        for key, src_file in resolved_sources.items():
            link_path = os.path.join(staged_models, key)
            if not os.path.lexists(link_path):
                os.symlink(src_file, link_path)
        extra_ro_binds = [f"{real_shared}:{real_shared}:ro"]
        if any(p.startswith(real_user_cache + os.sep) for p in resolved_sources.values()):
            extra_ro_binds.append(f"{real_user_cache}:{real_user_cache}:ro")
        log_cb(f"[marvin] Using shared read-only micro-sam weights from {real_shared} (zero copy).")
        return staged_cache, extra_ro_binds

    # All files sit inside the user's persistent writable cache directory.
    return real_user_cache, []


def deduplicate_bind_mounts(bind_specs: List[str]) -> List[str]:
    """Deduplicate Apptainer `src:dst:mode` bind mounts by container destination `dst`.

    Why this is required: when an input volume and its output volume live in the same folder
    (`in_dir == out_dir`, the common default), passing BOTH `--bind /dir:/dir:ro` and
    `--bind /dir:/dir:rw` causes Apptainer to keep the first read-only mount and reject writes.
    Whenever the same container destination is requested with both `ro` and `rw`, this helper
    emits a single `:rw` mount while preserving mount order.
    """
    # Map container destination path -> (host_source_path, mode) in insertion order.
    by_destination: Dict[str, Tuple[str, str]] = {}
    # Walk every requested bind specification sequentially.
    for raw_spec in bind_specs:
        # Split from the right into 3 parts: host source, container destination, and access mode (`ro`/`rw`).
        parts = raw_spec.rsplit(":", 2)
        if len(parts) != 3:
            # Unexpected syntax (e.g. a two-part bind); preserve verbatim keyed by itself.
            if raw_spec not in by_destination:
                by_destination[raw_spec] = ("", "")
            continue
        host_src, container_dst, access_mode = parts
        if container_dst not in by_destination:
            by_destination[container_dst] = (host_src, access_mode)
        else:
            prev_src, prev_mode = by_destination[container_dst]
            # Upgrade `ro` -> `rw` when write access is also requested for the exact same destination.
            if prev_mode != "rw" and access_mode == "rw":
                by_destination[container_dst] = (host_src, "rw")
            else:
                by_destination[container_dst] = (prev_src, prev_mode)
    # Rebuild the final ordered list of `--bind` argument strings.
    merged_specs: List[str] = []
    for container_dst, (host_src, access_mode) in by_destination.items():
        if host_src == "" and access_mode == "":
            merged_specs.append(container_dst)
        else:
            merged_specs.append(f"{host_src}:{container_dst}:{access_mode}")
    # DEBUG CHECK: every destination path appears at most once, and `in_dir == out_dir` yields `:rw`.
    return merged_specs


def build_tool_container_command(
    tool_spec: Dict[str, Any],
    runtime: Dict[str, Any],
    sif_path: str,
    input_path: str,
    output_path: str,
    work_dir: str,
    params: Dict[str, Any],
    use_gpu: bool,
    overwrite: bool,
    dry_run: bool = False,
    microsam_cache_override: str = "",
    microsam_extra_ro_binds: Optional[List[str]] = None,
) -> Tuple[List[str], Dict[str, Any]]:
    """Build a safe, fixed `argv` list (`shell=False`) for running `tool_spec` via Apptainer/Singularity.

    Returns `(argv, plan_info)` where `plan_info` records the staged container output path if the tool
    writes into a structured subfolder (such as GOUHFI or FastSurferVINN) and must be moved afterward.
    """
    tool_id = tool_spec["id"]
    in_dir = os.path.dirname(os.path.realpath(input_path))
    out_dir = os.path.dirname(os.path.realpath(output_path))
    real_work_dir = os.path.realpath(work_dir)
    plan_info: Dict[str, Any] = {
        "staged_output_path": output_path,
        "bind_mounts": [],
        "extra_mounts": [],
        "extra_outputs": [],
    }

    # Test mock runtime: delegates straight to the deterministic test script without requiring Apptainer.
    if runtime["kind"] == "mock":
        mock_argv = [
            runtime["path"],
            "--tool", tool_id,
            "--sif", sif_path,
            "--in", input_path,
            "--out", output_path,
            "--device", "gpu" if use_gpu else "cpu",
            "--params-json", json.dumps(params, sort_keys=True),
        ]
        if tool_id == "microsam_neun":
            raw_out = derive_microsam_neun_raw_path(output_path)
            mock_argv.extend(["--out-raw", raw_out])
            plan_info["extra_outputs"] = [
                {"path": raw_out, "name": os.path.basename(raw_out), "role": "labels", "label": "Raw ensemble (binary)"},
            ]
            plan_info["primary_label"] = "AIS watershed"
        return mock_argv, plan_info

    # Base Apptainer / Singularity flags: clean environment, optional --nv GPU passthrough, explicit binds.
    # Input folder starts `:ro`, output folder `:rw`; skip adding a nested `:ro` bind when `in_dir` already lies
    # inside `out_dir` (for example a temporary converted `input_minc2.mnc` inside `out_dir/.marvin_proc_work_*`),
    # so Apptainer never sees a nested `:ro` mount overlaying a `:rw` parent mount.
    in_inside_out = in_dir == out_dir or in_dir.startswith(out_dir + os.sep)
    binds: List[str] = [f"{out_dir}:{out_dir}:rw"] if in_inside_out else [f"{in_dir}:{in_dir}:ro", f"{out_dir}:{out_dir}:rw"]
    # Only bind `work_dir` separately when it is neither equal to nor already nested inside `out_dir`.
    work_inside_out = real_work_dir == out_dir or real_work_dir.startswith(out_dir + os.sep)
    if not work_inside_out:
        binds.append(f"{real_work_dir}:{real_work_dir}:rw")
    base_prefix = [runtime["path"]]

    def _finish(subcommand: str, extra_binds: List[str], inner_args: List[str]) -> Tuple[List[str], Dict[str, Any]]:
        all_binds = deduplicate_bind_mounts(list(binds) + list(extra_binds))
        plan_info["bind_mounts"] = all_binds
        # Pass `--env PYTHONNOUSERSITE=1` so a user's host `~/.local/lib/python*/site-packages` never
        # shadows Python libraries inside the container (e.g. PyTorch in GOUHFI or SynthSeg).
        cmd = list(base_prefix) + [subcommand, "--cleanenv", "--env", "PYTHONNOUSERSITE=1"]
        if use_gpu:
            cmd.append("--nv")
        for bind_spec in all_binds:
            cmd.extend(["--bind", bind_spec])
        cmd.append(sif_path)
        cmd.extend(inner_args)
        return cmd, plan_info

    if tool_id == "fondue":
        # Validate the FONDUE architecture name against the 4 known models supported by `fondue_eval_simpleitk_v4.py`.
        model_name = str(params.get("name", "FONDUE_LT")).strip()
        if model_name not in ("FONDUE_LT", "FONDUE_A_BN", "FONDUE_B_BN", "FONDUE_LT_X2"):
            raise ValueError(f"Unsupported FONDUE model name: {model_name!r}")
        # Parse `--axis` (which `fondue_eval_simpleitk_v4.py` accepts with `nargs='+'`, e.g. `"first third"` -> `["first", "third"]`).
        axis_raw = str(params.get("axis", "all")).strip().lower() or "all"
        axis_tokens = axis_raw.split()
        # Allowlist every axis token strictly so arbitrary flags or paths can never be injected into `argv`.
        valid_axes = ("first", "second", "third", "all")
        if not axis_tokens or any(tok not in valid_axes for tok in axis_tokens):
            raise ValueError(f"Unsupported FONDUE --axis value: {axis_raw!r}")
        # If `"all"` appears alongside individual axes, normalize to `["all"]` to match FONDUE's own expectation.
        if "all" in axis_tokens and len(axis_tokens) > 1:
            axis_tokens = ["all"]
        # Validate `--batch_size` as an integer in `[1, 64]` (guards GPU VRAM against accidental huge values).
        try:
            batch_size = int(params.get("batch_size", 1))
        except (TypeError, ValueError):
            raise ValueError(f"FONDUE --batch_size must be an integer between 1 and 64 (got {params.get('batch_size')!r}).")
        if not (1 <= batch_size <= 64):
            raise ValueError(f"FONDUE --batch_size must be between 1 and 64 (got {batch_size}).")
        # Validate `--intensity_range_mode` (A1 numbering: `"2"` original input range [default], `"1"` [0, 1], `"0"` [0, 255]).
        intensity_mode = str(params.get("intensity_range_mode", "2")).strip()
        if intensity_mode not in ("0", "1", "2"):
            raise ValueError(f"Unsupported FONDUE intensity_range_mode: {intensity_mode!r}")
        # Validate `--intensity_matching` (`"local_affine"` [RAVEN v1.6 default] or `"none"`).
        matching_mode = str(params.get("intensity_matching", "local_affine")).strip().lower() or "local_affine"
        if matching_mode not in ("local_affine", "none"):
            raise ValueError(f"Unsupported FONDUE intensity_matching: {matching_mode!r}")
        # Validate `--affine_sigma_mm` as a finite positive float in `[0.2, 20.0]` mm.
        try:
            affine_sigma_mm = float(params.get("affine_sigma_mm", 2.0))
        except (TypeError, ValueError):
            raise ValueError(f"FONDUE --affine_sigma_mm must be a number in [0.2, 20.0] (got {params.get('affine_sigma_mm')!r}).")
        if not (0.2 <= affine_sigma_mm <= 20.0):
            raise ValueError(f"FONDUE --affine_sigma_mm must be between 0.2 and 20.0 mm (got {affine_sigma_mm}).")
        # FONDUE expects the literal strings `"True"` or `"False"` for `--robust_rescale_input`.
        robust_flag = "True" if bool(params.get("robust_rescale_input", True)) else "False"
        extra_binds: List[str] = []
        # Assemble the fixed argument vector passed inside FONDUE (`*axis_tokens` expands multi-axis cleanly).
        # DEBUG CHECK: `inner` contains `--axis` followed by 1 or 2 valid axis tokens and `--batch_size <int>`.
        inner = [
            "--in_name", input_path,
            "--out_name", output_path,
            "--name", model_name,
            "--axis", *axis_tokens,
            "--batch_size", str(batch_size),
            "--intensity_range_mode", intensity_mode,
            "--robust_rescale_input", robust_flag,
        ]
        # Only pass `--intensity_matching` and `--affine_sigma_mm` to FONDUE v1.6.1+ containers so older
        # `fondue_v1_6.sif` images remain fully compatible without CLI argument errors.
        sif_base_lower = os.path.basename(sif_path).lower()
        supports_v161_affine = bool(re.search(r"(?:^|[_\-])v?(?:1[._]6[._][1-9]|1[._][7-9]|[2-9][._]\d)", sif_base_lower))
        if supports_v161_affine:
            inner.extend(["--intensity_matching", matching_mode])
            if matching_mode == "local_affine":
                inner.extend(["--affine_sigma_mm", f"{affine_sigma_mm:g}"])
        elif matching_mode == "local_affine":
            plan_info.setdefault("notices", []).append(
                f"Container {os.path.basename(sif_path)} predates FONDUE v1.6.1; ran without RAVEN v1.6 local affine matching. "
                "Register fondue_v1_6_1.sif to enable local affine matching."
            )
        # Optional local .pt checkpoint (required when selecting an architecture other than embedded FONDUE_LT).
        ckpt_raw = str(params.get("model_path", "")).strip()
        if ckpt_raw:
            ckpt_real = os.path.realpath(os.path.expanduser(ckpt_raw))
            if not os.path.isfile(ckpt_real):
                raise ValueError(f"Custom FONDUE checkpoint file not found: {ckpt_real}")
            if not ckpt_real.lower().endswith(PROC_ALLOWED_CKPT_EXTENSIONS):
                raise ValueError("Custom FONDUE checkpoint must end with .pt, .pth, .ckpt, .onnx, or .h5.")
            ckpt_dir = os.path.dirname(ckpt_real)
            extra_binds.append(f"{ckpt_dir}:{ckpt_dir}:ro")
            inner.extend(["--model_path", ckpt_real])
        elif model_name != "FONDUE_LT":
            raise ValueError(
                f"FONDUE model {model_name} is not embedded inside fondue_v1_6_1.sif. "
                "Select FONDUE_LT (embedded default) or provide the matching local .pt file in Custom weights."
            )
        if not use_gpu:
            inner.append("--no_cuda")
        return _finish("run", extra_binds, inner)

    if tool_id == "raven":
        voxel_xyz, vox_err = validate_voxel_size_xyz(params.get("target_voxel_size_xyz", "0.5"))
        if vox_err is not None or voxel_xyz is None:
            raise ValueError(vox_err or "Invalid RAVEN target voxel size.")
        corr_mode = str(params.get("intensity_correction", "local_affine")).strip()
        if corr_mode not in ("local_affine", "none"):
            raise ValueError(f"Unsupported RAVEN intensity_correction: {corr_mode!r}")
        # Scientific invariant (Walter's rule): RAVEN never uses histogram matching.
        inner = [
            "--in_name", input_path,
            "--out_name", output_path,
            "--target_voxel_size_xyz", voxel_xyz,
            "--histogram_matching_mode", "none",
            "--intensity_correction", corr_mode,
        ]
        if bool(params.get("save_uncorrected", False)):
            inner.append("--save_uncorrected")
        if overwrite:
            inner.append("--overwrite")
        if not use_gpu:
            inner.append("--no_cuda")
        return _finish("run", [], inner)

    if tool_id == "gouhfi":
        gouhfi_in = os.path.join(work_dir, "gouhfi_in")
        gouhfi_out = os.path.join(work_dir, "gouhfi_out")
        if not dry_run:
            os.makedirs(gouhfi_in, exist_ok=True)
            os.makedirs(gouhfi_out, exist_ok=True)
            staged_in = os.path.join(gouhfi_in, "subject_0000.nii.gz")
            shutil.copy2(input_path, staged_in)
        cfg_gouhfi_weights = str(load_tools_config().get("tools", {}).get("gouhfi", {}).get("weights_dir", "")).strip()
        weights_dir = (
            str(params.get("weights_dir", "")).strip()
            or cfg_gouhfi_weights
            or os.path.join(weights_cache_dir(), "gouhfi")
        )
        weights_real = os.path.realpath(os.path.expanduser(weights_dir))
        if not os.path.isdir(weights_real):
            fallback_tm = os.path.join(weights_cache_dir(), "gouhfi", "trained_model")
            if os.path.isdir(fallback_tm):
                weights_real = os.path.realpath(fallback_tm)
            else:
                raise ValueError(
                    f"GOUHFI trained_model folder not found at {weights_real}. "
                    f"Run `marvin --download-tools gouhfi` or download weights from https://zenodo.org/records/17920473 first."
                )
        # If the user selected a parent folder holding a nested `trained_model/` subfolder with Dataset*, bind that subfolder.
        nested_tm = os.path.join(weights_real, "trained_model")
        if (
            os.path.isdir(nested_tm)
            and not os.path.isdir(os.path.join(weights_real, "Dataset020_gouhfi_2p0n2"))
            and not os.path.isdir(os.path.join(weights_real, "Dataset014_gouhfi"))
        ):
            weights_mount_dir = os.path.realpath(nested_tm)
        else:
            weights_mount_dir = weights_real

        has_v2_seg = os.path.isdir(os.path.join(weights_mount_dir, "Dataset020_gouhfi_2p0n2"))
        has_v2_parc = os.path.isdir(os.path.join(weights_mount_dir, "Dataset024_gouhfi_parc"))
        has_v1 = os.path.isdir(os.path.join(weights_mount_dir, "Dataset014_gouhfi"))

        keras_cache = os.path.join(weights_cache_dir(), "gouhfi", "keras_cache")
        os.makedirs(keras_cache, exist_ok=True)
        extra_binds = [
            f"{gouhfi_in}:/input:ro",
            f"{gouhfi_out}:/output:rw",
            f"{weights_mount_dir}:/opt/gouhfi/trained_model:ro",
            f"{keras_cache}:/opt/keras-cache:rw",
        ]
        plan_info["staged_output_dir"] = gouhfi_out
        plan_info["staged_output_path"] = ""
        inner = ["run_gouhfi", "-i", "/input", "-o", "/output", "--reorder_labels"]
        if not has_v2_seg and has_v1:
            inner.append("--v1")
        elif has_v2_seg and not has_v2_parc:
            inner.append("--skip_parc")
        elif has_v2_seg and has_v2_parc:
            out_parent = os.path.dirname(output_path)
            out_stem, out_ext = split_neuro_stem_and_ext(os.path.basename(output_path))
            parc_out_path = os.path.join(out_parent, f"{out_stem}_parc{out_ext}")
            plan_info["staged_parc_dir"] = gouhfi_out
            plan_info["staged_parc_output_path"] = parc_out_path
            plan_info["primary_label"] = "Subcortical segmentation"
        if not use_gpu:
            inner.append("--cpu")
        return _finish("exec", extra_binds, inner)

    if tool_id == "fastsurfervinn":
        # Validate `--vox_size`: default `"min"` preserves 0.7–1.0 mm and clamps scans below 0.7 mm to `0.7`
        # (FastSurferVINN's validated training domain) to prevent 20+ GB view-aggregation OOM on 0.5 mm scans;
        # `"min_native"` explicitly opts into experimental < 0.7 mm conforming.
        vox_size = str(params.get("vox_size", "min")).strip()
        if vox_size not in ("min", "0.7", "0.8", "1.0", "min_native"):
            raise ValueError(f"Unsupported FastSurferVINN vox_size: {vox_size!r}")
        # Validate `--viewagg_device`: default `"cpu"` runs 2D CNN slices on GPU (`--device cuda`) while
        # aggregating the 3D float16 probability volume in system RAM so high-res scans never OOM GPU VRAM.
        viewagg_device = str(params.get("viewagg_device", "cpu")).strip().lower() or "cpu"
        if viewagg_device not in ("cpu", "auto", "cuda"):
            raise ValueError(f"Unsupported FastSurferVINN viewagg_device: {viewagg_device!r}")
        if not use_gpu and viewagg_device == "cuda":
            viewagg_device = "cpu"
        # Validate `--batch_size` (default `1` minimizes peak VRAM usage).
        try:
            batch_size = int(params.get("batch_size", 1))
        except (TypeError, ValueError):
            raise ValueError(f"FastSurferVINN batch_size must be an integer between 1 and 16 (got {params.get('batch_size')!r}).")
        if not (1 <= batch_size <= 16):
            raise ValueError(f"FastSurferVINN batch_size must be between 1 and 16 (got {batch_size}).")
        try:
            threads = int(params.get("threads", 4))
        except (TypeError, ValueError):
            threads = 4
        threads = max(1, min(32, threads))

        # Resolve effective `--vox_size`: clamp `< 0.7 mm` scans to `0.7` under default `"min"`.
        effective_vox_size = "min" if vox_size == "min_native" else vox_size
        if vox_size == "min":
            detected_min_mm = read_nifti_min_voxel_spacing_mm(input_path)
            if detected_min_mm is not None and detected_min_mm < 0.699:
                effective_vox_size = "0.7"
                plan_info.setdefault("notices", []).append(
                    f"Input voxel spacing is {detected_min_mm:.2f} mm (< 0.7 mm FastSurferVINN training limit); "
                    "conforming to 0.7 mm isotropic with CPU view aggregation to prevent OOM "
                    "(choose 'Exact native' in Voxel resolution for experimental < 0.7 mm)."
                )

        fs_sd = os.path.join(work_dir, "fastsurfer_sd")
        if not dry_run:
            os.makedirs(fs_sd, exist_ok=True)
        sid = "marvin_subject"
        # Match FastSurfer's output extension to the requested destination: write `.nii.gz` directly for NIfTI
        # and bridged-MINC runs (avoiding `.mgz -> .nii.gz` conversion failures in SimpleITK/minc-toolkit),
        # and `.mgz` when the caller explicitly requested `.mgz`/`.mgh`. FastSurfer requires `--conformed_name`
        # to share the same 3-char suffix as `--asegdkt_segfile`.
        out_is_mgz = output_path.lower().endswith((".mgz", ".mgh"))
        seg_ext = ".mgz" if out_is_mgz else ".nii.gz"
        expected_seg = os.path.join(fs_sd, sid, "mri", f"aparc.DKTatlas+aseg.deep{seg_ext}")
        conformed_img = os.path.join(fs_sd, sid, "mri", f"orig{seg_ext}")
        plan_info["staged_output_path"] = expected_seg
        plan_info["staged_output_dir"] = os.path.join(fs_sd, sid, "mri")
        # Licensing & speed invariants: ALWAYS pass `--seg_only` (Apache-2.0 FastSurferVINN only, no license key),
        # plus `--no_biasfield --no_cereb --no_hypothal --no_cc` so FastSurfer skips slow N4 bias-field
        # correction and unused submodules that MARVIN does not load.
        inner = [
            "/fastsurfer/run_fastsurfer.sh",
            "--t1", input_path,
            "--sid", sid,
            "--sd", fs_sd,
            "--seg_only",
            "--asegdkt_segfile", expected_seg,
            "--conformed_name", conformed_img,
            "--no_biasfield",
            "--no_cereb",
            "--no_hypothal",
            "--no_cc",
            "--vox_size", effective_vox_size,
            "--viewagg_device", viewagg_device,
            "--batch_size", str(batch_size),
            "--threads", str(threads),
            "--device", "cuda" if use_gpu else "cpu",
        ]
        return _finish("exec", [], inner)

    if tool_id == "synthseg":
        try:
            threads = int(params.get("threads", 4))
        except (TypeError, ValueError):
            threads = 4
        threads = max(1, min(32, threads))
        inner = [
            "python3", "/opt/SynthSeg/scripts/commands/SynthSeg_predict.py",
            "--i", input_path,
            "--o", output_path,
            "--threads", str(threads),
        ]
        if bool(params.get("robust", True)):
            inner.append("--robust")
        if bool(params.get("parc", True)):
            inner.append("--parc")
        if bool(params.get("fast", False)):
            inner.append("--fast")
        if not use_gpu:
            inner.append("--cpu")
        return _finish("exec", [], inner)

    if tool_id == "bison":
        mode = str(params.get("mode", "t1w")).strip()
        if mode not in ("t1w", "t1w_wmh"):
            raise ValueError(f"Unsupported BISON mode: {mode!r}")
        inner = ["--in_name", input_path, "--out_name", output_path, "--mode", mode]
        if overwrite:
            inner.append("--overwrite")
        if not use_gpu:
            inner.append("--no_cuda")
        return _finish("run", [], inner)

    if tool_id == "microsam":
        # Validate native microSAM parameters (`model_type`, `plane_mode`, `scale`, optional single `.pt`).
        model_type = str(params.get("model_type", "vit_b_lm")).strip()
        if model_type not in ("vit_b_lm", "vit_l_lm", "vit_t_lm"):
            raise ValueError(f"Unsupported microSAM model_type: {model_type!r}")
        plane_mode = str(params.get("plane_mode", "middle")).strip()
        if plane_mode not in ("middle", "all_planes"):
            raise ValueError(f"Unsupported microSAM plane_mode: {plane_mode!r}")
        try:
            scale_val = float(params.get("scale", 0.5))
        except (TypeError, ValueError):
            raise ValueError("microSAM scale must be a number between 0.1 and 2.0.")
        if not (0.1 <= scale_val <= 2.0):
            raise ValueError(f"microSAM scale must be between 0.1 and 2.0 (got {scale_val}).")
        # Mount a persistent local cache directory (or per-job symlinked shared cache) so released public
        # `micro-sam` weights persist across `--cleanenv` runs without hitting retired EBI Embassy URLs.
        ms_cache_dir = os.path.realpath(microsam_cache_override) if microsam_cache_override else os.path.realpath(os.path.join(weights_cache_dir(), "microsam"))
        if not dry_run:
            os.makedirs(ms_cache_dir, exist_ok=True)
        extra_binds: List[str] = [f"{ms_cache_dir}:{ms_cache_dir}:rw"]
        if microsam_extra_ro_binds:
            extra_binds.extend(microsam_extra_ro_binds)
        inner = [
            "--in_name", input_path,
            "--out_name", output_path,
            "--model_type", model_type,
            "--plane_mode", plane_mode,
            "--scale", f"{scale_val:g}",
            "--cache_dir", ms_cache_dir,
            "--device", "cuda" if use_gpu else "cpu",
        ]
        if overwrite:
            inner.append("--overwrite")
        ckpt_raw = str(params.get("checkpoint_path", "")).strip()
        if ckpt_raw:
            ckpt_real = os.path.realpath(os.path.expanduser(ckpt_raw))
            if not os.path.isfile(ckpt_real):
                raise ValueError(f"Custom microSAM checkpoint file not found: {ckpt_real}")
            if not ckpt_real.lower().endswith(PROC_ALLOWED_CKPT_EXTENSIONS):
                raise ValueError("Custom checkpoint must end with .pt, .pth, .ckpt, .onnx, or .h5.")
            ckpt_dir = os.path.dirname(ckpt_real)
            extra_binds.append(f"{ckpt_dir}:{ckpt_dir}:ro")
            inner.extend(["--checkpoint", ckpt_real])
        return _finish("run", extra_binds, inner)

    if tool_id == "microsam_neun":
        # Validate 5-fold fine-tuned NeuN microSAM parameters (`plane_mode`, `scale`, `foreground_threshold`).
        plane_mode = str(params.get("plane_mode", "middle")).strip()
        if plane_mode not in ("middle", "all_planes"):
            raise ValueError(f"Unsupported microSAM_neun plane_mode: {plane_mode!r}")
        try:
            scale_val = float(params.get("scale", 0.5))
        except (TypeError, ValueError):
            raise ValueError("microSAM_neun scale must be a number between 0.1 and 2.0.")
        if not (0.1 <= scale_val <= 2.0):
            raise ValueError(f"microSAM_neun scale must be between 0.1 and 2.0 (got {scale_val}).")
        try:
            fg_thresh = float(params.get("foreground_threshold", 0.5))
        except (TypeError, ValueError):
            raise ValueError("microSAM_neun foreground_threshold must be a number between 0.05 and 0.95.")
        if not (0.05 <= fg_thresh <= 0.95):
            raise ValueError(f"microSAM_neun foreground_threshold must be between 0.05 and 0.95 (got {fg_thresh}).")

        # Derive companion binary raw-ensemble output path right beside the AIS watershed output path.
        raw_out_path = derive_microsam_neun_raw_path(output_path)
        plan_info["extra_outputs"] = [
            {
                "path": raw_out_path,
                "name": os.path.basename(raw_out_path),
                "role": "labels",
                "label": "Raw ensemble (binary)",
            }
        ]
        plan_info["primary_label"] = "AIS watershed"

        # Resolve fold checkpoints from explicit UI/API params first, else `~/.config/marvin/tools.json` + site_config.
        extra_binds = []
        folds_dir_raw = str(params.get("folds_dir", "")).strip()
        explicit_ckpts = params.get("checkpoints")
        cfg_entry = load_tools_config().get("tools", {}).get("microsam_neun", {})
        if not folds_dir_raw and not explicit_ckpts:
            folds_dir_raw = str(cfg_entry.get("weights_dir", "")).strip()
        if not folds_dir_raw and not explicit_ckpts:
            explicit_ckpts = cfg_entry.get("checkpoints")

        inner = [
            "--in_name", input_path,
            "--out_name", output_path,
            "--out_raw_name", raw_out_path,
            "--model_type", "vit_b_lm",
            "--plane_mode", plane_mode,
            "--scale", f"{scale_val:g}",
            "--tile_size", "768",
            "--halo", "128",
            "--foreground_threshold", f"{fg_thresh:g}",
            "--device", "cuda" if use_gpu else "cpu",
        ]
        if overwrite:
            inner.append("--overwrite")

        if folds_dir_raw:
            real_folds_dir = os.path.realpath(os.path.expanduser(folds_dir_raw))
            if not os.path.isdir(real_folds_dir):
                raise ValueError(f"microSAM_neun 5-fold checkpoints folder not found: {real_folds_dir}")
            extra_binds.append(f"{real_folds_dir}:{real_folds_dir}:ro")
            inner.extend(["--folds_dir", real_folds_dir])
        elif isinstance(explicit_ckpts, list) and len(explicit_ckpts) >= 1:
            resolved_ckpts: List[str] = []
            for raw_item in explicit_ckpts:
                cpath = os.path.realpath(os.path.expanduser(str(raw_item).strip()))
                if not os.path.isfile(cpath):
                    raise ValueError(f"Configured microSAM_neun fold checkpoint not found: {cpath}")
                if not cpath.lower().endswith(PROC_ALLOWED_CKPT_EXTENSIONS):
                    raise ValueError(f"Configured microSAM_neun checkpoint must end with .pt/.pth/.ckpt: {cpath}")
                cdir = os.path.dirname(cpath)
                extra_binds.append(f"{cdir}:{cdir}:ro")
                resolved_ckpts.append(cpath)
            inner.append("--checkpoints")
            inner.extend(resolved_ckpts)
        else:
            raise ValueError(
                "microSAM_neun requires your local 5-fold fine-tuned checkpoints: choose the 5-fold checkpoints "
                "folder in the UI or configure `tools.microsam_neun.checkpoints` in ~/.config/marvin/tools.json."
            )
        return _finish("run", extra_binds, inner)

    raise ValueError(f"Unknown processing tool: {tool_id!r}")


class ProcessingJob:
    """State of one background deep-learning container execution managed by `ProcessingManager`."""

    def __init__(self, job_id: str, tool_spec: Dict[str, Any], input_path: str, output_path: str,
                 use_gpu: bool, sif_path: str, params: Dict[str, Any]) -> None:
        self.job_id = job_id
        self.tool_id = tool_spec["id"]
        self.tool_name = tool_spec["name"]
        self.output_role = tool_spec["output_role"]
        self.tool_spec = tool_spec
        self.input_path = input_path
        self.output_path = output_path
        # Multi-output list (`outputs[0]` is primary unless extra companion outputs are ordered first for stacking).
        self.outputs: List[Dict[str, Any]] = [
            {
                "index": 0,
                "path": output_path,
                "name": os.path.basename(output_path),
                "role": self.output_role,
                "label": "",
            }
        ]
        self.use_gpu = use_gpu
        self.sif_path = sif_path
        self.params = dict(params)
        self.status = "queued"  # queued | running | done | failed | cancelled
        self.exit_code: Optional[int] = None
        self.error: str = ""
        self.argv: List[str] = []
        self.started_at: float = time.monotonic()
        self.ended_at: Optional[float] = None
        self.started_utc: str = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.ended_utc: str = ""
        self.log_lines: List[str] = []
        self.notices: List[str] = []
        self.minc1_conversion: Optional[Dict[str, Any]] = None
        self.log_path: str = ""
        self.provenance_path: str = ""
        self.process: Optional[subprocess.Popen] = None
        self.cancel_requested: bool = False
        self.lock = threading.Lock()

    def append_log(self, line: str) -> None:
        """Append one stripped terminal line to the bounded in-memory log buffer."""
        clean = line.rstrip("\r\n")
        with self.lock:
            self.log_lines.append(clean)
            if len(self.log_lines) > MAX_PROC_LOG_LINES:
                self.log_lines = self.log_lines[-MAX_PROC_LOG_LINES:]

    def snapshot(self, offset: int = 0) -> Dict[str, Any]:
        """Return a JSON-serializable snapshot of job progress and incremental log lines from `offset`."""
        with self.lock:
            end_time = self.ended_at if self.ended_at is not None else time.monotonic()
            elapsed = max(0.0, end_time - self.started_at)
            safe_offset = max(0, min(offset, len(self.log_lines)))
            return {
                "ok": True,
                "job_id": self.job_id,
                "tool_id": self.tool_id,
                "tool_name": self.tool_name,
                "output_role": self.output_role,
                "status": self.status,
                "exit_code": self.exit_code,
                "error": self.error,
                "input_path": self.input_path,
                "output_path": self.output_path,
                "output_name": os.path.basename(self.output_path),
                "outputs": [dict(item) for item in self.outputs],
                "use_gpu": self.use_gpu,
                "sif_path": self.sif_path,
                "elapsed_seconds": round(elapsed, 2),
                "started_utc": self.started_utc,
                "ended_utc": self.ended_utc,
                "log_offset": safe_offset,
                "log_next_offset": len(self.log_lines),
                "log_lines": self.log_lines[safe_offset:],
                "notices": list(self.notices),
                "minc1_conversion": self.minc1_conversion,
                "log_path": self.log_path,
                "provenance_path": self.provenance_path,
                "citations": self.tool_spec.get("citations", []),
                "repo_url": self.tool_spec.get("repo_url", ""),
                "license": self.tool_spec.get("license", ""),
                "authors": self.tool_spec.get("authors", ""),
            }


class ProcessingManager:
    """Thread-safe coordinator for MARVIN 1.6 background container runs (at most one active job)."""

    def __init__(self, state: LauncherState) -> None:
        self.state = state
        self.lock = threading.Lock()
        self.active_job_id: Optional[str] = None
        self.last_job_id: Optional[str] = None
        self.jobs: Dict[str, ProcessingJob] = {}
        self.job_order: List[str] = []

    def get_active_job(self) -> Optional[ProcessingJob]:
        with self.lock:
            if self.active_job_id is None:
                return None
            return self.jobs.get(self.active_job_id)

    def get_latest_job(self) -> Optional[ProcessingJob]:
        """Return the currently active job, or the most recently finished job (for post-reconnect auto-open)."""
        with self.lock:
            jid = self.active_job_id or self.last_job_id
            if jid is None:
                return None
            return self.jobs.get(jid)

    def get_job(self, job_id: str) -> Optional[ProcessingJob]:
        with self.lock:
            return self.jobs.get(job_id)

    def start_job(
        self,
        tool_spec: Dict[str, Any],
        runtime: Dict[str, Any],
        sif_path: str,
        input_path: str,
        output_path: str,
        use_gpu: bool,
        overwrite: bool,
        params: Dict[str, Any],
    ) -> ProcessingJob:
        """Reserve the single active job slot and launch the container in a daemon worker thread."""
        with self.lock:
            if self.active_job_id is not None:
                current = self.jobs.get(self.active_job_id)
                if current is not None and current.status in ("queued", "running"):
                    raise RuntimeError(f"Another processing job is already running ({current.job_id}: {current.tool_name}).")
            job_id = f"proc_{secrets.token_hex(6)}"
            job = ProcessingJob(job_id, tool_spec, input_path, output_path, use_gpu, sif_path, params)
            self.jobs[job_id] = job
            self.job_order.append(job_id)
            if len(self.job_order) > 30:
                oldest = self.job_order.pop(0)
                if oldest != job_id:
                    self.jobs.pop(oldest, None)
            self.active_job_id = job_id
            self.last_job_id = job_id

        worker = threading.Thread(
            target=self._run_worker,
            args=(job, runtime, overwrite),
            daemon=True,
        )
        worker.start()
        return job

    def _run_worker(self, job: ProcessingJob, runtime: Dict[str, Any], overwrite: bool) -> None:
        """Background thread: prepare optional MINC bridge, run container, verify output, write provenance."""
        out_dir = os.path.dirname(os.path.realpath(job.output_path))
        out_stem, out_ext = split_neuro_stem_and_ext(os.path.basename(job.output_path))
        log_path = os.path.join(out_dir, f"{out_stem}.marvin_proc.log")
        job.log_path = log_path
        work_dir = tempfile.mkdtemp(prefix=".marvin_proc_work_", dir=out_dir)
        if os.name == "posix":
            try:
                os.chmod(work_dir, 0o700)
            except OSError:
                pass

        log_handle = None
        try:
            log_handle = open(log_path, mode="w", encoding="utf-8")
            if os.name == "posix":
                try:
                    os.chmod(log_path, 0o600)
                except OSError:
                    pass

            def emit(text: str) -> None:
                job.append_log(text)
                if log_handle is not None:
                    log_handle.write(text + "\n")
                    log_handle.flush()

            with job.lock:
                job.status = "running"

            emit(f"[marvin] Starting {job.tool_name} ({job.job_id})")
            emit(f"[marvin] Input:  {job.input_path}")
            emit(f"[marvin] Output: {job.output_path}")
            emit(f"[marvin] Device: {'GPU (--nv)' if job.use_gpu else 'CPU'}")
            emit(f"[marvin] Image:  {job.sif_path}")

            # Optional transparent MINC <-> NIfTI bridge when a NIfTI-only tool receives a .mnc input.
            effective_input = job.input_path
            effective_output = job.output_path
            need_in_bridge = False
            need_out_bridge = False
            bridge_info: Optional[Dict[str, Any]] = None
            in_is_mnc = job.input_path.lower().endswith((".mnc", ".mnc.gz"))
            out_is_mnc = job.output_path.lower().endswith((".mnc", ".mnc.gz"))
            native_exts = tuple(e.lower() for e in job.tool_spec.get("native_extensions", []))
            # Detect legacy MINC 1 (NetCDF) inputs before invoking SimpleITK-based containers (which require MINC 2 HDF5).
            if runtime["kind"] != "mock" and in_is_mnc and job.tool_id in ("fondue", "raven", "microsam", "microsam_neun"):
                if detect_minc_format(effective_input) == "minc1":
                    converted_mnc2 = os.path.join(work_dir, "input_minc2.mnc")
                    conv_info = convert_minc1_to_minc2(
                        src_path=effective_input,
                        dst_path=converted_mnc2,
                        runtime=runtime,
                        sif_path=job.sif_path,
                        log_cb=emit,
                    )
                    effective_input = converted_mnc2
                    with job.lock:
                        job.minc1_conversion = conv_info
                        job.notices.append(conv_info["summary"])
            if runtime["kind"] != "mock" and job.tool_spec.get("minc_bridge_supported"):
                if in_is_mnc and ".mnc" not in native_exts:
                    need_in_bridge = True
                if out_is_mnc and ".mnc" not in native_exts:
                    need_out_bridge = True
                if need_in_bridge or need_out_bridge:
                    bridge_info = find_minc_nifti_bridge()
                    if not bridge_info["available"]:
                        raise RuntimeError(
                            f"{job.tool_name} requires NIfTI input/output, and neither minc-toolkit (mnc2nii/nii2mnc) "
                            f"nor SimpleITK was found on this computer to bridge .mnc files."
                        )
                    if need_in_bridge:
                        effective_input = os.path.join(work_dir, "bridged_input.nii.gz")
                        convert_volume_format(job.input_path, effective_input, is_label=False, bridge=bridge_info, log_cb=emit)
                    if need_out_bridge:
                        effective_output = os.path.join(work_dir, "bridged_output.nii.gz")

            # For native `microsam` using released public weights (no custom checkpoint), prepare the local
            # or shared read-only weights from live BioImage.IO Hypha BEFORE launching Apptainer so `pooch`
            # inside `microsam_minc.sif` never attempts to contact retired `uk1s3.embassy.ebi.ac.uk`.
            ms_cache_override = ""
            ms_extra_ro_binds: List[str] = []
            if runtime["kind"] != "mock" and job.tool_id == "microsam" and not str(job.params.get("checkpoint_path", "")).strip():
                ms_model_type = str(job.params.get("model_type", "vit_b_lm")).strip() or "vit_b_lm"
                cfg_ms_weights = str(load_tools_config().get("tools", {}).get("microsam", {}).get("weights_dir", "")).strip()
                ms_cache_override, ms_extra_ro_binds = prepare_microsam_public_weights(
                    model_type=ms_model_type,
                    user_cache_dir=os.path.join(weights_cache_dir(), "microsam"),
                    shared_weights_dir=cfg_ms_weights,
                    work_dir=work_dir,
                    log_cb=emit,
                )

            argv, plan_info = build_tool_container_command(
                tool_spec=job.tool_spec,
                runtime=runtime,
                sif_path=job.sif_path,
                input_path=effective_input,
                output_path=effective_output,
                work_dir=work_dir,
                params=job.params,
                use_gpu=job.use_gpu,
                overwrite=overwrite,
                microsam_cache_override=ms_cache_override,
                microsam_extra_ro_binds=ms_extra_ro_binds,
            )
            with job.lock:
                job.argv = list(argv)
                for plan_note in plan_info.get("notices", []):
                    job.notices.append(plan_note)
            for plan_note in plan_info.get("notices", []):
                emit("[marvin] Notice: " + plan_note)
            emit("[marvin] Command: " + " ".join(shlex.quote(tok) for tok in argv))

            # Launch in its own POSIX session so cancellation cleanly terminates container child processes.
            proc = subprocess.Popen(
                argv,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                start_new_session=(os.name == "posix"),
            )
            with job.lock:
                job.process = proc

            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    emit(raw_line.rstrip("\r\n"))
            exit_code = proc.wait()

            with job.lock:
                was_cancelled = job.cancel_requested
                job.exit_code = exit_code

            if was_cancelled:
                emit("[marvin] Job cancelled by user.")
                with job.lock:
                    job.status = "cancelled"
                    job.error = "Cancelled by user."
                    job.ended_at = time.monotonic()
                    job.ended_utc = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                return

            if exit_code != 0:
                raise RuntimeError(f"{job.tool_name} exited with status {exit_code}. See log for details.")

            # Guard against FastSurferVINN finishing with exit 0 after a caught CUDA OOM or a zero-volume
            # segmentation (e.g. non-T1w contrast such as T2* passed into a T1w-only model).
            if job.tool_id == "fastsurfervinn" and runtime["kind"] != "mock":
                with job.lock:
                    captured_log = "\n".join(job.log_lines)
                saw_cuda_oom = (
                    "memory allocation failed with OOM" in captured_log
                    or "CUDA out of memory" in captured_log
                    or "insufficient GPU memory" in captured_log
                )
                saw_zero_vol = "Total segmentation volume in liter: 0.0" in captured_log
                if saw_cuda_oom:
                    raise RuntimeError(
                        "FastSurferVINN ran out of GPU memory during inference. Use View aggregation device = "
                        "'CPU RAM' (default), Batch size = 1, and Voxel resolution = 0.7 or 1.0 mm."
                    )
                if saw_zero_vol:
                    raise RuntimeError(
                        "FastSurferVINN produced an empty segmentation (0.0 L). Note that FastSurferVINN is "
                        "trained strictly for T1-weighted MRI; for T2*, T2w, FLAIR, or other contrasts, use "
                        "GOUHFI or SynthSeg instead."
                    )

            # Helper to locate a staged output volume inside preferred subdirectories (e.g. GOUHFI 2.0 outputs_seg_postpro_reo).
            def _pick_staged_volume(base_dir: str, preferred_subdirs: List[str], allow_recursive: bool = True) -> str:
                for rel_sub in preferred_subdirs:
                    cand_dir = os.path.join(base_dir, rel_sub) if rel_sub else base_dir
                    if not os.path.isdir(cand_dir):
                        continue
                    hits = [
                        os.path.join(cand_dir, f) for f in sorted(os.listdir(cand_dir))
                        if f.lower().endswith(PROC_ALLOWED_VOLUME_EXTENSIONS) and os.path.isfile(os.path.join(cand_dir, f))
                    ]
                    if hits:
                        return hits[0]
                if allow_recursive:
                    for root_walk, _dirs_walk, files_walk in os.walk(base_dir):
                        hits = [
                            os.path.join(root_walk, f) for f in sorted(files_walk)
                            if f.lower().endswith(PROC_ALLOWED_VOLUME_EXTENSIONS)
                        ]
                        if hits:
                            return hits[0]
                return ""

            # Resolve staged output (e.g. GOUHFI /output/outputs_seg_postpro_reo/*.nii.gz or FastSurferVINN .mgz).
            staged_path = plan_info.get("staged_output_path") or ""
            if not staged_path and plan_info.get("staged_output_dir"):
                sdir = plan_info["staged_output_dir"]
                staged_path = _pick_staged_volume(
                    sdir,
                    [
                        "outputs_seg_postpro_reo",
                        "outputs_seg_postpro",
                        "outputs_postpro_reo",
                        "outputs_postpro",
                        "outputs_seg",
                        "",
                    ],
                    allow_recursive=True,
                )
                if not staged_path:
                    raise RuntimeError(f"{job.tool_name} finished with exit 0 but produced no output volume in {sdir}.")

            # Optional GOUHFI 2.0 companion cortical parcellation volume (`outputs_parc_postpro_reo` -> `_parc`).
            if plan_info.get("staged_parc_dir") and plan_info.get("staged_parc_output_path"):
                staged_parc = _pick_staged_volume(
                    plan_info["staged_parc_dir"],
                    ["outputs_parc_postpro_reo", "outputs_parc_postpro", "outputs_parc"],
                    allow_recursive=False,
                )
                if staged_parc:
                    parc_final_path = str(plan_info["staged_parc_output_path"])
                    if need_out_bridge and bridge_info is not None:
                        convert_volume_format(
                            staged_parc,
                            parc_final_path,
                            is_label=True,
                            bridge=bridge_info,
                            log_cb=emit,
                        )
                    else:
                        shutil.copy2(staged_parc, parc_final_path)
                    plan_info.setdefault("extra_outputs", []).append({
                        "path": parc_final_path,
                        "name": os.path.basename(parc_final_path),
                        "role": "labels",
                        "label": "Cortical parcellation",
                    })

            if staged_path and os.path.realpath(staged_path) != os.path.realpath(effective_output):
                if not os.path.isfile(staged_path):
                    raise RuntimeError(f"Expected output file was not created: {staged_path}")
                # Convert or move staged output into effective_output.
                if staged_path.lower().endswith(".mgz") and effective_output.lower().endswith((".nii", ".nii.gz")):
                    if bridge_info is None:
                        bridge_info = find_minc_nifti_bridge()
                    if bridge_info["available"]:
                        convert_volume_format(staged_path, effective_output, is_label=(job.output_role == "labels"),
                                              bridge=bridge_info, log_cb=emit)
                    else:
                        shutil.copy2(staged_path, effective_output)
                else:
                    shutil.copy2(staged_path, effective_output)

            if need_out_bridge and bridge_info is not None:
                convert_volume_format(
                    effective_output,
                    job.output_path,
                    is_label=(job.output_role == "labels"),
                    bridge=bridge_info,
                    log_cb=emit,
                )

            if not os.path.isfile(job.output_path) or os.path.getsize(job.output_path) <= 0:
                raise RuntimeError(f"Output file is missing or empty after run: {job.output_path}")

            # Assemble all verified outputs (single output for most tools; raw binary + AIS watershed for microSAM_neun).
            extra_outputs = list(plan_info.get("extra_outputs") or [])
            primary_label = str(plan_info.get("primary_label") or "")
            final_outputs: List[Dict[str, Any]] = []
            # Order companion raw mask before AIS watershed so MARVIN stacks AIS instance labels clearly on top.
            for item in extra_outputs:
                extra_path = str(item.get("path", "")).strip()
                if not extra_path or not os.path.isfile(extra_path) or os.path.getsize(extra_path) <= 0:
                    raise RuntimeError(f"Expected companion output file is missing or empty after run: {extra_path}")
                final_outputs.append({
                    "index": len(final_outputs),
                    "path": extra_path,
                    "name": os.path.basename(extra_path),
                    "role": str(item.get("role") or job.output_role),
                    "label": str(item.get("label") or ""),
                    "bytes": os.path.getsize(extra_path),
                })
            final_outputs.append({
                "index": len(final_outputs),
                "path": job.output_path,
                "name": os.path.basename(job.output_path),
                "role": job.output_role,
                "label": primary_label,
                "bytes": os.path.getsize(job.output_path),
            })

            if os.name == "posix":
                for out_entry in final_outputs:
                    try:
                        os.chmod(out_entry["path"], 0o600)
                    except OSError:
                        pass

            with job.lock:
                job.outputs = final_outputs

            # Write structured provenance + citation sidecar (.marvin_proc.json, mode 600).
            ended_utc = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            ended_at = time.monotonic()
            sif_stat = None
            try:
                st = os.stat(job.sif_path)
                sif_stat = {"size_bytes": st.st_size, "mtime_ns": st.st_mtime_ns}
            except OSError:
                sif_stat = None
            provenance_doc = {
                "schema": "marvin-processing-provenance-v1",
                "marvin_version": MARVIN_VERSION,
                "job_id": job.job_id,
                "tool_id": job.tool_id,
                "tool_name": job.tool_name,
                "output_role": job.output_role,
                "input_path": job.input_path,
                "output_path": job.output_path,
                "output_bytes": os.path.getsize(job.output_path),
                "outputs": final_outputs,
                "container_path": job.sif_path,
                "container_stat": sif_stat,
                "runtime": runtime,
                "device": "gpu" if job.use_gpu else "cpu",
                "params": job.params,
                "argv": job.argv,
                "notices": list(job.notices),
                "minc1_conversion": job.minc1_conversion,
                "started_utc": job.started_utc,
                "ended_utc": ended_utc,
                "elapsed_seconds": round(max(0.0, ended_at - job.started_at), 2),
                "authors": job.tool_spec.get("authors", ""),
                "repo_url": job.tool_spec.get("repo_url", ""),
                "license": job.tool_spec.get("license", ""),
                "license_url": job.tool_spec.get("license_url", ""),
                "citations": job.tool_spec.get("citations", []),
            }
            prov_path = f"{job.output_path}.marvin_proc.json"
            tmp_prov = f"{prov_path}.tmp.{os.getpid()}"
            with open(tmp_prov, mode="w", encoding="utf-8") as prov_file:
                json.dump(provenance_doc, prov_file, indent=2, ensure_ascii=False)
                prov_file.write("\n")
                prov_file.flush()
                os.fsync(prov_file.fileno())
            if os.name == "posix":
                try:
                    os.chmod(tmp_prov, 0o600)
                except OSError:
                    pass
            os.replace(tmp_prov, prov_path)

            # Register EVERY verified output so MARVIN can fetch them immediately via /api/proc/output or /api/path.
            with self.state.proc_outputs_lock:
                for out_entry in final_outputs:
                    real_out = os.path.realpath(out_entry["path"])
                    self.state.proc_outputs_by_real_path[path_comparison_key(real_out, self.state.wsl)] = real_out

            emit(f"[marvin] Done in {ended_at - job.started_at:.1f} s. Output: {job.output_path}")
            for out_entry in extra_outputs:
                emit(f"[marvin] Companion output ({out_entry.get('label', 'extra')}): {out_entry['path']}")
            emit(f"[marvin] Provenance sidecar: {prov_path}")
            with job.lock:
                job.provenance_path = prov_path
                job.status = "done"
                job.ended_at = ended_at
                job.ended_utc = ended_utc
        except Exception as exc:
            err_msg = str(exc) or exc.__class__.__name__
            job.append_log(f"[marvin] ERROR: {err_msg}")
            if log_handle is not None:
                try:
                    log_handle.write(f"[marvin] ERROR: {err_msg}\n")
                    log_handle.flush()
                except OSError:
                    pass
            with job.lock:
                if job.status != "cancelled":
                    job.status = "failed"
                    job.error = err_msg
                job.ended_at = time.monotonic()
                job.ended_utc = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        finally:
            if log_handle is not None:
                try:
                    log_handle.close()
                except OSError:
                    pass
            shutil.rmtree(work_dir, ignore_errors=True)
            with self.lock:
                if self.active_job_id == job.job_id:
                    self.active_job_id = None

    def cancel_job(self, job_id: str) -> Tuple[bool, str]:
        """Request clean termination of a running job (`SIGTERM` to its process group, then `SIGKILL`)."""
        job = self.get_job(job_id)
        if job is None:
            return False, "Unknown job id."
        with job.lock:
            if job.status not in ("queued", "running"):
                return False, f"Job is already {job.status}."
            job.cancel_requested = True
            proc = job.process
        if proc is not None and proc.poll() is None:
            try:
                if os.name == "posix":
                    os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
                else:
                    proc.terminate()
            except OSError:
                pass
            # Brief grace period in background so HTTP cancel returns promptly.
            def _escalate() -> None:
                try:
                    proc.wait(timeout=3.0)
                except subprocess.TimeoutExpired:
                    try:
                        if os.name == "posix":
                            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                        else:
                            proc.kill()
                    except OSError:
                        pass
            threading.Thread(target=_escalate, daemon=True).start()
        return True, "Cancellation signal sent."

    def shutdown(self) -> None:
        """Cancel any active container job cleanly when the MARVIN launcher exits."""
        active = self.get_active_job()
        if active is not None:
            self.cancel_job(active.job_id)


def get_processing_manager(state: LauncherState) -> ProcessingManager:
    """Return (creating lazily if needed) the `ProcessingManager` attached to `state`."""
    if state.proc_manager is None:
        state.proc_manager = ProcessingManager(state)
    return state.proc_manager


def read_json_post_body(
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
    max_bytes: int = MAX_PROC_REQUEST_BYTES,
) -> Tuple[Optional[Dict[str, Any]], Optional[Tuple[int, List[Tuple[str, str]], List[bytes]]]]:
    """Read and parse a size-bounded JSON object from a POST request body."""
    if read_body is None:
        return None, json_status_response(400, {"ok": False, "error": "Missing request body reader."})
    raw_len = lowered_headers.get("content-length")
    if raw_len is None or not is_ascii_decimal(raw_len.strip()):
        return None, json_status_response(411, {"ok": False, "error": "Content-Length header is required."})
    byte_count = int(raw_len.strip())
    if byte_count > max_bytes:
        return None, json_status_response(413, {"ok": False, "error": f"Request body exceeds {max_bytes} bytes."})
    raw_bytes = read_body(byte_count) if byte_count > 0 else b"{}"
    try:
        parsed = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None, json_status_response(400, {"ok": False, "error": "Request body must be valid UTF-8 JSON."})
    if not isinstance(parsed, dict):
        return None, json_status_response(400, {"ok": False, "error": "JSON body must be an object."})
    return parsed, None


def proc_default_output_dir(state: LauncherState) -> str:
    """Choose a sensible writable default output folder (first opened file's folder, else working dir or $HOME)."""
    # Prefer the parent folder of the first opened file so outputs sit beside the scan by default.
    for served in state.files:
        parent = os.path.dirname(served.real_path)
        if parent and os.path.isdir(parent):
            return parent
    # Otherwise prefer the first configured --root folder.
    for root in state.roots:
        if root.real_path and os.path.isdir(root.real_path):
            return root.real_path
    # Fall back to the launcher's working directory (useful when opening MARVIN with no args and dragging a file).
    if state.proc_working_dir and os.path.isdir(state.proc_working_dir):
        return os.path.realpath(state.proc_working_dir)
    return os.path.realpath(os.path.expanduser("~"))


def proc_status_response(state: LauncherState) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer GET /api/proc/status?key=... with runtime, GPU, search dirs, and active job info."""
    runtime = detect_container_runtime()
    gpus = detect_nvidia_gpus()
    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(state.proc_tools_dirs, config)
    manager = get_processing_manager(state)
    active = manager.get_active_job()
    latest = manager.get_latest_job()
    bridge = find_minc_nifti_bridge()
    return json_response({
        "ok": True,
        "enabled": bool(state.allow_processing),
        "strict_roots": bool(state.strict_roots),
        "default_output_dir": proc_default_output_dir(state),
        "runtime": runtime,
        "gpus": gpus,
        "gpu_available": len(gpus) > 0,
        "cpu_count": os.cpu_count() or 1,
        "cache_dir": tools_cache_dir(),
        "config_path": tools_config_path(),
        "search_dirs": search_dirs,
        "minc_bridge": bridge,
        "minc1_converter": bool(find_minc_binary("mincconvert")),
        "active_job": active.snapshot(0) if active is not None else None,
        "latest_job": latest.snapshot(0) if latest is not None else None,
    })


def proc_tools_response(state: LauncherState) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer GET /api/proc/tools?key=... with the resolved 7-tool hybrid catalog."""
    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(state.proc_tools_dirs, config)
    tools = [resolve_tool_descriptor(spec, config, search_dirs) for spec in PROCESSING_TOOLS_CATALOG]
    return json_response({
        "ok": True,
        "search_dirs": search_dirs,
        "config_path": tools_config_path(),
        "tools": tools,
    })


def proc_browse_allowed_roots(state: LauncherState) -> List[str]:
    """Quick-jump starting directories shown in the Processing Tools inline workstation browser."""
    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(state.proc_tools_dirs, config)
    base_roots = allowed_browse_roots(state)
    extra_quick: List[str] = []
    if not state.strict_roots:
        if state.proc_working_dir:
            extra_quick.append(state.proc_working_dir)
        extra_quick.append(os.path.expanduser("~"))
    merged: List[str] = []
    seen: set = set()
    for folder in base_roots + search_dirs + extra_quick:
        if not folder:
            continue
        real_dir = os.path.realpath(folder)
        key = path_comparison_key(real_dir, state.wsl)
        if key not in seen and os.path.isdir(real_dir):
            seen.add(key)
            merged.append(real_dir)
    return merged


def proc_dir_is_allowed_for_browse(state: LauncherState, real_dir: str) -> bool:
    """Return True when `real_dir` may be browsed in Processing Tools.

    In normal local workstation mode (`strict_roots=False`), any existing directory on the user's
    computer is browsable so Walter can choose any output folder, `.sif` container, or `.pt` weights
    without restarting MARVIN with `--root`. When `--strict-roots` is set, browsing stays strictly
    inside configured `--root`, opened-file parent folders, and configured tool directories.
    """
    if not os.path.isdir(real_dir):
        return False
    if not state.strict_roots:
        return True
    if save_folder_is_allowed(state, real_dir):
        return True
    for root_dir in proc_browse_allowed_roots(state):
        if path_comparison_key(real_dir, state.wsl) == path_comparison_key(root_dir, state.wsl):
            return True
        if is_inside_folder(real_dir, root_dir, state.wsl):
            return True
    return False


def proc_stage_input_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer POST /api/proc/stage_input?name=<filename>&key=...

    Stages a browser-dropped (or file-picker) volume that has no browser-exposed host disk path into
    a private mode-700 session folder on the workstation so local Apptainer containers can read it.
    Streams the upload in 1 MiB chunks (`CHUNK_SIZE_BYTES`), writes mode-600 permissions, registers
    the staged file in `state.proc_outputs_by_real_path`, and cleans up the folder when MARVIN exits.
    """
    raw_name = (first_query_value(query, "name") or "").strip()
    name_err = validate_proc_output_filename(raw_name)
    if name_err is not None:
        return json_status_response(400, {"ok": False, "error": f"Invalid dropped filename: {name_err}"})
    length_text = (lowered_headers.get("content-length") or "").strip()
    if not is_ascii_decimal(length_text):
        return json_status_response(411, {"ok": False, "error": "Content-Length header is required."})
    byte_count = int(length_text)
    if byte_count <= 0:
        return json_status_response(400, {"ok": False, "error": "Dropped file payload is empty."})
    if byte_count > MAX_PROC_STAGE_BYTES:
        return json_status_response(413, {"ok": False, "error": f"Dropped file exceeds {MAX_PROC_STAGE_BYTES} byte limit."})
    if read_body is None:
        return json_status_response(400, {"ok": False, "error": "Request body reader is missing."})

    # Lazily create one private mode-700 staging folder per launcher session.
    with state.proc_staging_lock:
        if state.proc_staging_dir is None or not os.path.isdir(state.proc_staging_dir):
            stage_root = tempfile.mkdtemp(prefix="marvin_proc_inputs_")
            if os.name == "posix":
                try:
                    os.chmod(stage_root, 0o700)
                except OSError:
                    pass
            state.proc_staging_dir = os.path.realpath(stage_root)
        staging_root = state.proc_staging_dir

    # Place each staged upload in a unique subfolder so the exact original filename (and double extension) stays intact.
    sub_dir = os.path.join(staging_root, f"in_{secrets.token_hex(6)}")
    os.makedirs(sub_dir, exist_ok=True)
    if os.name == "posix":
        try:
            os.chmod(sub_dir, 0o700)
        except OSError:
            pass
    target_path = os.path.join(sub_dir, raw_name)
    written = 0
    try:
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        fd = os.open(target_path, flags, 0o600)
        try:
            remaining = byte_count
            while remaining > 0:
                chunk = read_body(min(CHUNK_SIZE_BYTES, remaining))
                if not chunk:
                    raise IOError("Connection closed before full dropped volume arrived.")
                view = memoryview(chunk)
                sent = 0
                while sent < len(chunk):
                    n = os.write(fd, view[sent:])
                    if n <= 0:
                        raise OSError("Short write while staging dropped volume.")
                    sent += n
                written += len(chunk)
                remaining -= len(chunk)
            os.fsync(fd)
            if os.name == "posix":
                os.fchmod(fd, 0o600)
        finally:
            os.close(fd)
    except (OSError, IOError) as exc:
        shutil.rmtree(sub_dir, ignore_errors=True)
        return json_status_response(500, {"ok": False, "error": f"Could not stage dropped file: {exc}"})

    real_staged = os.path.realpath(target_path)
    with state.proc_outputs_lock:
        state.proc_outputs_by_real_path[path_comparison_key(real_staged, state.wsl)] = real_staged

    return json_response({
        "ok": True,
        "path": real_staged,
        "name": raw_name,
        "bytes": written,
    })


def proc_browse_response(
    state: LauncherState,
    query: Dict[str, List[str]],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.6: answer GET /api/proc/browse?dir=...&kind=sif|checkpoint|dir&key=..."""
    raw_dir = first_query_value(query, "dir") or ""
    kind = (first_query_value(query, "kind") or "sif").strip().lower()
    if kind not in ("sif", "checkpoint", "dir"):
        kind = "sif"
    roots_list = proc_browse_allowed_roots(state)
    if not raw_dir.strip():
        return json_response({"ok": True, "dir": "", "parent": None, "roots": roots_list, "kind": kind, "entries": []})
    real_dir = resolve_folder_param(raw_dir, state.wsl)
    if real_dir is None or not os.path.isdir(real_dir):
        return json_status_response(404, {"ok": False, "error": "Folder does not exist."})
    if not proc_dir_is_allowed_for_browse(state, real_dir):
        return json_status_response(403, {"ok": False, "error": "Folder is outside allowed roots and tool directories."})
    parent_dir = os.path.dirname(real_dir)
    allowed_parent = parent_dir if (parent_dir != real_dir and proc_dir_is_allowed_for_browse(state, parent_dir)) else None
    wanted_exts = PROC_ALLOWED_SIF_EXTENSIONS if kind == "sif" else PROC_ALLOWED_CKPT_EXTENSIONS
    entries: List[Dict[str, Any]] = []
    try:
        names = sorted(os.listdir(real_dir), key=lambda item: item.lower())
    except OSError as exc:
        return json_status_response(403, {"ok": False, "error": f"Cannot read folder ({exc.strerror or exc})."})
    for entry_name in names:
        if entry_name.startswith("."):
            continue
        full_path = os.path.join(real_dir, entry_name)
        try:
            real_entry = os.path.realpath(full_path)
            if os.path.isdir(real_entry):
                if not proc_dir_is_allowed_for_browse(state, real_entry):
                    continue
                entries.append({"name": entry_name, "path": real_entry, "is_dir": True, "size": None, "matches": False})
            elif kind != "dir" and os.path.isfile(real_entry):
                if not proc_dir_is_allowed_for_browse(state, os.path.dirname(real_entry)):
                    continue
                matches = entry_name.lower().endswith(wanted_exts)
                if matches:
                    entries.append({
                        "name": entry_name,
                        "path": real_entry,
                        "is_dir": False,
                        "size": os.path.getsize(real_entry),
                        "matches": True,
                    })
        except OSError:
            continue
    entries.sort(key=lambda item: (0 if item["is_dir"] else 1, item["name"].lower()))
    return json_response({"ok": True, "dir": real_dir, "parent": allowed_parent, "roots": roots_list, "kind": kind, "entries": entries})


def proc_register_response(
    state: LauncherState,
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer POST /api/proc/register?key=... to link an existing local `.sif` or `.pt` checkpoint."""
    payload, err = read_json_post_body(lowered_headers, read_body)
    if err is not None or payload is None:
        return err or json_status_response(400, {"ok": False, "error": "Invalid JSON body."})
    tool_id = str(payload.get("tool_id", "")).strip().lower()
    if tool_id not in PROCESSING_TOOLS_BY_ID:
        return json_status_response(400, {"ok": False, "error": f"Unknown tool_id: {tool_id!r}."})
    sif_raw = str(payload.get("sif_path", "")).strip()
    ckpt_raw = str(payload.get("checkpoint_path", "")).strip()
    weights_raw = str(payload.get("weights_dir", "")).strip()
    if not sif_raw and not ckpt_raw and not weights_raw:
        return json_status_response(400, {"ok": False, "error": "Provide sif_path, checkpoint_path, or weights_dir."})

    config = load_user_tools_config()
    entry = dict(config["tools"].get(tool_id, {}))

    if sif_raw:
        real_sif = os.path.realpath(os.path.expanduser(sif_raw))
        if not os.path.isabs(os.path.expanduser(sif_raw)):
            return json_status_response(400, {"ok": False, "error": "sif_path must be an absolute path."})
        if not os.path.isfile(real_sif):
            return json_status_response(404, {"ok": False, "error": f"Container file not found: {real_sif}"})
        if not real_sif.lower().endswith(PROC_ALLOWED_SIF_EXTENSIONS):
            return json_status_response(400, {"ok": False, "error": "Container file must end with .sif or .simg."})
        if not proc_dir_is_allowed_for_browse(state, os.path.dirname(real_sif)):
            return json_status_response(
                403,
                {"ok": False, "error": "Container lies outside allowed roots/tools dirs. Use `marvin --register-tool` in the terminal."},
            )
        entry["sif_path"] = real_sif

    if ckpt_raw:
        real_ckpt = os.path.realpath(os.path.expanduser(ckpt_raw))
        if not os.path.isabs(os.path.expanduser(ckpt_raw)):
            return json_status_response(400, {"ok": False, "error": "checkpoint_path must be an absolute path."})
        if not os.path.isfile(real_ckpt):
            return json_status_response(404, {"ok": False, "error": f"Checkpoint file not found: {real_ckpt}"})
        if not real_ckpt.lower().endswith(PROC_ALLOWED_CKPT_EXTENSIONS):
            return json_status_response(400, {"ok": False, "error": "Checkpoint file must end with .pt, .pth, .ckpt, .onnx, or .h5."})
        if not proc_dir_is_allowed_for_browse(state, os.path.dirname(real_ckpt)):
            return json_status_response(403, {"ok": False, "error": "Checkpoint lies outside allowed roots/tools directories."})
        entry["default_checkpoint"] = real_ckpt

    if weights_raw:
        real_w = os.path.realpath(os.path.expanduser(weights_raw))
        if not os.path.isdir(real_w):
            return json_status_response(404, {"ok": False, "error": f"Weights folder not found: {real_w}"})
        if not proc_dir_is_allowed_for_browse(state, real_w):
            return json_status_response(403, {"ok": False, "error": "Weights folder lies outside allowed roots/tools directories."})
        entry["weights_dir"] = real_w

    config["tools"][tool_id] = entry
    save_tools_config(config)
    effective_config = load_tools_config()
    search_dirs = collect_tool_search_dirs(state.proc_tools_dirs, effective_config)
    updated = resolve_tool_descriptor(PROCESSING_TOOLS_BY_ID[tool_id], effective_config, search_dirs)
    return json_response({"ok": True, "tool": updated})


def proc_run_response(
    state: LauncherState,
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer POST /api/proc/run?key=... — validate paths/container/device and launch job."""
    payload, err = read_json_post_body(lowered_headers, read_body)
    if err is not None or payload is None:
        return err or json_status_response(400, {"ok": False, "error": "Invalid JSON body."})

    tool_id = str(payload.get("tool_id", "")).strip().lower()
    if tool_id not in PROCESSING_TOOLS_BY_ID:
        return json_status_response(400, {"ok": False, "error": f"Unknown tool: {tool_id!r}."})
    tool_spec = PROCESSING_TOOLS_BY_ID[tool_id]

    runtime = detect_container_runtime()
    if not runtime["available"]:
        return json_status_response(
            400,
            {"ok": False, "error": "Neither Apptainer nor Singularity was found on PATH. Install Apptainer to run containers locally."},
        )

    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(state.proc_tools_dirs, config)
    sif_path, _ = discover_sif_for_tool(tool_spec, config, search_dirs)
    if sif_path is None:
        return json_status_response(
            400,
            {
                "ok": False,
                "error": (
                    f"{tool_spec['name']} container (.sif) is not installed locally. "
                    f"Run `marvin --download-tools {tool_id}` or `marvin --register-tool {tool_id} /path/to/file.sif` in your terminal."
                ),
            },
        )

    # Validate input file against the launcher's existing strict allowlist.
    input_raw = str(payload.get("input_path", "")).strip()
    verdict, resolved_in = state.check_requested_path(input_raw)
    if verdict == "outside":
        return json_status_response(403, {"ok": False, "error": "Input path is outside opened files and allowed --root folders."})
    if verdict != "allowed" or resolved_in is None:
        return json_status_response(404, {"ok": False, "error": f"Input file not found or unreadable ({verdict})."})
    input_real = resolved_in.real_path
    if not input_real.lower().endswith(PROC_ALLOWED_VOLUME_EXTENSIONS):
        return json_status_response(400, {"ok": False, "error": "Input file must be a MINC, NIfTI, or MGH/MGZ volume."})

    # Validate output directory and output filename.
    out_dir_raw = str(payload.get("output_dir", "")).strip() or os.path.dirname(input_real)
    real_out_dir = resolve_folder_param(out_dir_raw, state.wsl)
    if real_out_dir is None:
        return json_status_response(400, {"ok": False, "error": f"Output folder must be a valid absolute path (got {out_dir_raw!r})."})
    if not os.path.isdir(real_out_dir):
        return json_status_response(
            404,
            {"ok": False, "error": f"Output folder does not exist: {real_out_dir}. Create it first or click Browse… to choose an existing folder."},
        )
    if state.strict_roots and not save_folder_is_allowed(state, real_out_dir):
        return json_status_response(403, {"ok": False, "error": "Output folder is outside opened files and allowed --root folders (--strict-roots is active)."})
    if not os.access(real_out_dir, os.W_OK | os.X_OK):
        return json_status_response(403, {"ok": False, "error": f"Output folder is not writable: {real_out_dir}"})

    out_name_raw = str(payload.get("output_name", "")).strip()
    name_err = validate_proc_output_filename(out_name_raw)
    if name_err is not None:
        return json_status_response(400, {"ok": False, "error": name_err})
    output_real = os.path.join(real_out_dir, out_name_raw)
    overwrite = bool(payload.get("overwrite", False))
    if os.path.exists(output_real) and not overwrite:
        return json_status_response(
            409,
            {"ok": False, "error": f"Output file already exists: {output_real}. Enable Overwrite or pick a new filename."},
        )
    if os.path.realpath(output_real) == os.path.realpath(input_real):
        return json_status_response(400, {"ok": False, "error": "Refusing to overwrite the raw input file in place."})
    # For multi-output tools (e.g. microSAM_neun writing both _raw and _ais), enforce the overwrite guard on companion outputs too.
    if tool_id == "microsam_neun":
        raw_companion = derive_microsam_neun_raw_path(output_real)
        if os.path.exists(raw_companion) and not overwrite:
            return json_status_response(
                409,
                {"ok": False, "error": f"Companion raw ensemble file already exists: {raw_companion}. Enable Overwrite or pick a new filename."},
            )
        if os.path.realpath(raw_companion) == os.path.realpath(input_real):
            return json_status_response(400, {"ok": False, "error": "Refusing to overwrite the raw input file in place."})

    # Resolve GPU choice: default to GPU if available, fall back gracefully to CPU if no GPU exists.
    gpus = detect_nvidia_gpus()
    requested_gpu = payload.get("use_gpu", True)
    use_gpu = bool(requested_gpu) and len(gpus) > 0

    params = payload.get("params", {})
    if not isinstance(params, dict):
        return json_status_response(400, {"ok": False, "error": "params must be a JSON object."})

    # Pre-validate tool parameters synchronously so bad arguments fail immediately with HTTP 400.
    # Pass `dry_run=True` so validation never creates stray subdirectories or copies inside `real_out_dir`.
    try:
        preview_work = real_out_dir
        build_tool_container_command(
            tool_spec=tool_spec,
            runtime=runtime,
            sif_path=sif_path,
            input_path=input_real,
            output_path=output_real,
            work_dir=preview_work,
            params=params,
            use_gpu=use_gpu,
            overwrite=overwrite,
            dry_run=True,
        )
    except ValueError as val_err:
        return json_status_response(400, {"ok": False, "error": str(val_err)})

    manager = get_processing_manager(state)
    try:
        job = manager.start_job(
            tool_spec=tool_spec,
            runtime=runtime,
            sif_path=sif_path,
            input_path=input_real,
            output_path=output_real,
            use_gpu=use_gpu,
            overwrite=overwrite,
            params=params,
        )
    except RuntimeError as busy_err:
        return json_status_response(409, {"ok": False, "error": str(busy_err)})

    return json_response({"ok": True, "job": job.snapshot(0)})


def proc_job_response(state: LauncherState, query: Dict[str, List[str]]) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer GET /api/proc/job?id=<job_id>&offset=<n>&key=..."""
    job_id = (first_query_value(query, "id") or "").strip()
    offset_raw = (first_query_value(query, "offset") or "0").strip()
    offset = int(offset_raw) if is_ascii_decimal(offset_raw) else 0
    manager = get_processing_manager(state)
    job = manager.get_job(job_id) if job_id else manager.get_active_job()
    if job is None:
        return json_status_response(404, {"ok": False, "error": "Processing job not found."})
    return json_response(job.snapshot(offset))


def proc_output_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """MARVIN 1.6: answer GET /api/proc/output?id=<job_id>&key=... by streaming a finished job's output file.

    Why a dedicated `/api/proc/output` route exists in addition to `/api/stat` + `/api/path`:
      1. Saves one HTTP round-trip when auto-opening a completed processing volume in MARVIN.
      2. Avoids `/api/stat?...`, which popular browser privacy extensions (uBlock Origin Lite / EasyPrivacy)
         block as a suspected analytics endpoint (`ERR_BLOCKED_BY_CLIENT`), preventing false "launcher
         disconnected" banners immediately after a container finishes.

    Parameters:
        state:           active `LauncherState` carrying `proc_manager`.
        query:           parsed URL query dict (`id` = job_id).
        lowered_headers: lower-case HTTP request headers (checked for optional `Range`).
    Returns:
        `(status, header_list, body_iterable)` streaming the completed output file (200/206),
        or a JSON error (404 unknown job / missing file, 409 job not finished yet).
    """
    # Extract the requested `id` and optional `index` (default 0) query parameters.
    job_id = (first_query_value(query, "id") or "").strip()
    index_raw = (first_query_value(query, "index") or "").strip()
    output_index: Optional[int] = None
    if index_raw != "":
        if not is_ascii_decimal(index_raw):
            return json_status_response(400, {"ok": False, "error": "Output index must be a non-negative integer."})
        output_index = int(index_raw)
    # Look up the job in the launcher's thread-safe `ProcessingManager`.
    manager = get_processing_manager(state)
    job = manager.get_job(job_id) if job_id else manager.get_latest_job()
    if job is None:
        return json_status_response(404, {"ok": False, "error": "Processing job not found."})
    # Read status and verified output list under the job's lock so we never observe a half-finished write.
    with job.lock:
        status_now = job.status
        outputs_list = [dict(item) for item in job.outputs]
        primary_path = job.output_path
    if status_now != "done":
        return json_status_response(409, {"ok": False, "error": f"Processing job is not finished yet (status: {status_now})."})
    # Select `outputs[output_index]` when `?index=k` is passed, else primary `job.output_path` for backward compatibility.
    if output_index is not None:
        if output_index >= len(outputs_list):
            return json_status_response(404, {"ok": False, "error": f"Output index {output_index} out of range."})
        output_path = str(outputs_list[output_index].get("path") or "")
    else:
        output_path = primary_path
    # Resolve symlinks and confirm the output file still exists on disk before streaming.
    real_output = os.path.realpath(output_path)
    if not os.path.isfile(real_output):
        return json_status_response(404, {"ok": False, "error": "Output volume is no longer present on disk."})
    # Stream the file in 1 MiB chunks (`file_response` supports optional HTTP byte Range requests).
    # DEBUG CHECK: returns HTTP 200 with Content-Length matching `os.path.getsize(real_output)`.
    return file_response(real_output, "application/octet-stream", os.path.basename(real_output), lowered_headers.get("range"))


def proc_cancel_response(
    state: LauncherState,
    query: Dict[str, List[str]],
    lowered_headers: Dict[str, str],
    read_body: Optional[Callable[[int], bytes]],
) -> Tuple[int, List[Tuple[str, str]], List[bytes]]:
    """MARVIN 1.6: answer POST /api/proc/cancel?id=<job_id>&key=..."""
    job_id = (first_query_value(query, "id") or "").strip()
    if not job_id:
        payload, _ = read_json_post_body(lowered_headers, read_body)
        if isinstance(payload, dict):
            job_id = str(payload.get("job_id", "")).strip()
    manager = get_processing_manager(state)
    ok, message = manager.cancel_job(job_id)
    if not ok:
        return json_status_response(404 if "Unknown" in message else 409, {"ok": False, "error": message})
    return json_response({"ok": True, "job_id": job_id, "message": message})


def list_tools_command(extra_dirs: Optional[List[str]] = None, output_stream=None) -> int:
    """CLI `marvin --list-tools`: print every tool, its license, citation DOI, size, and local availability."""
    out = output_stream or sys.stdout
    runtime = detect_container_runtime()
    gpus = detect_nvidia_gpus()
    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(extra_dirs, config)
    print(f"MARVIN {MARVIN_VERSION} — Processing Tools (on-demand local containers; nothing is downloaded automatically)", file=out)
    print(f"  Container runtime : {runtime['version'] if runtime['available'] else 'NOT FOUND (install Apptainer or Singularity)'}", file=out)
    if gpus:
        gpu_desc = ", ".join(f"{g['name']} ({g['memory_free_mib']}/{g['memory_total_mib']} MiB free)" for g in gpus)
    else:
        gpu_desc = "none detected (CPU fallback)"
    print(f"  GPU               : {gpu_desc}", file=out)
    print(f"  Config file       : {tools_config_path()}", file=out)
    if config.get("site_config_active"):
        print(f"  Site config       : {config['site_config_active']} (shared read-only lab routing)", file=out)
    print(f"  Search folders    : {', '.join(search_dirs) if search_dirs else '(none yet; cache: ' + tools_cache_dir() + ')'}", file=out)
    print("", file=out)
    for spec in PROCESSING_TOOLS_CATALOG:
        info = resolve_tool_descriptor(spec, config, search_dirs)
        status_str = f"READY  ({info['sif_path']})" if info["available"] else "NOT INSTALLED"
        doi = info["citations"][0]["doi"] if info.get("citations") else ""
        print(f"  [{info['id']:<14}] {info['name']} — {info['category']} ({info['modality']}) [{info['estimated_gb']}]", file=out)
        print(f"      Status  : {status_str}", file=out)
        if info.get("weights_dir"):
            print(f"      Weights : {info['weights_dir']}", file=out)
        if info.get("configured_checkpoints"):
            print(f"      Folds   : {len(info['configured_checkpoints'])} local checkpoint(s) configured", file=out)
        print(f"      License : {info['license']}", file=out)
        if info.get("repo_url"):
            print(f"      GitHub  : {info['repo_url']}", file=out)
        if doi:
            all_dois = ", ".join(c["doi"] for c in info.get("citations", []) if c.get("doi"))
            print(f"      Cite    : {all_dois or doi}", file=out)
        if not info["available"]:
            print(f"      Install : {info['download_command']}   OR   {info['register_command']}", file=out)
    if not config.get("site_config_active"):
        discovered = discover_shared_site_configs()
        if discovered:
            best = discovered[0]
            print("", file=out)
            print(
                f"  Shared lab containers detected on this workstation "
                f"(owner {best['owner']}:{best['group']}, {best['ready_count']}/{best['total_count']} tools ready):",
                file=out,
            )
            print(f"    marvin --set-site-config {best['path']}", file=out)
    return EXIT_OK


def set_site_config_command(
    site_path_text: str,
    wsl: bool,
    working_folder: str,
    output_stream=None,
    error_stream=None,
) -> int:
    """CLI `marvin --set-site-config FILE`: point `~/.config/marvin/tools.json` at a shared lab `site_tools.json`."""
    out = output_stream or sys.stdout
    err = error_stream or sys.stderr
    raw = site_path_text.strip()
    user_cfg = load_user_tools_config()
    if raw == "" or raw.lower() in ("none", "clear", "off"):
        user_cfg["site_config"] = ""
        user_cfg["site_config_source"] = ""
        user_cfg["site_config_declined"] = ["*"]
        saved = save_tools_config(user_cfg)
        print(f"marvin: cleared shared site_config in {saved}", file=out)
        return EXIT_OK
    resolved = resolve_path_text(raw, working_folder, wsl)
    if resolved is None or not os.path.isfile(resolved.real_path):
        print(f"marvin: site config file not found: {site_path_text}", file=err)
        return EXIT_INPUT_PROBLEM
    try:
        with open(resolved.real_path, mode="r", encoding="utf-8") as fh:
            parsed = json.load(fh)
    except (OSError, ValueError) as exc:
        print(f"marvin: site config is not readable JSON ({exc}): {resolved.real_path}", file=err)
        return EXIT_INPUT_PROBLEM
    if not isinstance(parsed, dict):
        print(f"marvin: site config JSON must be an object: {resolved.real_path}", file=err)
        return EXIT_INPUT_PROBLEM
    # Follow a single-hop pointer file (`{"site_config": "/shared/marvin_containers/site_tools.json"}`) cleanly,
    # keeping `site_config_source` so future `marvin --update` runs automatically follow any updated pointer.
    target_path = resolved.real_path
    pointer = str(parsed.get("site_config", "")).strip() if isinstance(parsed.get("site_config", ""), str) else ""
    if pointer:
        ptr_real = os.path.realpath(os.path.expanduser(pointer))
        if not os.path.isfile(ptr_real):
            print(f"marvin: pointed site config file not found: {ptr_real}", file=err)
            return EXIT_INPUT_PROBLEM
        target_path = ptr_real
        user_cfg["site_config_source"] = resolved.real_path
    else:
        user_cfg["site_config_source"] = ""
    user_cfg["site_config"] = target_path
    user_cfg["site_config_declined"] = []
    saved = save_tools_config(user_cfg)
    effective = load_tools_config()
    sdirs = collect_tool_search_dirs([], effective)
    ready_count = sum(1 for spec in PROCESSING_TOOLS_CATALOG if resolve_tool_descriptor(spec, effective, sdirs)["available"])
    print(f"marvin: linked shared site_config -> {target_path}", file=out)
    print(f"marvin: saved in {saved} ({ready_count}/{len(PROCESSING_TOOLS_CATALOG)} tools ready)", file=out)
    return EXIT_OK


def register_tool_command(
    tool_id: str,
    sif_path_text: str,
    wsl: bool,
    working_folder: str,
    output_stream=None,
    error_stream=None,
) -> int:
    """CLI `marvin --register-tool TOOL_ID SIF_PATH`: link an existing local `.sif` in `~/.config/marvin/tools.json`."""
    out = output_stream or sys.stdout
    err = error_stream or sys.stderr
    tid = tool_id.strip().lower()
    if tid not in PROCESSING_TOOLS_BY_ID:
        valid = ", ".join(t["id"] for t in PROCESSING_TOOLS_CATALOG)
        print(f"marvin: unknown tool {tool_id!r}. Available tool IDs: {valid}", file=err)
        return EXIT_INPUT_PROBLEM
    resolved = resolve_path_text(sif_path_text, working_folder, wsl)
    if resolved is None or not os.path.isfile(resolved.real_path):
        print(f"marvin: container file not found: {sif_path_text}", file=err)
        return EXIT_INPUT_PROBLEM
    if not resolved.real_path.lower().endswith(PROC_ALLOWED_SIF_EXTENSIONS):
        print(f"marvin: container file must end with .sif or .simg: {resolved.real_path}", file=err)
        return EXIT_INPUT_PROBLEM
    config = load_user_tools_config()
    entry = dict(config["tools"].get(tid, {}))
    entry["sif_path"] = resolved.real_path
    config["tools"][tid] = entry
    parent_dir = os.path.dirname(resolved.real_path)
    if parent_dir and parent_dir not in config["search_dirs"]:
        config["search_dirs"].append(parent_dir)
    saved_path = save_tools_config(config)
    print(f"marvin: registered {PROCESSING_TOOLS_BY_ID[tid]['name']} -> {resolved.real_path}", file=out)
    print(f"marvin: saved in {saved_path}", file=out)
    return EXIT_OK


def _stream_download_verified(
    url: str,
    dest_path: str,
    expected_sha256: str = "",
    expected_md5: str = "",
    output_stream=None,
) -> Tuple[int, str]:
    """Stream an HTTPS file (e.g. Zenodo API content URL) to `dest_path` atomically with optional hash check.

    Writes to `<dest_path>.part` in 1 MiB chunks, checks SHA-256 or MD5 when provided, and moves it
    into place via `os.replace` only after full verification succeeds.
    """
    out = output_stream or sys.stdout
    if not url.lower().startswith("https://"):
        raise ValueError(f"Refusing non-HTTPS download URL: {url!r}")
    parent = os.path.dirname(os.path.abspath(dest_path))
    os.makedirs(parent, exist_ok=True)
    part_path = f"{dest_path}.part.{os.getpid()}"
    hasher_sha = hashlib.sha256()
    hasher_md5 = hashlib.md5()
    downloaded = 0
    req = urllib.request.Request(url, headers={"User-Agent": f"MARVIN/{MARVIN_VERSION}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp, open(part_path, mode="wb") as fh:
            total_hdr = resp.headers.get("Content-Length", "").strip()
            total_bytes = int(total_hdr) if total_hdr.isdigit() else 0
            last_report = 0.0
            while True:
                chunk = resp.read(CHUNK_SIZE_BYTES)
                if not chunk:
                    break
                fh.write(chunk)
                hasher_sha.update(chunk)
                hasher_md5.update(chunk)
                downloaded += len(chunk)
                now = time.monotonic()
                if now - last_report >= 3.0:
                    last_report = now
                    if total_bytes > 0:
                        pct = 100.0 * downloaded / total_bytes
                        print(f"  ... {downloaded / 1e6:.1f} / {total_bytes / 1e6:.1f} MB ({pct:.1f}%)", file=out, flush=True)
                    else:
                        print(f"  ... {downloaded / 1e6:.1f} MB", file=out, flush=True)
            fh.flush()
            os.fsync(fh.fileno())
        got_sha = hasher_sha.hexdigest()
        got_md5 = hasher_md5.hexdigest()
        if expected_sha256 and not hmac.compare_digest(got_sha, expected_sha256.lower()):
            raise RuntimeError(f"SHA-256 mismatch for {os.path.basename(dest_path)}: got {got_sha}, expected {expected_sha256}")
        if expected_md5 and not hmac.compare_digest(got_md5, expected_md5.lower()):
            raise RuntimeError(f"MD5 mismatch for {os.path.basename(dest_path)}: got {got_md5}, expected {expected_md5}")
        os.replace(part_path, dest_path)
        return downloaded, got_sha
    except Exception:
        if os.path.isfile(part_path):
            try:
                os.remove(part_path)
            except OSError:
                pass
        raise


def _safe_extract_zip(zip_path: str, dest_dir: str) -> None:
    """Safely unpack `zip_path` inside `dest_dir`, refusing path traversal (`..` or absolute targets)."""
    import zipfile
    real_dest = os.path.realpath(dest_dir)
    os.makedirs(real_dest, exist_ok=True)
    with zipfile.ZipFile(zip_path, mode="r") as zf:
        for member in zf.infolist():
            member_name = member.filename
            if member_name.startswith("/") or member_name.startswith("\\") or ".." in pathlib.PurePosixPath(member_name).parts:
                raise RuntimeError(f"Refusing unsafe path inside archive: {member_name!r}")
            target = os.path.realpath(os.path.join(real_dest, member_name))
            if target != real_dest and not target.startswith(real_dest + os.sep):
                raise RuntimeError(f"Refusing zip member escaping destination folder: {member_name!r}")
        zf.extractall(real_dest)


def download_tools_command(
    requested_ids: List[str],
    extra_dirs: Optional[List[str]] = None,
    dry_run: bool = False,
    overwrite: bool = False,
    input_stream=None,
    output_stream=None,
    error_stream=None,
) -> int:
    """CLI `marvin --download-tools [TOOL ...]`: explicit, manual on-demand download with yes/no confirmation."""
    inp = input_stream or sys.stdin
    out = output_stream or sys.stdout
    err = error_stream or sys.stderr
    config = load_tools_config()
    search_dirs = collect_tool_search_dirs(extra_dirs, config)
    target_dir = os.path.realpath(os.path.expanduser(extra_dirs[0])) if extra_dirs else tools_cache_dir()
    runtime = detect_container_runtime()

    # If no tool IDs were given, offer a plain numbered checklist in the terminal.
    raw_tokens: List[str] = [t.strip().lower() for t in requested_ids if t.strip()]
    selected_ids: List[str] = []
    if not raw_tokens:
        print("MARVIN Processing Tools — choose which tools to download/prepare (manual, on-demand):", file=out)
        if config.get("site_config_active"):
            print(f"  Active shared site_config: {config['site_config_active']}", file=out)
        for idx, spec in enumerate(PROCESSING_TOOLS_CATALOG, start=1):
            info = resolve_tool_descriptor(spec, config, search_dirs)
            state_tag = f"ready ({info['sif_source']})" if info["available"] else "not installed"
            dl_kind = spec["download_spec"]["kind"]
            print(f"  {idx}. {spec['id']:<14} {spec['name']:<22} [{spec['estimated_gb']}, {dl_kind}, {state_tag}]", file=out)
        if dry_run:
            print("marvin: dry run — specify tool names (e.g. `marvin --download-tools gouhfi fastsurfervinn --dry-run`).", file=out)
            return EXIT_OK
        print("Enter numbers, tool IDs, or 'all' separated by spaces (or press Enter to cancel): ", end="", flush=True, file=out)
        answer = inp.readline().strip()
        if not answer:
            print("marvin: cancelled; nothing downloaded.", file=out)
            return EXIT_OK
        for token in answer.split():
            if token.isdigit():
                num = int(token)
                if 1 <= num <= len(PROCESSING_TOOLS_CATALOG):
                    raw_tokens.append(PROCESSING_TOOLS_CATALOG[num - 1]["id"])
                else:
                    print(f"marvin: invalid selection number: {token}", file=err)
                    return EXIT_INPUT_PROBLEM
            else:
                raw_tokens.append(token.lower())

    # Expand 'all' to every tool that has a public downloadable source (docker or https_sif).
    for token in raw_tokens:
        if token == "all":
            for spec in PROCESSING_TOOLS_CATALOG:
                dl_spec = spec["download_spec"]
                if dl_spec.get("kind") in ("docker", "https_sif") and dl_spec.get("uri"):
                    if spec["id"] not in selected_ids:
                        selected_ids.append(spec["id"])
        else:
            if token not in selected_ids:
                selected_ids.append(token)

    # Validate all requested tool IDs up front before prompting or running anything.
    for tid in selected_ids:
        if tid not in PROCESSING_TOOLS_BY_ID:
            valid = ", ".join(t["id"] for t in PROCESSING_TOOLS_CATALOG)
            print(f"marvin: unknown tool {tid!r}. Valid IDs: {valid}, all", file=err)
            return EXIT_INPUT_PROBLEM

    # Build the explicit action plan, respecting already-available shared/local containers unless --overwrite is passed.
    plan_items: List[Dict[str, Any]] = []
    for tid in selected_ids:
        spec = PROCESSING_TOOLS_BY_ID[tid]
        dl = spec["download_spec"]
        info = resolve_tool_descriptor(spec, config, search_dirs)
        dest_path = os.path.join(target_dir, dl["target_filename"])
        has_weight_dl = bool(dl.get("weights_downloads") or dl.get("weights_download_url"))
        needs_sif = bool(dl.get("kind") in ("docker", "https_sif") and dl.get("uri")) and (overwrite or not info["available"])
        needs_weights = has_weight_dl and (overwrite or not info.get("weights_dir"))
        plan_items.append({
            "spec": spec,
            "dl": dl,
            "info": info,
            "dest_path": dest_path,
            "needs_sif": needs_sif,
            "needs_weights": needs_weights,
        })

    print(f"Destination folder: {target_dir}", file=out)
    if config.get("site_config_active"):
        print(f"Active site_config: {config['site_config_active']}", file=out)
    for item in plan_items:
        spec = item["spec"]
        dl = item["dl"]
        info = item["info"]
        print(f"\n- {spec['name']} ({spec['id']}):", file=out)
        print(f"    License : {spec['license']}", file=out)
        if spec.get("citations"):
            print(f"    Cite    : {spec['citations'][0]['text']}", file=out)
        if info["available"] and not overwrite:
            print(f"    Status  : READY via {info['sif_path']} (no container download needed; pass --overwrite for a personal copy)", file=out)
        else:
            print(f"    Target  : {item['dest_path']}", file=out)
            if dl["kind"] == "docker" and dl.get("uri"):
                rt_cmd = runtime["path"] if runtime["available"] else "apptainer"
                print(f"    Command : {rt_cmd} pull {item['dest_path']} {dl['uri']}", file=out)
            elif dl["kind"] == "https_sif" and dl.get("uri"):
                sha_note = f" (SHA-256 verified: {dl['sha256'][:12]}...)" if dl.get("sha256") else ""
                print(f"    Source  : {dl['uri']}{sha_note}", file=out)
            else:
                print(f"    Action  : {dl['notes']}", file=out)
        if dl.get("weights_downloads") or dl.get("weights_download_url"):
            if info.get("weights_dir") and not overwrite:
                print(f"    Weights : READY via {info['weights_dir']}", file=out)
            else:
                print(f"    Weights : {dl.get('weights_info') or dl.get('weights_download_url')}", file=out)

    actionable = [item for item in plan_items if item["needs_sif"] or item["needs_weights"]]
    if dry_run:
        print("\nmarvin: dry run — nothing downloaded or modified.", file=out)
        return EXIT_OK
    if not actionable:
        all_ready = all(item["info"]["available"] for item in plan_items)
        if all_ready:
            print("\nmarvin: selected tool(s) are already ready locally or via your shared site folder.", file=out)
        else:
            print("\nmarvin: selected tool(s) use local .sif registration or local recipe builds (instructions shown above).", file=out)
        return EXIT_OK

    needs_docker_pull = any(item["needs_sif"] and item["dl"]["kind"] == "docker" for item in actionable)
    if needs_docker_pull and (not runtime["available"] or runtime["kind"] == "mock"):
        print("\nmarvin: Apptainer or Singularity is required on PATH to pull Docker containers.", file=err)
        return EXIT_INPUT_PROBLEM

    print("\nProceed with downloading the item(s) listed above from their official sources? Answer yes/no: ", end="", flush=True, file=out)
    confirm = inp.readline().strip().lower()
    if confirm not in ("y", "yes"):
        print("marvin: cancelled; nothing downloaded.", file=out)
        return EXIT_OK

    os.makedirs(target_dir, exist_ok=True)
    user_cfg = load_user_tools_config()
    clean_pull_env = dict(os.environ)
    clean_pull_env.pop("SINGULARITY_BINDPATH", None)
    clean_pull_env.pop("APPTAINER_BINDPATH", None)

    for item in actionable:
        spec = item["spec"]
        dl = item["dl"]
        dest_path = item["dest_path"]
        entry = dict(user_cfg["tools"].get(spec["id"], {}))

        if item["needs_sif"]:
            if os.path.isfile(dest_path) and not overwrite:
                print(f"marvin: already present, skipping: {dest_path}", file=out)
            elif dl["kind"] == "docker":
                cmd = [runtime["path"], "pull"]
                if overwrite:
                    cmd.append("--force")
                cmd.extend([dest_path, dl["uri"]])
                print(f"marvin: running {' '.join(cmd)}", file=out, flush=True)
                res = subprocess.run(cmd, env=clean_pull_env, check=False)
                if res.returncode != 0 or not os.path.isfile(dest_path):
                    print(f"marvin: pull failed for {spec['name']} (exit {res.returncode}).", file=err)
                    return EXIT_INPUT_PROBLEM
            elif dl["kind"] == "https_sif":
                print(f"marvin: downloading {spec['name']} from {dl['uri']} ...", file=out, flush=True)
                try:
                    _stream_download_verified(
                        dl["uri"],
                        dest_path,
                        expected_sha256=str(dl.get("sha256", "")),
                        expected_md5=str(dl.get("md5", "")),
                        output_stream=out,
                    )
                except Exception as dl_err:
                    print(f"marvin: download failed for {spec['name']}: {dl_err}", file=err)
                    return EXIT_INPUT_PROBLEM
            entry["sif_path"] = os.path.realpath(dest_path)
            if target_dir not in user_cfg["search_dirs"]:
                user_cfg["search_dirs"].append(target_dir)
            print(f"marvin: installed {spec['name']} -> {dest_path}", file=out, flush=True)

        if item["needs_weights"] and (dl.get("weights_downloads") or dl.get("weights_download_url")):
            subdir = str(dl.get("weights_subdir") or spec["id"])
            w_dest_dir = os.path.join(weights_cache_dir(), subdir)
            w_entries = list(dl.get("weights_downloads") or [])
            if not w_entries and dl.get("weights_download_url"):
                w_entries.append({
                    "url": dl["weights_download_url"],
                    "filename": str(dl.get("weights_filename") or f"{spec['id']}_weights.zip"),
                    "sha256": str(dl.get("weights_sha256", "")),
                    "md5": str(dl.get("weights_md5", "")),
                })
            try:
                for w_item in w_entries:
                    w_url = str(w_item["url"])
                    w_filename = str(w_item.get("filename") or os.path.basename(w_url.split("?")[0]))
                    w_archive = os.path.join(w_dest_dir, w_filename)
                    print(f"marvin: downloading weights ({w_filename}) for {spec['name']} from {w_url} ...", file=out, flush=True)
                    _stream_download_verified(
                        w_url,
                        w_archive,
                        expected_sha256=str(w_item.get("sha256", "")),
                        expected_md5=str(w_item.get("md5", "")),
                        output_stream=out,
                    )
                    if w_archive.lower().endswith(".zip"):
                        print(f"marvin: unpacking {w_filename} into {w_dest_dir} ...", file=out, flush=True)
                        _safe_extract_zip(w_archive, w_dest_dir)
                        try:
                            os.remove(w_archive)
                        except OSError:
                            pass
                # Resolve `trained_model` subfolder only if datasets sit one level deeper inside it.
                resolved_w_dir = w_dest_dir
                nested_tm = os.path.join(w_dest_dir, "trained_model")
                if os.path.isdir(nested_tm) and not os.path.isdir(os.path.join(w_dest_dir, "Dataset020_gouhfi_2p0n2")):
                    resolved_w_dir = nested_tm
                entry["weights_dir"] = os.path.realpath(resolved_w_dir)
                print(f"marvin: installed {spec['name']} weights -> {entry['weights_dir']}", file=out, flush=True)
            except Exception as w_err:
                print(f"marvin: weights download failed for {spec['name']}: {w_err}", file=err)
                return EXIT_INPUT_PROBLEM

        user_cfg["tools"][spec["id"]] = entry
        save_tools_config(user_cfg)
    return EXIT_OK


def respond(state: LauncherState, method: str, raw_path: str, headers,
            read_body: Optional[Callable[[int], bytes]] = None) -> Tuple[int, List[Tuple[str, str]], Iterable[bytes]]:
    """Answer one request.

    Parameters
        state:     the LauncherState.
        method:    the HTTP method, e.g. "GET".
        raw_path:  the request target as sent, e.g. "/api/file?i=0&key=...".
        headers:   the request headers (dict or http.server header object).
        read_body: MARVIN 1.1+, for POST /api/png and POST /api/save: a function that reads exactly n
                   bytes of the request body and returns them. Called only after every check has passed.
    Returns
        (status, header_list, body_iterable): header_list = [(name, value), ...]; body_iterable yields
        bytes and may have a close() method (FileChunks), which the caller must call when done.
    Order of the checks: method (405), Host (403), target form (400), key (403), route (404), then the
    route's own answer. See ROUTES in the module docstring.
    """
    # 1. The method. GET for every route. POST is accepted only on /api/png (with --png), /api/save
    # (when allow_save is enabled), /api/history_*, and /api/proc/* (MARVIN 1.6, when allow_processing is
    # enabled); POST on any other route (such as /api/list) still returns 405 Allow: GET.
    png_post_possible = state.png_target is not None
    save_post_possible = bool(getattr(state, "allow_save", False))
    proc_possible = bool(getattr(state, "allow_processing", False))
    post_is_possible = png_post_possible or save_post_possible or proc_possible
    if method == "POST" and post_is_possible:
        pass
    elif method != "GET":
        # The methods this server answers.
        allowed_methods = "GET, POST" if post_is_possible else "GET"
        return text_response(405, "Method not allowed: this server answers only GET"
                                  + (" (and POST for /api/png, /api/save, /api/history_*, or /api/proc/*)." if post_is_possible else "."),
                             [("Allow", allowed_methods)])
    # The headers with lower-case names.
    lowered_headers = lowercase_header_mapping(headers)
    # 2. The Host header. `assert` stops with an error when the condition is false: a state without a
    # real port would refuse every request, which is a programming error, not a user error.
    assert state.port > 0, "LauncherState.port must be the listening port"
    # Refuse any other Host.
    if not host_is_allowed(lowered_headers.get("host"), state.port):
        return text_response(403, f"Forbidden: use the address http://127.0.0.1:{state.port}/ "
                                  f"(or localhost:{state.port}).")
    # 3. Only "origin-form" targets ("/path?query"); absolute addresses ("http://...") are refused.
    if not raw_path.startswith("/"):
        return text_response(400, "Bad request target.")
    # Split "/api/stat?p=...&key=..." into the route "/api/stat" and the query "p=...&key=...".
    # `.partition("?")` splits at the first "?"; the route is compared exactly, never decoded.
    route_path, _, query_text = raw_path.partition("?")
    # `parse_qs` decodes %XX escapes (as UTF-8) and "+" (as a space); keep_blank_values=True keeps
    # "?p=" as an empty value instead of dropping it.
    query = urllib.parse.parse_qs(query_text, keep_blank_values=True)
    # 4. The key: "launcher" for the page (the address the person opens) ...
    if route_path == "/":
        key_parameter_name = "launcher"
    # ... and "key" for the API (and every unknown route).
    else:
        key_parameter_name = "key"
    # Wrong or missing key: 403, before anything else is revealed.
    if not key_is_correct(first_query_value(query, key_parameter_name), state.key):
        return text_response(403, "Forbidden: wrong or missing key.")
    # MARVIN 1.1: POST /api/png, the picture.
    if route_path == "/api/png":
        if method != "POST" or not png_post_possible:
            return text_response(405, "Method not allowed: /api/png takes POST (with --png only).",
                                 [("Allow", "POST")] if png_post_possible else [("Allow", "GET")])
        return picture_response(state, lowered_headers, read_body)
    # MARVIN 1.2: POST /api/save, write a calculated volume into an opened file's folder or --root.
    if route_path == "/api/save":
        if method != "POST" or not save_post_possible:
            return text_response(405, "Method not allowed: /api/save takes POST.",
                                 [("Allow", "POST")] if save_post_possible else [("Allow", "GET")])
        return save_volume_response(state, query, lowered_headers, read_body)
    # MARVIN 1.4: POST /api/history_probe and POST /api/history_write for verified disk-backed history.
    if route_path == "/api/history_probe":
        if method != "POST" or not save_post_possible:
            return text_response(405, "Method not allowed: /api/history_probe takes POST.",
                                 [("Allow", "POST")] if save_post_possible else [("Allow", "GET")])
        return history_probe_response(state, query)
    if route_path == "/api/history_write":
        if method != "POST" or not save_post_possible:
            return text_response(405, "Method not allowed: /api/history_write takes POST.",
                                 [("Allow", "POST")] if save_post_possible else [("Allow", "GET")])
        return history_write_response(state, query, lowered_headers, read_body)
    # MARVIN 1.6: POST routes for Processing Tools (/api/proc/run, /api/proc/register, /api/proc/cancel, /api/proc/stage_input).
    if route_path in ("/api/proc/run", "/api/proc/register", "/api/proc/cancel", "/api/proc/stage_input"):
        if not proc_possible:
            return text_response(403, "Forbidden: Processing Tools API is disabled on this launcher.")
        if method != "POST":
            return text_response(405, f"Method not allowed: {route_path} takes POST.", [("Allow", "POST")])
        if route_path == "/api/proc/run":
            return proc_run_response(state, lowered_headers, read_body)
        if route_path == "/api/proc/register":
            return proc_register_response(state, lowered_headers, read_body)
        if route_path == "/api/proc/stage_input":
            return proc_stage_input_response(state, query, lowered_headers, read_body)
        return proc_cancel_response(state, query, lowered_headers, read_body)
    # A POST to any other route (such as /api/list) returns 405 with Allow: GET.
    if method != "GET":
        return text_response(405, "Method not allowed: only /api/png, /api/save, /api/history_* and /api/proc/* take POST.", [("Allow", "GET")])
    # 5. The routes. "/": the page.
    if route_path == "/":
        return file_response(state.page_path, "text/html; charset=utf-8", None, None)
    # "/api/ping": who is this, how many files, which roots.
    if route_path == "/api/ping":
        # The shown paths of the roots.
        root_display_paths = []
        # One per root.
        for served_root in state.roots:
            root_display_paths.append(served_root.display_path)
        if state.png_target is not None:
            png_name = os.path.basename(state.png_target.real_path)
        else:
            png_name = None
        # The JSON answer (MARVIN 1.2 adds "save"; 1.3 adds "save_check", "browse"; 1.4 adds "history"; 1.6 adds "processing").
        return json_response({"app": APP_NAME, "version": API_VERSION, "files": len(state.files),
                              "roots": root_display_paths, "png": png_name,
                              "view": state.view_bytes is not None, "tables": len(state.tables),
                              "save": save_post_possible,
                              "save_check": save_post_possible,
                              "browse": True,
                              "history": save_post_possible,
                              "processing": proc_possible})
    # MARVIN 1.6: GET routes for Processing Tools (/api/proc/status, /api/proc/tools, /api/proc/browse, /api/proc/job, /api/proc/output).
    if route_path in ("/api/proc/status", "/api/proc/tools", "/api/proc/browse", "/api/proc/job", "/api/proc/output"):
        if not proc_possible:
            return text_response(403, "Forbidden: Processing Tools API is disabled on this launcher.")
        if route_path == "/api/proc/status":
            return proc_status_response(state)
        if route_path == "/api/proc/tools":
            return proc_tools_response(state)
        if route_path == "/api/proc/browse":
            return proc_browse_response(state, query)
        if route_path == "/api/proc/output":
            return proc_output_response(state, query, lowered_headers)
        return proc_job_response(state, query)
    # MARVIN 1.4: GET /api/history_discover and GET /api/history_read for resuming saved registration sessions.
    if route_path == "/api/history_discover":
        if not save_post_possible:
            return text_response(403, "Forbidden: history API is disabled on this launcher.")
        return history_discover_response(state, query)
    if route_path == "/api/history_read":
        if not save_post_possible:
            return text_response(403, "Forbidden: history API is disabled on this launcher.")
        return history_read_response(state, query, lowered_headers)
    # MARVIN 1.3: "/api/save_check?dir=...&name=...&bytes=...": pre-flight permission & overwrite check.
    if route_path == "/api/save_check":
        if not save_post_possible:
            return text_response(403, "Forbidden: saving is disabled on this launcher.")
        return save_check_response(state, query)
    # MARVIN 1.3: "/api/browse?dir=...": safe folder listing inside allowed roots / opened file parents.
    if route_path == "/api/browse":
        return browse_folder_response(state, query)
    # MARVIN 1.1: "/api/view": the --view file, unchanged (404 without --view).
    if route_path == "/api/view":
        # No --view given.
        if state.view_bytes is None:
            return text_response(404, "Not found: no --view file was given.")
        # The checked bytes as JSON.
        view_headers = [("Content-Type", "application/json; charset=utf-8"),
                        ("Content-Length", str(len(state.view_bytes)))]
        return 200, view_headers + COMMON_HEADERS, [state.view_bytes]
    # MARVIN 1.1: "/api/table?i=<n>": the bytes of --lut colour table n.
    if route_path == "/api/table":
        # The index as text, or None; a plain decimal number only (as for /api/file).
        index_text = first_query_value(query, "i")
        if index_text is None or not is_ascii_decimal(index_text):
            return text_response(404, "Not found: no colour table with this number.")
        # The index as a number; it must be one of the tables.
        table_index = int(index_text)
        if table_index >= len(state.tables):
            return text_response(404, "Not found: no colour table with this number.")
        # Its bytes.
        served_table = state.tables[table_index]
        return file_response(served_table.real_path, "application/octet-stream", served_table.name,
                             lowered_headers.get("range"))
    # "/api/list": the listed files.
    if route_path == "/api/list":
        # One dictionary per file.
        file_documents = []
        # In opening order.
        for served_file in state.files:
            # The size now ...
            try:
                current_size = os.path.getsize(served_file.real_path)
            except OSError:
                # ... or the size at start when the file cannot be read now.
                current_size = served_file.size_at_start
            # The file's entry.
            file_document = {"i": served_file.index, "name": served_file.name,
                             "path": served_file.display_path, "size": current_size}
            # MARVIN 1.1: the role ("auto", "volume", "labels", "segmentation") and the per-file options;
            # options that were not given are left out, so the page uses its defaults.
            file_document["role"] = served_file.options.final_role()
            if served_file.options.colormap is not None:
                file_document["colormap"] = served_file.options.colormap
            if served_file.options.opacity is not None:
                file_document["opacity"] = served_file.options.opacity
            if served_file.table_index is not None:
                # The table's number for /api/table, and its name (the page shows it).
                served_table = state.tables[served_file.table_index]
                file_document["lut"] = {"i": served_table.index, "name": served_table.name,
                                        "path": served_table.display_path}
            file_documents.append(file_document)
        # The JSON answer.
        return json_response({"files": file_documents})
    # "/api/file?i=<n>": the bytes of listed file n.
    if route_path == "/api/file":
        # The index as text, or None.
        index_text = first_query_value(query, "i")
        # The index must be a plain decimal number ("-1", "1.0", "abc" and "" are refused).
        if index_text is None or not is_ascii_decimal(index_text):
            return text_response(404, "Not found: no file with this number.")
        # The index as a number.
        file_index = int(index_text)
        # It must be one of the listed files.
        if file_index >= len(state.files):
            return text_response(404, "Not found: no file with this number.")
        # The file with that number.
        served_file = state.files[file_index]
        # Its bytes (all, or the asked range).
        return file_response(served_file.real_path, "application/octet-stream", served_file.name,
                             lowered_headers.get("range"))
    # "/api/stat?p=", "/api/path_info?p=" (ad-blocker-safe alias for /api/stat), and "/api/path?p=": a file named by its path.
    if route_path in ("/api/stat", "/api/path_info", "/api/path"):
        # `or ""`: a missing p is treated like an empty one.
        requested_text = first_query_value(query, "p") or ""
        # Allowed, outside, missing or not a file?
        verdict, resolved = state.check_requested_path(requested_text)
        # /api/stat and /api/path_info answer with JSON in every case (status 200).
        if route_path in ("/api/stat", "/api/path_info"):
            # Allowed: name, shown path and size.
            if verdict == "allowed":
                # The file can vanish between the check and this line; it is then "missing".
                try:
                    current_size = os.path.getsize(resolved.real_path)
                except OSError:
                    return json_response({"ok": False, "reason": "missing"})
                # The positive answer.
                return json_response({"ok": True, "name": resolved.name, "path": resolved.display_path,
                                      "size": current_size})
            # The negative answer with its reason.
            return json_response({"ok": False, "reason": verdict})
        # /api/path: outside the roots and not listed -> 403.
        if verdict == "outside":
            return text_response(403, "Forbidden: this path is not a listed file and not below a --root folder.")
        # Missing or not a file -> 404 (a folder is never listed).
        if verdict != "allowed":
            return text_response(404, "Not found: no file at this path.")
        # Allowed: its bytes (all, or the asked range).
        return file_response(resolved.real_path, "application/octet-stream", resolved.name,
                             lowered_headers.get("range"))
    # Any other route.
    return text_response(404, "Not found.")


# =====================================================================================================
# SECTION 11. The HTTP server glue
# =====================================================================================================


def send_launcher_response(request_handler: http.server.BaseHTTPRequestHandler, method: str, status: int,
                           header_list: List[Tuple[str, str]], body: Iterable[bytes]) -> None:
    """Write an answer from respond() to an http.server request handler, then close the body.

    A browser that goes away in the middle (it cancelled a request) is not an error: the rest is dropped.
    For HEAD no body is written (the standard forbids one).
    """
    # `try ... except ... finally`: the except part handles a closed connection, the finally part
    # always runs.
    try:
        # `send_response` writes the status line ("HTTP/1.0 200 OK") plus the Server and Date headers.
        request_handler.send_response(status)
        # Each (name, value) header.
        for header_name, header_value in header_list:
            # `send_header` writes "Name: value".
            request_handler.send_header(header_name, header_value)
        # `end_headers` writes the empty line that ends the headers.
        request_handler.end_headers()
        # The body, except for HEAD.
        if method != "HEAD":
            # Piece by piece (FileChunks reads 1 MiB at a time).
            for chunk in body:
                # `wfile` is the connection's output stream.
                request_handler.wfile.write(chunk)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        # The browser closed the connection; nothing more to do.
        pass
    finally:
        # `getattr(body, "close", None)` gives the body's close method when it has one (FileChunks) and
        # None for a plain list.
        close_method = getattr(body, "close", None)
        # Close the file of a file answer.
        if close_method is not None:
            close_method()


class LauncherHTTPServer(http.server.ThreadingHTTPServer):
    """Loopback multi-threaded HTTP server with a generous listen queue and daemon worker threads.

    Using a larger `request_queue_size` (64 instead of stdlib's 5) prevents concurrent browser fetches
    (for example loading a newly denoised volume while polling `/api/proc/job` and `/api/history_discover`)
    from ever being rejected at the TCP listen backlog.
    """

    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64


class LauncherRequestHandler(http.server.BaseHTTPRequestHandler):
    """Passes every request to respond() and writes the answer.

    BaseHTTPRequestHandler reads the request line and headers, then calls do_<METHOD>. Every method
    goes to the same place, where respond() refuses all but GET with 405 (MARVIN 1.1: and POST /api/png
    when --png was given). The state is read from
    self.server.launcher_state (set in run_server). Requests are not logged: the address holds the key,
    and file names can hold participant codes. Only refusals are printed (route and status, no query).
    """

    # The "Server:" header: the program's name, without Python's version (sys_version = "").
    server_version = f"{APP_NAME}/{API_VERSION}"
    sys_version = ""
    # HTTP/1.0 (the standard library's default, written here to be explicit): each connection carries
    # one request and is closed after the answer, so no answer has to be kept apart from the next one.
    protocol_version = "HTTP/1.0"

    def answer_request(self) -> None:
        """Answer the current request (self.command = method, self.path = target, self.headers)."""
        # The state that run_server attached to the server object.
        state = self.server.launcher_state
        # MARVIN 1.1: note the time of this request, for the --png idle timeout (any request counts:
        # the page is alive while it asks for files).
        state.last_request_time = time.monotonic()
        # Track POST body bytes read so small refused POSTs drain cleanly instead of resetting the TCP socket.
        body_length = 0
        body_read = [0]
        if self.command == "POST":
            raw_cl = (self.headers.get("Content-Length") or "").strip()
            if is_ascii_decimal(raw_cl):
                body_length = int(raw_cl)

            def body_reader(byte_count: int) -> bytes:
                chunk = self.rfile.read(byte_count)
                body_read[0] += len(chunk)
                return chunk
        else:
            body_reader = None
        # Build the answer defensively: an unexpected exception returns HTTP 500 rather than dropping the socket.
        try:
            status, header_list, body = respond(state, self.command, self.path, self.headers, body_reader)
        except Exception:
            traceback.print_exc(file=sys.stderr)
            status, header_list, body = text_response(500, "Internal launcher error (see terminal stderr).")
        # Drain modest unread POST bytes on refused requests (up to 4 MiB) so browsers receive the HTTP error cleanly.
        if self.command == "POST" and 0 < body_length - body_read[0] <= (4 << 20):
            try:
                self.rfile.read(body_length - body_read[0])
            except OSError:
                pass
        # Write it.
        send_launcher_response(self, self.command, status, header_list, body)
        # MARVIN 1.1: the request is over (a large file can take minutes to send through an ssh tunnel):
        # note the time again, so the --png idle clock counts silence only from now.
        state.last_request_time = time.monotonic()
        # MARVIN 1.1: this thread wrote the picture and has sent its answer: tell run_server it may stop.
        if state.png_writer_thread == threading.get_ident() and not state.png_done.is_set():
            state.png_done.set()
        # The route without the query (the query holds the key).
        route_path = self.path.partition("?")[0]
        # Tell the person in the terminal about refused requests (not for the browser's automatic
        # /favicon.ico request, which is always refused and would only add noise).
        if status >= 400 and route_path != "/favicon.ico":
            # `route_path[:80]`: at most 80 characters of a strange route.
            print(f"marvin_open: refused {self.command} {route_path[:80]} -> {status}",
                  file=sys.stderr, flush=True)

    # One method per HTTP method name; each one only calls answer_request() (respond decides).
    def do_GET(self) -> None:
        self.answer_request()

    def do_HEAD(self) -> None:
        self.answer_request()

    def do_POST(self) -> None:
        self.answer_request()

    def do_PUT(self) -> None:
        self.answer_request()

    def do_DELETE(self) -> None:
        self.answer_request()

    def do_PATCH(self) -> None:
        self.answer_request()

    def do_OPTIONS(self) -> None:
        self.answer_request()

    def do_CONNECT(self) -> None:
        self.answer_request()

    def do_TRACE(self) -> None:
        self.answer_request()

    def log_message(self, format, *args) -> None:
        """Silence the standard access log (it would print the address with the key)."""
        # `*args` collects any number of extra arguments into a tuple; they are ignored. `return` with
        # nothing after it ends the method without printing.
        return


# =====================================================================================================
# SECTION 12. Opening the browser
# =====================================================================================================


def write_redirect_page(address: str) -> Tuple[str, str]:
    """Write a tiny private HTML page that sends the browser on to `address`. Returns (folder, file).

    `tempfile.mkdtemp` creates a new folder that only this user can open (mode 700); the file is created
    with mode 600 (only this user can read it) and must not exist yet (O_EXCL). The caller removes both
    when the program stops (remove_redirect_page).
    """
    # A new private folder in the system's temporary folder, e.g. /tmp/marvin_open_k2j3h4.
    redirect_folder = tempfile.mkdtemp(prefix="marvin_open_")
    # The page's path inside it.
    redirect_file_path = os.path.join(redirect_folder, "open_marvin.html")
    # `html.escape(text, quote=True)` makes the address safe inside an HTML attribute.
    escaped_address = html.escape(address, quote=True)
    # The page: no referrer, an immediate redirect (meta refresh, 0 seconds), and a link as a fallback.
    # Adjacent string literals in parentheses are joined into one string by Python.
    page_text = (
        "<!doctype html>\n<html><head><meta charset=\"utf-8\">\n"
        "<meta name=\"referrer\" content=\"no-referrer\">\n"
        f"<meta http-equiv=\"refresh\" content=\"0;url={escaped_address}\">\n"
        "<title>Opening MARVIN</title></head>\n"
        f"<body><p><a href=\"{escaped_address}\">Open MARVIN</a></p></body></html>\n"
    )
    # O_WRONLY: write only; O_CREAT: create; O_EXCL: fail when it already exists; 0o600 = rw for the user.
    file_descriptor = os.open(redirect_file_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    # Wrap the descriptor in a text file object (UTF-8) and write the page.
    with os.fdopen(file_descriptor, mode="w", encoding="utf-8") as redirect_file:
        redirect_file.write(page_text)
    # DEBUG CHECK: `ls -l` shows -rw------- for the file and drwx------ for its folder.
    return redirect_folder, redirect_file_path


def remove_redirect_page(redirect_folder: Optional[str], redirect_file_path: Optional[str]) -> None:
    """Remove the redirect page and its folder (only these two; nothing else)."""
    # The page, when one was written and still exists.
    if redirect_file_path is not None and os.path.isfile(redirect_file_path):
        # `os.remove` deletes one file.
        os.remove(redirect_file_path)
    # Its folder.
    if redirect_folder is not None and os.path.isdir(redirect_folder):
        # `os.rmdir` removes only an EMPTY folder, so it can never remove anything else.
        os.rmdir(redirect_folder)


def open_browser(address: str, browser_command: Optional[str], wsl: bool) -> Tuple[Optional[str], Optional[str]]:
    """Open the address in a browser, without waiting for the browser.

    Returns (redirect_folder, redirect_file) when a redirect page was written (to remove later), else
    (None, None). A browser that cannot be started is reported, not fatal: the address is printed anyway.
    """
    # `try` because starting a program can fail (not found, not executable).
    try:
        # --browser CMD.
        if browser_command is not None:
            # `shlex.split` splits like a shell: 'firefox --new-window' -> ['firefox', '--new-window'].
            # On Windows (os.name == "nt") posix=False keeps backslashes in program paths.
            command_parts = shlex.split(browser_command, posix=(os.name != "nt"))
            # `subprocess.Popen` starts the program and returns at once; stdin=DEVNULL: it reads nothing.
            subprocess.Popen(command_parts + [address], stdin=subprocess.DEVNULL)
            # No redirect page was written.
            return None, None
        # WSL: the Windows browser.
        if wsl:
            # `shutil.which` returns the program's path, or None when it is not on the PATH.
            if shutil.which("wslview") is not None:
                # wslview (from the wslu package) opens an address in the Windows default browser.
                subprocess.Popen(["wslview", address], stdin=subprocess.DEVNULL)
            else:
                # cmd.exe's folder must be a Windows folder; /mnt/c avoids its warning about a Linux
                # current folder ("UNC paths are not supported").
                windows_folder = "/mnt/c" if os.path.isdir("/mnt/c") else None
                # `cmd.exe /c start "" <address>`: Windows opens the address in its default browser. The
                # empty "" is start's window title (without it, start would take the address as a title).
                subprocess.Popen(["cmd.exe", "/c", "start", "", address], stdin=subprocess.DEVNULL,
                                 cwd=windows_folder)
            # No redirect page was written.
            return None, None
        # Default: a private redirect page, so the key is not on the browser's command line.
        redirect_folder, redirect_file_path = write_redirect_page(address)
        # `pathlib.Path(path).as_uri()` writes a correct file:/// address ("/tmp/a b" -> "file:///tmp/a%20b");
        # `webbrowser.open` returns False when it found no browser.
        opened = webbrowser.open(pathlib.Path(redirect_file_path).as_uri())
        # No browser found.
        if not opened:
            print("marvin_open: no browser was found; open the address above by hand.", flush=True)
        # The page is removed when the program stops.
        return redirect_folder, redirect_file_path
    except (OSError, ValueError, webbrowser.Error) as browser_error:
        # Not fatal: say so; the address is printed above.
        print(f"marvin_open: the browser could not be started ({browser_error}); "
              f"open the address above by hand.", flush=True)
        return None, None


# =====================================================================================================
# SECTION 13. Messages in the terminal
# =====================================================================================================


def unmounted_wsl_drives(problems: List[InputProblem], wsl: bool) -> List[str]:
    """Return the drive letters (e.g. ["K"]) of missing Windows-form paths whose drive WSL does not mount.

    A mapped network drive is often not mounted in WSL (no /mnt/k), so every file on it is "missing".
    """
    # The letters found, in order, without repeats.
    drive_letters = []
    # Only WSL has /mnt/<letter> mounts.
    if not wsl:
        return drive_letters
    # Look at each problem.
    for problem in problems:
        # A missing file shown in the Windows form ("K:\\...") converts back to /mnt/k/...
        converted_path = windows_drive_path_to_wsl(problem.shown)
        # Only missing files in the Windows form.
        if problem.kind != "missing" or converted_path is None:
            continue
        # "/mnt/k" from "/mnt/k/a/b": the first 6 characters.
        mount_folder = converted_path[:6]
        # The drive letter, in capitals.
        drive_letter = problem.shown[0].upper()
        # Not mounted, and not yet noted.
        if not os.path.isdir(mount_folder) and drive_letter not in drive_letters:
            drive_letters.append(drive_letter)
    # DEBUG CHECK: each letter's /mnt/<letter> does not exist.
    return drive_letters


def print_problems(problems: List[InputProblem], file_count: int, skip_missing: bool, wsl: bool) -> None:
    """Print the paths that cannot be opened, one per line, and what to do."""
    # How many paths were given in all.
    total_count = len(problems) + file_count
    # The heading line (on the error stream).
    print(f"marvin_open: {len(problems)} of {total_count} paths cannot be opened:", file=sys.stderr)
    # One line per problem.
    for problem in problems:
        # `f"{text:<12}"` pads the text with spaces to 12 characters, so the paths line up.
        print(f"  {problem.kind:<12} {problem.shown}   ({problem.source})", file=sys.stderr)
    # A hint for Windows drives that WSL does not mount.
    for drive_letter in unmounted_wsl_drives(problems, wsl):
        # The lower-case mount folder.
        mount_folder = "/mnt/" + drive_letter.lower()
        # Two ways out: Windows Python, or mounting the drive (done by the person, often needs admin).
        print(f"  Drive {drive_letter}: is not mounted in WSL ({mount_folder} does not exist). Run the "
              f"launcher with Windows Python (py marvin_open.py ...), or mount the drive "
              f"(mount -t drvfs {drive_letter}: {mount_folder}).", file=sys.stderr)
    # With --skip-missing the program goes on ...
    if skip_missing:
        print(f"marvin_open: --skip-missing: opening the other {file_count}.", file=sys.stderr)
    # ... else it stops; say how to go on.
    else:
        print(f"Fix these paths, or add --skip-missing to open the other {file_count}.", file=sys.stderr)
    # Make sure the lines appear now.
    sys.stderr.flush()


def file_role_line(served_file: ServedFile, tables: List[ServedTable]) -> str:
    """MARVIN 1.1: the indented line under a file in the summary: its role, why, and its options.

    Example: "       label map (-l given); colour table FreeSurferColorLUT.txt; opacity 0.4"
    The line starts with 7 spaces, so it never looks like a "  N. path" line (check_launcher.py reads
    those with the pattern "two spaces, digits, a dot").
    """
    # The role in words, and why.
    options = served_file.options
    parts = [f"{ROLE_WORDS[options.final_role()]} ({options.reason()})"]
    # The options that were given.
    if served_file.table_index is not None:
        parts.append(f"colour table {tables[served_file.table_index].display_path}")
    if options.colormap is not None:
        parts.append(f"colour map {options.colormap}")
    if options.opacity is not None:
        # `:g` writes the number without needless zeros: 0.5 -> "0.5", 1.0 -> "1".
        parts.append(f"opacity {options.opacity:g}")
    # `"; ".join(parts)` glues the parts with "; " between them.
    return "       " + "; ".join(parts)


def print_summary(files: List[ServedFile], roots: List[ServedRoot], page_path: str,
                  print_all_files: bool, tables: Optional[List[ServedTable]] = None,
                  png_target: Optional[PngTarget] = None, view_text: Optional[str] = None) -> None:
    """Print the files (numbered as the page will number them: 1, 2, ...), the roots and the page.

    MARVIN 1.1: under each file an indented line with its role and options, when any file has a role
    flag or a per-file option, and always with --dry-run; then the --view file and the --png target.
    """
    # MARVIN 1.1: the tables (none for MARVIN 1.0 callers).
    if tables is None:
        tables = []
    # Show the role lines? Always with --dry-run, else when any file has a role flag or an option.
    show_role_lines = print_all_files
    for served_file in files:
        if not served_file.options.is_plain():
            show_role_lines = True
    # The counts.
    print(f"marvin_open: {len(files)} file(s), {len(roots)} root folder(s).")
    # One line per file.
    for served_file in files:
        # Without --dry-run, at most MAX_FILES_PRINTED lines.
        if not print_all_files and served_file.index >= MAX_FILES_PRINTED:
            # Say how many are not shown and stop the loop.
            print(f"  ... and {len(files) - MAX_FILES_PRINTED} more")
            break
        # "  1. /path/scan.mnc"
        print(f"  {served_file.index + 1}. {served_file.display_path}")
        # MARVIN 1.1: "       scan (-v given); colour map hot".
        if show_role_lines:
            print(file_role_line(served_file, tables))
    # One line per root.
    for served_root in roots:
        print(f"  root: {served_root.display_path}")
    # The page.
    print(f"Page: {page_path}")
    # MARVIN 1.1: the saved view and the picture.
    if view_text is not None:
        print(f"View: {view_text}")
    if png_target is not None:
        # Say what happens to an existing file.
        replace_note = " (replaces the existing file)" if png_target.overwrite and os.path.exists(png_target.real_path) else ""
        print(f"Picture: {png_target.display_path}{replace_note}; the program stops once it is written")
    # Make sure the lines appear now (also when the output goes to a pipe).
    sys.stdout.flush()


# =====================================================================================================
# SECTION 13b. Updates from the GitHub releases (only in a copy that install_marvin.sh made)
# =====================================================================================================
#
# What happens, in order (each step is one function below):
#   1. Is this copy updated at all? Only when install_marvin.sh copied it: the copy then holds the file
#      update_check.json beside this program, and this user may write to its folder. A git clone, a
#      shared folder and the page alone are never changed by this program (update_copy_problem). The
#      users of a shared folder whose `marvin` links into it get their own copy first (section 13c),
#      and that copy is then updated.
#   2. Is an automatic check wanted now? At most once a day, only on a terminal where someone can answer,
#      never with --png, --dry-run, --no-update-check, the environment variable MARVIN_NO_UPDATE_CHECK,
#      or "check_for_updates": false in update_check.json (automatic_check_wanted).
#   3. Ask the release for its version: one small JSON file, marvin_update.json, which every release has
#      under the same name (read_update_info). Every failure (no network, no release yet, GitHub down) is
#      silent in the automatic check: the viewer then simply opens as usual.
#   4. Newer than this copy and not refused before? Ask yes/no (ask_yes_no).
#   5. After a yes: download the archive, check its SHA-256 checksum, unpack only the 7 known file names
#      into update_download/, then replace each file by a rename (install_update).
#   6. Start the new program with the same arguments (restart_with_new_program).
#
# Privacy: each check sends one request to github.com (the computer's internet address and the time,
# the words "marvin_open/<version> update check" as the program name). No file name, path or user name
# is sent.


class UpdateError(Exception):
    """A problem while checking for or installing an update; the message says what went wrong.

    The automatic check prints nothing for it (the viewer opens as usual); `marvin --update` prints it.
    """


def version_tuple(version_text: str) -> Optional[Tuple[int, ...]]:
    """Turn a version text such as "1.3" or "1.10.2" into numbers that compare correctly.

    Parameters:
        version_text: two to four groups of digits joined by dots.
    Returns:
        A tuple of ints, for example (1, 3); None for anything else ("1", "1.3a", "v1.3", "", "1..3").
    Why numbers: compared as text, "1.10" would come before "1.9"; as tuples (1, 10) > (1, 9).
    Example:
        version_tuple("1.10") > version_tuple("1.9")   ->  True
    """
    # `isinstance(value, str)` is True for a text; a JSON file could hold a number or null instead.
    if not isinstance(version_text, str):
        return None
    # `text.split(".")` cuts the text at each dot: "1.10.2" -> ["1", "10", "2"].
    parts = version_text.split(".")
    # Two to four parts: "1" alone or "1.2.3.4.5" is not a MARVIN version.
    if len(parts) < 2 or len(parts) > 4:
        return None
    # The numbers, collected one part at a time.
    numbers = []
    for part in parts:
        # is_ascii_decimal (section 3) accepts only the characters 0-9, at least one of them. At most 6
        # digits keeps a strange file from making a huge number.
        if not is_ascii_decimal(part) or len(part) > 6:
            return None
        # `int("10")` -> 10.
        numbers.append(int(part))
    # `tuple(list)` makes an unchangeable sequence; tuples compare item by item, left to right.
    # DEBUG CHECK: version_tuple("1.3") == (1, 3).
    return tuple(numbers)


def is_newer_version(candidate_text: str, current_text: str) -> bool:
    """True when candidate_text is a valid version above current_text ("1.4" > "1.3"; "1.3.0" > "1.3").

    An invalid text on either side gives False, so a broken file never starts an update.
    """
    candidate_numbers = version_tuple(candidate_text)
    current_numbers = version_tuple(current_text)
    if candidate_numbers is None or current_numbers is None:
        return False
    # Tuple comparison: (1, 4) > (1, 3) is True; (1, 3, 0) > (1, 3) is True (the longer one wins a tie).
    return candidate_numbers > current_numbers


def update_state_path(program_folder: str) -> str:
    """The path of update_check.json in the folder of this program (the copy's own state file)."""
    return os.path.join(program_folder, UPDATE_STATE_FILE_NAME)


def read_update_state(program_folder: str) -> Optional[dict]:
    """Read update_check.json from the program's folder.

    Returns:
        The JSON object as a dictionary, or None when the file is missing, unreadable, not JSON, or not a
        JSON object. None means "do not check automatically": a damaged file never turns checks on for
        someone who had turned them off.
    The keys (all optional; written by install_marvin.sh and by write_update_state):
        "check_for_updates"   true / false  (false = no automatic check; `marvin --update` still works)
        "last_check_seconds"  when the last automatic check started, in seconds since 1970-01-01 UTC
        "declined_version"    the version the user answered no to; it is not offered again
    """
    state_path = update_state_path(program_folder)
    try:
        # `with open(...) as state_file` opens the file and closes it when the block ends.
        with open(state_path, mode="r", encoding="utf-8") as state_file:
            # `json.load` parses the JSON text into Python values (an object becomes a dict).
            loaded_state = json.load(state_file)
    # OSError: the file is missing or cannot be read. ValueError: the text is not valid JSON
    # (json.JSONDecodeError is a kind of ValueError).
    except (OSError, ValueError):
        return None
    if not isinstance(loaded_state, dict):
        return None
    # DEBUG CHECK: a fresh install gives {"check_for_updates": true, "last_check_seconds": null,
    # "declined_version": null}.
    return loaded_state


def write_update_state(program_folder: str, state: dict) -> bool:
    """Write the state dictionary back to update_check.json. Returns False (and changes nothing else)
    when the file cannot be written; the next run then simply checks again."""
    state_path = update_state_path(program_folder)
    try:
        # mode="w" replaces the file's text. The file is a few lines, written in one go.
        with open(state_path, mode="w", encoding="utf-8") as state_file:
            # `indent=2` writes one key per line, so a person can read and edit the file.
            json.dump(state, state_file, indent=2, sort_keys=True)
            state_file.write("\n")
    except OSError:
        return False
    return True


def update_copy_problem(program_folder: str) -> Optional[str]:
    """Say why this copy cannot be updated by this program, or None when it can.

    Parameters:
        program_folder: the folder of the running marvin_open.py.
    Returns:
        None for a copy made by install_marvin.sh that this user may change; otherwise a sentence for
        `marvin --update` to print. The automatic check uses the same test and stays silent.
    """
    # The marker: install_marvin.sh writes update_check.json only into the copies it makes.
    if not os.path.isfile(update_state_path(program_folder)):
        # The last sentence is also what section 13c does by itself for a `marvin` that links into a
        # shared folder (on a terminal); this message is what is left when that did not happen.
        return (f"this copy of MARVIN ({program_folder}) was not made by install_marvin.sh (for example a "
                f"git clone or a shared folder), so marvin does not change it. Update a git clone with "
                f"`git pull`; make your own copy (it then updates itself) with:  "
                f"bash {os.path.join(program_folder, 'install_marvin.sh')}")
    # `os.access(path, os.W_OK)` asks the system whether this user may write there. Replacing files by
    # rename needs write permission on the folder (not on the files).
    if not os.access(program_folder, os.W_OK):
        return f"you may not change the files in {program_folder}"
    return None


def quiet_rules_allow(arguments: argparse.Namespace, environment: Dict[str, str], on_terminal: bool) -> bool:
    """The quiet rules shared by the automatic update check (13b) and the move to an own copy (13c).

    Parameters:
        arguments:   the parsed command line (--png, --dry-run, --no-update-check are looked at).
        environment: the environment variables (os.environ), a parameter so the tests can pass their own.
        on_terminal: True when both the input and the error output are a terminal, i.e. a person can
                     read the messages (and type an answer).
    Returns:
        False when this start must stay quiet (no network, no question, no install); True otherwise.
    Example:
        quiet_rules_allow(argparse.Namespace(png=None, dry_run=True, no_update_check=False), {}, True)
        -> False (a --dry-run never changes anything)
    """
    # Batch use: a picture or a check of the paths must never wait for a question or for the network.
    if arguments.png is not None or arguments.dry_run or arguments.no_update_check:
        return False
    # `environment.get(name, "")` is the variable's text or "" when it is not set. Any value except
    # "" and "0" turns the check off (MARVIN_NO_UPDATE_CHECK=1 in ~/.bashrc, for example).
    if environment.get("MARVIN_NO_UPDATE_CHECK", "") not in ("", "0"):
        return False
    # A script, a pipe or a batch job: nobody could answer.
    if not on_terminal:
        return False
    return True


def automatic_check_wanted(arguments: argparse.Namespace, environment: Dict[str, str], on_terminal: bool,
                           state: Optional[dict], now_seconds: float) -> bool:
    """Decide whether the automatic update check runs at this start (no network is used here).

    Parameters:
        arguments:   the parsed command line (--png, --dry-run, --no-update-check are looked at).
        environment: the environment variables (os.environ), a parameter so the tests can pass their own.
        on_terminal: True when both the input and the error output are a terminal, i.e. a person can
                     read the question and type the answer.
        state:       read_update_state(...) of this copy, None when there is no usable state file.
        now_seconds: the current time in seconds since 1970-01-01 UTC (time.time()).
    Returns:
        True only when every condition holds; False otherwise.
    """
    # --png, --dry-run, --no-update-check, MARVIN_NO_UPDATE_CHECK, no terminal: quiet_rules_allow
    # (just above) returns False for each of them, and then no check runs.
    if not quiet_rules_allow(arguments, environment, on_terminal):
        return False
    # No state file (not a copy made by the installer, or a damaged file): no automatic check.
    if state is None:
        return False
    # `state.get(key, default)`: the stored value, or the default when the key is missing. Only the JSON
    # value true turns the check on; `is not True` also refuses texts such as "yes".
    if state.get("check_for_updates", True) is not True:
        return False
    # At most once a day. A missing or strange value counts as "never checked".
    last_check_seconds = state.get("last_check_seconds")
    # `isinstance(x, (int, float))` accepts both number types; bool is a kind of int in Python, so
    # true / false are refused separately.
    if isinstance(last_check_seconds, (int, float)) and not isinstance(last_check_seconds, bool):
        seconds_since_last_check = now_seconds - last_check_seconds
        # A last check in the future (a clock that was wrong) also waits less than a day: abs() guards it.
        if abs(seconds_since_last_check) < UPDATE_CHECK_INTERVAL_SECONDS:
            return False
    return True


def update_info_address(environment: Dict[str, str]) -> str:
    """The address of marvin_update.json: the newest GitHub release, or MARVIN_UPDATE_URL (tests).

    MARVIN_UPDATE_URL lets src/check_launcher.py point the program at a small server on 127.0.0.1.
    """
    override_address = environment.get("MARVIN_UPDATE_URL", "").strip()
    if override_address:
        return override_address
    return UPDATE_INFO_ADDRESS


def fetch_bytes(address: str, timeout_seconds: float, max_bytes: int, target_path: Optional[str] = None,
                ) -> Tuple[bytes, str, int]:
    """Download one address over HTTPS (or HTTP for the tests' 127.0.0.1 server).

    Parameters:
        address:         the web address; GitHub answers release links with a redirection (302), which
                         urllib follows by itself.
        timeout_seconds: the longest wait for the connection and for each piece of data.
        max_bytes:       a larger answer is refused (UpdateError), so a wrong address cannot fill the disk.
        target_path:     None = keep the bytes in memory and return them; a path = write them there.
    Returns:
        (bytes or b"" when written to target_path, SHA-256 of the bytes as 64 hexadecimal characters,
         number of bytes).
    Raises:
        UpdateError for every network, HTTP or file problem, with a short reason.
    """
    # Only web addresses: a file:// or ftp:// address from a strange environment variable is refused.
    if not (address.startswith("https://") or address.startswith("http://")):
        raise UpdateError(f"not a web address: {address}")
    # `urllib.request.Request` describes the request; the User-Agent header names the program (GitHub
    # asks every program to send one). Nothing about the user is in it.
    request = urllib.request.Request(address, headers={"User-Agent": f"{APP_NAME}/{MARVIN_VERSION} update check"})
    # `hashlib.sha256()` starts a checksum; `.update(piece)` adds bytes; `.hexdigest()` gives the result.
    checksum = hashlib.sha256()
    pieces = []
    byte_count = 0
    target_file = None
    try:
        # `urllib.request.urlopen` connects, sends the request, follows redirections and returns the
        # answer; an HTTP error status (404 when there is no release yet) raises urllib.error.HTTPError.
        with urllib.request.urlopen(request, timeout=timeout_seconds) as answer:
            if target_path is not None:
                # "wb" = write bytes, replacing an earlier attempt's file of the same name.
                target_file = open(target_path, mode="wb")
            # Read in pieces of CHUNK_SIZE_BYTES, so the size limit is checked before memory fills up.
            while True:
                piece = answer.read(CHUNK_SIZE_BYTES)
                # An empty piece means the answer has ended.
                if not piece:
                    break
                byte_count = byte_count + len(piece)
                if byte_count > max_bytes:
                    raise UpdateError(f"the answer from {address} is larger than {max_bytes} bytes")
                checksum.update(piece)
                if target_file is not None:
                    target_file.write(piece)
                else:
                    pieces.append(piece)
    # urllib.error.URLError covers no network, an unknown name, a refused connection and HTTP errors;
    # OSError covers time-outs and disk problems; ValueError a malformed address.
    except (urllib.error.URLError, OSError, ValueError) as network_error:
        raise UpdateError(f"could not download {address} ({network_error})") from None
    finally:
        # The file is closed in every case (success, size limit, network error).
        if target_file is not None:
            target_file.close()
    # `b"".join(list)` glues the pieces into one bytes value.
    return b"".join(pieces), checksum.hexdigest(), byte_count


class UpdateInfo:
    """What marvin_update.json says about the newest release.

    Attributes:
        version:         for example "1.4" (checked with version_tuple).
        archive_name:    exactly "marvin-<version>.tar.gz" (any other name is refused).
        archive_sha256:  64 lowercase hexadecimal characters.
        archive_bytes:   the archive's size in bytes (1 to MAX_UPDATE_ARCHIVE_BYTES).
        release_page:    the release's web page (shown to the user), or "".
        archive_address: where the archive is downloaded from (beside marvin_update.json).
        urgency:         MARVIN 1.4: "normal" (default) or "critical" (re-prompts until updated).
        message:         MARVIN 1.4: optional plain-text upgrade notice displayed prominently.
    """

    def __init__(self, version: str, archive_name: str, archive_sha256: str, archive_bytes: int,
                 release_page: str, archive_address: str, urgency: str = "normal", message: str = "") -> None:
        self.version = version
        self.archive_name = archive_name
        self.archive_sha256 = archive_sha256
        self.archive_bytes = archive_bytes
        self.release_page = release_page
        self.archive_address = archive_address
        self.urgency = urgency if urgency in ("normal", "critical") else "normal"
        self.message = message if isinstance(message, str) else ""


def is_lowercase_hex(text: str, length: int) -> bool:
    """True when text has exactly `length` characters, each one of 0-9 and a-f (a SHA-256 written out)."""
    if not isinstance(text, str) or len(text) != length:
        return False
    for character in text:
        if character not in "0123456789abcdef":
            return False
    return True


def read_update_info(info_address: str) -> UpdateInfo:
    """Download marvin_update.json and check every field before anything else uses it.

    Example of the file (written by src/make_release.py):
        {"app": "MARVIN", "version": "1.4", "archive": "marvin-1.4.tar.gz", "archive_sha256": "<64 hex>",
         "archive_bytes": 1234567, "release_page": "https://github.com/waadgo/MARVIN/releases/tag/v1.4"}
    Raises:
        UpdateError when the file cannot be downloaded or a field is wrong.
    """
    info_bytes, _, _ = fetch_bytes(info_address, UPDATE_INFO_TIMEOUT_SECONDS, MAX_UPDATE_INFO_BYTES)
    try:
        # `bytes.decode("utf-8")` turns bytes into text; `json.loads` parses JSON text.
        info = json.loads(info_bytes.decode("utf-8"))
    except ValueError:
        raise UpdateError("marvin_update.json is not valid JSON") from None
    if not isinstance(info, dict) or info.get("app") != "MARVIN":
        raise UpdateError("marvin_update.json does not describe MARVIN")
    version = info.get("version")
    if version_tuple(version) is None:
        raise UpdateError(f"marvin_update.json has no valid version: {version!r}")
    # The archive's name is fixed by the version, so the file cannot point anywhere else (no "/" or "..").
    expected_archive_name = f"marvin-{version}.tar.gz"
    if info.get("archive") != expected_archive_name:
        raise UpdateError(f"marvin_update.json names the archive {info.get('archive')!r}, "
                          f"expected {expected_archive_name!r}")
    archive_sha256 = info.get("archive_sha256")
    if not is_lowercase_hex(archive_sha256, 64):
        raise UpdateError("marvin_update.json has no valid SHA-256 checksum")
    archive_bytes = info.get("archive_bytes")
    if (not isinstance(archive_bytes, int) or isinstance(archive_bytes, bool) or archive_bytes < 1
            or archive_bytes > MAX_UPDATE_ARCHIVE_BYTES):
        raise UpdateError(f"marvin_update.json has a wrong archive size: {archive_bytes!r}")
    release_page = info.get("release_page", "")
    # Only a web address is shown as the release page; anything else is dropped.
    if not isinstance(release_page, str) or not release_page.startswith("https://"):
        release_page = ""
    # MARVIN 1.4: optional urgency ("normal" | "critical") and plain-text notice ("message").
    raw_urgency = info.get("urgency", "normal")
    urgency = raw_urgency if raw_urgency in ("normal", "critical") else "normal"
    raw_message = info.get("message", "")
    message = raw_message.strip()[:600] if isinstance(raw_message, str) else ""
    # The archive sits beside marvin_update.json: replace the address's last part by the archive's name.
    # `text.rsplit("/", 1)` cuts once at the last "/": ".../download/marvin_update.json" ->
    # [".../download", "marvin_update.json"]. On GitHub the result is
    # https://github.com/waadgo/MARVIN/releases/latest/download/marvin-1.4.tar.gz, which GitHub redirects
    # to the newest release's archive.
    address_folder = info_address.rsplit("/", 1)[0]
    archive_address = f"{address_folder}/{expected_archive_name}"
    # DEBUG CHECK: archive_address ends with "/marvin-<version>.tar.gz".
    return UpdateInfo(version, expected_archive_name, archive_sha256, archive_bytes, release_page,
                      archive_address, urgency=urgency, message=message)


def ask_yes_no(question_lines: List[str], input_stream, output_stream) -> bool:
    """Print the question and read the answer; at most three tries, like install_marvin.sh.

    Parameters:
        question_lines: the lines printed before "Answer yes/no: ".
        input_stream:   where the answer is read (sys.stdin).
        output_stream:  where the question is printed (sys.stdout).
    Returns:
        True for yes / y (any case), False for no / n, three other answers, or the end of the input
        (nobody can type).
    """
    for line in question_lines:
        print(line, file=output_stream)
    for _ in range(3):
        # `end=""` keeps the cursor on the same line; flush=True shows the text before the program waits.
        print("Answer yes/no: ", end="", file=output_stream, flush=True)
        # `readline()` returns one typed line with its line end, or "" at the end of the input.
        answer_line = input_stream.readline()
        if answer_line == "":
            print("", file=output_stream)
            return False
        # `.strip()` drops spaces and the line end; `.lower()` makes "YES" and "Yes" equal to "yes".
        answer = answer_line.strip().lower()
        if answer in ("yes", "y"):
            return True
        if answer in ("no", "n"):
            return False
        print("Please type yes or no.", file=output_stream)
    return False


def remove_download_leftovers(download_folder: str, archive_name: str) -> None:
    """Remove this program's own files from update_download/ and the folder itself when it is empty.

    Only the known names are removed (the archive and the 7 file names), never anything else, and the
    folder only with os.rmdir, which refuses a folder that still holds something.
    """
    known_names = [archive_name] + list(APP_FILE_NAMES)
    for known_name in known_names:
        known_path = os.path.join(download_folder, known_name)
        # `os.path.isfile` is True for a regular file (a link to one counts too; os.remove removes the link).
        if os.path.isfile(known_path) or os.path.islink(known_path):
            try:
                os.remove(known_path)
            except OSError:
                pass
    try:
        os.rmdir(download_folder)
    except OSError:
        # Missing (nothing was made) or not empty (someone put a file there): left as it is.
        pass


def unpack_known_files(archive_path: str, version: str, download_folder: str) -> None:
    """Unpack the 7 known files of marvin-<version>.tar.gz into download_folder, refusing anything else.

    The archive must hold the folder "marvin-<version>/" and in it exactly the files of APP_FILE_NAMES,
    each a regular file of at most MAX_APP_FILE_BYTES. Any other entry (another name, a link, a device,
    a path with "..") makes the whole archive refused, so nothing outside download_folder is ever
    written. tarfile's own `filter=` option is not used: Python 3.8 builds before 3.8.17 lack it.
    Raises:
        UpdateError for a damaged archive or any unexpected entry.
    """
    top_folder = f"marvin-{version}"
    # The archive names that are allowed: "marvin-1.4/marvin.html", ... `{...: ...}` builds a dictionary.
    expected_paths = {}
    for file_name in APP_FILE_NAMES:
        expected_paths[f"{top_folder}/{file_name}"] = file_name
    found_names = set()
    try:
        # `tarfile.open(path, "r:gz")` opens a gzip-compressed tar archive for reading.
        with tarfile.open(archive_path, mode="r:gz") as archive:
            # `archive.getmembers()` lists every entry (files, folders, links) with its name and type.
            for member in archive.getmembers():
                # The top folder's own entry is allowed and skipped (it holds no data).
                if member.name in (top_folder, top_folder + "/") and member.isdir():
                    continue
                if member.name not in expected_paths or not member.isfile():
                    raise UpdateError(f"the archive holds an unexpected entry: {member.name!r}")
                if member.size > MAX_APP_FILE_BYTES:
                    raise UpdateError(f"{member.name} in the archive is too large ({member.size} bytes)")
                file_name = expected_paths[member.name]
                if file_name in found_names:
                    raise UpdateError(f"the archive holds {member.name} twice")
                found_names.add(file_name)
                # `archive.extractfile(member)` gives a readable file object for that entry's bytes.
                member_file = archive.extractfile(member)
                if member_file is None:
                    raise UpdateError(f"cannot read {member.name} from the archive")
                member_bytes = member_file.read()
                # The program files must be runnable; the others only readable. 0o755 = rwxr-xr-x,
                # 0o644 = rw-r--r-- (the owner may change them; others may read, as for any program).
                file_mode = 0o755 if file_name in EXECUTABLE_APP_FILE_NAMES else 0o644
                target_path = os.path.join(download_folder, file_name)
                with open(target_path, mode="wb") as target_file:
                    target_file.write(member_bytes)
                os.chmod(target_path, file_mode)
    # tarfile.TarError: not a tar archive; OSError: a file problem (gzip.BadGzipFile is one); EOFError:
    # the archive ends too early; zlib.error: damaged compressed data.
    except (tarfile.TarError, OSError, EOFError, zlib.error) as archive_error:
        raise UpdateError(f"could not unpack the archive ({archive_error})") from None
    # `set(...) - set(...)` keeps the names that were expected but not found.
    missing_names = sorted(set(APP_FILE_NAMES) - found_names)
    if missing_names:
        raise UpdateError(f"the archive lacks {', '.join(missing_names)}")


def check_unpacked_program(download_folder: str, version: str) -> None:
    """Make sure the new marvin_open.py is the announced version and that this Python can read it.

    `compile(text, name, "exec")` parses the program without running it; a syntax error (for example
    a feature of a newer Python) raises SyntaxError, and the update is then refused instead of leaving a
    program that cannot start.
    """
    program_path = os.path.join(download_folder, "marvin_open.py")
    with open(program_path, mode="r", encoding="utf-8") as program_file:
        program_text = program_file.read()
    if f'MARVIN_VERSION = "{version}"' not in program_text:
        raise UpdateError(f"the new marvin_open.py is not version {version}")
    try:
        compile(program_text, program_path, "exec")
    except SyntaxError as syntax_error:
        raise UpdateError(f"the new marvin_open.py does not run with this Python ({syntax_error})") from None


def install_update(program_folder: str, info: UpdateInfo) -> None:
    """Download, check, unpack and put in place the release described by info.

    Steps: (1) update_download/ in the program's folder (same disk, so a rename moves a file in one step);
    (2) the archive, with the size and the SHA-256 checksum compared to marvin_update.json; (3) the 7
    known files unpacked into update_download/; (4) the new program checked; (5) each file moved over the
    old one with os.replace (a file that is being read keeps its old contents until it is closed);
    (6) update_download/ removed when empty. The replaced files are not kept: every version stays
    available on the GitHub releases page.
    Raises:
        UpdateError; the old files are then all still in place (nothing is replaced before step 5).
    """
    download_folder = os.path.join(program_folder, UPDATE_DOWNLOAD_FOLDER_NAME)
    archive_path = os.path.join(download_folder, info.archive_name)
    try:
        # `os.makedirs(..., exist_ok=True)` makes the folder, or does nothing when it is there.
        os.makedirs(download_folder, exist_ok=True)
        _, archive_sha256, archive_bytes = fetch_bytes(info.archive_address, UPDATE_ARCHIVE_TIMEOUT_SECONDS,
                                                       MAX_UPDATE_ARCHIVE_BYTES, target_path=archive_path)
        if archive_bytes != info.archive_bytes:
            raise UpdateError(f"the archive has {archive_bytes} bytes, marvin_update.json says {info.archive_bytes}")
        # `hmac.compare_digest` compares the two texts; a difference means a damaged or different file.
        if not hmac.compare_digest(archive_sha256, info.archive_sha256):
            raise UpdateError(f"the archive's SHA-256 is {archive_sha256}, expected {info.archive_sha256}; "
                              f"nothing was changed")
        unpack_known_files(archive_path, info.version, download_folder)
        check_unpacked_program(download_folder, info.version)
        # marvin_open.py goes last, so the program that starts next sees a complete set of files.
        replacement_order = []
        for file_name in APP_FILE_NAMES:
            if file_name != "marvin_open.py":
                replacement_order.append(file_name)
        replacement_order.append("marvin_open.py")
        # DEBUG CHECK: replacement_order has the 7 names of APP_FILE_NAMES, ending with "marvin_open.py".
        for file_name in replacement_order:
            # `os.replace(source, target)` renames source to target and replaces target in one step.
            os.replace(os.path.join(download_folder, file_name), os.path.join(program_folder, file_name))
    except OSError as file_error:
        raise UpdateError(f"could not write in {program_folder} ({file_error})") from None
    finally:
        remove_download_leftovers(download_folder, info.archive_name)


def run_update_check(program_folder: str, environment: Dict[str, str], explicit: bool, input_stream,
                     output_stream, auto_apply: bool = False) -> str:
    """Check for a newer release and, after a yes (or with auto_apply), install it.

    Parameters:
        program_folder: the copy to update (PROGRAM_FOLDER).
        environment:    os.environ (MARVIN_UPDATE_URL is read from it).
        explicit:       True for `marvin --update` (messages for every outcome, errors raised);
                        False for the automatic check (silent unless a newer version is offered).
        input_stream, output_stream: sys.stdin and sys.stdout (parameters for the tests).
        auto_apply:     MARVIN 1.4: True when `--auto-update` or `"auto_update": true` in
                        update_check.json installs verified updates without prompting yes/no.
    Returns:
        "updated", "declined", "current" (no newer version, or the newer one was refused before), or
        "failed" (automatic check only; the explicit check raises UpdateError instead).
    """
    # The stored state; `x or {}` gives an empty dictionary when read_update_state returned None.
    state = read_update_state(program_folder) or {}
    if not explicit:
        # The time is written BEFORE the network is used, so a computer whose network hangs waits at
        # most once a day. `int(time.time())` = whole seconds since 1970-01-01 UTC.
        state["last_check_seconds"] = int(time.time())
        write_update_state(program_folder, state)
    try:
        info = read_update_info(update_info_address(environment))
    except UpdateError:
        if explicit:
            raise
        return "failed"
    if not is_newer_version(info.version, MARVIN_VERSION):
        if explicit:
            print(f"marvin: MARVIN {MARVIN_VERSION} is the newest version.", file=output_stream)
        return "current"
    is_critical = info.urgency == "critical"
    # MARVIN 1.4: normal updates respect a prior "no"; critical data-safety updates keep reminding on
    # every launch until the copy is upgraded.
    if not explicit and not is_critical and state.get("declined_version") == info.version:
        return "current"
    # `urllib.parse.urlsplit(address).hostname` = the computer named in the address ("github.com").
    host_name = urllib.parse.urlsplit(info.archive_address).hostname or info.archive_address
    # Megabytes with one decimal: 1234567 bytes -> "1.2 MB".
    size_text = f"{info.archive_bytes / 1e6:.1f} MB"
    should_auto = bool(auto_apply or state.get("auto_update") is True)
    if should_auto:
        print(f"marvin: auto-updating MARVIN {MARVIN_VERSION} -> {info.version} ({size_text} from {host_name}, SHA-256 verified)...",
              file=output_stream, flush=True)
        if info.message:
            print(f"  Notice: {info.message}", file=output_stream, flush=True)
    else:
        question_lines = []
        if is_critical:
            question_lines.append("========================================================================")
            question_lines.append(f"IMPORTANT SAFETY UPDATE: MARVIN {info.version} is available (you have {MARVIN_VERSION}).")
            if info.message:
                question_lines.append(f"Reason: {info.message}")
            question_lines.append("========================================================================")
        else:
            question_lines.append(f"MARVIN {info.version} is available (you have {MARVIN_VERSION}).")
            if info.message:
                question_lines.append(f"Notice: {info.message}")
        if info.release_page:
            question_lines.append(f"What changed: {info.release_page}")
        question_lines.append(f"Do you want to update? I will download {info.archive_name} ({size_text}) from "
                              f"{host_name}, check its SHA-256 checksum, and replace the MARVIN files in {program_folder}.")
        if not ask_yes_no(question_lines, input_stream, output_stream):
            if is_critical:
                # Critical safety updates are NOT permanently silenced by "no": ask again next launch.
                state["declined_version"] = None
                state["last_check_seconds"] = None
                write_update_state(program_folder, state)
                print(f"Not updated. Because MARVIN {info.version} is marked as a critical safety update, "
                      f"MARVIN will remind you again at the next launch. Run  marvin --update  any time.",
                      file=output_stream)
            else:
                state["declined_version"] = info.version
                write_update_state(program_folder, state)
                print(f"Not updated. Type  marvin --update  to update later. To stop these questions, set "
                      f'"check_for_updates" to false in {update_state_path(program_folder)}', file=output_stream)
            return "declined"
    try:
        install_update(program_folder, info)
    except UpdateError as update_error:
        if explicit:
            raise
        print(f"marvin: the update failed, MARVIN {MARVIN_VERSION} is unchanged: {update_error}", file=output_stream)
        return "failed"
    state["declined_version"] = None
    write_update_state(program_folder, state)
    print(f"marvin: updated to MARVIN {info.version}.", file=output_stream, flush=True)
    return "updated"


def restart_with_new_program(program_folder: str, argv: List[str]) -> None:
    """Replace this process by the new marvin_open.py with the same arguments (does not return).

    `os.execv(program, arguments)` replaces the running program by another one in the same process: the
    terminal, Ctrl+C and the exit status pass to the new program. "--no-update-check" goes first (before
    any "--" that would turn it into a path), so the new program does not ask again.
    """
    new_program_path = os.path.join(program_folder, "marvin_open.py")
    # `sys.executable` is the Python running now; the first list item is the name the program sees.
    os.execv(sys.executable, [sys.executable, new_program_path, "--no-update-check"] + list(argv))


def sync_site_tools_on_update(
    output_stream,
    input_stream=None,
    allow_prompt: bool = False,
    search_roots: Optional[Sequence[str]] = None,
    announce_existing: bool = True,
) -> bool:
    """Refresh or safely opt-in link a shared `site_tools.json` during `marvin --update` or first launch.

    1. If `~/.config/marvin/tools.json` carries a `site_config_source` pointer file whose target changed,
       update `site_config` automatically.
    2. If no `site_config` is saved yet but a trusted admin/env config exists (`MARVIN_SITE_TOOLS_CONFIG`,
       beside `PROGRAM_FOLDER`, `/etc/marvin/site_tools.json`, `/usr/local/share/marvin/site_tools.json`,
       or `/opt/marvin/site_tools.json`), persist the link automatically.
    3. Otherwise, when `allow_prompt=True` and the user has not opted out (`site_config_declined`), scan
       local shared mounts (`discover_shared_site_configs`) for readable non-world-writable
       `marvin_containers/site_tools.json` folders, display the owner/group and ready tool count, and ask
       yes/no before saving into `~/.config/marvin/tools.json`.
    """
    try:
        user_cfg = load_user_tools_config()
        changed = False
        site_src = str(user_cfg.get("site_config_source", "")).strip()
        if site_src:
            src_real = os.path.realpath(os.path.expanduser(site_src))
            if os.path.isfile(src_real):
                parsed_src = _parse_tools_config_file(src_real)
                ptr = str(parsed_src.get("site_config", "")).strip()
                if ptr:
                    target_real = os.path.realpath(os.path.expanduser(ptr))
                    if os.path.isfile(target_real) and target_real != str(user_cfg.get("site_config", "")).strip():
                        user_cfg["site_config"] = target_real
                        changed = True
        active_site = resolve_site_tools_config_path(user_cfg)
        if active_site and not str(user_cfg.get("site_config", "")).strip():
            # Auto-persist a newly discovered trusted admin/env site config.
            user_cfg["site_config"] = active_site
            changed = True
        if changed:
            save_tools_config(user_cfg)
        if active_site:
            if announce_existing:
                effective = load_tools_config()
                sdirs = collect_tool_search_dirs([], effective)
                ready_count = sum(
                    1 for spec in PROCESSING_TOOLS_CATALOG
                    if resolve_tool_descriptor(spec, effective, sdirs)["available"]
                )
                print(
                    f"marvin: shared processing tools linked via {active_site} "
                    f"({ready_count}/{len(PROCESSING_TOOLS_CATALOG)} tools ready).",
                    file=output_stream,
                )
            return True

        # No active site_config yet: optionally discover a shared lab container hub and ask yes/no.
        declined = set(user_cfg.get("site_config_declined", []))
        if "*" in declined:
            return False
        if not allow_prompt:
            return False
        candidates = [
            c for c in discover_shared_site_configs(search_roots=search_roots)
            if c["path"] not in declined
        ]
        if not candidates:
            return False
        best = candidates[0]
        in_stream = input_stream if input_stream is not None else sys.stdin
        question_lines = [
            "MARVIN found a shared read-only container folder on this workstation:",
            f"  Config : {best['path']}",
            f"  Owner  : {best['owner']}:{best['group']}",
            f"  Tools  : {best['ready_count']}/{best['total_count']} ready ({', '.join(best['tool_names'])})",
            "Do you want to link these shared containers into ~/.config/marvin/tools.json?",
        ]
        if ask_yes_no(question_lines, in_stream, output_stream):
            user_cfg["site_config"] = best["path"]
            if best.get("source_path"):
                user_cfg["site_config_source"] = best["source_path"]
            user_cfg["site_config_declined"] = []
            saved = save_tools_config(user_cfg)
            print(
                f"marvin: linked shared site_config -> {best['path']} "
                f"({best['ready_count']}/{best['total_count']} tools ready; saved in {saved}).",
                file=output_stream,
            )
            return True
        new_declined = list(user_cfg.get("site_config_declined", []))
        if best["path"] not in new_declined:
            new_declined.append(best["path"])
        user_cfg["site_config_declined"] = new_declined
        save_tools_config(user_cfg)
        print(
            f"Not linked. You can link it any time with:  marvin --set-site-config {best['path']}",
            file=output_stream,
        )
        return False
    except Exception:
        # Never fail `marvin --update` or startup over an optional site-config check.
        return False


def update_command(program_folder: str, environment: Dict[str, str], auto_apply: bool = False) -> int:
    """`marvin --update`: check now (also when checks are turned off or were done today), ask, stop.

    Returns:
        EXIT_OK (0) when the copy is up to date, was updated, or the user answered no;
        EXIT_INPUT_PROBLEM (2) when this copy cannot be updated or the check or the download failed.
    """
    problem = update_copy_problem(program_folder)
    if problem is not None:
        print(f"marvin: {problem}", file=sys.stderr)
        return EXIT_INPUT_PROBLEM
    try:
        outcome = run_update_check(program_folder, environment, True, sys.stdin, sys.stdout, auto_apply=auto_apply)
    except UpdateError as update_error:
        print(f"marvin: {update_error}", file=sys.stderr)
        return EXIT_INPUT_PROBLEM
    if outcome == "updated":
        # Invoke the NEWLY installed marvin_open.py --sync-site-config when supported so any post-update
        # site_config discovery or linking runs from the new version immediately inside `marvin --update`.
        new_program = os.path.join(program_folder, "marvin_open.py")
        supports_sync = False
        try:
            with open(new_program, mode="r", encoding="utf-8", errors="ignore") as prog_fh:
                supports_sync = "--sync-site-config" in prog_fh.read()
        except OSError:
            supports_sync = False
        if supports_sync:
            try:
                subprocess.run([sys.executable, new_program, "--sync-site-config"], env=dict(environment), check=False)
                return EXIT_OK
            except OSError:
                pass
        sync_site_tools_on_update(
            sys.stdout, input_stream=sys.stdin, allow_prompt=(sys.stdin.isatty() and sys.stderr.isatty()), announce_existing=True
        )
    elif outcome == "current":
        sync_site_tools_on_update(
            sys.stdout, input_stream=sys.stdin, allow_prompt=(sys.stdin.isatty() and sys.stderr.isatty()), announce_existing=True
        )
    return EXIT_OK


def automatic_update_check(program_folder: str, environment: Dict[str, str], arguments: argparse.Namespace,
                           argv: List[str]) -> None:
    """The check at the start of `marvin`: returns quietly in every case except after an update, when the
    new program takes over this process (restart_with_new_program does not return)."""
    if update_copy_problem(program_folder) is not None:
        return
    # `stream.isatty()` is True when the stream is a terminal window (not a file, a pipe or a batch job).
    on_terminal = sys.stdin.isatty() and sys.stderr.isatty()
    state = read_update_state(program_folder)
    if not automatic_check_wanted(arguments, environment, on_terminal, state, time.time()):
        return
    try:
        auto_flag = bool(getattr(arguments, "auto_update", False))
        outcome = run_update_check(program_folder, environment, False, sys.stdin, sys.stdout, auto_apply=auto_flag)
    # `Exception` catches every ordinary error: a mistake in the update code must never stop the viewer.
    except Exception as unexpected_error:
        print(f"marvin: the update check stopped ({type(unexpected_error).__name__}: {unexpected_error}); "
              f"MARVIN opens as usual.", file=sys.stderr)
        return
    if outcome == "updated":
        restart_with_new_program(program_folder, argv)


# =====================================================================================================
# SECTION 13c. A `marvin` that links into a shared folder gets the user's own copy (once, no question)
# =====================================================================================================
#
# Why: a lab may keep the 7 MARVIN files in one shared folder that its members may read but not change.
# Members whose earlier install only made the link have ~/.local/bin/marvin -> <shared
# folder>/marvin_open.sh. That folder has no update_check.json, so section 13b never updates it (and must
# not: it belongs to someone else). This section moves such a member to an own copy, which then updates
# itself from GitHub (each update still asks yes/no).
#
# What happens, in order (each step is one function below):
#   1. Gather four facts about the folder of this program and the user's link (shared_folder_facts):
#      update_check.json beside this program? all 7 files beside it? may this user write to the folder?
#      does ~/.local/bin/marvin resolve to this folder's marvin_open.sh?
#   2. Decide (own_copy_wanted, no file access): only when this is NOT a copy, IS a complete release
#      folder (a git clone's src/launcher/ has no marvin.html beside it), is NOT writable (the folder's
#      owner, who may write there, is never moved), the link points here, and the quiet rules of 13b hold.
#   3. Print one line, run `bash <this folder>/install_marvin.sh` (the same command the lab shared; it
#      copies the files into ~/.local/share/marvin and moves the link), and check its result
#      (own_copy_problem).
#   4. Start the copy's marvin_open.py with the same arguments (os.execv); the copy runs its own
#      automatic update check at once (13b), so a newer release is offered right away.
#   Any failure: one line, and MARVIN opens from the shared folder as before (move_to_own_copy).

# The longest wait for install_marvin.sh, in seconds (5 minutes). It copies about 5 MB and normally
# needs about a second; the limit only keeps a hung shared disk from blocking the start forever.
OWN_COPY_INSTALL_TIMEOUT_SECONDS = 300


def marvin_link_path(home_folder: str) -> str:
    """The place of the command `marvin` that install_marvin.sh makes: <home>/.local/bin/marvin.

    Parameters:
        home_folder: the user's home folder ($HOME), for example "/home/alex".
    Returns:
        The path text, for example "/home/alex/.local/bin/marvin" (it may or may not exist).
    """
    # `os.path.join(a, b, c)` puts the parts together with "/" between them. install_marvin.sh uses
    # the same default ("$HOME/.local/bin").
    return os.path.join(home_folder, ".local", "bin", "marvin")


def own_copy_folder(home_folder: str) -> str:
    """The folder of the user's own copy that install_marvin.sh makes: <home>/.local/share/marvin."""
    # The installer's default install folder ("$HOME/.local/share/marvin"); it is run with no options.
    return os.path.join(home_folder, ".local", "share", "marvin")


def shared_folder_facts(program_folder: str, home_folder: str) -> Tuple[bool, bool, bool, bool]:
    """Look at the folder of this program and at the user's `marvin` link (reads only, changes nothing).

    Parameters:
        program_folder: the folder of the running marvin_open.py (PROGRAM_FOLDER).
        home_folder:    the user's home folder ($HOME).
    Returns:
        (has_state_file, has_all_files, folder_writable, link_points_here), four True / False values:
            has_state_file   update_check.json is beside this program (a copy made by install_marvin.sh);
            has_all_files    all 7 APP_FILE_NAMES are beside it (a release folder, not a git clone);
            folder_writable  this user may write to the folder (its owner, or a private folder);
            link_points_here <home>/.local/bin/marvin is a symbolic link that leads to this folder's
                             marvin_open.sh.
    Example (a lab member of a read-only lab folder):
        shared_folder_facts("/data/lab/marvin", "/home/alex") -> (False, True, False, True)
    """
    # update_state_path (section 13b) = <program_folder>/update_check.json; `os.path.isfile` is True
    # only for an existing ordinary file (False for a folder or a missing name).
    has_state_file = os.path.isfile(update_state_path(program_folder))
    # All 7 files: start with True and turn it False at the first file that is missing. The `for` loop
    # takes the names of APP_FILE_NAMES (section 1) one at a time, for example "marvin.html".
    # DEBUG CHECK: in a git clone's src/launcher/ has_all_files is False (marvin.html is two folders up).
    has_all_files = True
    for file_name in APP_FILE_NAMES:
        if not os.path.isfile(os.path.join(program_folder, file_name)):
            has_all_files = False
    # `os.access(path, os.W_OK)` asks the system whether this user may write there (create, rename or
    # remove names in the folder), with the folder's permission bits and its access lists.
    folder_writable = os.access(program_folder, os.W_OK)
    # The link: `os.path.islink` is True for a symbolic link (also one whose target is gone). A plain
    # file, a missing name or a link elsewhere leaves link_points_here False.
    link_path = marvin_link_path(home_folder)
    link_points_here = False
    if os.path.islink(link_path):
        # `os.path.realpath` follows every symbolic link in the path (also a chain of links, and links
        # in the folder names) and gives the final real path. Comparing the two real paths treats
        # "/data/lab/marvin" and a linked name for the same folder as the same place.
        # DEBUG CHECK: for a lab member, both sides are "<real lab folder>/marvin_open.sh".
        link_target_real_path = os.path.realpath(link_path)
        shared_program_real_path = os.path.realpath(os.path.join(program_folder, "marvin_open.sh"))
        link_points_here = link_target_real_path == shared_program_real_path
    return has_state_file, has_all_files, folder_writable, link_points_here


def own_copy_wanted(arguments: argparse.Namespace, environment: Dict[str, str], on_terminal: bool,
                    has_state_file: bool, has_all_files: bool, folder_writable: bool,
                    link_points_here: bool) -> bool:
    """Decide whether this start makes the user's own copy (no file access, no network; for the tests).

    Parameters:
        arguments, environment, on_terminal: as for quiet_rules_allow (section 13b).
        has_state_file, has_all_files, folder_writable, link_points_here: from shared_folder_facts.
    Returns:
        True only when every condition holds: not a copy, a complete release folder, not writable by
        this user, the user's `marvin` links here, and the quiet rules allow it. False otherwise.
    Example:
        own_copy_wanted(<plain start>, {}, True, False, True, False, True)  -> True  (a lab member)
        the same with folder_writable=True                                  -> False (the folder's owner)
    """
    # A copy made by install_marvin.sh is updated by section 13b instead; nothing to move.
    if has_state_file:
        return False
    # Not a complete release folder (for example a git clone's src/launcher/, or a folder with only the
    # program): its install_marvin.sh could not copy the 7 files, so it is left alone.
    if not has_all_files:
        return False
    # The folder's owner (or anyone who may change it) keeps using it: only readers are moved.
    if folder_writable:
        return False
    # Only a user whose own command `marvin` leads here; someone who runs the program by another way
    # (an alias, a script, a full path without such a link) chose that way on purpose.
    if not link_points_here:
        return False
    # The same quiet rules as the automatic update check: --png, --dry-run, --no-update-check,
    # MARVIN_NO_UPDATE_CHECK set to anything but 0, or no terminal keep this start unchanged.
    if not quiet_rules_allow(arguments, environment, on_terminal):
        return False
    # Every condition holds: make the copy.
    return True


def own_copy_problem(installer_status: int, copy_folder: str, link_path: str) -> Optional[str]:
    """Check what install_marvin.sh left behind; say what is wrong, or None when the copy is ready.

    Parameters:
        installer_status: the installer's exit status (0 = done).
        copy_folder:      <home>/.local/share/marvin (own_copy_folder).
        link_path:        <home>/.local/bin/marvin (marvin_link_path).
    Returns:
        None when the installer ended with 0, the copy holds marvin_open.py and update_check.json (the
        mark of a copy, which also stops the copy from moving again), and the link leads to the copy's
        marvin_open.sh; otherwise a short text for the failure line, for example
        "install_marvin.sh ended with exit status 2".
    """
    # The installer says itself why it stopped (on the terminal); its exit status names the failure here.
    if installer_status != 0:
        return f"install_marvin.sh ended with exit status {installer_status}"
    # The program that os.execv will start must be there.
    if not os.path.isfile(os.path.join(copy_folder, "marvin_open.py")):
        return f"{copy_folder} has no marvin_open.py"
    # Without update_check.json the copy would neither update itself nor be recognised as a copy, and
    # starting it would not be safe from repeating this step; so it is required before any start.
    if not os.path.isfile(update_state_path(copy_folder)):
        return f"{copy_folder} has no {UPDATE_STATE_FILE_NAME}"
    # Real paths on both sides, as in shared_folder_facts.
    link_target_real_path = os.path.realpath(link_path)
    copy_program_real_path = os.path.realpath(os.path.join(copy_folder, "marvin_open.sh"))
    if not os.path.islink(link_path) or link_target_real_path != copy_program_real_path:
        return f"{link_path} does not point to {os.path.join(copy_folder, 'marvin_open.sh')}"
    # Every check passed: the copy is ready to start.
    return None


def move_to_own_copy(program_folder: str, environment: Dict[str, str], arguments: argparse.Namespace,
                     argv: List[str]) -> None:
    """The step at the start of `marvin` (called by main() before --update and before the update check).

    Returns quietly when nothing is to be done (the usual case: a copy, a git clone, the folder's owner,
    a script). When the user's own copy was made, the copy's marvin_open.py replaces this process with
    the same arguments (os.execv does not return). On any failure after its notice it prints one line
    and returns, so MARVIN opens from the shared folder as before (an unexpected error before the notice
    returns silently); it never raises an ordinary error.

    Parameters:
        program_folder: PROGRAM_FOLDER (the shared folder in the case this step is for).
        environment:    os.environ; HOME and MARVIN_NO_UPDATE_CHECK are read, and the installer gets it.
        arguments:      the parsed command line (for the quiet rules).
        argv:           the command-line arguments after the program name, passed on unchanged.
    """
    # The command the user can type by hand when something fails (named in the failure line).
    installer_path = os.path.join(program_folder, "install_marvin.sh")
    # True once the notice below was printed. An unexpected error before it (for example no usable
    # standard input) concerns a start that is not this case, so it stays silent instead.
    notice_shown = False
    # `try ... except Exception`: every ordinary error (a disk that hangs, a missing bash, a timeout)
    # ends in the one failure line below; a mistake here must never stop the viewer from opening.
    try:
        # $HOME, as install_marvin.sh uses it. Without it there is no home folder to copy into.
        home_folder = environment.get("HOME", "")
        if home_folder == "":
            return
        # `stream.isatty()` is True when the stream is a terminal window (not a file, a pipe or a batch
        # job). Both the input and the error output, as for the update check in section 13b.
        on_terminal = sys.stdin.isatty() and sys.stderr.isatty()
        # Step 1 and 2: the facts, then the decision. `a, b, c, d = function(...)` unpacks the four
        # values of the returned tuple into four names, in order.
        has_state_file, has_all_files, folder_writable, link_points_here = shared_folder_facts(
            program_folder, home_folder)
        # Not this case (the usual start: a copy, a git clone, the folder's owner, a script): nothing to do.
        if not own_copy_wanted(arguments, environment, on_terminal, has_state_file, has_all_files,
                               folder_writable, link_points_here):
            return
        # Step 3: say what happens and why (one line, on the error output, which is the terminal).
        copy_folder = own_copy_folder(home_folder)
        link_path = marvin_link_path(home_folder)
        print(f"marvin: MARVIN is copied into your home folder ({copy_folder}) so that it can update "
              f"itself from GitHub; this happens only once.", file=sys.stderr, flush=True)
        notice_shown = True
        # `sys.stdout.flush()` writes out what Python still holds in its buffer, so this program's
        # earlier output appears before the installer's.
        sys.stdout.flush()
        # `subprocess.run(list)` starts the program and waits until it ends. No stdin / stdout / stderr
        # arguments: the installer prints to this terminal directly. It asks a question only when it
        # finds no Python 3.8+; it looks in the same places as marvin_open.sh, which normally found the
        # Python that runs this program. `env=dict(environment)`: the same environment (HOME, PATH).
        # `timeout=...`: after that many seconds the installer is stopped and TimeoutExpired is raised
        # (caught below). The exit status is in `.returncode`.
        completed = subprocess.run(["bash", installer_path], env=dict(environment),
                                   timeout=OWN_COPY_INSTALL_TIMEOUT_SECONDS)
        # DEBUG CHECK: completed.returncode == 0 after a normal install.
        problem = own_copy_problem(completed.returncode, copy_folder, link_path)
        if problem is None:
            # Step 4: start the copy with the same arguments. No "--no-update-check" is added (unlike
            # restart_with_new_program in 13b): the copy's own automatic check is wanted now. The copy
            # holds update_check.json, so it never comes back to this step.
            copy_program_path = os.path.join(copy_folder, "marvin_open.py")
            # os.execv drops what Python still holds in its output buffers, so they are written first.
            sys.stdout.flush()
            sys.stderr.flush()
            # `os.execv(program, arguments)` replaces this process by `sys.executable` (the Python
            # running now) with the copy's program; the first list item is the name the program sees.
            # The terminal, Ctrl+C and the exit status pass to the copy. It does not return.
            os.execv(sys.executable, [sys.executable, copy_program_path] + list(argv))
    # `Exception` catches ordinary errors (OSError, subprocess.TimeoutExpired, ...), not Ctrl+C.
    except Exception as unexpected_error:
        # Before the notice: not the shared-folder case as far as is known; MARVIN goes on silently.
        if not notice_shown:
            return
        problem = f"{type(unexpected_error).__name__}: {unexpected_error}"
    # Only a failure reaches this line (every other path returned or replaced this process).
    print(f"marvin: your own copy of MARVIN could not be made ({problem}); MARVIN opens from "
          f"{program_folder} as before. To try by hand:  bash {installer_path}", file=sys.stderr, flush=True)


# =====================================================================================================
# SECTION 14. Command line and main()
# =====================================================================================================


def build_argument_parser() -> argparse.ArgumentParser:
    """Define the options and the --help text."""
    # RawDescriptionHelpFormatter keeps the line breaks of the description and epilog as written.
    # allow_abbrev=False: "--li" is NOT accepted for "--list" (section 5 relies on full option names).
    # marvin_open.sh puts the name it was called by in the environment variable MARVIN_COMMAND_NAME.
    # `os.environ.get(name, "")` returns its text, or "" when it is not set (marvin_open.py run directly).
    called_as_marvin = os.environ.get("MARVIN_COMMAND_NAME", "") == "marvin"
    # The name and the examples follow the way the user calls the program; the options are the same.
    # DEBUG CHECK: `marvin --help` starts with "usage: marvin ".
    if called_as_marvin:
        program_name = "marvin"
        examples_text = (
            "examples:\n"
            "  marvin                                          open MARVIN, then choose files in it\n"
            "  marvin scan.mnc labels.mnc\n"
            "  marvin /data/study/*.mnc\n"
            "  marvin -v T1.mgz -l aseg.mgz --lut FreeSurferColorLUT.txt --opacity 0.4\n"
            "  marvin -v pet.mnc --colormap hot -v t1.mnc -s my_seg.mnc\n"
            "  marvin --list subjects.csv                      a .csv or .txt list of files\n"
            "  marvin -v T1.mgz --view place.json --png figure.png\n"
            "  marvin --dry-run --list subjects.csv            only check the files\n"
            "\n"
            "from home: connect to the workstation with ssh, run `marvin --port 8765 scan.mnc` there, run the\n"
            "  `ssh -L` line it prints in a second terminal at home, then open the printed address at home.\n"
        )
    else:
        program_name = "marvin_open.py"
        examples_text = (
            "examples:\n"
            "  python3 marvin_open.py scan.mnc labels.mnc\n"
            "  python3 marvin_open.py --list paths.txt\n"
            "  python3 marvin_open.py --list subjects.csv\n"
            "  ./marvin_open.sh /data/study/*.mnc\n"
            "  python3 marvin_open.py --root /data/study --no-browser\n"
            "  ssh -L 8765:127.0.0.1:8765 workstation python3 marvin_open.py --port 8765 --no-browser /path/*.mnc\n"
            "      then, at home: open the printed address http://127.0.0.1:8765/?launcher=<key>\n"
            "      (use the same port number on both ends of the tunnel)\n"
            "  python3 marvin_open.py --dry-run --list subjects.csv\n"
            "  python3 marvin_open.py -v T1.mgz -l aseg.mgz --lut FreeSurferColorLUT.txt --opacity 0.4\n"
            "  python3 marvin_open.py -v pet.mnc --colormap hot -v t1.mnc -s my_seg.mnc\n"
            "  python3 marvin_open.py -v T1.mgz --view place.json --png figure.png\n"
        )
    parser = argparse.ArgumentParser(
        prog=program_name,
        description=("Open files in MARVIN with no folder question.\n"
                     "Starts a web server on this computer only (127.0.0.1, with a random key)\n"
                     "and opens the page in the browser."),
        epilog=(
            examples_text +
            "\n"
            "roles: -v = scan, -l = label map, -s = editable segmentation; a file with no flag is\n"
            "  decided by the page (name, then contents). --lut, --colormap and --opacity apply to the\n"
            "  file just before them; a file with --lut and no flag opens as a label map.\n"
            "\n"
            "lists: .csv = the column path / file / filename of a header row, else the first column;\n"
            "  other files = one path per line. Empty lines and lines starting with # are skipped,\n"
            "  quotes removed, ~ expanded, relative paths read against the list file's folder.\n"
            "\n"
            "privacy: files go only to the browser of the person who started this program\n"
            "  (loopback address 127.0.0.1, or their own ssh tunnel); every request needs the key.\n"
            "  Keep the printed address private.\n"
            "\n"
            "exit status: 0 stopped with Ctrl+C, --dry-run ok, or --png written; 2 input problem\n"
            "  (missing file, bad list, root not a folder, no page, port in use, --png file exists);\n"
            "  3 --png: the page sent nothing for 120 s; 1 internal error."
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        allow_abbrev=False,
    )
    # PATH ...: nargs="*" = zero or more values, collected in the list `arguments.paths`.
    parser.add_argument("paths", nargs="*", metavar="PATH",
                        help="files to open, in this order (Windows paths, quotes, file:/// and ~ understood)")
    # action="append": the option may be given several times; the values are collected in a list
    # (`dest` names the attribute: arguments.lists, arguments.roots).
    parser.add_argument("--list", action="append", default=[], metavar="FILE", dest="lists",
                        help="a .txt (one path per line) or .csv list of files; repeatable, mixed with PATHs")
    parser.add_argument("--root", action="append", default=[], metavar="DIR", dest="roots",
                        help="folder whose files the page may ask for by path (pasted paths); repeatable")
    # MARVIN 1.3: persistent user roots config (~/.config/marvin/roots.json) and strict-roots toggle.
    parser.add_argument("--save-root", action="append", default=[], metavar="DIR", dest="save_roots",
                        help="add DIR to persistent ~/.config/marvin/roots.json and use it as a --root")
    parser.add_argument("--no-config-roots", action="store_true",
                        help="ignore saved root folders in ~/.config/marvin/roots.json for this run")
    parser.add_argument("--strict-roots", action="store_true",
                        help="do not auto-allow parent folders of opened CLI files when --root is omitted")
    # One page file; None = look beside the program.
    parser.add_argument("--page", default=None, metavar="FILE",
                        help=f"the MARVIN page (default: {DEFAULT_PAGE_NAME} beside this program or, in a "
                             f"copy of the source tree, two folders up; else the newest marvin*.html "
                             f"beside this program)")
    # type=int: argparse turns the text into a number and refuses text that is not one.
    # MARVIN 1.4: None (omitted) tries PREFERRED_DEFAULT_PORT (18765) upward so browser storage stays on
    # a stable origin across launches; `--port 0` explicitly requests any OS ephemeral port.
    parser.add_argument("--port", type=int, default=None, metavar="N",
                        help=f"port to listen on (default: try stable port {PREFERRED_DEFAULT_PORT}+; 0 = any free port)")
    # action="store_true": the option takes no value; it sets True when given, else False.
    parser.add_argument("--skip-missing", action="store_true",
                        help="open the files that exist instead of stopping with status 2")
    parser.add_argument("--dry-run", action="store_true",
                        help="check the paths, print what would be served, and stop (no server, no browser)")
    # MARVIN 1.1: the role flags. Each one may be given many times (action="append"), so argparse
    # collects their values in lists; section 5 rebuilds the order (ordered_sources_with_options).
    parser.add_argument("-v", "--volume", action="append", default=[], metavar="FILE", dest="volume",
                        help="open FILE as a scan (repeatable)")
    parser.add_argument("-l", "--labels", action="append", default=[], metavar="FILE", dest="labels",
                        help="open FILE as a label map (repeatable)")
    parser.add_argument("-s", "--segmentation", action="append", default=[], metavar="FILE",
                        dest="segmentation", help="open FILE as the editable segmentation (repeatable)")
    # MARVIN 1.1: the per-file options (each applies to the file given just before it).
    parser.add_argument("--lut", action="append", default=[], metavar="FILE", dest="lut",
                        help="colour table of the file before it (FreeSurfer LUT, ITK-SNAP, dseg.tsv, CSV, JSON)")
    parser.add_argument("--colormap", action="append", default=[], metavar="NAME", dest="colormap",
                        help="colour map of the file before it (e.g. gray, hot, viridis)")
    # The value stays text here (no type=float), so section 5 can compare it with what it read.
    parser.add_argument("--opacity", action="append", default=[], metavar="X", dest="opacity",
                        help="opacity of the file before it, from 0 to 1")
    # MARVIN 1.1: the saved view and the picture.
    parser.add_argument("--view", default=None, metavar="FILE",
                        help="a view saved with View > Save view... (crosshair, zoom, layout)")
    parser.add_argument("--png", default=None, metavar="FILE",
                        help="save a picture of the views to FILE (.png), then stop")
    parser.add_argument("--overwrite", action="store_true",
                        help="with --png: replace FILE when it exists (else the program refuses it)")
    # A mutually exclusive group: argparse refuses --no-browser together with --browser.
    browser_group = parser.add_mutually_exclusive_group()
    browser_group.add_argument("--no-browser", action="store_true",
                               help="do not open a browser; only print the address")
    browser_group.add_argument("--browser", default=None, metavar="CMD",
                               help="browser command; the address is appended (e.g. --browser firefox)")
    # Updates (sections 13b and 13c). action="version" prints the text and stops with status 0.
    parser.add_argument("--version", action="version", version=f"MARVIN {MARVIN_VERSION}",
                        help="print the MARVIN version and stop")
    parser.add_argument("--update", action="store_true",
                        help="check GitHub for a newer MARVIN now, ask before installing it, then stop "
                             "(copies made by install_marvin.sh only)")
    parser.add_argument("--auto-update", action="store_true",
                        help="install verified GitHub updates automatically without prompting yes/no "
                             "(or set \"auto_update\": true in update_check.json)")
    parser.add_argument("--no-update-check", action="store_true",
                        help="no update check (and no move to your own copy) at this start (for good: "
                             "\"check_for_updates\": false in update_check.json, or MARVIN_NO_UPDATE_CHECK=1)")
    # MARVIN 1.6: Processing Tools CLI options (all container downloads are manual and on-demand).
    parser.add_argument("--list-tools", action="store_true",
                        help="list deep-learning Processing Tools, licenses, citations and local .sif status, then stop")
    parser.add_argument("--download-tools", nargs="*", default=None, metavar="TOOL",
                        help="manually download/pull selected Processing Tools containers (asks yes/no; "
                             "use --dry-run to preview commands without downloading)")
    parser.add_argument("--register-tool", nargs=2, default=None, metavar=("TOOL", "SIF_PATH"),
                        help="register an existing local .sif file for TOOL in ~/.config/marvin/tools.json and stop")
    parser.add_argument("--set-site-config", default=None, metavar="FILE",
                        help="link a shared read-only lab site_tools.json in ~/.config/marvin/tools.json (or 'none' to clear) and stop")
    parser.add_argument("--sync-site-config", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--tools-dir", action="append", default=[], metavar="DIR", dest="tools_dirs",
                        help="folder searched for local .sif containers (repeatable; also $MARVIN_TOOLS_DIR)")
    parser.add_argument("--no-processing", action="store_true",
                        help="disable the Processing Tools tab and /api/proc/* endpoints for this launch")
    # DEBUG CHECK: `python3 marvin_open.py --help` lists every option above.
    return parser


def raise_keyboard_interrupt(signal_number, stack_frame) -> None:
    """Signal handler: turn SIGTERM / SIGHUP into the same clean stop as Ctrl+C.

    Python calls a signal handler with the signal's number and the current stack frame (both unused).
    """
    # KeyboardInterrupt is what Ctrl+C raises; run_server catches it and stops cleanly.
    raise KeyboardInterrupt


def png_idle_timeout_seconds() -> float:
    """MARVIN 1.1: the --png idle timeout: PNG_IDLE_TIMEOUT_SECONDS, or the environment variable
    MARVIN_OPEN_PNG_IDLE_SECONDS when it holds a positive number (used by src/check_launcher.py, so the
    timeout test does not wait two minutes)."""
    # `os.environ.get(name)` returns the variable's text, or None when it is not set.
    override_text = os.environ.get("MARVIN_OPEN_PNG_IDLE_SECONDS")
    # Not set: the documented default.
    if override_text is None:
        return PNG_IDLE_TIMEOUT_SECONDS
    # `try`: float() fails for text that is not a number; such a value is ignored.
    try:
        override_value = float(override_text)
    except ValueError:
        return PNG_IDLE_TIMEOUT_SECONDS
    # Only a positive number counts.
    return override_value if override_value > 0 else PNG_IDLE_TIMEOUT_SECONDS


def watch_for_picture(http_server, state: LauncherState, no_browser: bool, start_time: float,
                      outcome: Dict[str, bool]) -> None:
    """MARVIN 1.1 (--png): runs in its own thread; stops the server when the picture is written, or when
    the page has been silent for the idle timeout (see PNG_IDLE_TIMEOUT_SECONDS).

    Parameters
        http_server: the running server; `http_server.shutdown()` ends serve_forever() in the main thread
                     (it must be called from another thread, which is why this runs in one).
        start_time:  time.monotonic() when the server started (the clock's start without --no-browser).
        outcome:     a dictionary this function fills: "picture" or "timeout" = True; the main thread
                     sets "stop" = True when Ctrl+C ended the server first.
    """
    # The timeout in seconds.
    timeout_seconds = png_idle_timeout_seconds()
    # Check once per second.
    while not outcome.get("stop"):
        # `Event.wait(timeout=1.0)` waits up to one second and returns True when the event is set.
        if state.png_done.wait(timeout=1.0):
            outcome["picture"] = True
            break
        # The time the silence started: the last request, or the server start.
        last_request_time = state.last_request_time
        if last_request_time is None:
            # With --no-browser the clock starts at the first request.
            if no_browser:
                continue
            last_request_time = start_time
        # Silent for too long: give up.
        if time.monotonic() - last_request_time > timeout_seconds:
            outcome["timeout"] = True
            break
    # Ctrl+C came first: the server is stopping already.
    if outcome.get("stop"):
        return
    # End serve_forever() in the main thread.
    http_server.shutdown()


def run_server(state: LauncherState, requested_port: Optional[int], no_browser: bool,
               browser_command: Optional[str]) -> int:
    """Bind, print the address, open the browser, serve until Ctrl+C. Returns the exit status.

    MARVIN 1.1: with --png (state.png_target set) the server also stops by itself: exit status 0 once the
    picture is written, 3 when the page stayed silent for the idle timeout (see watch_for_picture).
    MARVIN 1.4: when requested_port is None (--port omitted), tries PREFERRED_DEFAULT_PORT upward so
    browser localStorage/IndexedDB stays on one stable origin across launches, falling back to port 0.
    """
    http_server = None
    if requested_port is None:
        for candidate in list(range(PREFERRED_DEFAULT_PORT, PREFERRED_DEFAULT_PORT + PREFERRED_PORT_ATTEMPTS)) + [0]:
            try:
                http_server = LauncherHTTPServer((LOOPBACK_ADDRESS, candidate), LauncherRequestHandler)
                break
            except OSError:
                continue
        if http_server is None:
            print(f"marvin_open: cannot bind any loopback port on {LOOPBACK_ADDRESS}.", file=sys.stderr)
            return EXIT_INPUT_PROBLEM
    else:
        # `try` because binding fails when the port is in use or not allowed.
        try:
            # LauncherHTTPServer((address, port), handler class): binds the socket now and answers each
            # connection in its own daemon thread (with a 64-connection backlog).
            # Port 0 asks the operating system for any free port.
            http_server = LauncherHTTPServer((LOOPBACK_ADDRESS, requested_port), LauncherRequestHandler)
        except OSError as bind_error:
            # Say why, and what to do; status 2 (an input problem).
            print(f"marvin_open: cannot listen on {LOOPBACK_ADDRESS}:{requested_port}: {bind_error.strerror}. "
                  f"Choose another --port (0 = any free port).", file=sys.stderr)
            return EXIT_INPUT_PROBLEM
    # The real port (the chosen one, or the free one the system gave for 0); server_address = (ip, port).
    state.port = http_server.server_address[1]
    # The handler finds the state here (self.server.launcher_state).
    http_server.launcher_state = state
    # The address the person opens: the page route with the key.
    address = f"http://{LOOPBACK_ADDRESS}:{state.port}/?launcher={state.key}"
    # Print it once, with a warning to keep it private.
    print("Address (keep it private: it gives access to the files above):")
    print(f"  {address}")
    # Without a browser here, the address is probably for another computer: show the tunnel command.
    if no_browser:
        print(f"From another computer: ssh -L {state.port}:127.0.0.1:{state.port} {socket.gethostname()} "
              f"(same port on both ends), then open the address there.")
    # The line the person (and check_launcher.py) waits for.
    print("Serving until Ctrl+C", flush=True)
    # MARVIN 1.1: what the watcher thread found ("picture", "timeout"), and the main thread's "stop".
    picture_outcome: Dict[str, bool] = {}
    # SIGTERM (kill) and SIGHUP (terminal closed) stop the server like Ctrl+C, so the redirect page is
    # removed.
    for signal_name in ("SIGTERM", "SIGHUP"):
        # getattr(..., None): Windows has no SIGHUP.
        signal_number = getattr(signal, signal_name, None)
        # Install the handler for the signals this platform has.
        if signal_number is not None:
            signal.signal(signal_number, raise_keyboard_interrupt)
    # No redirect page yet.
    redirect_folder = None
    redirect_file_path = None
    # `try ... except KeyboardInterrupt ... finally`: Ctrl+C ends serve_forever; finally always cleans up.
    try:
        # The socket listens already, so the browser can connect even before serve_forever starts.
        if not no_browser:
            redirect_folder, redirect_file_path = open_browser(address, browser_command, state.wsl)
        # MARVIN 1.1: with --png, start the watcher thread. `threading.Thread(target=f, args=(...))` makes
        # a thread that runs f(...); daemon=True lets the program end even if the thread still waits.
        if state.png_target is not None:
            watcher_thread = threading.Thread(
                target=watch_for_picture,
                args=(http_server, state, no_browser, time.monotonic(), picture_outcome),
                daemon=True)
            watcher_thread.start()
        # `serve_forever` answers requests until an exception (KeyboardInterrupt) or shutdown() ends it.
        http_server.serve_forever()
    except KeyboardInterrupt:
        # Tell the watcher thread not to call shutdown() any more.
        picture_outcome["stop"] = True
        # "\n" first: Ctrl+C leaves "^C" on the current line.
        print("\nmarvin_open: stopped.", flush=True)
    finally:
        # MARVIN 1.6: cancel any background container job and clean up private staged dropped-file copies.
        if state.proc_manager is not None:
            state.proc_manager.shutdown()
        state.cleanup_proc_staging()
        # Close the listening socket.
        http_server.server_close()
        # Remove the redirect page and its folder.
        remove_redirect_page(redirect_folder, redirect_file_path)
    # MARVIN 1.1: the page stayed silent before sending the picture.
    if picture_outcome.get("timeout"):
        print(f"marvin_open: no picture: the page sent nothing for {png_idle_timeout_seconds():g} s "
              f"(was the address opened? see the browser's console). Exit status {EXIT_PNG_NOT_RECEIVED}.",
              file=sys.stderr, flush=True)
        return EXIT_PNG_NOT_RECEIVED
    # MARVIN 1.1: the picture is written.
    if picture_outcome.get("picture"):
        print("marvin_open: stopped after the picture.", flush=True)
    # A normal end.
    return EXIT_OK


def roots_config_path() -> str:
    """MARVIN 1.3: path to the persistent user roots JSON file (env MARVIN_ROOTS_CONFIG or ~/.config/marvin/roots.json)."""
    override = os.environ.get("MARVIN_ROOTS_CONFIG", "").strip()
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), DEFAULT_ROOTS_CONFIG_REL)


def load_config_roots() -> List[str]:
    """MARVIN 1.3: read saved root folder paths from roots.json (returns [] if missing or unreadable)."""
    cfg_path = roots_config_path()
    if not os.path.isfile(cfg_path):
        return []
    try:
        with open(cfg_path, mode="r", encoding="utf-8") as cfg_file:
            data = json.load(cfg_file)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        data = data.get("roots", [])
    if not isinstance(data, list):
        return []
    return [str(item) for item in data if isinstance(item, str) and item.strip()]


def save_config_roots(extra_roots: List[str], wsl: bool, working_folder: str) -> List[str]:
    """MARVIN 1.3: validate and persist additional root folders into ~/.config/marvin/roots.json (mode 700/600)."""
    existing = load_config_roots()
    merged = list(existing)
    seen = set()
    for path_text in existing:
        resolved = resolve_path_text(path_text, working_folder, wsl)
        if resolved is not None:
            seen.add(path_comparison_key(resolved.real_path, wsl))
    for path_text in extra_roots:
        resolved = resolve_path_text(path_text, working_folder, wsl)
        if resolved is None or not os.path.isdir(resolved.real_path):
            raise LauncherInputError(f"--save-root is not an existing folder: {path_text}")
        key = path_comparison_key(resolved.real_path, wsl)
        if key not in seen:
            seen.add(key)
            merged.append(resolved.display_path)
    cfg_path = roots_config_path()
    cfg_dir = os.path.dirname(os.path.abspath(cfg_path))
    os.makedirs(cfg_dir, exist_ok=True)
    if os.name == "posix":
        try:
            os.chmod(cfg_dir, 0o700)
        except OSError:
            pass
    tmp_path = cfg_path + ".tmp"
    with open(tmp_path, mode="w", encoding="utf-8") as out_file:
        json.dump({"roots": merged}, out_file, indent=2)
        out_file.write("\n")
    if os.name == "posix":
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
    os.replace(tmp_path, cfg_path)
    return merged


def main(argv: Optional[List[str]] = None) -> int:
    """Run the launcher. Returns the exit status (0, 2 or 3); see EXIT STATUS in the module docstring.

    Steps: read the options; a `marvin` linked into a shared folder makes the user's own copy and starts
    it (section 13c); --update checks and stops, else the automatic update check (section 13b); find the
    page; collect the roots and the files in command-line order; stop with status 2 on problems (unless
    --skip-missing); print the summary; then --dry-run stops, else the server runs until Ctrl+C.
    """
    # `sys.argv[1:]` = the arguments after the program name (a parameter so tests can pass their own).
    if argv is None:
        argv = sys.argv[1:]
    # The option definitions.
    parser = build_argument_parser()
    # parse_intermixed_args accepts PATHs on both sides of options ("a.mnc --list l.txt b.mnc"); for bad
    # options it prints the usage and exits with status 2 by itself.
    arguments = parser.parse_intermixed_args(argv)
    # The port must be None (auto-stable), 0 (any), or a real port number.
    if arguments.port is not None and (arguments.port < 0 or arguments.port > 65535):
        # `parser.error` prints the usage and the message and exits with status 2.
        parser.error("--port must be between 0 and 65535")
    # MARVIN 1.1 / 1.6.1: --overwrite applies to --png or --download-tools.
    if arguments.overwrite and arguments.png is None and arguments.download_tools is None:
        parser.error("--overwrite needs --png FILE or --download-tools")
    # MARVIN 1.1: argparse's lists by name, for section 5.
    parsed_values = {"paths": arguments.paths, "lists": arguments.lists, "volume": arguments.volume,
                     "labels": arguments.labels, "segmentation": arguments.segmentation,
                     "lut": arguments.lut, "colormap": arguments.colormap, "opacity": arguments.opacity}
    # Section 13c: a `marvin` that links into a shared folder (for example a lab folder this user may
    # only read) first makes the user's own copy in ~/.local/share/marvin and then starts it with the
    # same arguments (this process is replaced, also for --update, which the copy then runs itself).
    # Only on a terminal and with the quiet rules of the update check; in all other cases, and after a
    # failure (one line), it returns and this program goes on as before.
    move_to_own_copy(PROGRAM_FOLDER, os.environ, arguments, argv)
    # Updates (section 13b): `marvin --update` checks, may update, and stops; it opens no files.
    if arguments.update:
        # Was any file named? Each value of parsed_values is a list (PATHs, --list files, -v files, ...).
        files_named = False
        for values in parsed_values.values():
            if len(values) > 0:
                files_named = True
        if files_named:
            parser.error("--update opens no files; run it alone:  marvin --update")
        # `os.environ` holds the environment variables (MARVIN_UPDATE_URL for the tests).
        return update_command(PROGRAM_FOLDER, os.environ, auto_apply=bool(arguments.auto_update))
    # MARVIN 1.6: manual Processing Tools CLI commands (--list-tools, --register-tool, --download-tools).
    # None of these ever run during normal `marvin scan.mnc` startup: downloads are strictly manual/on-demand.
    if arguments.list_tools:
        return list_tools_command(extra_dirs=arguments.tools_dirs)
    if arguments.register_tool is not None:
        wsl_flag = detect_wsl()
        return register_tool_command(
            arguments.register_tool[0], arguments.register_tool[1], wsl_flag, os.getcwd()
        )
    if arguments.set_site_config is not None:
        wsl_flag = detect_wsl()
        return set_site_config_command(arguments.set_site_config, wsl_flag, os.getcwd())
    if getattr(arguments, "sync_site_config", False):
        sync_site_tools_on_update(
            sys.stdout, input_stream=sys.stdin, allow_prompt=(sys.stdin.isatty() and sys.stderr.isatty()), announce_existing=True
        )
        return EXIT_OK
    if arguments.download_tools is not None:
        return download_tools_command(
            requested_ids=arguments.download_tools,
            extra_dirs=arguments.tools_dirs,
            dry_run=bool(arguments.dry_run),
            overwrite=bool(arguments.overwrite),
        )
    # The automatic check (at most once a day, only on a terminal, only in a copy made by
    # install_marvin.sh). It returns at once in all other cases; after an update the new program takes
    # over this process with the same arguments.
    automatic_update_check(PROGRAM_FOLDER, os.environ, arguments, argv)
    # MARVIN 1.6.2: on an interactive terminal launch (not --dry-run/--png/--no-processing), if no shared
    # site_config is configured or declined yet, offer to link a shared lab marvin_containers/site_tools.json
    # once (showing owner/group and asking yes/no) so users upgraded via `marvin --update` link automatically.
    if (
        sys.stdin.isatty()
        and sys.stderr.isatty()
        and not arguments.dry_run
        and arguments.png is None
        and not arguments.no_processing
    ):
        sync_site_tools_on_update(sys.stdout, input_stream=sys.stdin, allow_prompt=True, announce_existing=False)
    # WSL or not (K:\ paths, browser choice).
    wsl = detect_wsl()
    # `os.getcwd()` = the current folder, for relative PATHs.
    working_folder = os.getcwd()
    # Input problems raise LauncherInputError.
    try:
        # The page.
        page_path, page_note = find_page(arguments.page, PROGRAM_FOLDER, wsl, working_folder)
        # MARVIN 1.3: persist --save-root entries (if any) and merge with --root and ~/.config/marvin/roots.json.
        if arguments.save_roots:
            save_config_roots(arguments.save_roots, wsl, working_folder)
        explicit_roots = list(arguments.roots) + list(arguments.save_roots)
        config_roots = [] if arguments.no_config_roots else [
            r for r in load_config_roots()
            if (lambda rp: rp is not None and os.path.isdir(rp.real_path))(resolve_path_text(r, working_folder, wsl))
        ]
        # The roots (deduplicated while preserving order).
        roots = collect_roots(explicit_roots + config_roots, wsl, working_folder)
        # PATHs, role-flag files and lists in command-line order, with their per-file options.
        sources, order_kept = ordered_sources_with_options(argv, parsed_values)
        # The files, the problems and the --lut colour tables.
        files, problems, tables = collect_files(sources, wsl, working_folder)
        # MARVIN 1.3: when the user opens files directly without giving --root (and without
        # --strict-roots), automatically allow the parent folders of those opened files so pasting sibling
        # paths in the same study folder works immediately with no folder-picker dance.
        if not explicit_roots and not arguments.strict_roots and files:
            existing_root_keys = {path_comparison_key(r.real_path, wsl) for r in roots}
            for served_file in files:
                parent_real = os.path.dirname(served_file.real_path)
                parent_key = path_comparison_key(parent_real, wsl)
                if parent_real and os.path.isdir(parent_real) and parent_key not in existing_root_keys:
                    existing_root_keys.add(parent_key)
                    shown_parent = os.path.dirname(served_file.display_path) or parent_real
                    roots.append(ServedRoot(real_path=parent_real, display_path=shown_parent))
        # MARVIN 1.1: the saved view (checked bytes) and the picture target (checked at the start).
        view_bytes = None
        view_display_path = None
        if arguments.view is not None:
            view_bytes, view_display_path = read_view_file(arguments.view, wsl, working_folder)
        png_target = None
        if arguments.png is not None:
            png_target = check_png_target(arguments.png, arguments.overwrite, wsl, working_folder)
    except LauncherInputError as input_error:
        # Print the message and stop with status 2.
        print(f"marvin_open: {input_error}", file=sys.stderr)
        return EXIT_INPUT_PROBLEM
    # Say which page is used when it is not the default one.
    if page_note is not None:
        print(f"marvin_open: {page_note}")
    # Say so when the command-line order could not be kept.
    if not order_kept:
        print("marvin_open: note: the command line was unusual; the PATHs open first, then the lists.")
    # Paths that cannot be opened.
    if len(problems) > 0:
        # List them.
        print_problems(problems, len(files), arguments.skip_missing, wsl)
        # Stop unless --skip-missing.
        if not arguments.skip_missing:
            return EXIT_INPUT_PROBLEM
    # The files, roots and page.
    print_summary(files, roots, page_path, print_all_files=arguments.dry_run, tables=tables,
                  png_target=png_target, view_text=view_display_path)
    # MARVIN 1.1: a picture of nothing cannot be made.
    if png_target is not None and len(files) == 0:
        print("marvin_open: --png needs at least one file to show.", file=sys.stderr)
        return EXIT_INPUT_PROBLEM
    # --dry-run stops here.
    if arguments.dry_run:
        print("marvin_open: dry run, nothing served.", flush=True)
        return EXIT_OK
    # The state for the server; port 0 is replaced by the real port in run_server.
    state = LauncherState(
        files=files,
        roots=roots,
        key=new_launcher_key(),
        page_path=page_path,
        port=0,
        wsl=wsl,
        tables=tables,
        view_bytes=view_bytes,
        png_target=png_target,
        allow_processing=not bool(arguments.no_processing),
        proc_tools_dirs=list(arguments.tools_dirs),
        strict_roots=bool(arguments.strict_roots),
        proc_working_dir=working_folder,
    )
    # Serve until Ctrl+C.
    return run_server(state, arguments.port, arguments.no_browser, arguments.browser)


# `__name__` is "__main__" only when this file is run as a program (not when it is imported, for
# example by check_launcher.py or serve.py). `sys.exit(status)` ends the program with that exit status.
if __name__ == "__main__":
    sys.exit(main())
