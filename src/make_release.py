#!/usr/bin/env python3
"""make_release.py: build the files that are attached to a MARVIN release on GitHub.

PURPOSE
    A MARVIN release carries three files (its "assets"):
      marvin-<version>.tar.gz   the 7 files of an installed copy, in one folder marvin-<version>/:
                                marvin.html, marvin_open.py, marvin_open.sh, install_marvin.sh, README.md
                                (src/launcher/README.md), LICENSE, THIRD_PARTY_NOTICES.md. People unpack it
                                and run `bash marvin-<version>/install_marvin.sh`; `marvin --update` unpacks
                                the same files into an installed copy.
      marvin_update.json        what `marvin` reads to learn the newest version: the version, the archive's
                                name, size and SHA-256 checksum, and the release page. Every release has it
                                under this same name, so the address
                                https://github.com/waadgo/MARVIN/releases/latest/download/marvin_update.json
                                always gives the newest one (see marvin_open.py, section 13b).
      marvin.html               the page alone, for people who only want the viewer.
    The archive is reproducible: the same files give the same bytes (fixed time stamps, owner, order and
    gzip header), so its checksum can be checked again later.

USAGE EXAMPLE
    python3 src/make_release.py --output /path/to/an/empty/or/new/folder
    then attach the three files to the release v<version> (for example with
    `gh release create v1.3 <folder>/marvin-1.3.tar.gz <folder>/marvin_update.json <folder>/marvin.html`).

INPUTS
    The repository this script is in (or --repository DIR): marvin.html, LICENSE, THIRD_PARTY_NOTICES.md
    and CITATION.cff at the top; src/launcher/ with marvin_open.py, marvin_open.sh, install_marvin.sh and
    README.md. The version is "version:" in CITATION.cff and must equal MARVIN_VERSION in
    marvin_open.py; the archive's time stamps are "date-released:" in CITATION.cff (00:00 UTC).
OUTPUTS
    The three files above in --output (a new folder, or an empty one). Nothing else is written; an
    existing file there is never replaced.
EXIT STATUS
    0 = done, 2 = a missing or wrong input, or a folder that is not empty.
DEPENDENCIES
    Python 3.8 or newer, standard library only.
TESTS
    src/check_launcher.py, section 8 ("install and updates"), runs this script twice (same bytes, exactly
    the 7 files), and builds test archives with build_archive() that it serves on 127.0.0.1 to the
    updater of an installed copy.
"""

# `argparse` reads the command-line options and writes the --help text.
import argparse

# `calendar.timegm` turns a UTC date into seconds since 1970-01-01 (the time stamp tar files store).
import calendar

# `gzip.GzipFile` compresses the archive with a fixed header time (mtime=0), for identical bytes.
import gzip

# `hashlib.sha256` computes the checksum written into marvin_update.json.
import hashlib

# `io.BytesIO` holds the archive in memory while it is built (about 1-2 MB).
import io

# `json` writes marvin_update.json.
import json

# `os` and `os.path` work with files and folders.
import os

# `shutil.copyfile` copies marvin.html next to the archive.
import shutil

# `sys.exit` ends the program with an exit status.
import sys

# `tarfile` builds the .tar archive (the gzip layer is added by GzipFile).
import tarfile

# `time.strptime` reads the date text "2026-11-22" into its parts.
import time

# Type hints (they only document the code): Dict[str, str] = a dictionary from text to text.
from typing import Dict, List, Tuple


# =====================================================================================================
# SECTION 1. Constants
# =====================================================================================================

# The public repository. Its releases page is written into marvin_update.json; marvin_open.py's
# UPDATE_INFO_ADDRESS must point into this repository (checked in read_launcher_settings).
REPOSITORY_ADDRESS = "https://github.com/waadgo/MARVIN"

# The 7 files of an installed copy, in the order they go into the archive, with the place of each one
# in the repository (relative to its top folder). The names are the same as APP_FILE_NAMES in
# marvin_open.py and app_file_names in install_marvin.sh (checked in read_launcher_settings).
ARCHIVE_FILES = [
    ("marvin.html", "marvin.html"),
    ("marvin_open.py", os.path.join("src", "launcher", "marvin_open.py")),
    ("marvin_open.sh", os.path.join("src", "launcher", "marvin_open.sh")),
    ("install_marvin.sh", os.path.join("src", "launcher", "install_marvin.sh")),
    ("README.md", os.path.join("src", "launcher", "README.md")),
    ("LICENSE", "LICENSE"),
    ("THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md"),
]

# The files that must be runnable once unpacked (mode 755 = rwxr-xr-x); the others get 644 (rw-r--r--).
EXECUTABLE_NAMES = ("marvin_open.py", "marvin_open.sh", "install_marvin.sh")


# =====================================================================================================
# SECTION 2. Reading the version and checking that the parts agree
# =====================================================================================================


def read_citation_fields(citation_path: str) -> Tuple[str, str]:
    """Read "version:" and "date-released:" from CITATION.cff (a YAML file; only these two top-level
    lines are needed, so they are read as plain text instead of adding a YAML library).

    Returns:
        (version, date), for example ("1.3", "2026-11-22").
    Raises:
        ValueError when one of the two lines is missing.
    """
    version = ""
    date_released = ""
    with open(citation_path, mode="r", encoding="utf-8") as citation_file:
        for line in citation_file:
            # Top-level lines only (no spaces in front). `.strip('"')` removes the quotes around a value.
            if line.startswith("version:"):
                version = line.split(":", 1)[1].strip().strip('"')
            if line.startswith("date-released:"):
                date_released = line.split(":", 1)[1].strip().strip('"')
    if not version or not date_released:
        raise ValueError(f"{citation_path} lacks version: or date-released:")
    return version, date_released


def read_launcher_settings(launcher_path: str, installer_path: str) -> str:
    """Return MARVIN_VERSION from marvin_open.py, after checking that the launcher and the installer use
    the same 7 file names and the same repository as this script.

    The lines are read as text (the launcher is not imported, so nothing in it runs here).
    Raises:
        ValueError for a missing version line or a mismatch.
    """
    with open(launcher_path, mode="r", encoding="utf-8") as launcher_file:
        launcher_text = launcher_file.read()
    version = ""
    for line in launcher_text.splitlines():
        if line.startswith("MARVIN_VERSION = "):
            version = line.split("=", 1)[1].strip().strip('"')
    if not version:
        raise ValueError(f"{launcher_path} has no MARVIN_VERSION line")
    # The update address must be inside REPOSITORY_ADDRESS.
    if f'UPDATE_INFO_ADDRESS = "{REPOSITORY_ADDRESS}/releases/latest/download/marvin_update.json"' not in launcher_text:
        raise ValueError(f"UPDATE_INFO_ADDRESS in {launcher_path} does not point to {REPOSITORY_ADDRESS}")
    # Each of the 7 names must be quoted in the launcher's APP_FILE_NAMES and listed in the installer.
    with open(installer_path, mode="r", encoding="utf-8") as installer_file:
        installer_text = installer_file.read()
    archive_names = []
    for file_name, _ in ARCHIVE_FILES:
        archive_names.append(file_name)
    installer_list = "app_file_names=(" + " ".join(archive_names) + ")"
    if installer_list not in installer_text:
        raise ValueError(f"{installer_path} does not list the 7 files as: {installer_list}")
    for file_name in archive_names:
        if f'"{file_name}"' not in launcher_text:
            raise ValueError(f"{launcher_path} does not name {file_name}")
    return version


def release_time_stamp(date_released: str) -> int:
    """The archive's time stamp: 00:00 UTC of the release date, in seconds since 1970-01-01.

    Example: "2026-11-22" -> 1795305600.
    """
    # `time.strptime(text, "%Y-%m-%d")` reads year-month-day; `calendar.timegm` treats it as UTC.
    return calendar.timegm(time.strptime(date_released, "%Y-%m-%d"))


# =====================================================================================================
# SECTION 3. Building the archive and the information file
# =====================================================================================================


def build_archive(version: str, file_paths: List[Tuple[str, str]], time_stamp: int) -> bytes:
    """Build marvin-<version>.tar.gz in memory and return its bytes.

    Parameters:
        version:    for example "1.3"; the archive's one folder is "marvin-<version>/".
        file_paths: (name in the archive, path on disk) pairs, in archive order.
        time_stamp: the time stamp of every entry (seconds since 1970-01-01 UTC).
    Returns:
        The bytes of the .tar.gz file. The same inputs always give the same bytes: fixed times, owner
        0 with no owner names, fixed modes, the given order, and a gzip header with time 0 and no name.
    """
    top_folder = f"marvin-{version}"
    # The tar data is written into one in-memory buffer, then compressed into another.
    tar_buffer = io.BytesIO()
    # USTAR is the plain, widely readable tar format (names up to 100 characters are enough here).
    with tarfile.open(fileobj=tar_buffer, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        # The folder entry first, so unpacking makes marvin-<version>/ with mode 755.
        folder_entry = tarfile.TarInfo(top_folder)
        folder_entry.type = tarfile.DIRTYPE
        folder_entry.mode = 0o755
        folder_entry.mtime = time_stamp
        archive.addfile(folder_entry)
        for archive_name, disk_path in file_paths:
            with open(disk_path, mode="rb") as source_file:
                file_bytes = source_file.read()
            # `TarInfo` describes one entry; uid/gid 0 and empty uname/gname hide the builder's account.
            file_entry = tarfile.TarInfo(f"{top_folder}/{archive_name}")
            file_entry.size = len(file_bytes)
            file_entry.mtime = time_stamp
            file_entry.mode = 0o755 if archive_name in EXECUTABLE_NAMES else 0o644
            file_entry.uid = 0
            file_entry.gid = 0
            file_entry.uname = ""
            file_entry.gname = ""
            # `addfile(entry, file_object)` writes the entry's header and then its bytes.
            archive.addfile(file_entry, io.BytesIO(file_bytes))
    gzip_buffer = io.BytesIO()
    # mtime=0 and filename="" keep the gzip header free of the build time and of any file name.
    # compresslevel=9 = the smallest file.
    with gzip.GzipFile(filename="", mode="wb", fileobj=gzip_buffer, compresslevel=9, mtime=0) as compressor:
        compressor.write(tar_buffer.getvalue())
    # DEBUG CHECK: the result starts with the gzip signature bytes 1f 8b.
    return gzip_buffer.getvalue()


def update_info_document(version: str, archive_bytes: bytes, urgency: str = "normal", message: str = "") -> Dict[str, object]:
    """The contents of marvin_update.json for this archive (the fields marvin_open.py checks).

    MARVIN 1.4 adds optional `urgency` ("normal" | "critical") and `message` fields; MARVIN 1.3 ignores
    unknown JSON keys so the file stays backward-compatible.
    """
    doc: Dict[str, object] = {
        "app": "MARVIN",
        "version": version,
        "archive": f"marvin-{version}.tar.gz",
        # `hashlib.sha256(data).hexdigest()` = the checksum as 64 lowercase hexadecimal characters.
        "archive_sha256": hashlib.sha256(archive_bytes).hexdigest(),
        "archive_bytes": len(archive_bytes),
        "release_page": f"{REPOSITORY_ADDRESS}/releases/tag/v{version}",
    }
    if urgency == "critical":
        doc["urgency"] = "critical"
    if message.strip():
        doc["message"] = message.strip()
    return doc


def write_new_file(path: str, content: bytes) -> None:
    """Write bytes to a file that must not exist yet (mode "xb" = create, fail when it exists)."""
    with open(path, mode="xb") as output_file:
        output_file.write(content)


# =====================================================================================================
# SECTION 4. main()
# =====================================================================================================


def main() -> None:
    """Read the options, check the inputs, write the three release files, print their checksums."""
    # The repository's top folder: this script is <top>/src/make_release.py.
    default_repository = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description="Build the files attached to a MARVIN release on GitHub.")
    parser.add_argument("--output", required=True, metavar="DIR",
                        help="a new or empty folder for marvin-<version>.tar.gz, marvin_update.json, marvin.html")
    parser.add_argument("--repository", default=default_repository, metavar="DIR",
                        help="the MARVIN repository (default: the one this script is in)")
    parser.add_argument("--urgency", choices=["normal", "critical"], default="normal",
                        help='update urgency written into marvin_update.json ("critical" warns loudly and re-prompts)')
    parser.add_argument("--message", default="", metavar="TEXT",
                        help="optional release notice shown by the updater (for critical safety fixes)")
    arguments = parser.parse_args()
    repository = os.path.abspath(arguments.repository)

    # Every input must be there before anything is written.
    file_paths = []
    for archive_name, relative_path in ARCHIVE_FILES:
        disk_path = os.path.join(repository, relative_path)
        if not os.path.isfile(disk_path):
            print(f"make_release: missing {disk_path}", file=sys.stderr)
            sys.exit(2)
        file_paths.append((archive_name, disk_path))
    try:
        citation_version, date_released = read_citation_fields(os.path.join(repository, "CITATION.cff"))
        launcher_version = read_launcher_settings(os.path.join(repository, "src", "launcher", "marvin_open.py"),
                                                  os.path.join(repository, "src", "launcher", "install_marvin.sh"))
        time_stamp = release_time_stamp(date_released)
    except (OSError, ValueError) as input_error:
        print(f"make_release: {input_error}", file=sys.stderr)
        sys.exit(2)
    if citation_version != launcher_version:
        print(f"make_release: CITATION.cff says {citation_version}, marvin_open.py says {launcher_version}",
              file=sys.stderr)
        sys.exit(2)
    version = citation_version

    # The output folder: new, or empty. `os.listdir` lists its entries.
    output_folder = os.path.abspath(arguments.output)
    if os.path.exists(output_folder) and (not os.path.isdir(output_folder) or os.listdir(output_folder)):
        print(f"make_release: {output_folder} exists and is not an empty folder", file=sys.stderr)
        sys.exit(2)
    os.makedirs(output_folder, exist_ok=True)

    archive_bytes = build_archive(version, file_paths, time_stamp)
    info_document = update_info_document(version, archive_bytes, urgency=arguments.urgency, message=arguments.message)
    # `json.dumps(..., indent=2, sort_keys=True)` = readable text with the keys in a fixed order.
    info_bytes = (json.dumps(info_document, indent=2, sort_keys=True) + "\n").encode("utf-8")
    write_new_file(os.path.join(output_folder, info_document["archive"]), archive_bytes)
    write_new_file(os.path.join(output_folder, "marvin_update.json"), info_bytes)
    shutil.copyfile(os.path.join(repository, "marvin.html"), os.path.join(output_folder, "marvin.html"))

    # A summary to compare with GitHub after the upload.
    print(f"make_release: MARVIN {version} release files in {output_folder}")
    for output_name in sorted(os.listdir(output_folder)):
        with open(os.path.join(output_folder, output_name), mode="rb") as output_file:
            output_bytes = output_file.read()
        print(f"  {hashlib.sha256(output_bytes).hexdigest()}  {len(output_bytes):>9} bytes  {output_name}")
    sys.exit(0)


# Run main() only when this file is run as a program (not when check_launcher.py imports it).
if __name__ == "__main__":
    main()
