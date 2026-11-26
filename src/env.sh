# Platform settings shared by the test, screenshot and check scripts. Sourced, never run:
#   . "$(dirname "$0")/env.sh"
#
# Two platforms are known:
#   wsl   : Windows with WSL; the tests drive the Windows Chrome
#   linux : a Linux PC with Google Chrome (or Chromium)
# The platform is "wsl" when the Windows Chrome is reachable from WSL, else "linux".
#
# Where the values come from, first match wins:
#   1. a variable already set before the script runs, for example
#        DP_FREESURFER_HOME=/usr/local/freesurfer/7.4.1 ./run_all_offline.sh
#   2. src/env.local.sh, when it exists: this machine's own paths (MARVIN 1.0). It is sourced below with
#      DP_PLATFORM already set, it is listed in .gitignore and it is never part of a release, so private
#      install folders stay on the machine. It sets the same variables with the same ${VAR:-value} form,
#      so that rule 1 still wins, for example:
#        DP_MINC_BIN="${DP_MINC_BIN:-/opt/minc/1.9.18/bin}"
#   3. the generic defaults below: programs found on the PATH, the system's temp folder.
#
# What the scripts get:
#   DP_PLATFORM        wsl | linux
#   DP_CHROME          the Chrome program
#   DP_TMP             folder (as this shell sees it) for Chrome profiles and screenshots
#   DP_TMP_CHROME      the same folder as Chrome sees it (a Windows path on WSL)
#   DP_PYTHON          Python with nibabel, numpy and scipy (FreeSurfer's fspython on WSL)
#   DP_FREESURFER_HOME FreeSurfer (lta_convert, mri_vol2vol, mri_info)
#   DP_MINC_BIN        minc-toolkit programs (tagtoxfm, mincresample, nii2mnc, mincinfo); empty when not found
#   DP_ANTS_BIN        ANTs programs (antsApplyTransforms); empty when not found
#   DP_DATA            the folder serve.py serves as /data/ (the oldest suites' own volumes; default ~/Downloads)
#   DP_XL_SIZE         Chrome window size that gives a 1024×768 page area (suite v50xl)
#   dp_chrome_path <dir_in_DP_TMP>   prints that folder as Chrome sees it
#   dp_stop_test_chromes             stops only this user's Chrome processes whose profile is dp_test_profile*

# dp_folder_of <program>: prints the folder of a program found on the PATH, or nothing.
# `command -v` prints the program's full path (status 1 when it is not found); `dirname` keeps its folder.
dp_folder_of() {
  local found
  found="$(command -v "$1" 2>/dev/null)" || return 0
  [ -n "$found" ] && dirname "$found"
  return 0
}

if [ -x "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" ]; then
  DP_PLATFORM=wsl
else
  DP_PLATFORM=linux
fi

# This machine's own paths (rule 2 above). BASH_SOURCE[0] is this file even when it is sourced from
# another folder; every script that sources env.sh is a bash script.
DP_ENV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$DP_ENV_DIR/env.local.sh" ]; then
  . "$DP_ENV_DIR/env.local.sh"
fi

if [ "$DP_PLATFORM" = wsl ]; then
  DP_CHROME="${DP_CHROME:-/mnt/c/Program Files/Google/Chrome/Application/chrome.exe}"
  # The Windows temp folder (%TEMP%), which the Windows Chrome can open: cmd.exe prints it as a Windows
  # path (run from /mnt/c, so cmd.exe does not warn about a Linux working folder; `tr -d '\r'` drops the
  # Windows line end), and wslpath -u turns it into the same folder as WSL sees it (/mnt/c/...).
  if [ -z "$DP_TMP_CHROME" ]; then
    DP_TMP_CHROME="$(cd /mnt/c && cmd.exe /c "echo %TEMP%" 2>/dev/null | tr -d '\r')"
  fi
  DP_TMP="${DP_TMP:-$(wslpath -u "$DP_TMP_CHROME" 2>/dev/null)}"
  if [ -z "$DP_TMP" ] || [ -z "$DP_TMP_CHROME" ]; then
    echo "env.sh: the Windows temp folder was not found; set DP_TMP and DP_TMP_CHROME (src/env.local.sh)" >&2
  fi
  DP_FREESURFER_HOME="${DP_FREESURFER_HOME:-${FREESURFER_HOME:-/usr/local/freesurfer}}"
  DP_PYTHON="${DP_PYTHON:-$DP_FREESURFER_HOME/bin/fspython}"
  DP_MINC_BIN="${DP_MINC_BIN:-$(dp_folder_of mincinfo)}"
  DP_ANTS_BIN="${DP_ANTS_BIN:-$(dp_folder_of antsApplyTransforms)}"
  DP_DATA="${DP_DATA:-$HOME/Downloads}"
  # window size that gives the v50xl suite a 1024×768 page area (Windows Chrome's frame takes 16×151 px)
  DP_XL_SIZE="${DP_XL_SIZE:-1040,919}"
else
  DP_CHROME="${DP_CHROME:-$(command -v google-chrome || command -v google-chrome-stable || command -v chromium || command -v chromium-browser)}"
  # one folder per user, so that two people testing on the same machine never share a profile
  DP_TMP="${DP_TMP:-${TMPDIR:-/tmp}/dp_tests_$USER}"
  mkdir -p "$DP_TMP"
  DP_TMP_CHROME="${DP_TMP_CHROME:-$DP_TMP}"
  # programs on the PATH; elsewhere set the variables (or put them in src/env.local.sh)
  DP_FREESURFER_HOME="${DP_FREESURFER_HOME:-${FREESURFER_HOME:-/usr/local/freesurfer}}"
  DP_PYTHON="${DP_PYTHON:-python3}"
  DP_MINC_BIN="${DP_MINC_BIN:-$(dp_folder_of mincinfo)}"
  DP_ANTS_BIN="${DP_ANTS_BIN:-$(dp_folder_of antsApplyTransforms)}"
  DP_DATA="${DP_DATA:-$HOME/Downloads}"
  # FreeSurfer programs need a licence file; FreeSurfer's usual place is its install folder
  [ -z "$FS_LICENSE" ] && [ -f "$DP_FREESURFER_HOME/license.txt" ] && export FS_LICENSE="$DP_FREESURFER_HOME/license.txt"
  # FreeSurfer 7.2's mri_vol2vol stops with "SUBJECTS_DIR undefined" when the variable is missing,
  # even though the check never uses a subject; an empty folder of our own is enough
  if [ -z "$SUBJECTS_DIR" ]; then export SUBJECTS_DIR="$DP_TMP/subjects"; mkdir -p "$SUBJECTS_DIR"; fi
  # Linux headless Chrome's frame takes 0×143 px (measured on a Linux workstation, Chrome 2026-11-12)
  DP_XL_SIZE="${DP_XL_SIZE:-1024,911}"
fi
export DP_PLATFORM DP_CHROME DP_TMP DP_TMP_CHROME DP_PYTHON DP_FREESURFER_HOME DP_MINC_BIN DP_ANTS_BIN DP_DATA DP_XL_SIZE

# A folder below DP_TMP, as Chrome sees it: dp_chrome_path dp_test_profile_x
dp_chrome_path() {
  if [ "$DP_PLATFORM" = wsl ]; then printf '%s\\%s' "$DP_TMP_CHROME" "$1"; else printf '%s/%s' "$DP_TMP_CHROME" "$1"; fi
}

# Stop the test Chromes only: their command line holds a profile folder named dp_test_profile*.
dp_stop_test_chromes() {
  if [ "$DP_PLATFORM" = wsl ]; then
    powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { \$_.CommandLine -like '*dp_test_profile*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" 2>/dev/null
  else
    # -u: this user's processes only; -f: match the whole command line
    pkill -u "$USER" -f -- 'user-data-dir=[^ ]*dp_test_profile' 2>/dev/null
    sleep 0.3
  fi
  return 0
}
