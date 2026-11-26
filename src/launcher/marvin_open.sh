#!/usr/bin/env bash
# =====================================================================================================
# marvin_open.sh: Bash wrapper of marvin_open.py (open files in MARVIN, no folder question)
# =====================================================================================================
#
# PURPOSE
#   Runs marvin_open.py, which sits in the same folder as this script, with Python 3 and with exactly
#   the arguments given here. So the launcher can be called as a plain command, also through a symbolic
#   link (for example ~/bin/marvin_open -> .../marvin_open.sh), and from any folder.
#   What the launcher itself does (web server on 127.0.0.1 with a random key, the routes, the lists) is
#   explained in the header of marvin_open.py and in its --help, which this script also prints.
#
# PRIVACY
#   The launcher sends files only to the browser of the person who started it (loopback address
#   127.0.0.1, or their own ssh tunnel). Keep the address it prints private.
#
# USAGE EXAMPLES
#   ./marvin_open.sh scan.mnc labels.mnc
#   ./marvin_open.sh /data/study/*.mnc                  # the shell expands * before this script runs
#   ./marvin_open.sh --list subjects.csv
#   ./marvin_open.sh "/data/my study/scan 1.mnc"        # quotes keep a path with spaces in one piece
#   ssh -L 8765:127.0.0.1:8765 workstation /path/to/marvin_open.sh --port 8765 --no-browser /path/*.mnc
#                                                           # at home: open the printed address
#   ./marvin_open.sh --help                             # this help, then the launcher's options
#
# INPUTS
#   Every argument is handed to marvin_open.py unchanged (spaces inside an argument are kept).
# OUTPUTS
#   Whatever marvin_open.py prints. No file is written by this script.
# EXIT STATUS
#   The launcher's own status (this script replaces itself by Python with `exec`): 0 = stopped with
#   Ctrl+C or --dry-run ok, 2 = input problem (missing file, bad list, ...), 1 = internal error.
#   This script itself exits with 2 when marvin_open.py or a Python 3.8+ interpreter is missing.
# DEPENDENCIES
#   Bash 3.2 or newer (macOS ships 3.2: no Bash 4 features are used), and Python 3.8+ found as python3,
#   python, /usr/bin/python3, the private Python that install_marvin.sh can install (python/ in this
#   script's folder, or ~/.local/share/marvin/python), or "py -3" (Windows Git Bash). Linux, macOS, WSL, Git Bash. On Windows
#   without Bash, run `py marvin_open.py ...` directly.
# =====================================================================================================

# No `set -e` / `set -u` on purpose: the interpreter checks below run commands that are allowed to fail
# (set -e would stop the script there), and Bash 3.2 to 4.3 (macOS ships 3.2) treat an empty "$@" or an
# empty array as an "unbound variable" under set -u, which would break a call without arguments.

# -----------------------------------------------------------------------------------------------------
# Step 1. Find the real folder of this script, also when it was called through a symbolic link.
# -----------------------------------------------------------------------------------------------------

# `${BASH_SOURCE[0]}` is the path by which Bash opened this script (it may be a link, or relative).
# The double quotes keep a path with spaces in one piece.
script_path="${BASH_SOURCE[0]}"

# The name this script was called by: "marvin" through the link that install_marvin.sh makes, else
# "marvin_open.sh". `basename` keeps the last part of a path. It is read here, before the link is resolved.
called_name="$(basename "$script_path")"

# `while [ -L path ]` repeats while the path is a symbolic link (`-L` tests "is a symbolic link").
# Each turn replaces the link by the place it points to. `readlink` (without -f, which old macOS lacks)
# prints the link's target, which may be relative to the link's own folder.
while [ -L "$script_path" ]; do
  # `cd -P folder && pwd` prints the folder's absolute physical path (`-P`: links in it are resolved).
  # `$( ... )` runs the commands and gives their output as text.
  link_folder="$(cd -P "$(dirname "$script_path")" && pwd)"
  # The link's target, as stored in the link.
  script_path="$(readlink "$script_path")"
  # `case ... in /*) ;; *) ... ;; esac` tests the text against patterns: `/*` = starts with "/" (already
  # absolute, nothing to do); `*` = anything else (relative), which is read against the link's folder.
  case "$script_path" in
    /*) ;;
    *) script_path="$link_folder/$script_path" ;;
  esac
done

# The folder of the real script, as an absolute physical path.
# DEBUG CHECK: `echo "$script_folder"` prints the folder that holds marvin_open.py.
script_folder="$(cd -P "$(dirname "$script_path")" && pwd)"

# The Python program sits beside this script.
launcher_program="$script_folder/marvin_open.py"

# `[ -f path ]` is true for an existing regular file; `!` turns the test around.
if [ ! -f "$launcher_program" ]; then
  # `>&2` sends the message to the error stream (stderr), where error messages belong.
  echo "marvin_open.sh: cannot find marvin_open.py beside this script (looked in $script_folder)" >&2
  exit 2
fi

# -----------------------------------------------------------------------------------------------------
# Step 2. Find a Python 3.8 or newer: python3, python, /usr/bin/python3, MARVIN's private Python, "py -3".
# -----------------------------------------------------------------------------------------------------

# A small Python program that exits with 0 for Python 3.8+ and with 1 otherwise. It is written so that
# Python 2 can run it too (an old `python` must answer "too old", not crash).
version_test='import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'

# `python_command` will hold the chosen interpreter as a Bash array (a list of words), so that
# "py -3" stays two separate words and a path with spaces stays one word. `()` makes an empty array.
python_command=()

# `command -v name` prints the program's path when it is on the PATH and fails otherwise;
# `>/dev/null 2>&1` throws away its output and errors (only the success or failure is used).
# `"$candidate" -c "$version_test"` runs the version test with that interpreter. `&&` runs the next
# command only when the one before succeeded.
# /usr/bin/python3 (the system's own Python) helps when an active conda environment puts an older Python
# first on the PATH. The last candidates are the private Python that install_marvin.sh installs after a
# yes when the computer has none: in python/ beside this script (a copy the installer made), else in
# ~/.local/share/marvin/python (where the installer puts it when it only makes the link, for example for
# a git clone). Both scripts must name the same places.
private_python="$script_folder/python/bin/python3"
home_private_python="$HOME/.local/share/marvin/python/bin/python3"
for candidate in python3 python /usr/bin/python3 "$private_python" "$home_private_python"; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c "$version_test" >/dev/null 2>&1; then
    # `(word)` makes an array with one word.
    python_command=("$candidate")
    # `break` leaves the for loop: the first good interpreter wins.
    break
  fi
done

# `${#python_command[@]}` is the number of words in the array; 0 = nothing found yet.
# `-eq` compares numbers.
if [ "${#python_command[@]}" -eq 0 ] && command -v py >/dev/null 2>&1 && py -3 -c "$version_test" >/dev/null 2>&1; then
  python_command=(py -3)
fi

if [ "${#python_command[@]}" -eq 0 ]; then
  echo "$called_name: MARVIN needs Python 3.8 or higher to run, and it was not found in the current system." >&2
  # The installer sits beside this script in the shared folder; a copy without it gets the web address.
  if [ -f "$script_folder/install_marvin.sh" ]; then
    echo "To install it for you only (it asks first):  bash \"$script_folder/install_marvin.sh\"" >&2
  else
    echo "Install it from https://www.python.org/downloads/ and try again." >&2
  fi
  exit 2
fi

# -----------------------------------------------------------------------------------------------------
# Step 3. --help: this script's own help first, then the launcher's options.
# -----------------------------------------------------------------------------------------------------

# Look at every argument before a lone "--" (after "--" every argument is a path, never an option).
# `"$@"` is the list of all arguments, each kept as one word even when it contains spaces.
wants_help=no
for argument in "$@"; do
  if [ "$argument" = "--" ]; then
    break
  fi
  if [ "$argument" = "-h" ] || [ "$argument" = "--help" ]; then
    wants_help=yes
  fi
done

# Called as `marvin`: marvin_open.py prints the whole help with the name marvin, so no text is added here.
if [ "$wants_help" = yes ] && [ "$called_name" != marvin ]; then
  # `cat <<'TEXT' ... TEXT` prints the lines up to TEXT; the quotes around 'TEXT' stop Bash from
  # replacing $names inside the text.
  cat <<'TEXT'
marvin_open.sh: runs marvin_open.py (in the same folder) with Python 3.8+ and the same arguments.

  ./marvin_open.sh scan.mnc labels.mnc            open both files in MARVIN
  ./marvin_open.sh --list subjects.csv            open the files of a list (.csv or .txt)
  ./marvin_open.sh /data/study/*.mnc              the shell expands the pattern first
  ./marvin_open.sh "/data/my study/scan 1.mnc"    quote paths that contain spaces
  ssh -L 8765:127.0.0.1:8765 <computer> /path/to/marvin_open.sh --port 8765 --no-browser /path/*.mnc
                                                      then open the printed address at home

Python is looked for as python3, python, /usr/bin/python3, python/ beside this script,
~/.local/share/marvin/python, then "py -3".
Without a display (for example in an ssh session) no browser is started: open the printed address
yourself. The exit status is the launcher's own (0 stopped with Ctrl+C, 2 input problem, 1 internal
error). Files go only to the browser of the person who started it (127.0.0.1, or their own ssh tunnel).

The launcher's options (marvin_open.py --help):

TEXT
fi

# -----------------------------------------------------------------------------------------------------
# Step 4. No display (for example a plain ssh session): do not start a browser.
# -----------------------------------------------------------------------------------------------------

# Without a display, Python's webbrowser module would open a TEXT browser (links, w3m) inside this
# terminal, which cannot show MARVIN and hides the address. So `--no-browser` is added, unless the user
# chose a browser option. `browser_arguments` is an empty Bash array: no extra words by default.
browser_arguments=()

# Did the user already say what to do about the browser? (--browser CMD, --no-browser, also shortened)
browser_option_given=no
for argument in "$@"; do
  # After a lone "--" every argument is a path.
  if [ "$argument" = "--" ]; then
    break
  fi
  # `--br*` matches --browser and its short forms; `--no-b*` matches --no-browser; `|` means "or".
  case "$argument" in
    --br*|--no-b*) browser_option_given=yes ;;
  esac
done

# `uname -s` prints the system's name. Only on Linux does an empty DISPLAY (X11) and WAYLAND_DISPLAY mean
# "no screen"; WSL_DISTRO_NAME is set inside Windows' Linux (WSL), where the Windows browser is used.
# `-z` is true for an empty text. A backslash at a line's end continues the command on the next line.
if [ "$browser_option_given" = no ] && [ "$(uname -s)" = Linux ] && [ -z "$DISPLAY" ] \
   && [ -z "$WAYLAND_DISPLAY" ] && [ -z "$WSL_DISTRO_NAME" ]; then
  browser_arguments=(--no-browser)
fi

# -----------------------------------------------------------------------------------------------------
# Step 5. Replace this script by the launcher.
# -----------------------------------------------------------------------------------------------------

# `exec command` replaces the Bash process by the command (no new process, no return). So the exit
# status, Ctrl+C and the terminal all belong directly to Python, and the status passes through unchanged.
# `"${python_command[@]}"` expands to the interpreter's words; `"$@"` to all arguments, each one kept
# whole (a path with spaces stays one argument). With --help, marvin_open.py prints its own help.
# `export` puts the name in the environment, where marvin_open.py reads it for its --help text.
export MARVIN_COMMAND_NAME="$called_name"
exec "${python_command[@]}" "$launcher_program" "${browser_arguments[@]}" "$@"
