      /*************************************************************************
       * 1. VOLUMETRIC CONSTANTS, STATE & ANATOMICAL LABEL TABLE
       *************************************************************************/
      let NX = 64,
        NY = 64,
        NZ = 64;
      let TOTAL_VOXELS = NX * NY * NZ;
      const VOXEL_STEP_MM = 2.5; // 2.5 mm isotropic -> [-80mm, +80mm] MNI space
