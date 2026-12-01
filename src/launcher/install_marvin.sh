#!/usr/bin/env bash
# =====================================================================================================
# install_marvin.sh: install MARVIN for one user and make the command `marvin` work from any folder
# =====================================================================================================
#
# PURPOSE
#   Copies the 7 MARVIN files into a folder of the user's own (default ~/.local/share/marvin) and puts
#   one link, ~/.local/bin/marvin, that points to the copy's marvin_open.sh. After that the user types
#   `marvin` (with or without files) in any folder. The copy holds update_check.json: `marvin` then looks
#   for a newer release on GitHub at most once a day and asks yes/no before it updates the copy.
#   With --install-dir set to the folder of this script (for example a git clone), nothing is copied:
#   only the link is made, and that folder is never updated by `marvin` (use git pull there).
#
# USAGE EXAMPLES
#   bash /path/to/marvin/install_marvin.sh                        # install into ~/.local/share/marvin
#   bash /path/to/marvin/install_marvin.sh --install-dir ~/tools/marvin   # another folder
#   bash /path/to/marvin/install_marvin.sh --no-update-check      # never look for new versions
#   bash /path/to/marvin/install_marvin.sh --dry-run              # only say what would be done
#   bash ~/.local/share/marvin/install_marvin.sh --uninstall      # remove the link again
#   Afterwards:  marvin      marvin scan.mnc      marvin -v scan.mnc -l labels.mnc --lut colours.txt
#
# INPUTS
#   The 7 MARVIN files: marvin_open.sh, marvin_open.py, install_marvin.sh and README.md in the folder of
#   this script; marvin.html, LICENSE and THIRD_PARTY_NOTICES.md beside them (a release archive or a
#   shared folder) or two folders up (a copy of the source tree: this script is in src/launcher/).
# OUTPUTS
#   <install folder>/     the 7 files, plus update_check.json (update check on or off, time of the last
#                         check, a version answered "no"). Default ~/.local/share/marvin (--install-dir).
#   <bin folder>/marvin   a symbolic link (the bin folder is ~/.local/bin, or the --bin-dir one)
#   ~/.bashrc             three lines added at its end, ONLY when the bin folder is not on the PATH yet.
#                         The folder goes LAST on the PATH, so it cannot hide any other program.
#   <install folder>/python/   a private Python, ONLY when no Python 3.8+ was found and the user answered
#                         yes (with a link-only install: ~/.local/share/marvin/python). Only MARVIN uses
#                         it: it is not put on the PATH.
# SAFETY
#   An existing `marvin` that is not a MARVIN link is never replaced without --overwrite. An install
#   folder that holds anything except MARVIN's own names is refused. Files of an earlier MARVIN in the
#   install folder are replaced by the new ones (same names; each by a rename, so a running `marvin`
#   is not disturbed). Nothing else is deleted, except a MARVIN link with --uninstall, this script's own
#   downloaded Python archive after it was unpacked, and its own empty update_download/ folder. Never
#   uses sudo. Nothing is downloaded without a typed yes; the exact commands are shown first, and a
#   download whose SHA-256 checksum is not the one written below is never unpacked.
# EXIT STATUS
#   0 = done (or dry run), 2 = wrong option, missing file, or something is in the way,
#   3 = the command marvin was made, but there is no Python 3.8+ to run it (answered no, or it failed).
# DEPENDENCIES
#   Bash 3.2 or newer, cp, mv, chmod. Running `marvin` later also needs Python 3.8+ (marvin_open.sh finds
#   it by itself; many Linux computers have it at /usr/bin/python3) and a browser. Installing the private
#   Python needs curl or wget, tar, and sha256sum or shasum.
# =====================================================================================================

# -----------------------------------------------------------------------------------------------------
# Step 1. Default settings, then read the options.
# -----------------------------------------------------------------------------------------------------

# `$HOME` is the user's home folder. The default place for a user's own commands on Linux is ~/.local/bin,
# and for a user's own programs and their data ~/.local/share.
bin_folder="$HOME/.local/bin"
install_folder="$HOME/.local/share/marvin"
# Five switches, changed by the options below.
dry_run=no
overwrite=no
uninstall=no
# `no_update_check=yes` writes "check_for_updates": false into update_check.json.
no_update_check=no

# A function: a named group of commands. `cat <<'TEXT' ... TEXT` prints the lines up to TEXT unchanged.
print_help() {
  cat <<'TEXT'
usage: bash install_marvin.sh [--install-dir DIR] [--bin-dir DIR] [--no-update-check] [--dry-run]
                              [--overwrite] [--uninstall] [-h]

Installs MARVIN for you only (no admin rights) and makes the command `marvin` work from any folder.

  --install-dir DIR  copy MARVIN into DIR instead of ~/.local/share/marvin; DIR = the folder of this
                     script (for example a git clone) makes only the link, without a copy
  --bin-dir DIR      put the link in DIR instead of ~/.local/bin
  --no-update-check  `marvin` never looks for new versions on GitHub (also to turn it off later)
  --dry-run          say what would be done, change nothing
  --overwrite        replace a file called `marvin` that is not a MARVIN link
  --uninstall        remove the link (the MARVIN folder is left; the message says where it is)
  -h, --help         this text

A copy made by this script looks for a newer MARVIN on GitHub at most once a day, only when `marvin`
runs in a terminal, and asks yes/no before it updates. The check tells github.com only the computer's
internet address and the time. When no Python 3.8 or higher is found, the script shows the commands that
would install one for you only and asks yes/no before it runs them.
TEXT
}

# `$#` is the number of arguments left; `-gt 0` = greater than 0. The loop handles one option per turn.
while [ "$#" -gt 0 ]; do
  # `$1` is the first argument left. `case` compares it with each pattern; `;;` ends a pattern's commands.
  case "$1" in
    --dry-run)         dry_run=yes ;;
    --overwrite)       overwrite=yes ;;
    --uninstall)       uninstall=yes ;;
    --no-update-check) no_update_check=yes ;;
    --bin-dir|--install-dir)
      # `${2:-}` is the next argument, or empty when there is none. `-z` is true for an empty text.
      if [ -z "${2:-}" ]; then
        # `>&2` writes to the error stream, where error messages belong.
        echo "install_marvin: $1 needs a folder" >&2
        exit 2
      fi
      # The same loop handles both options: the option's name says which setting gets the folder.
      if [ "$1" = --bin-dir ]; then
        bin_folder="$2"
      else
        install_folder="$2"
      fi
      # `shift` drops the first argument, here the option itself; its value is dropped at the loop's end.
      shift ;;
    -h|--help)   print_help; exit 0 ;;
    # `*` matches anything else: an option this script does not know.
    *) echo "install_marvin: unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  # Drop the argument that was just handled.
  shift
done

# The link and the install folder need full paths, because the PATH check, ~/.bashrc and the link
# compare full paths. `/*` = starts with "/" (already full); anything else is read against the current
# folder `$PWD`. A path given as ~/x was already expanded by the shell that called this script.
case "$bin_folder" in
  /*) ;;
  *) bin_folder="$PWD/$bin_folder" ;;
esac
case "$install_folder" in
  /*) ;;
  *) install_folder="$PWD/$install_folder" ;;
esac
# `${text%/}` drops one "/" at the end (".../marvin/" -> ".../marvin"), so the paths below have no "//".
install_folder="${install_folder%/}"

# The link this script makes or removes.
link_path="$bin_folder/marvin"

# The names used in the install folder, the same as in marvin_open.py (section 13b): the 7 files, the
# state file that marks a copy made by this script, the folder for files on their way in, and the
# private Python's folder. `( ... )` makes a Bash array (a list of words).
app_file_names=(marvin.html marvin_open.py marvin_open.sh install_marvin.sh README.md LICENSE THIRD_PARTY_NOTICES.md)
state_file_name="update_check.json"
staging_folder_name="update_download"

# The private Python that would be downloaded: a ready-made CPython from the python-build-standalone
# project (the builds that the tool uv installs), for Linux on x86_64 processors. The address names one
# fixed release, and the checksum is the one this release lists, so a changed file is noticed.
# `%2B` in the address is how a "+" is written in a web address.
python_name="Python 3.12.16"
python_address="https://github.com/astral-sh/python-build-standalone/releases/download/20261124/cpython-3.12.16%2B20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"
python_sha256="7e1adaea26c959d13aa1120be1ae62a1ea1bb52adcb382679fffe9217e22adff"
python_size="35 MB download, about 100 MB on disk"

# -----------------------------------------------------------------------------------------------------
# Step 2. Find the MARVIN files that will be copied (the folder of this script, and maybe two folders up).
# -----------------------------------------------------------------------------------------------------

# `${BASH_SOURCE[0]}` is the path by which Bash opened this script; `dirname` keeps its folder.
# `cd -P folder && pwd` prints that folder as a full path with every symbolic link resolved.
# `$( ... )` gives a command's output as text.
# DEBUG CHECK: `echo "$source_folder"` prints the folder that holds this script and marvin_open.sh.
source_folder="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# In a copy of the source tree (for example a git clone) this script is <top>/src/launcher/install_marvin.sh
# and marvin.html, LICENSE and THIRD_PARTY_NOTICES.md are in <top>. `${source_folder%/src/launcher}` drops
# the text "/src/launcher" from the end of the path when it is there; the test `!=` tells whether it was.
source_top=""
if [ "${source_folder%/src/launcher}" != "$source_folder" ]; then
  source_top="${source_folder%/src/launcher}"
fi

# Prints where the file named `$1` is taken from: beside this script, else (for the three files that
# live at the top of a source tree) in <top>. marvin_open.py looks for the page in the same two places.
source_path_of() {
  if [ -e "$source_folder/$1" ] || [ -z "$source_top" ]; then
    echo "$source_folder/$1"
  else
    echo "$source_top/$1"
  fi
}

# -----------------------------------------------------------------------------------------------------
# Step 3. Copy, or only a link? And is the install folder free for MARVIN?
# -----------------------------------------------------------------------------------------------------

# Prints the full path of folder `$1` with links resolved when it exists, else the path as given.
real_folder_of() {
  if [ -d "$1" ]; then
    (cd -P "$1" && pwd)
  else
    echo "$1"
  fi
}

# The install folder is the folder of this script: nothing to copy, only the link (a git clone, or a
# reinstall run from the copy itself). Otherwise the 7 files are copied.
if [ "$(real_folder_of "$install_folder")" = "$source_folder" ]; then
  link_only=yes
  install_folder="$source_folder"
else
  link_only=no
fi

# The private Python's place (Step 8): in the copy, or, with a link only, in ~/.local/share/marvin (a git
# clone is not the place for 100 MB of Python). marvin_open.sh looks in both places, in this order.
if [ "$link_only" = yes ]; then
  private_folder="$HOME/.local/share/marvin"
else
  private_folder="$install_folder"
fi
copy_python="$install_folder/python/bin/python3"
home_python="$HOME/.local/share/marvin/python/bin/python3"

# The program the link points to, and the page the messages name.
marvin_program="$install_folder/marvin_open.sh"
if [ "$link_only" = yes ]; then
  marvin_page="$(source_path_of marvin.html)"
else
  marvin_page="$install_folder/marvin.html"
fi

# Succeeds when `$1` is one of MARVIN's own names in an install folder.
is_marvin_name() {
  case "$1" in
    marvin.html|marvin_open.py|marvin_open.sh|install_marvin.sh|README.md|LICENSE|THIRD_PARTY_NOTICES.md) return 0 ;;
    "$state_file_name"|"$staging_folder_name"|python) return 0 ;;
  esac
  return 1
}

# A copy goes only into a new folder, an empty one, or one that holds nothing but MARVIN's own names
# (an earlier MARVIN, or only the private Python of an earlier link-only install).
if [ "$link_only" = no ] && [ "$uninstall" = no ]; then
  # `-e` is true for anything that exists, `-d` for a folder.
  if [ -e "$install_folder" ] && [ ! -d "$install_folder" ]; then
    echo "install_marvin: $install_folder exists and is not a folder; choose another with --install-dir." >&2
    exit 2
  fi
  if [ -d "$install_folder" ]; then
    # `"$folder"/*` lists the entries; `"$folder"/.[!.]*` and `"$folder"/..?*` the hidden ones (names
    # that start with "." but are not "." or ".."). A pattern that matches nothing stays as written, so
    # `-e` / `-L` checks that the entry really exists.
    for entry in "$install_folder"/* "$install_folder"/.[!.]* "$install_folder"/..?*; do
      if [ ! -e "$entry" ] && [ ! -L "$entry" ]; then
        continue
      fi
      # `basename` keeps the last part of a path.
      if ! is_marvin_name "$(basename "$entry")"; then
        echo "install_marvin: $install_folder holds $(basename "$entry"), which is not part of MARVIN;" >&2
        echo "choose an empty or new folder with --install-dir." >&2
        exit 2
      fi
    done
  fi
fi

# -----------------------------------------------------------------------------------------------------
# Step 4. What is at the link's place now? (nothing / a MARVIN link / something else)
# -----------------------------------------------------------------------------------------------------

# Default: something else. The tests below may change it.
found=other
# `-L` is true for a symbolic link; `!` turns a test around. Both tests are needed for "nothing": -e is
# false for a link whose target is gone.
if [ ! -L "$link_path" ] && [ ! -e "$link_path" ]; then
  found=nothing
elif [ -L "$link_path" ]; then
  # `readlink` prints where a link points. A target ending in /marvin_open.sh is a MARVIN link.
  case "$(readlink "$link_path")" in
    */marvin_open.sh) found=marvin_link ;;
  esac
fi

# -----------------------------------------------------------------------------------------------------
# Step 5. --uninstall: remove the link and stop.
# -----------------------------------------------------------------------------------------------------

if [ "$uninstall" = yes ]; then
  if [ "$found" = nothing ]; then
    echo "install_marvin: nothing to remove ($link_path does not exist)."
    exit 0
  fi
  if [ "$found" = other ]; then
    echo "install_marvin: $link_path is not a MARVIN link; left as it is." >&2
    exit 2
  fi
  # The folder the link points to (read before the link is removed).
  linked_folder="$(dirname "$(readlink "$link_path")")"
  if [ "$dry_run" = yes ]; then
    echo "install_marvin: would remove $link_path"
    exit 0
  fi
  # `rm` on a link removes only the link, never the program it points to. `||` runs the group on the
  # right only when the command on the left failed.
  rm "$link_path" || { echo "install_marvin: could not remove $link_path" >&2; exit 2; }
  echo "install_marvin: removed $link_path"
  # `grep -q` searches without printing; it succeeds when the text is found. -s: no message without a file.
  if grep -qs '>>> marvin command >>>' "$HOME/.bashrc"; then
    echo "The lines between '>>> marvin command >>>' and '<<< marvin command <<<' in $HOME/.bashrc can be deleted."
  fi
  # A whole folder is never deleted by this script; the user is told where it is.
  if [ -f "$linked_folder/$state_file_name" ]; then
    echo "The MARVIN files are still in $linked_folder ; that folder can be deleted."
  fi
  if [ -d "$HOME/.local/share/marvin/python" ] && [ "$linked_folder" != "$HOME/.local/share/marvin" ]; then
    echo "MARVIN's private Python is still in $HOME/.local/share/marvin/python ; that folder can be deleted."
  fi
  exit 0
fi

# -----------------------------------------------------------------------------------------------------
# Step 6. Install: check the files, copy them (unless link only), write update_check.json, make the link.
# -----------------------------------------------------------------------------------------------------

# Every file must be readable. `${array[@]}` gives the array's words one by one; `-r` is true when this
# user can read the file.
for file_name in "${app_file_names[@]}"; do
  file_source="$(source_path_of "$file_name")"
  if [ ! -r "$file_source" ]; then
    echo "install_marvin: cannot read $file_source (is the folder complete, and may you read it?)" >&2
    exit 2
  fi
done

# Something else has the name `marvin`: never replaced silently.
if [ "$found" = other ] && [ "$overwrite" = no ]; then
  echo "install_marvin: $link_path exists and is not a MARVIN link; use --overwrite to replace it." >&2
  exit 2
fi
# A folder is never replaced, not even with --overwrite.
if [ "$found" = other ] && [ -d "$link_path" ]; then
  echo "install_marvin: $link_path is a folder; move it away first." >&2
  exit 2
fi

if [ "$link_only" = no ]; then
  staging_folder="$install_folder/$staging_folder_name"
  if [ "$dry_run" = yes ]; then
    echo "install_marvin: would copy ${#app_file_names[@]} files from $source_folder into $install_folder"
  else
    # `mkdir -p` makes the folder and its parents; nothing happens when it exists.
    mkdir -p "$staging_folder" || { echo "install_marvin: cannot create $staging_folder" >&2; exit 2; }
    # Each file is first copied into update_download/, then moved over the old one with `mv -f`: a move
    # inside one folder tree replaces the file in one step, so a `marvin` that is running keeps reading
    # its old file. The program files get mode 755 (runnable), the others 644 (readable).
    for file_name in "${app_file_names[@]}"; do
      cp "$(source_path_of "$file_name")" "$staging_folder/$file_name" \
        || { echo "install_marvin: cannot copy $file_name into $staging_folder" >&2; exit 2; }
      case "$file_name" in
        *.sh|*.py) chmod 755 "$staging_folder/$file_name" ;;
        *)         chmod 644 "$staging_folder/$file_name" ;;
      esac
      mv -f "$staging_folder/$file_name" "$install_folder/$file_name" \
        || { echo "install_marvin: cannot write $install_folder/$file_name" >&2; exit 2; }
    done
    # `rmdir` removes only an empty folder; a folder that still holds something is left with a note.
    rmdir "$staging_folder" 2>/dev/null || echo "install_marvin: note: $staging_folder is not empty; look inside." >&2
    echo "install_marvin: MARVIN copied into $install_folder"
  fi
fi

# update_check.json: written for every copy (it marks the copy as made by this script, so `marvin` may
# update it). An earlier "check_for_updates": false is kept. With a link only, the file is changed only
# when it is there already and --no-update-check asks to turn the check off.
state_path="$install_folder/$state_file_name"
check_value=true
if [ "$no_update_check" = yes ]; then
  check_value=false
elif grep -qs '"check_for_updates": false' "$state_path"; then
  check_value=false
fi
if [ "$link_only" = no ] || { [ -f "$state_path" ] && [ "$no_update_check" = yes ]; }; then
  if [ "$dry_run" = yes ]; then
    echo "install_marvin: would write $state_path (check_for_updates: $check_value)"
  else
    # `> file` replaces the file's text. The JSON keys are the ones marvin_open.py reads (section 13b):
    # null = never checked, no version answered "no".
    cat > "$state_path" <<TEXT || { echo "install_marvin: cannot write $state_path" >&2; exit 2; }
{
  "check_for_updates": $check_value,
  "declined_version": null,
  "last_check_seconds": null
}
TEXT
    chmod 644 "$state_path"
    if [ "$check_value" = true ]; then
      echo "install_marvin: marvin will look for new versions on GitHub at most once a day and ask before updating."
    else
      echo "install_marvin: marvin will not look for new versions (marvin --update still works)."
    fi
  fi
fi

# A link-only install needs a runnable marvin_open.sh in the folder itself. `-x` is true when this user
# may run the file. A copy made through some tools loses this permission.
if [ "$link_only" = yes ] && [ ! -x "$marvin_program" ]; then
  echo "install_marvin: $marvin_program is not executable; run:  chmod +x \"$marvin_program\"" >&2
  exit 2
fi

# An older MARVIN link (for example into a shared lab folder) is replaced; where it pointed is said, so
# nobody wonders which copy `marvin` runs now. `readlink` prints the link's target; the old folder itself
# is never changed. `previous_target` stays empty when there was no MARVIN link.
previous_target=""
if [ "$found" = marvin_link ]; then
  previous_target="$(readlink "$link_path")"
fi
# `[ -n "$text" ]` is true when the text is not empty; `!=` compares two texts.
if [ -n "$previous_target" ] && [ "$previous_target" != "$marvin_program" ]; then
  link_change_note="before, it pointed to $previous_target ; that folder is left as it is."
else
  link_change_note=""
fi

if [ "$dry_run" = yes ]; then
  echo "install_marvin: would link $link_path -> $marvin_program"
  if [ -n "$link_change_note" ]; then
    echo "install_marvin: ($link_change_note)"
  fi
else
  mkdir -p "$bin_folder" || { echo "install_marvin: cannot create $bin_folder" >&2; exit 2; }
  # `ln -s target link` makes a symbolic link. -f replaces the old file or link (allowed by the checks
  # above); -n treats an old link as a link instead of following it.
  ln -sfn "$marvin_program" "$link_path" || { echo "install_marvin: cannot write $link_path" >&2; exit 2; }
  echo "install_marvin: $link_path -> $marvin_program"
  if [ -n "$link_change_note" ]; then
    echo "install_marvin: $link_change_note"
  fi
fi

# -----------------------------------------------------------------------------------------------------
# Step 7. Make sure the bin folder is on the PATH (the list of folders Bash searches for commands).
# -----------------------------------------------------------------------------------------------------

# The colons on both sides let one pattern match the first, a middle and the last folder of the list.
needs_new_terminal=no
case ":$PATH:" in
  *":$bin_folder:"*) ;;
  *)
    needs_new_terminal=yes
    if grep -qsF "PATH=\"\$PATH:$bin_folder\"" "$HOME/.bashrc"; then
      # A second run: the line is there already.
      echo "install_marvin: $HOME/.bashrc already has the PATH line."
    elif [ "$dry_run" = yes ]; then
      echo "install_marvin: would add $bin_folder at the end of the PATH in $HOME/.bashrc"
    else
      # `>> file` adds text at the end of a file and keeps what is there. `cat <<TEXT` (no quotes) fills
      # in $bin_folder; `\$PATH` stays as the word $PATH, which Bash reads at each start.
      # In the added lines, `case` adds the folder only when it is not on the PATH yet.
      cat >> "$HOME/.bashrc" <<TEXT || { echo "install_marvin: cannot write $HOME/.bashrc" >&2; exit 2; }

# >>> marvin command >>> (added by install_marvin.sh)
case ":\$PATH:" in *":$bin_folder:"*) ;; *) PATH="\$PATH:$bin_folder" ;; esac
# <<< marvin command <<<
TEXT
      echo "install_marvin: added $bin_folder at the end of the PATH in $HOME/.bashrc"
    fi ;;
esac

# -----------------------------------------------------------------------------------------------------
# Step 8. Is there a Python 3.8 or higher? If not, ask whether to install a private one.
# -----------------------------------------------------------------------------------------------------

# A small Python program that succeeds (status 0) for Python 3.8+ and fails otherwise; Python 2 can run it.
version_test='import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'

# Looks for a Python, in the same order as marvin_open.sh. Succeeds when one was found, and leaves its name
# in `python_found`.
find_python() {
  for candidate in python3 python /usr/bin/python3 "$copy_python" "$home_python"; do
    # `command -v name` succeeds when the program exists; `>/dev/null 2>&1` hides its output and errors.
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c "$version_test" >/dev/null 2>&1; then
      python_found="$candidate"
      # `return 0` ends the function with success; `return 1` with failure.
      return 0
    fi
  done
  # `py -3` is the Windows launcher (Git Bash).
  if command -v py >/dev/null 2>&1 && py -3 -c "$version_test" >/dev/null 2>&1; then
    python_found="py -3"
    return 0
  fi
  return 1
}

# Prints the SHA-256 checksum of the file `$1` (64 letters and digits). The tool is sha256sum on Linux and
# shasum on macOS; `read -r a b` splits its line, and only the first word (the checksum) is printed.
print_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | { read -r checksum rest; echo "$checksum"; }
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | { read -r checksum rest; echo "$checksum"; }
  fi
}

# Prints one command the way it can be typed. `printf '%q '` writes each word with the quotes it needs.
show_command() {
  printf '   '
  printf ' %q' "$@"
  printf '\n'
}

# Ends the script when there is still no Python. The message `$1` says why.
stop_without_python() {
  echo "install_marvin: $1" >&2
  echo "The command marvin is in place, but it needs Python 3.8 or higher. Run this script again at any time," >&2
  echo "or install Python from https://www.python.org/downloads/ . Without Python you can still open" >&2
  echo "$marvin_page in a browser and choose the files there." >&2
  exit 3
}

# Asks the question, and after a yes downloads, checks and unpacks the private Python.
offer_private_python() {
  echo
  echo "MARVIN needs Python 3.8 or higher to run, and it was not found in the current system."

  # The ready-made Python above fits only this system. `uname -s` = system name, `uname -m` = processor.
  if [ "$(uname -s)" != Linux ] || [ "$(uname -m)" != x86_64 ]; then
    stop_without_python "no automatic Python for this system ($(uname -s) $(uname -m))."
  fi
  if ! command -v tar >/dev/null 2>&1; then
    stop_without_python "tar is missing, so Python cannot be unpacked."
  fi
  # Without a checksum tool the download could not be verified, so it is refused.
  if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
    stop_without_python "sha256sum and shasum are missing, so a download cannot be checked."
  fi

  # Everything is first made under temporary names, so a broken download never looks like a Python.
  archive="$private_folder/python_download.tar.gz"
  unpack_folder="$private_folder/python_unpacking"

  # The commands are kept as arrays (lists of words). The SAME arrays are shown and then run, so the
  # question cannot say something else than what happens.
  folder_command=(mkdir -p "$unpack_folder")
  # curl: -f fails on an error page, -L follows redirections, -o names the file. wget: -O names the file.
  if command -v curl >/dev/null 2>&1; then
    fetch_command=(curl -f -L -o "$archive" "$python_address")
  elif command -v wget >/dev/null 2>&1; then
    fetch_command=(wget -O "$archive" "$python_address")
  else
    stop_without_python "curl and wget are missing, so Python cannot be downloaded."
  fi
  # tar: -x unpacks, -z reads gzip, -f names the archive, -C names the folder to unpack in.
  unpack_command=(tar -xzf "$archive" -C "$unpack_folder")
  # The archive holds one folder called python; it gets its final place only after all checks.
  place_command=(mv "$unpack_folder/python" "$private_folder/python")

  echo "Do you want to install it ($python_name, $python_size, for you only, no admin rights)?"
  echo "I will run these commands to do so:"
  show_command "${folder_command[@]}"
  show_command "${fetch_command[@]}"
  echo "    (check that the file's SHA-256 is $python_sha256)"
  show_command "${unpack_command[@]}"
  show_command "${place_command[@]}"
  show_command rm "$archive"
  show_command rmdir "$unpack_folder"

  if [ "$dry_run" = yes ]; then
    echo "install_marvin: dry run, so the question is not asked and nothing is downloaded."
    return 0
  fi
  # A folder in the way that holds no working Python is left for the user to look at.
  if [ -e "$private_folder/python" ]; then
    stop_without_python "$private_folder/python exists but holds no working Python; move it away first."
  fi

  # At most three tries. `read -r -p text answer` prints the text and stores one typed line; it fails at the
  # end of the input (for example when nobody can type), which counts as no.
  answer=""
  for try in 1 2 3; do
    if ! read -r -p "Answer yes/no: " answer; then
      echo
      answer=no
    fi
    case "$answer" in
      yes|Yes|YES|y|Y) answer=yes; break ;;
      no|No|NO|n|N)    answer=no; break ;;
      *) echo "Please type yes or no." ;;
    esac
  done
  if [ "$answer" != yes ]; then
    stop_without_python "Python was not installed (nothing was downloaded)."
  fi

  "${folder_command[@]}" || stop_without_python "cannot create $unpack_folder"
  "${fetch_command[@]}" || stop_without_python "the download failed."
  downloaded_sha256="$(print_sha256 "$archive")"
  # DEBUG CHECK: `echo "$downloaded_sha256"` prints the same 64 characters as $python_sha256.
  if [ "$downloaded_sha256" != "$python_sha256" ]; then
    stop_without_python "the downloaded file $archive has the wrong checksum ($downloaded_sha256); not unpacked."
  fi
  "${unpack_command[@]}" || stop_without_python "could not unpack $archive"
  # The new Python must run on this computer before it gets its place.
  if ! "$unpack_folder/python/bin/python3" -c "$version_test" >/dev/null 2>&1; then
    stop_without_python "the new Python in $unpack_folder does not run on this computer."
  fi
  "${place_command[@]}" || stop_without_python "could not move Python to $private_folder/python"
  # Tidy up: the archive, and the now empty folder (`rmdir` removes only an empty folder).
  rm "$archive"
  rmdir "$unpack_folder"
  echo "install_marvin: $python_name is in $private_folder/python (only MARVIN uses it)."
}

python_found=""
if find_python; then
  echo "install_marvin: Python 3.8 or higher found: $python_found"
else
  offer_private_python
  # Re-detect Python in case offer_private_python just installed MARVIN's private Python.
  find_python || true
fi

# -----------------------------------------------------------------------------------------------------
# Step 8b. Optional shared lab containers (`site_tools.json` placed beside this installer by a lab admin).
# -----------------------------------------------------------------------------------------------------
# Release archives from GitHub never ship a site_tools.json; only a shared lab install folder may hold
# one pointing at read-only shared .sif containers. Linking it once into ~/.config/marvin/tools.json
# persists cleanly across future `marvin --update` runs from GitHub.
site_tools_file="$source_folder/site_tools.json"
if [ -f "$site_tools_file" ] && [ -r "$site_tools_file" ]; then
  if [ "$dry_run" = yes ]; then
    echo "install_marvin: would link shared site_tools.json ($site_tools_file) into ~/.config/marvin/tools.json"
  elif [ -n "$python_found" ]; then
    # Run the newly installed marvin_open.py with --set-site-config (non-fatal if unreadable).
    $python_found "$install_folder/marvin_open.py" --set-site-config "$site_tools_file" || \
      echo "install_marvin: note: could not link $site_tools_file (you can run: marvin --set-site-config $site_tools_file)" >&2
  fi
fi

# -----------------------------------------------------------------------------------------------------
# Step 9. Last check and what to do next.
# -----------------------------------------------------------------------------------------------------

# `type -P marvin` prints the first program called marvin on the PATH (aliases and functions ignored).
first_marvin="$(type -P marvin)"
# `-n` is true for a text that is not empty.
if [ "$dry_run" = no ] && [ -n "$first_marvin" ] && [ "$first_marvin" != "$link_path" ]; then
  echo "install_marvin: note: another program comes first on your PATH: $first_marvin" >&2
fi
if [ "$dry_run" = no ]; then
  if [ "$needs_new_terminal" = yes ]; then
    echo "Open a new terminal (or run:  source ~/.bashrc ), then type:  marvin"
  else
    echo "Done. Type:  marvin"
  fi
fi
exit 0
