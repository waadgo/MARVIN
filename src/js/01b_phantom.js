      /*************************************************************************
       * 2. PROCEDURAL 3D MNI BRAIN PHANTOM GENERATOR (T1 + LABELS)
       *************************************************************************/
      function generateMniBrainPhantom(seedLabels = true) {
        volumeT1.fill(0);
        if (seedLabels) labelVolume.fill(0);

        const cx = 32,
          cy = 32,
          cz = 32;

        for (let k = 0; k < NZ; k++) {
          const dz = (k - cz) / 22.0;
          for (let j = 0; j < NY; j++) {
            const dy = (j - cy) / 26.0;
            for (let i = 0; i < NX; i++) {
              const dx = (i - cx) / 21.0;
              const vIdx = idx3D(i, j, k);

              // Outer Cranium / Scalp Ellipsoid
              const rSkull = dx * dx + dy * dy + dz * dz;
              if (rSkull > 1.18) continue;

              // Deterministic pseudo-random Rician MRI noise
              const hash =
                Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453;
              const noise = (hash - Math.floor(hash) - 0.5) * 24.0;

              if (rSkull > 0.98) {
                // Skull /Diploe & Scalp ring
                const skullVal = rSkull > 1.08 ? 290 : 120;
                volumeT1[vIdx] = Math.max(0, skullVal + noise);
                continue;
              }

              // Subarachnoid CSF rim
              if (rSkull > 0.89) {
                volumeT1[vIdx] = Math.max(20, 115 + noise);
                continue;
              }

              // Interhemispheric Longitudinal Fissure
              const inFissure = Math.abs(i - cx) < 1.15 && k > cz - 6;
              if (inFissure) {
                volumeT1[vIdx] = 125 + noise;
                continue;
              }

              // Gyral / Sulcal Cortical Folding Modulation (3D harmonic sulci)
              const angleXY = Math.atan2(dy, dx);
              const gyralWave =
                0.065 *
                Math.sin(angleXY * 8.0 + dz * 5.0) *
                Math.cos(dy * 6.0 - dz * 4.0);
              const rBrain = rSkull + gyralWave;

              // Lateral Ventricles (Butterfly C-shaped CSF cavities)
              const vx = (Math.abs(i - cx) - 5.2) / 3.8;
              const vy = (j - (cy + 1.5)) / 9.5;
              const vz = (k - (cz + 2.5)) / 4.8;
              const rVentr = vx * vx + vy * vy + vz * vz;

              // Left & Right Hippocampus (Medial Temporal Lobe structures)
              const hx = (Math.abs(i - cx) - 8.5) / 3.2;
              const hy = (j - (cy - 1.5)) / 6.2;
              const hz = (k - (cz - 6.5)) / 2.8;
              const rHipp = hx * hx + hy * hy + hz * hz;

              // Deep Gray Matter: Thalamus & Caudate
              const tx = (Math.abs(i - cx) - 4.5) / 3.8;
              const ty = (j - (cy - 1.0)) / 5.2;
              const tz = (k - cz) / 3.8;
              const rThal = tx * tx + ty * ty + tz * tz;

              // Focal Hyperintense WM Lesion in Right Hemisphere (for testing threshold fill)
              const lx = (i - (cx + 10)) / 2.8;
              const ly = (j - (cy + 5)) / 2.8;
              const lz = (k - (cz + 4)) / 2.6;
              const rLesion = lx * lx + ly * ly + lz * lz;

              let t1 = 0;

              if (rVentr < 0.85) {
                // Ventricular CSF (Dark on T1, Bright on T2)
                t1 = 110 + noise;
                if (seedLabels) labelVolume[vIdx] = 3;
              } else if (rHipp < 0.92) {
                // Hippocampal Gray Matter
                t1 = 510 + noise;
                if (seedLabels) labelVolume[vIdx] = i < cx ? 1 : 2;
              } else if (rLesion < 0.95) {
                // Focal Lesion (Hyperintense on both T1 contrast & FLAIR)
                t1 = 875 + noise;
                if (seedLabels) labelVolume[vIdx] = 6;
              } else if (rThal < 0.88) {
                // Deep Gray Matter (Thalamus)
                t1 = 545 + noise;
              } else if (rBrain > 0.68) {
                // Cortical Gray Matter Ribbon
                t1 = 485 + noise;
              } else {
                // Cerebral White Matter (Myelinated: Brighter on T1, Darker on T2)
                t1 = 720 + noise;
              }

              volumeT1[vIdx] = Math.max(0, Math.min(1000, t1));
            }
          }
        }

        computeVolumeHistogram();
      }

