package io.github.jadrankounetic.kucniekran;

/** Decides from small grey pictures of the camera whether something moves. No Android classes. */
final class Motion {
  static final int W = 64, H = 36, GW = 8, GH = 5; // the picture in cells; the zones the user switches on and off
  private static final int[] DIFF = { 28, 18, 12 }, CELLS = { 24, 10, 4 }; // low, middle, high sensitivity
  private float[] ref; private int streak = 0, level = 1; private final boolean[] zone = new boolean[GW * GH];

  Motion(int level, String mask) { set(level, mask); }
  static boolean[] mask(String s) { boolean[] z = new boolean[GW * GH]; boolean any = false; for (int i = 0; i < z.length; i++) { z[i] = s == null || s.length() != z.length || s.charAt(i) != '0'; any |= z[i]; } if (!any) java.util.Arrays.fill(z, true); return z; }
  synchronized void set(int level, String mask) { this.level = Math.max(0, Math.min(2, level)); System.arraycopy(mask(mask), 0, zone, 0, zone.length); streak = 0; }
  synchronized void reset() { ref = null; streak = 0; }

  /** luma: W × H values 0–255, a few times a second. True while something moves in the watched zones. */
  synchronized boolean feed(int[] luma) {
    if (ref == null) { ref = new float[W * H]; for (int i = 0; i < ref.length; i++) ref[i] = luma[i]; return false; }
    int in = 0, all = 0, t = DIFF[level];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      int i = y * W + x; float d = luma[i] - ref[i];
      if (d > t || d < -t) { all++; if (zone[y * GH / H * GW + x * GW / W]) in++; }
      ref[i] += d * 0.25f; // what stands still becomes the background in a few seconds
    }
    if (all > W * H / 2) { for (int i = 0; i < ref.length; i++) ref[i] = luma[i]; streak = 0; return false; } // the light changed (night picture, a lamp), nothing moved
    streak = in >= CELLS[level] ? streak + 1 : 0;
    return streak >= 2; // twice in a row: one bad picture is not a movement
  }
}
