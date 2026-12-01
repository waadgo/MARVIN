# MARVIN: the command `marvin`

MARVIN is an MRI viewer that runs in a web browser from one offline page, `marvin.html`. The files in this
folder add the command `marvin`, which opens MARVIN with the files you name, from any folder (Linux and
WSL; macOS is not tested).

## Install (once, for you only, no admin rights)

```bash
bash install_marvin.sh
```

(Give the full path of `install_marvin.sh` when you run it from another folder.) The script:

- copies the 7 MARVIN files into `~/.local/share/marvin` (choose another folder with `--install-dir DIR`);
- makes the link `~/.local/bin/marvin` and, if needed, adds that folder at the end of your PATH in
  `~/.bashrc`;
- when no Python 3.8 or higher is found, shows the commands that would install a private one for MARVIN
  and asks yes/no first.

`bash install_marvin.sh --dry-run` only says what it would do. `--help` lists every option.

### From a shared folder

A lab can keep the 7 files in one shared folder and tell its members to run `bash <that folder>/install_marvin.sh`:
each member then gets an own copy in `~/.local/share/marvin`, which updates itself.

Members whose `~/.local/bin/marvin` still links into such a folder (an earlier install that only made the link)
are moved to an own copy by themselves: the first time `marvin` runs in a terminal, it says so in one line, runs
the shared folder's `install_marvin.sh` (no question), and then opens as usual from the copy, which looks for
updates at once. This happens only when the shared folder is complete and you may not write to it (its owner keeps
using it), and not with `--png`, `--dry-run`, `--no-update-check`, `MARVIN_NO_UPDATE_CHECK=1`, in scripts or in
batch jobs. If it fails, `marvin` says so in one line and opens from the shared folder as before. The shared folder
is never changed.

## Use

```bash
marvin                                   # open MARVIN, then choose files in it
marvin scan.mnc labels.mnc               # open these files
marvin -v T1.mgz -l aseg.mgz --lut FreeSurferColorLUT.txt --opacity 0.4
marvin --list subjects.csv               # the files of a .csv or .txt list
marvin --list-tools                      # show optional local deep-learning tools & status
marvin --download-tools gouhfi           # manually pull an official container (asks yes/no)
marvin --register-tool fondue /path/to/fondue_v1_6.sif
marvin --tools-dir /path/to/containers scan.mnc
marvin --help                            # all options
```

### Processing Tools (MARVIN 1.6, optional & on-demand)

When launched from the terminal (`marvin`), MARVIN enables a **Processing Tools** tab alongside Display and Register
(disable with `--no-processing`). Containers are **never downloaded automatically**: use `marvin --list-tools`,
`marvin --download-tools [tool ...]` (with explicit yes/no confirmation and `--dry-run`),
`marvin --register-tool <tool> <path.sif>` to link containers already on disk, or
`marvin --set-site-config /path/to/site_tools.json` to link a lab's shared read-only container directory (if a lab
folder includes `site_tools.json` beside `install_marvin.sh`, the installer links it automatically and future
`marvin --update` runs keep it linked). Runs execute locally via Apptainer or Singularity using the GPU (`--nv`) when
available, with automatic CPU fallback.

The files go only to your own browser: `marvin` starts a small web server on this computer only
(127.0.0.1) with a random key, and nothing is uploaded.

## Remote use over SSH

Starting in **MARVIN 1.4**, `marvin` listens on stable loopback port **`18765`** by default (stepping up to
`18766`, `18767`, … if busy) so you can view files stored on a remote Linux workstation in your local browser:

1. **One-time setup on your local computer** — add `LocalForward` to your `~/.ssh/config`:

   ```sshconfig
   Host my-workstation
       HostName my-workstation.example.edu
       User myuser
       LocalForward 18765 127.0.0.1:18765
       LocalForward 18766 127.0.0.1:18766
   ```

   *(Or pass `-L 18765:127.0.0.1:18765` on the `ssh` command line. Always use the **same** port number on both ends,
   because `marvin` checks the HTTP `Host` header.)*

2. **On the remote workstation**, run:

   ```bash
   marvin --no-browser scan1.mnc scan2.nii.gz
   ```

   *(Tip: add `marvin() { [ -n "$SSH_CONNECTION" ] && command marvin --no-browser "$@" || command marvin "$@"; }`
   to `~/.bashrc` on the remote machine so plain `marvin` skips the remote browser automatically over SSH.)*

3. Open the printed `http://127.0.0.1:18765/?launcher=<key>` link in your **local** browser (use an **Incognito /
   Private** window for sensitive participant data so Segmentation `IndexedDB` leaves no local trace while files
   still save automatically to the remote server with mode `600`). Press `Ctrl+C` in the SSH terminal when done.

## Updates

A copy made by `install_marvin.sh` looks for a newer MARVIN on GitHub
(`https://github.com/waadgo/MARVIN/releases`) at most once a day, only when `marvin` runs in a terminal.
When there is one, it asks:

```
MARVIN 1.4 is available (you have 1.3).
Do you want to update? I will download marvin-1.4.tar.gz (...) from github.com, check its SHA-256
checksum, and replace the MARVIN files in ~/.local/share/marvin.
Answer yes/no:
```

- `marvin --update` checks at once; `marvin --version` prints the version.
- A "no" is remembered for that version.
- No check at all with `--png`, `--dry-run`, in scripts and batch jobs, with `--no-update-check`, or with
  the environment variable `MARVIN_NO_UPDATE_CHECK=1`.
- To turn the checks off for good: `bash ~/.local/share/marvin/install_marvin.sh --no-update-check`, or set
  `"check_for_updates": false` in `~/.local/share/marvin/update_check.json`.
- A check is one ordinary web request to github.com: it shows GitHub the computer's internet address, the
  time and the words "MARVIN/<version> update check", never a file name or a path.

## Uninstall

```bash
bash ~/.local/share/marvin/install_marvin.sh --uninstall
```

This removes the link. The folder `~/.local/share/marvin` can then be deleted.

## Licence

MIT (see `LICENSE`). The libraries inside `marvin.html` keep their own licences (`THIRD_PARTY_NOTICES.md`).
