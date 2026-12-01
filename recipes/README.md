# MARVIN 1.6 Processing Tools — Reproducible Container Recipes

MARVIN 1.6 uses a **hybrid container model (Option A)** with strictly **manual, on-demand downloads**:

1. **MARVIN never downloads `.sif` containers during installation or normal viewer startup.**
2. **Official upstream containers** (for example **GOUHFI** from `docker://mafortin30/gouhfi:latest` + Zenodo weights `10.5281/zenodo.15255556`, and **FastSurferVINN** from `docker://deepmi/fastsurfer:gpu-latest` invoked strictly with `--seg_only`) are pulled directly from the original authors' official registries when the user explicitly runs:
   ```bash
   marvin --download-tools gouhfi fastsurfervinn
   ```
   *(Add `--dry-run` to preview every command and license without touching the network.)*
3. **Open-source reproducible recipes** in this folder let any user build clean Apptainer `.sif` images locally without redistributing third-party restricted binaries or private collaborator weights:
   - `synthseg_apache.def`: builds standalone Apache-2.0 **SynthSeg** directly from `BBillot/SynthSeg` (zero MGH binaries, no external license key required).
   - `microsam_minc.def` + `microsam_minc_runner.py`: builds MIT **micro-sam** + Apache-2.0 **Meta SAM** with native MINC (`.mnc`) slice/stack I/O for BOTH **native `microSAM`** (released public `vit_b_lm`/`vit_l_lm`/`vit_t_lm` models with persistent local cache, or one optional local `.pt` checkpoint) AND **5-fold `microSAM_neun`** (averages all 5 fine-tuned fold UNETR decoder maps sequentially and writes BOTH the binary thresholded raw ensemble mask `_raw.mnc` and AIS watershed instance mask `_ais.mnc`; private `.pt` weights stay strictly local and read-only, never embedded or uploaded).
4. **Local / lab containers** already on disk (for example **FONDUE v1.6**, **RAVEN v1.6**, or **BISON**) can be linked with zero downloading via:
   ```bash
   marvin --register-tool fondue /path/to/fondue_v1_6.sif
   marvin --register-tool raven /path/to/raven_v1_6.sif
   # Or discover all matching .sif files in a folder automatically:
   marvin --tools-dir /path/to/containers scan.mnc
   ```

## Building a recipe locally

Requires Apptainer (or Singularity) with `--fakeroot` (or root on a local build machine):

```bash
mkdir -p ~/.cache/marvin/containers
apptainer build --fakeroot ~/.cache/marvin/containers/synthseg_apache.sif recipes/synthseg_apache.def
apptainer build --fakeroot ~/.cache/marvin/containers/microsam_minc.sif recipes/microsam_minc.def
```

Check all installed tools, licenses, and citations at any time:

```bash
marvin --list-tools
```

## Licensing & Attribution Notes

- No binary `.sif` images, proprietary binaries, or unpublished/private model weights are stored in this repository.
- Containers built from NVIDIA CUDA / PyTorch base images carry NVIDIA CUDA runtime components governed by the NVIDIA Deep Learning Container / CUDA End User License Agreement, in addition to each tool's open-source license.
- Every run launched through MARVIN writes a `<output>.marvin_proc.json` sidecar listing the container path, exact command, authors, license, and paper citations (DOI + BibTeX).
