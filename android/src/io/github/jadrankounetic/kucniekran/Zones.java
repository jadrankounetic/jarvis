package io.github.jadrankounetic.kucniekran;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.view.MotionEvent;
import android.view.View;

/** Over the camera's picture: the fields in which movement is watched; a touch switches a field off or on. */
final class Zones extends View {
  private boolean[] on = Motion.mask(""); private final Paint shade = new Paint(), line = new Paint(); private int last = -1; private boolean to;
  Zones(Context c) { super(c); shade.setColor(Color.argb(170, 0, 0, 0)); line.setColor(Color.argb(150, 255, 255, 255)); line.setStrokeWidth(2); }
  void set(String mask) { on = Motion.mask(mask); invalidate(); }
  String get() { StringBuilder s = new StringBuilder(); for (boolean b : on) s.append(b ? '1' : '0'); return s.toString(); }
  @Override protected void onDraw(Canvas c) {
    float w = getWidth() / (float) Motion.GW, h = getHeight() / (float) Motion.GH;
    for (int i = 0; i < on.length; i++) if (!on[i]) { int x = i % Motion.GW, y = i / Motion.GW; c.drawRect(x * w, y * h, (x + 1) * w, (y + 1) * h, shade); }
    for (int x = 1; x < Motion.GW; x++) c.drawLine(x * w, 0, x * w, getHeight(), line);
    for (int y = 1; y < Motion.GH; y++) c.drawLine(0, y * h, getWidth(), y * h, line);
  }
  @Override public boolean onTouchEvent(MotionEvent e) {
    if (getWidth() == 0 || getHeight() == 0) return true;
    int x = Math.max(0, Math.min(Motion.GW - 1, (int) (e.getX() * Motion.GW / getWidth()))), y = Math.max(0, Math.min(Motion.GH - 1, (int) (e.getY() * Motion.GH / getHeight()))), i = y * Motion.GW + x;
    if (e.getActionMasked() == MotionEvent.ACTION_DOWN) { to = !on[i]; last = -1; }
    if ((e.getActionMasked() == MotionEvent.ACTION_DOWN || e.getActionMasked() == MotionEvent.ACTION_MOVE) && i != last) { on[i] = to; last = i; invalidate(); } // a drag paints
    return true;
  }
}
