/** Singular value decomposition, as the C Clustering Library does it (a translation of EISPACK's `svd`). */

/** A matrix as rows of numbers, changed in place. */
export type Rows = number[][] | Float64Array[];

/**
 * Decompose the `m` x `n` matrix `u` as U * diag(w) * Vt, in place.
 *
 * When `m >= n`, `u` becomes U (`m` x `n`) and `vt` (`n` x `n`) receives Vt; otherwise `u` becomes Vt
 * (`m` x `n`) and `vt` (`m` x `m`) receives U. The singular values are not sorted.
 *
 * @param m - Rows of `u`.
 * @param n - Columns of `u`.
 * @param u - The matrix; overwritten.
 * @param w - Receives the min(m, n) singular values.
 * @param vt - Receives the other factor.
 * @returns 0, or the index of the singular value that did not converge in 30 iterations.
 */
export function svd(m: number, n: number, u: Rows, w: number[] | Float64Array, vt: Rows): number {
  let i = 0, j = 0, k = 0, i1 = 0, k1 = 0, l1 = 0, its = 0;
  let c = 0, f = 0, h = 0, s = 0, x = 0, y = 0, z = 0;
  let l = 0;
  let ierr = 0;
  let g = 0.0;
  let scale = 0.0;
  let anorm = 0.0;
  const rv1 = new Float64Array(n);
  if (m >= n) {
    for (i = 0; i < n; i++) {
      l = i + 1;
      rv1[i]! = scale * g;
      g = 0.0;
      s = 0.0;
      scale = 0.0;
      for (k = i; k < m; k++) scale += Math.abs(u[k]![i]!);
      if (scale !== 0.0) {
        for (k = i; k < m; k++) {
          u[k]![i]! /= scale;
          s += u[k]![i]!*u[k]![i]!;
        }
        f = u[i]![i]!;
        g = (f >= 0) ? -Math.sqrt(s) : Math.sqrt(s);
        h = f * g - s;
        u[i]![i]! = f - g;
        if (i < n-1) {
          for (j = l; j < n; j++) {
            s = 0.0;
            for (k = i; k < m; k++) s += u[k]![i]! * u[k]![j]!;
            f = s / h;
            for (k = i; k < m; k++) u[k]![j]! += f * u[k]![i]!;
          }
        }
        for (k = i; k < m; k++) u[k]![i]! *= scale;
      }
      w[i]! = scale * g;
      g = 0.0;
      s = 0.0;
      scale = 0.0;
      if (i<n-1) {
        for (k = l; k < n; k++) scale += Math.abs(u[i]![k]!);
        if (scale !== 0.0) {
          for (k = l; k < n; k++) {
            u[i]![k]! /= scale;
            s += u[i]![k]! * u[i]![k]!;
          }
          f = u[i]![l]!;
          g = (f >= 0) ? -Math.sqrt(s) : Math.sqrt(s);
          h = f * g - s;
          u[i]![l]! = f - g;
          for (k = l; k < n; k++) rv1[k]! = u[i]![k]! / h;
          for (j = l; j < m; j++) {
            s = 0.0;
            for (k = l; k < n; k++) s += u[j]![k]! * u[i]![k]!;
            for (k = l; k < n; k++) u[j]![k]! += s * rv1[k]!;
          }
          for (k = l; k < n; k++) u[i]![k]! *= scale;
        }
      }
      { const t = Math.abs(w[i]!)+Math.abs(rv1[i]!); anorm = anorm > t ? anorm : t; }
    }
    for (i = n-1; i >= 0; i--) {
      if (i < n-1) {
        if (g !== 0.0) {
          for (j = l; j < n; j++) vt[i]![j]! = (u[i]![j]! / u[i]![l]!) / g;
          for (j = l; j < n; j++) {
            s = 0.0;
            for (k = l; k < n; k++) s += u[i]![k]! * vt[j]![k]!;
            for (k = l; k < n; k++) vt[j]![k]! += s * vt[i]![k]!;
          }
        }
      }
      for (j = l; j < n; j++) {
        vt[j]![i]! = 0.0;
        vt[i]![j]! = 0.0;
      }
      vt[i]![i]! = 1.0;
      g = rv1[i]!;
      l = i;
    }
    for (i = n-1; i >= 0; i--) {
      l = i + 1;
      g = w[i]!;
      if (i !== n-1)
        for (j = l; j < n; j++) u[i]![j]! = 0.0;
      if (g !== 0.0) {
        if (i !== n-1) {
          for (j = l; j < n; j++) {
            s = 0.0;
            for (k = l; k < m; k++) s += u[k]![i]! * u[k]![j]!;
            f = (s / u[i]![i]!) / g;
            for (k = i; k < m; k++) u[k]![j]! += f * u[k]![i]!;
          }
        }
        for (j = i; j < m; j++) u[j]![i]! /= g;
      }
      else
        for (j = i; j < m; j++) u[j]![i]! = 0.0;
      u[i]![i]! += 1.0;
    }
    for (k = n-1; k >= 0; k--) {
      k1 = k-1;
      its = 0;
      for (;;) {
        for (l = k; l >= 0; l--) {
          l1 = l-1;
          if (Math.abs(rv1[l]!) + anorm === anorm) break;
          if (Math.abs(w[l1]!) + anorm === anorm) {
            c = 0.0;
            s = 1.0;
            for (i = l; i <= k; i++) {
              f = s * rv1[i]!;
              rv1[i]! *= c;
              if (Math.abs(f) + anorm === anorm) break;
              g = w[i]!;
              h = Math.sqrt(f*f+g*g);
              w[i]! = h;
              c = g / h;
              s = -f / h;
              for (j = 0; j < m; j++) {
                y = u[j]![l1]!;
                z = u[j]![i]!;
                u[j]![l1]! = y * c + z * s;
                u[j]![i]! = -y * s + z * c;
              }
            }
            break;
          }
        }
        z = w[k]!;
        if (l === k) {
          if (z < 0.0) {
            w[k]! = -z;
            for (j = 0; j < n; j++) vt[k]![j]! = -vt[k]![j]!;
          }
          break;
        }
        else if (its === 30) {
          ierr = k;
          break;
        }
        else {
          its++;
          x = w[l]!;
          y = w[k1]!;
          g = rv1[k1]!;
          h = rv1[k]!;
          f = ((y - z) * (y + z) + (g - h) * (g + h)) / (2.0*h*y);
          g = Math.sqrt(f*f+1.0);
          f = ((x - z) * (x + z)
            + h * (y / (f + (f >= 0 ? g : -g)) - h)) / x;
          c = 1.0;
          s = 1.0;
          for (i1 = l; i1 <= k1; i1++) {
            i = i1 + 1;
            g = rv1[i]!;
            y = w[i]!;
            h = s * g;
            g = c * g;
            z = Math.sqrt(f*f+h*h);
            rv1[i1]! = z;
            c = f / z;
            s = h / z;
            f = x * c + g * s;
            g = -x * s + g * c;
            h = y * s;
            y = y * c;
            for (j = 0; j < n; j++) {
              x = vt[i1]![j]!;
              z = vt[i]![j]!;
              vt[i1]![j]! = x * c + z * s;
              vt[i]![j]! = -x * s + z * c;
            }
            z = Math.sqrt(f*f+h*h);
            w[i1]! = z;
            if (z !== 0.0) {
              c = f / z;
              s = h / z;
            }
            f = c * g + s * y;
            x = -s * g + c * y;
            for (j = 0; j < m; j++) {
              y = u[j]![i1]!;
              z = u[j]![i]!;
              u[j]![i1]! = y * c + z * s;
              u[j]![i]! = -y * s + z * c;
            }
          }
          rv1[l]! = 0.0;
          rv1[k]! = f;
          w[k]! = x;
        }
      }
    }
  }
  else  {
    for (i = 0; i < m; i++) {
      l = i + 1;
      rv1[i]! = scale * g;
      g = 0.0;
      s = 0.0;
      scale = 0.0;
      for (k = i; k < n; k++) scale += Math.abs(u[i]![k]!);
      if (scale !== 0.0) {
        for (k = i; k < n; k++) {
          u[i]![k]! /= scale;
          s += u[i]![k]!*u[i]![k]!;
        }
        f = u[i]![i]!;
        g = (f >= 0) ? -Math.sqrt(s) : Math.sqrt(s);
        h = f * g - s;
        u[i]![i]! = f - g;
        if (i < m-1) {
          for (j = l; j < m; j++) {
            s = 0.0;
            for (k = i; k < n; k++) s += u[i]![k]! * u[j]![k]!;
            f = s / h;
            for (k = i; k < n; k++) u[j]![k]! += f * u[i]![k]!;
          }
        }
        for (k = i; k < n; k++) u[i]![k]! *= scale;
      }
      w[i]! = scale * g;
      g = 0.0;
      s = 0.0;
      scale = 0.0;
      if (i<m-1) {
        for (k = l; k < m; k++) scale += Math.abs(u[k]![i]!);
        if (scale !== 0.0) {
          for (k = l; k < m; k++) {
            u[k]![i]! /= scale;
            s += u[k]![i]! * u[k]![i]!;
          }
          f = u[l]![i]!;
          g = (f >= 0) ? -Math.sqrt(s) : Math.sqrt(s);
          h = f * g - s;
          u[l]![i]! = f - g;
          for (k = l; k < m; k++) rv1[k]! = u[k]![i]! / h;
          for (j = l; j < n; j++) {
            s = 0.0;
            for (k = l; k < m; k++) s += u[k]![j]! * u[k]![i]!;
            for (k = l; k < m; k++) u[k]![j]! += s * rv1[k]!;
          }
          for (k = l; k < m; k++)    u[k]![i]! *= scale;
        }
      }
      { const t = Math.abs(w[i]!)+Math.abs(rv1[i]!); anorm = anorm > t ? anorm : t; }
    }
    for (i = m-1; i >= 0; i--) {
      if (i < m-1) {
        if (g !== 0.0) {
          for (j = l; j < m; j++) vt[j]![i]! = (u[j]![i]! / u[l]![i]!) / g;
          for (j = l; j < m; j++) {
            s = 0.0;
            for (k = l; k < m; k++) s += u[k]![i]! * vt[k]![j]!;
            for (k = l; k < m; k++) vt[k]![j]! += s * vt[k]![i]!;
          }
        }
      }
      for (j = l; j < m; j++) {
        vt[i]![j]! = 0.0;
        vt[j]![i]! = 0.0;
      }
      vt[i]![i]! = 1.0;
      g = rv1[i]!;
      l = i;
    }
    for (i = m-1; i >= 0; i--) {
      l = i + 1;
      g = w[i]!;
      if (i !== m-1)
        for (j = l; j < m; j++) u[j]![i]! = 0.0;
      if (g !== 0.0) {
        if (i !== m-1) {
          for (j = l; j < m; j++) {
            s = 0.0;
            for (k = l; k < n; k++) s += u[i]![k]! * u[j]![k]!;
            f = (s / u[i]![i]!) / g;
            for (k = i; k < n; k++) u[j]![k]! += f * u[i]![k]!;
          }
        }
        for (j = i; j < n; j++) u[i]![j]! /= g;
      }
      else
        for (j = i; j < n; j++) u[i]![j]! = 0.0;
      u[i]![i]! += 1.0;
    }
    for (k = m-1; k >= 0; k--) {
      k1 = k-1;
      its = 0;
      for (;;) {
        for (l = k; l >= 0; l--) {
          l1 = l-1;
          if (Math.abs(rv1[l]!) + anorm === anorm) break;
          if (Math.abs(w[l1]!) + anorm === anorm) {
            c = 0.0;
            s = 1.0;
            for (i = l; i <= k; i++) {
              f = s * rv1[i]!;
              rv1[i]! *= c;
              if (Math.abs(f) + anorm === anorm) break;
              g = w[i]!;
              h = Math.sqrt(f*f+g*g);
              w[i]! = h;
              c = g / h;
              s = -f / h;
              for (j = 0; j < n; j++) {
                y = u[l1]![j]!;
                z = u[i]![j]!;
                u[l1]![j]! = y * c + z * s;
                u[i]![j]! = -y * s + z * c;
              }
            }
            break;
          }
        }
        z = w[k]!;
        if (l === k)  {
          if (z < 0.0) {
            w[k]! = -z;
            for (j = 0; j < m; j++) vt[j]![k]! = -vt[j]![k]!;
          }
          break;
        }
        else if (its === 30) {
          ierr = k;
          break;
        }
        else {
          its++;
          x = w[l]!;
          y = w[k1]!;
          g = rv1[k1]!;
          h = rv1[k]!;
          f = ((y - z) * (y + z)
           + (g - h) * (g + h)) / (2.0 * h * y);
          g = Math.sqrt(f*f+1.0);
          f = ((x - z) * (x + z)
           + h * (y / (f + (f >= 0 ? g : -g)) - h)) / x;
          c = 1.0;
          s = 1.0;
          for (i1 = l; i1 <= k1; i1++) {
            i = i1 + 1;
            g = rv1[i]!;
            y = w[i]!;
            h = s * g;
            g = c * g;
            z = Math.sqrt(f*f+h*h);
            rv1[i1]! = z;
            c = f / z;
            s = h / z;
            f = x * c + g * s;
            g = -x * s + g * c;
            h = y * s;
            y = y * c;
            for (j = 0; j < m; j++) {
              x = vt[j]![i1]!;
              z = vt[j]![i]!;
              vt[j]![i1]! = x * c + z * s;
              vt[j]![i]! = -x * s + z * c;
            }
            z = Math.sqrt(f*f+h*h);
            w[i1]! = z;
            if (z !== 0.0) {
              c = f / z;
              s = h / z;
            }
            f = c * g + s * y;
            x = -s * g + c * y;
            for (j = 0; j < n; j++) {
              y = u[i1]![j]!;
              z = u[i]![j]!;
              u[i1]![j]! = y * c + z * s;
              u[i]![j]! = -y * s + z * c;
            }
          }
          rv1[l]! = 0.0;
          rv1[k]! = f;
          w[k]! = x;
        }
      }
    }
  }
  return ierr;
}
