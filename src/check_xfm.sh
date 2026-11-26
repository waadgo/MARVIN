#!/bin/bash
# CLI cross-checks of the files written by the #v4xfm test (FreeSurfer, MINC, ANTs; versions and paths in env.sh).

cd "$(dirname "$0")"
. ./env.sh
export FREESURFER_HOME="$DP_FREESURFER_HOME"
source $FREESURFER_HOME/SetUpFreeSurfer.sh > /dev/null 2>&1
export FSLOUTPUTTYPE=NIFTI_GZ
export PATH="$DP_MINC_BIN:${DP_ANTS_BIN:+$DP_ANTS_BIN:}$PATH"
D=testdata; O=testout/xfm; C=testout/cli; mkdir -p $C
run() { echo "+ $*" | cut -c1-200; "$@" > $C/last.log 2>&1 || { echo "  FAILED:"; tail -5 $C/last.log; }; }
# 1. our LTA converted by lta_convert into the other formats (compared with ours in check_xfm.py; MARVIN 1.4 N1 A names)
run lta_convert --inlta $O/mov_nii_gz_to_ref_nii_gz.lta --outmni $C/lta2mni.xfm --outitk $C/lta2itk.txt --outfsl $C/lta2fsl.mat
# 2. our .xfm converted by lta_convert into files the browser test loads back (#v4xfmload)
run lta_convert --inmni $O/mov_nii_gz_to_ref_nii_gz.xfm --src $D/mov.nii.gz --trg $D/ref.nii.gz --outlta $D/fs_mov_to_ref.lta --outitk $D/fs_mov_to_ref_itk.txt --outfsl $D/fs_mov_to_ref.mat --outmni $D/fs_mov_to_ref.xfm
run lta_convert --inlta $D/fs_mov_to_ref.lta --invert --outlta $D/fs_ref_to_mov.lta
cp $O/M.json $D/M.json
# 3. resample with each tool, using our files
run mri_vol2vol --mov $D/mov.nii.gz --targ $D/ref.nii.gz --lta $O/mov_nii_gz_to_ref_nii_gz.lta --o $C/fs_mov_in_ref.nii.gz --precision float
run mri_vol2vol --mov $D/mov_labels.nii.gz --targ $D/ref.nii.gz --lta $O/mov_nii_gz_to_ref_nii_gz.lta --o $C/fs_labels_in_ref.nii.gz --interp nearest
[ -f $D/mov_labels.mnc ] || nii2mnc -quiet $D/mov_labels.nii.gz $D/mov_labels.mnc
run mincresample -clobber -quiet -transformation $O/mov_nii_gz_to_ref_nii_gz.xfm -like $D/ref.mnc -trilinear -float $D/mov.mnc $C/minc_mov_in_ref.mnc
run mincresample -clobber -quiet -transformation $O/mov_nii_gz_to_ref_nii_gz.xfm -like $D/ref.mnc -nearest_neighbour -keep_real_range $D/mov_labels.mnc $C/minc_labels_in_ref.mnc
run antsApplyTransforms -d 3 -i $D/mov.nii.gz -r $D/ref.nii.gz -t $O/mov_nii_gz_to_ref_nii_gz.txt -o $C/ants_mov_in_ref.nii.gz -n Linear -f 0
run antsApplyTransforms -d 3 -i $D/mov_labels.nii.gz -r $D/ref.nii.gz -t $O/mov_nii_gz_to_ref_nii_gz.txt -o $C/ants_labels_in_ref.nii.gz -n NearestNeighbor -f 0
# 4. headers of our resampled files
echo "--- mincinfo of DisplayPad's .mnc"; mincinfo $O/mov_in_ref_dp.mnc | sed -n 1,12p
echo "--- mri_info of DisplayPad's .nii.gz (vox2ras)"; mri_info --vox2ras $O/mov_in_ref_dp.nii.gz; echo "--- ref"; mri_info --vox2ras $D/ref.nii.gz
"$DP_PYTHON" check_xfm.py
