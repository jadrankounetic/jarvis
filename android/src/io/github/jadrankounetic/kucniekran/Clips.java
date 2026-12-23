package io.github.jadrankounetic.kucniekran;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/** The recordings over the whole screen: the list on the left, the player on the right. The camera goes on recording underneath. */
final class Clips extends FrameLayout {
  private static final String[] DAYS = { "nedjelja", "ponedjeljak", "utorak", "srijeda", "četvrtak", "petak", "subota" };
  private static final int BG = Color.rgb(17, 18, 22), BOX = Color.rgb(43, 45, 53), ORANGE = Color.rgb(243, 169, 59), TEXT = Color.rgb(245, 243, 238), SOFT = Color.rgb(201, 203, 211);
  private final Activity a; private final Recorder rec; private final SharedPreferences prefs; private final Handler ui = new Handler();
  private final Button tabRing, tabMove, tabKept, play, speed, save, delete; private final TextView info, title, clock; private final SeekBar bar; private final FrameLayout stage; private final TextureView view;
  private final List<Object> rows = new ArrayList<Object>(); private final BaseAdapter adapter; private final ListView list;
  private int tab = 0; private boolean open = false, prepared = false, dragging = false; private final Runnable changed, zones; private Recorder.Clip now; private MediaPlayer player; private int fast = 1, vw = 16, vh = 9, turn = 0; private long seen = -1;

  abstract static class Tap implements View.OnClickListener { @Override public void onClick(View v) { tap(); } abstract void tap(); }

  static Button button(Activity a, String text, int color, int textColor, Tap t) {
    float d = a.getResources().getDisplayMetrics().density; Button b = new Button(a); b.setText(text); b.setAllCaps(false); b.setTextSize(16); b.setTextColor(textColor); b.setSingleLine(true);
    b.setMinWidth(0); b.setMinimumWidth(0); b.setMinHeight(0); b.setMinimumHeight(0); b.setPadding(Math.round(16 * d), 0, Math.round(16 * d), 0); b.setStateListAnimator(null); paint(a, b, color, textColor); b.setOnClickListener(t); return b;
  }
  static void paint(Activity a, Button b, int color, int textColor) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(14 * a.getResources().getDisplayMetrics().density); b.setBackground(g); b.setTextColor(textColor); }
  static int mode(SharedPreferences p) { return p.contains("nacin") ? p.getInt("nacin", Recorder.MOTION) : p.contains("krug") && !p.getBoolean("krug", true) ? Recorder.OFF : Recorder.MOTION; }
  static int level(SharedPreferences p) { return p.getInt("osjetljivost", 1); }
  static int space(SharedPreferences p) { return p.getInt("prostor", 10); }
  static void apply(SharedPreferences p, Recorder r) { r.set(mode(p), space(p) * Recorder.GB); }

  Clips(Activity act, Recorder r, SharedPreferences p, Runnable changed, Runnable zones) {
    super(act); this.changed = changed; this.zones = zones; a = act; rec = r; prefs = p; setBackgroundColor(BG); setClickable(true); setVisibility(GONE);
    LinearLayout all = new LinearLayout(a); addView(all, new LayoutParams(-1, -1));
    // the list
    LinearLayout left = column(all, 30); left.setPadding(dp(12), dp(12), dp(6), dp(12));
    LinearLayout head = row(left);
    head.addView(button(a, "‹  Natrag", BOX, TEXT, new Tap() { @Override void tap() { close(); } }), new LinearLayout.LayoutParams(0, dp(48), 1)); gap(head);
    head.addView(button(a, "Postavke", BOX, TEXT, new Tap() { @Override void tap() { settings(); } }), new LinearLayout.LayoutParams(0, dp(48), 1));
    LinearLayout tabs = row(left);
    tabMove = button(a, "Pokret", BOX, TEXT, new Tap() { @Override void tap() { tab = 1; load(true); } }); tabRing = button(a, "Stalno", BOX, TEXT, new Tap() { @Override void tap() { tab = 0; load(true); } });
    tabKept = button(a, "Sačuvano", BOX, TEXT, new Tap() { @Override void tap() { tab = 2; load(true); } });
    for (Button b : new Button[] { tabMove, tabRing, tabKept }) { if (tabs.getChildCount() > 0) gap(tabs); b.setTextSize(15); b.setPadding(dp(2), 0, dp(2), 0); tabs.addView(b, new LinearLayout.LayoutParams(0, dp(48), b == tabKept ? 1.3f : 1)); }
    list = new ListView(a); list.setDivider(null); list.setFastScrollEnabled(true); left.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
    adapter = new BaseAdapter() {
      @Override public int getCount() { return rows.size(); } @Override public Object getItem(int i) { return rows.get(i); } @Override public long getItemId(int i) { return i; }
      @Override public boolean areAllItemsEnabled() { return false; } @Override public boolean isEnabled(int i) { return rows.get(i) instanceof Recorder.Clip; }
      @Override public View getView(int i, View old, ViewGroup g) {
        TextView t = old instanceof TextView ? (TextView) old : new TextView(a); Object o = rows.get(i); boolean clip = o instanceof Recorder.Clip, on = clip && now != null && ((Recorder.Clip) o).start == now.start;
        t.setText(clip ? label((Recorder.Clip) o) : (String) o); t.setTextSize(clip ? 18 : 14); t.setTextColor(on ? Color.rgb(27, 20, 6) : clip ? TEXT : SOFT); t.setBackgroundColor(on ? ORANGE : Color.TRANSPARENT);
        t.setGravity(Gravity.CENTER_VERTICAL); t.setPadding(dp(12), dp(clip ? 12 : 14), dp(12), dp(clip ? 12 : 4)); return t;
      }
    };
    list.setAdapter(adapter);
    list.setOnItemClickListener(new AdapterView.OnItemClickListener() { @Override public void onItemClick(AdapterView<?> p, View v, int i, long id) { if (i < rows.size() && rows.get(i) instanceof Recorder.Clip) show((Recorder.Clip) rows.get(i)); } });
    info = text(14, SOFT); info.setPadding(dp(4), dp(8), 0, 0); left.addView(info);
    // the player
    LinearLayout right = column(all, 70); right.setPadding(dp(6), dp(12), dp(12), dp(12));
    stage = new FrameLayout(a); stage.setBackgroundColor(Color.BLACK); right.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
    view = new TextureView(a); stage.addView(view, new LayoutParams(-1, -1, Gravity.CENTER));
    title = text(18, TEXT); title.setGravity(Gravity.CENTER); title.setPadding(dp(16), dp(10), dp(16), dp(10)); stage.addView(title, new LayoutParams(-1, -2, Gravity.CENTER));
    view.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
      @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int w, int h) { if (open && now != null && player == null) show(now); }
      @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int w, int h) { }
      @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { release(); return true; }
      @Override public void onSurfaceTextureUpdated(SurfaceTexture s) { }
    });
    stage.addOnLayoutChangeListener(new View.OnLayoutChangeListener() { @Override public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) { if (r - l != or - ol || b - t != ob - ot) ui.post(fit); } });
    LinearLayout line = row(right); bar = new SeekBar(a); line.addView(bar, new LinearLayout.LayoutParams(0, dp(48), 1)); clock = text(16, TEXT); line.addView(clock);
    bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
      @Override public void onProgressChanged(SeekBar s, int v, boolean user) { if (user) times(v); }
      @Override public void onStartTrackingTouch(SeekBar s) { dragging = true; }
      @Override public void onStopTrackingTouch(SeekBar s) { dragging = false; seek(s.getProgress()); }
    });
    LinearLayout keys = row(right);
    key(keys, button(a, "−10 s", BOX, TEXT, new Tap() { @Override void tap() { jump(-10000); } }));
    play = button(a, "Pauza", BOX, TEXT, new Tap() { @Override void tap() { toggle(); } }); key(keys, play);
    key(keys, button(a, "+10 s", BOX, TEXT, new Tap() { @Override void tap() { jump(10000); } }));
    speed = button(a, "Brzina 1×", BOX, TEXT, new Tap() { @Override void tap() { fast = fast == 4 ? 1 : fast * 2; speed.setText("Brzina " + fast + "×"); if (player != null && prepared && player.isPlaying()) run(); } }); key(keys, speed);
    save = button(a, "Sačuvaj", ORANGE, Color.rgb(27, 20, 6), new Tap() { @Override void tap() { save(); } }); key(keys, save);
    delete = button(a, "Obriši", BOX, TEXT, new Tap() { @Override void tap() { delete(); } }); key(keys, delete);
  }
  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
  private LinearLayout column(LinearLayout in, int weight) { LinearLayout l = new LinearLayout(a); l.setOrientation(LinearLayout.VERTICAL); in.addView(l, new LinearLayout.LayoutParams(0, -1, weight)); return l; }
  private LinearLayout row(LinearLayout in) { LinearLayout l = new LinearLayout(a); l.setGravity(Gravity.CENTER_VERTICAL); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.setMargins(0, 0, 0, dp(8)); in.addView(l, p); return l; }
  private void gap(LinearLayout in) { in.addView(new View(a), new LinearLayout.LayoutParams(dp(8), 1)); }
  private void key(LinearLayout in, Button b) { if (in.getChildCount() > 0) gap(in); in.addView(b, new LinearLayout.LayoutParams(0, dp(52), 1)); b.setPadding(dp(4), 0, dp(4), 0); }
  private TextView text(int size, int color) { TextView t = new TextView(a); t.setTextSize(size); t.setTextColor(color); return t; }

  // ---- open and close ----
  boolean isOpen() { return open; }
  void open() { tab = mode(prefs) == Recorder.ALWAYS ? 0 : 1; open = true; seen = -1; setVisibility(VISIBLE); rec.cut(); now = null; load(true); ui.removeCallbacks(tick); ui.post(tick); }
  void close() { open = false; ui.removeCallbacks(tick); release(); now = null; setVisibility(GONE); }
  void pause() { release(); }

  private final Runnable tick = new Runnable() { @Override public void run() {
    if (!open) return;
    if (++turn % 4 == 0 && mark(clips()) != seen) load(false); // a new piece is finished or an old one is gone
    if (player != null && prepared && !dragging) { int p = player.getCurrentPosition(); bar.setProgress(p); times(p); }
    ui.postDelayed(this, 500);
  } };
  private List<Recorder.Clip> clips() { return Recorder.list(tab == 0 ? rec.ring : tab == 1 ? rec.move : rec.kept); }

  private static long mark(List<Recorder.Clip> l) { return l.isEmpty() ? 0 : l.size() + l.get(l.size() - 1).start * 1000 + l.get(0).start; }

  // ---- the list ----
  private void load(boolean fresh) {
    List<Recorder.Clip> l = clips(); seen = mark(l); rows.clear(); String day = "";
    for (int i = l.size() - 1; i >= 0; i--) { String d = day(l.get(i).start); if (!d.equals(day)) { rows.add(d); day = d; } rows.add(l.get(i)); }
    Button[] tabs = { tabRing, tabMove, tabKept }; for (int i = 0; i < 3; i++) paint(a, tabs[i], i == tab ? ORANGE : BOX, i == tab ? Color.rgb(27, 20, 6) : TEXT);
    save.setText(tab == 2 ? "U galeriju" : "Sačuvaj"); delete.setVisibility(tab == 2 ? VISIBLE : GONE); int mode = mode(prefs);
    String none = tab == 2 ? "Još nema sačuvanih snimki.\nTipka Snimi ili Sačuvaj sprema ih ovamo." : tab == 1 ? (mode == Recorder.MOTION ? "Još nema snimki pokreta.\nSnimka nastaje kad se pred kamerom nešto pomakne." : "Snimanje na pokret je isključeno.\nUključi ga pod Postavke.")
      : mode == Recorder.ALWAYS ? "Još nema snimki.\nPrva stiže čim kamera pošalje sliku." : "Stalno snimanje je isključeno.\nUključi ga pod Postavke.";
    adapter.notifyDataSetChanged();
    if (fresh) { release(); now = null; list.setSelection(0); bar.setProgress(0); clock.setText(""); say(l.isEmpty() ? none : "Odaberi snimku s popisa."); }
    long size = 0, secs = 0; for (Recorder.Clip c : tab == 2 ? l : Recorder.list(rec.ring, rec.move)) size += c.size; for (Recorder.Clip c : l) secs += c.secs;
    String prob = rec.problem();
    info.setText(prob.isEmpty() ? tab == 2 ? gb(size) + ", ne briše se samo" : "Ovdje " + hours(secs) + ". Zauzeto " + gb(size) + " od " + space(prefs) + " GB." : prob);
  }
  private static String gb(long b) { return b < Recorder.GB ? Math.round(b / 1048576f) + " MB" : String.format(Locale.ROOT, "%.1f GB", b / (float) Recorder.GB).replace('.', ','); }
  private static String hours(long s) { return s < 3600 ? s / 60 + " min" : Math.round(s / 3600f) + " h"; }
  private static String hm(long ms) { Calendar c = Calendar.getInstance(); c.setTimeInMillis(ms); int m = c.get(Calendar.MINUTE); return c.get(Calendar.HOUR_OF_DAY) + (m < 10 ? ":0" : ":") + m; }
  private static String ms(int t) { t /= 1000; return t / 60 + (t % 60 < 10 ? ":0" : ":") + t % 60; }
  private String label(Recorder.Clip c) { return tab == 0 ? hm(c.start) + " – " + hm(c.start + c.secs * 1000L) : hm(c.start) + "   (" + ms(c.secs * 1000) + ")"; }
  private static String day(long t) {
    Calendar c = Calendar.getInstance(), n = Calendar.getInstance(); c.setTimeInMillis(t); String date = c.get(Calendar.DAY_OF_MONTH) + ". " + (c.get(Calendar.MONTH) + 1) + ".";
    if (c.get(Calendar.YEAR) == n.get(Calendar.YEAR) && c.get(Calendar.DAY_OF_YEAR) == n.get(Calendar.DAY_OF_YEAR)) return "danas, " + date;
    n.add(Calendar.DAY_OF_MONTH, -1); if (c.get(Calendar.YEAR) == n.get(Calendar.YEAR) && c.get(Calendar.DAY_OF_YEAR) == n.get(Calendar.DAY_OF_YEAR)) return "jučer, " + date;
    return DAYS[c.get(Calendar.DAY_OF_WEEK) - 1] + ", " + date;
  }

  // ---- the player ----
  private void say(String t) { title.setText(t); title.setVisibility(t.isEmpty() ? GONE : VISIBLE); view.setAlpha(t.isEmpty() ? 1 : 0); }
  private void release() { prepared = false; if (player != null) { player.release(); player = null; } play.setText("Pokreni"); }
  private void show(final Recorder.Clip c) {
    release(); now = c; adapter.notifyDataSetChanged(); say("Otvaram…");
    if (!view.isAvailable()) return; // the listener continues
    final MediaPlayer m = new MediaPlayer(); player = m;
    try {
      m.setOnPreparedListener(new MediaPlayer.OnPreparedListener() { @Override public void onPrepared(MediaPlayer x) { if (x != player) return; prepared = true; bar.setMax(x.getDuration()); say(""); run(); } });
      m.setOnVideoSizeChangedListener(new MediaPlayer.OnVideoSizeChangedListener() { @Override public void onVideoSizeChanged(MediaPlayer x, int w, int h) { if (w > 0 && h > 0) { vw = w; vh = h; fit.run(); } } });
      m.setOnCompletionListener(new MediaPlayer.OnCompletionListener() { @Override public void onCompletion(MediaPlayer x) { if (x == player) next(); } });
      m.setOnErrorListener(new MediaPlayer.OnErrorListener() { @Override public boolean onError(MediaPlayer x, int w, int e) { if (x == player) { release(); say("Snimka se ne može otvoriti."); } return true; } });
      Surface s = new Surface(view.getSurfaceTexture()); m.setSurface(s); s.release();
      m.setDataSource(c.file.getPath()); m.prepareAsync();
    } catch (Exception e) { release(); say("Snimka se ne može otvoriti."); }
  }
  private void run() { try { player.start(); if (fast > 1 || player.getPlaybackParams().getSpeed() != 1f) player.setPlaybackParams(new PlaybackParams().setSpeed(fast)); } catch (RuntimeException e) { /* plays at the usual speed */ } play.setText("Pauza"); }
  private void toggle() {
    if (player == null) { if (now != null) show(now); return; }
    if (!prepared) return;
    if (player.isPlaying()) { player.pause(); play.setText("Pokreni"); } else run();
  }
  private void seek(int t) { if (player != null && prepared) { if (Build.VERSION.SDK_INT >= 26) player.seekTo(Math.max(0, Math.min(t, player.getDuration() - 200))); } }
  private void jump(int d) { if (player != null && prepared) seek(player.getCurrentPosition() + d); }
  private void next() { // the circle plays on into the following piece
    if (tab == 0) for (Recorder.Clip c : clips()) if (c.start > now.start) { if (c.start - now.start - now.secs * 1000L < 20000) { show(c); return; } break; }
    play.setText("Pokreni");
  }
  private void times(int p) { if (player == null || !prepared) return; clock.setText(tab == 2 ? ms(p) + " / " + ms(player.getDuration()) : at(now.start + p)); }
  private static String at(long t) { Calendar c = Calendar.getInstance(); c.setTimeInMillis(t); return String.format(Locale.ROOT, "%d:%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE), c.get(Calendar.SECOND)); }
  private final Runnable fit = new Runnable() { @Override public void run() {
    int w = stage.getWidth(), h = stage.getHeight(); if (w == 0 || h == 0) return; int nw = w, nh = Math.round((float) w * vh / vw); if (nh > h) { nh = h; nw = Math.round((float) h * vw / vh); }
    ViewGroup.LayoutParams p = view.getLayoutParams(); if (p.width == nw && p.height == nh) return; p.width = nw; p.height = nh; view.setLayoutParams(p);
  } };

  // ---- keep, copy to the gallery, delete, settings ----
  private void toast(String t) { Toast.makeText(a, t, Toast.LENGTH_LONG).show(); }
  private void save() {
    if (now == null) { toast("Prvo odaberi snimku s popisa."); return; }
    if (tab == 2) { gallery(now); return; }
    boolean ok = rec.keep(now); toast(ok ? "Snimka je sačuvana i neće se sama obrisati." : "Snimka se nije mogla sačuvati."); if (ok) load(true);
  }
  private void delete() {
    final Recorder.Clip c = now; if (c == null) { toast("Prvo odaberi snimku s popisa."); return; }
    new AlertDialog.Builder(a).setMessage("Obrisati snimku " + day(c.start) + " u " + hm(c.start) + "?").setNegativeButton("Odustani", null)
      .setPositiveButton("Obriši", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { release(); if (!c.file.delete()) toast("Snimka se nije mogla obrisati."); load(true); } }).show();
  }
  private void gallery(final Recorder.Clip c) { // a copy that other apps can see and send (Android 10+)
    if (Build.VERSION.SDK_INT < 29) { toast("Za ovo treba Android 10 ili noviji."); return; }
    toast("Kopiram u galeriju…");
    new Thread() { @Override public void run() {
      final String result; ContentResolver cr = a.getContentResolver(); Uri u = null; String r;
      try {
        Calendar t = Calendar.getInstance(); t.setTimeInMillis(c.start); ContentValues v = new ContentValues();
        v.put("_display_name", String.format(Locale.ROOT, "Kamera %1$tY-%1$tm-%1$td %1$tH-%1$tM-%1$tS.mp4", t)); v.put("mime_type", "video/mp4"); v.put("relative_path", "Movies/Jarvis kamera"); v.put("is_pending", 1);
        u = cr.insert(Uri.parse("content://media/external_primary/video/media"), v);
        InputStream in = new FileInputStream(c.file); OutputStream out = cr.openOutputStream(u); byte[] b = new byte[65536]; int n;
        try { while ((n = in.read(b)) > 0) out.write(b, 0, n); } finally { in.close(); out.close(); }
        v = new ContentValues(); v.put("is_pending", 0); cr.update(u, v, null, null); r = "Kopija je u galeriji, mapa Jarvis kamera.";
      } catch (Exception e) { if (u != null) try { cr.delete(u, null, null); } catch (RuntimeException x) { /* nothing to remove */ } r = "Kopiranje nije uspjelo."; }
      result = r; ui.post(new Runnable() { @Override public void run() { toast(result); } });
    } }.start();
  }
  private RadioGroup choice(LinearLayout box, boolean row, int now, int[] values, String... names) {
    RadioGroup g = new RadioGroup(a); g.setOrientation(row ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
    for (int i = 0; i < names.length; i++) { RadioButton r = new RadioButton(a); r.setText(names[i]); r.setTextSize(17); r.setId(1000 + values[i]); r.setPadding(0, dp(6), dp(20), dp(6)); g.addView(r); }
    g.check(1000 + now); box.addView(g); return g;
  }
  private void settings() {
    long used = 0, secs = 0; for (Recorder.Clip c : Recorder.list(rec.ring, rec.move)) { used += c.size; secs += c.secs; }
    final long perHour = secs > 600 ? used * 3600 / secs : 0; final int most = Math.max(1, (int) ((rec.free() + used - Recorder.RESERVE) / Recorder.GB)); final long free = rec.free();
    final int[] g = { Math.min(space(prefs), most) };
    LinearLayout box = new LinearLayout(a); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(dp(24), dp(12), dp(24), 0);
    final RadioGroup how = choice(box, false, mode(prefs), new int[] { Recorder.MOTION, Recorder.ALWAYS, Recorder.OFF }, "Snimaj samo kad se nešto miče", "Snimaj stalno", "Ne snimaj samo (ostaje tipka Snimi)");
    int ink = ((RadioButton) how.getChildAt(0)).getCurrentTextColor();
    TextView st = text(15, ink); st.setText("Osjetljivost na pokret"); st.setPadding(0, dp(14), 0, 0); box.addView(st);
    final RadioGroup sens = choice(box, true, level(prefs), new int[] { 0, 1, 2 }, "niska", "srednja", "visoka");
    final Runnable store = new Runnable() { @Override public void run() {
      prefs.edit().putInt("nacin", how.getCheckedRadioButtonId() - 1000).putInt("osjetljivost", sens.getCheckedRadioButtonId() - 1000).putInt("prostor", g[0]).apply(); apply(prefs, rec); changed.run();
      ui.postDelayed(new Runnable() { @Override public void run() { if (open) load(false); } }, 700);
    } };
    final AlertDialog[] dialog = new AlertDialog[1];
    box.addView(button(a, "Područje koje se prati…", BOX, TEXT, new Tap() { @Override void tap() { store.run(); dialog[0].dismiss(); zones.run(); } }), new LinearLayout.LayoutParams(-2, dp(48)));
    LinearLayout l = row(box); l.setPadding(0, dp(18), 0, 0); final TextView big = text(26, ink), hint = text(15, ink); big.setGravity(Gravity.CENTER);
    final Runnable show = new Runnable() { @Override public void run() {
      big.setText(g[0] + " GB");
      hint.setText((perHour > 0 ? "Stane oko " + Math.max(1, g[0] * Recorder.GB / perHour) + " h snimke." : "Koliko sati stane vidjet će se nakon prvih snimki.") + "\nNajviše što sada stane: " + most + " GB. Slobodno na tabletu: " + gb(free) + ".\nKad ponestane prostora, najstarije snimke se brišu. Sačuvane snimke ne ulaze u ovaj prostor.");
    } };
    l.addView(button(a, "−", BOX, TEXT, new Tap() { @Override void tap() { g[0] = Math.max(1, g[0] - 1); show.run(); } }), new LinearLayout.LayoutParams(dp(72), dp(56)));
    l.addView(big, new LinearLayout.LayoutParams(0, -2, 1));
    l.addView(button(a, "+", BOX, TEXT, new Tap() { @Override void tap() { g[0] = Math.min(most, g[0] + 1); show.run(); } }), new LinearLayout.LayoutParams(dp(72), dp(56)));
    box.addView(hint); show.run(); ScrollView sc = new ScrollView(a); sc.addView(box);
    dialog[0] = new AlertDialog.Builder(a).setTitle("Postavke snimanja").setView(sc).setNegativeButton("Odustani", null).setPositiveButton("Spremi", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { store.run(); } }).show();
  }
}
