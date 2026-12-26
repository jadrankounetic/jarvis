package io.github.jadrankounetic.kucniekran;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.PixelCopy;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.util.Calendar;

/** One screen, two looks. "obicno": the camera (80 %) with the clock below it, Jarvis's page with the climate and the lights on the right.
 *  "traka": the camera on the whole screen, the page as one bar over its bottom. The page asks for the other look (ekran-app:…). */
public class MainActivity extends Activity implements SurfaceHolder.Callback, Camera.Ui {
  private final Handler ui = new Handler();
  private SharedPreferences prefs; private FrameLayout left; private SurfaceView view; private TextView status; private Button gear; private WebView web;
  private LinearLayout column, clock; private TextView time, day; private Button back; private boolean full = false, bar = false; private FrameLayout root;
  private Camera camera; private boolean ready = false, failed = false; private int vw = 16, vh = 9;
  private Recorder rec; private Clips clips; private LinearLayout keys; private final Button[] shoot = new Button[2], lists = new Button[2];
  private Voice voice; private boolean wide = false;
  private Motion motion; private Zones zones; private TextView hint; private boolean editing = false; private HandlerThread eye; private Handler eyes; private Bitmap snap; private volatile boolean looking = false;
  private final int[] px = new int[320 * 180], luma = new int[Motion.W * Motion.H]; // "Snimi" beside the clock and over the camera

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    prefs = getSharedPreferences("kamera", MODE_PRIVATE);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
    File dir = getExternalFilesDir(null); rec = new Recorder(dir != null ? dir : getFilesDir()); rec.start(); Clips.apply(prefs, rec); motion = new Motion(Clips.level(prefs), prefs.getString("podrucje", "")); eye = new HandlerThread("pokret"); eye.start(); eyes = new Handler(eye.getLooper()); snap = Bitmap.createBitmap(320, 180, Bitmap.Config.ARGB_8888);
    clips = new Clips(this, rec, prefs, new Runnable() { @Override public void run() { motion.set(Clips.level(prefs), prefs.getString("podrucje", "")); } }, new Runnable() { @Override public void run() { editZones(); } });
    voice = new Voice(this, new Voice.Out() {
      @Override public void heard(java.util.ArrayList<String> said) { web.evaluateJavascript("window.ekranGlas&&ekranGlas(" + new org.json.JSONArray(said) + ")", null); } // the page looks for "Jarvis" and acts
      @Override public void stopped(String why) { prefs.edit().putBoolean("glas", false).apply(); tell(); Toast.makeText(MainActivity.this, why, Toast.LENGTH_LONG).show(); }
    });
    bar = "traka".equals(prefs.getString("izgled", ""));
    root = new FrameLayout(this); root.setBackgroundColor(Color.rgb(17, 18, 22));
    left = new FrameLayout(this); left.setBackgroundColor(Color.BLACK);
    view = new SurfaceView(this); view.getHolder().addCallback(this);
    left.addView(view, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
    zones = new Zones(this); zones.setVisibility(View.GONE); left.addView(zones, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
    hint = new TextView(this); hint.setText("Dodirni polja koja se NE prate. Zatamnjena polja ne pokreću snimanje."); hint.setTextColor(Color.WHITE); hint.setTextSize(17); hint.setBackgroundColor(Color.argb(200, 0, 0, 0)); hint.setPadding(dp(14), dp(8), dp(14), dp(8)); hint.setVisibility(View.GONE);
    status = new TextView(this); status.setTextColor(Color.WHITE); status.setTextSize(18); status.setGravity(Gravity.CENTER); int d = dp(16); status.setPadding(d, d, d, d);
    left.addView(status, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
    gear = new Button(this); gear.setText("Postavke kamere"); gear.setTextSize(18); gear.setAllCaps(false); // always there until the camera shows a picture
    FrameLayout.LayoutParams g = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.LEFT); g.setMargins(d, d, d, d); left.addView(gear, g);
    left.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { full(true); } });
    status.setText("Kamera se pokreće…"); status.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { settings(); } });
    gear.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { settings(); } });
    left.addOnLayoutChangeListener(new View.OnLayoutChangeListener() { @Override public void onLayoutChange(View v, int l, int t, int r, int bo, int ol, int ot, int or, int ob) { if (r - l != or - ol || bo - t != ob - ot) ui.post(fit); } });
    back = new Button(this); back.setText("‹  Natrag"); back.setTextSize(18); back.setAllCaps(false); back.setVisibility(View.GONE);
    FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.RIGHT); bp.setMargins(d, d, d, d); left.addView(back, bp);
    left.addView(hint, new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
    back.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { full(false); } });
    column = new LinearLayout(this); column.setOrientation(LinearLayout.VERTICAL); column.setBackgroundColor(Color.BLACK);
    column.addView(left, new LinearLayout.LayoutParams(-1, 0, 1));
    clock = new LinearLayout(this); clock.setGravity(Gravity.CENTER_VERTICAL); clock.setPadding(dp(28), 0, d, 0); clock.setVisibility(View.GONE); // shown when the room below the camera is known
    time = new TextView(this); time.setTextColor(Color.rgb(245, 243, 238)); time.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL)); time.setIncludeFontPadding(false); clock.addView(time);
    day = new TextView(this); day.setTextColor(Color.rgb(201, 203, 211)); day.setPadding(dp(28), 0, 0, 0); clock.addView(day);
    clock.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1)); clock.addView(keys(0)); // the recording: at the right end of the clock's row,
    keys = keys(1); FrameLayout.LayoutParams kp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.RIGHT); kp.setMargins(d, d, d, d); left.addView(keys, kp); // or over the camera when there is no such row
    column.addView(clock, new LinearLayout.LayoutParams(-1, 0));
    column.addOnLayoutChangeListener(new View.OnLayoutChangeListener() { @Override public void onLayoutChange(View v, int l, int t, int r, int bo, int ol, int ot, int or, int ob) { if (r - l != or - ol || bo - t != ob - ot) ui.post(split); } });
    root.addView(column, new FrameLayout.LayoutParams(-1, -1));
    web = new WebView(this); page();
    root.addView(web, new FrameLayout.LayoutParams(1, 1, Gravity.RIGHT));
    root.addOnLayoutChangeListener(new View.OnLayoutChangeListener() { @Override public void onLayoutChange(View v, int l, int t, int r, int bo, int ol, int ot, int or, int ob) { if (r - l != or - ol || bo - t != ob - ot) ui.post(arrange); } });
    root.addView(clips, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
    if (prefs.getString("host", "").isEmpty()) settings();
  }
  // ---- recording ----
  private LinearLayout keys(int i) {
    LinearLayout l = new LinearLayout(this); int back = i == 0 ? Color.rgb(43, 45, 53) : Color.argb(200, 28, 30, 36);
    shoot[i] = Clips.button(this, "● Snimi", back, Color.WHITE, new Clips.Tap() { @Override void tap() { rec.own(!rec.wanted()); shot.run(); } });
    l.addView(shoot[i], new LinearLayout.LayoutParams(-2, dp(52)));
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, dp(52)); p.setMargins(dp(10), 0, 0, 0);
    lists[i] = Clips.button(this, "Snimke", back, Color.WHITE, new Clips.Tap() { @Override void tap() { clips.open(); } }); l.addView(lists[i], p); return l;
  }
  private int drawn = -1; private boolean ran = false;
  private final Runnable shot = new Runnable() { @Override public void run() { // what the button says is what the recorder does
    long s = rec.since(); boolean on = rec.wanted(); int now = on ? 1 : 0; long t = s > 0 ? (System.currentTimeMillis() - s) / 1000 : 0;
    String text = !on ? "● Snimi" : s > 0 ? "■ Zaustavi " + t / 60 + (t % 60 < 10 ? ":0" : ":") + t % 60 : "■ Čekam kameru";
    String list = rec.moving() ? "Snimke ●" : "Snimke"; // the dot: a movement is being recorded
    for (int i = 0; i < 2; i++) { shoot[i].setText(text); if (!list.contentEquals(lists[i].getText())) lists[i].setText(list); if (drawn != now) Clips.paint(MainActivity.this, shoot[i], on ? Color.rgb(200, 45, 45) : i == 0 ? Color.rgb(43, 45, 53) : Color.argb(200, 28, 30, 36), Color.WHITE); }
    if (s > 0) ran = true;
    if (drawn == 1 && !on && (ran || !rec.problem().isEmpty())) Toast.makeText(MainActivity.this, rec.problem().isEmpty() ? "Snimka je spremljena: Snimke → Sačuvano." : rec.problem(), Toast.LENGTH_LONG).show();
    if (!on) ran = false;
    drawn = now; ui.removeCallbacks(this); ui.postDelayed(this, 500);
  } };

  // ---- movement: a small copy of the picture a few times a second ----
  private final Runnable watch = new Runnable() { @Override public void run() {
    ui.removeCallbacks(this); ui.postDelayed(this, 400);
    if (!ready || status.getVisibility() != View.GONE) { motion.reset(); return; } // no picture: begin anew when it is back
    if (Clips.mode(prefs) != Recorder.MOTION || looking) return;
    looking = true;
    try { PixelCopy.request(view, snap, new PixelCopy.OnPixelCopyFinishedListener() { @Override public void onPixelCopyFinished(int r) { try { if (r == PixelCopy.SUCCESS) see(); } catch (RuntimeException e) { /* the next one */ } finally { looking = false; } } }, eyes); }
    catch (RuntimeException e) { looking = false; } // the surface is just going away
  } };
  private void see() { // (its own thread) 320 × 180 → 64 × 36 grey cells
    snap.getPixels(px, 0, 320, 0, 0, 320, 180);
    for (int y = 0; y < Motion.H; y++) for (int x = 0; x < Motion.W; x++) {
      int s = 0; for (int j = 0; j < 5; j++) for (int i = 0; i < 5; i++) { int c = px[(y * 5 + j) * 320 + x * 5 + i]; s += (c >> 16 & 255) * 3 + (c >> 8 & 255) * 6 + (c & 255); }
      luma[y * Motion.W + x] = s / 250;
    }
    if (motion.feed(luma)) rec.motion();
  }
  private void editZones() { clips.close(); zones.set(prefs.getString("podrucje", "")); editing = true; full(true); }

  // ---- the clock under the camera; the camera alone on the whole screen ----
  private static final String[] DAYS = { "nedjelja", "ponedjeljak", "utorak", "srijeda", "četvrtak", "petak", "subota" };
  private static final String[] MONTHS = { "siječnja", "veljače", "ožujka", "travnja", "svibnja", "lipnja", "srpnja", "kolovoza", "rujna", "listopada", "studenoga", "prosinca" };
  private final Runnable tick = new Runnable() { @Override public void run() {
    Calendar c = Calendar.getInstance(); int m = c.get(Calendar.MINUTE);
    time.setText(c.get(Calendar.HOUR_OF_DAY) + (m < 10 ? ":0" : ":") + m);
    day.setText(DAYS[c.get(Calendar.DAY_OF_WEEK) - 1] + "\n" + c.get(Calendar.DAY_OF_MONTH) + ". " + MONTHS[c.get(Calendar.MONTH)]);
    ui.removeCallbacks(this); ui.postDelayed(this, 60000 - System.currentTimeMillis() % 60000 + 50);
  } };
  private final Runnable arrange = new Runnable() { @Override public void run() { // where the camera and the page stand
    int w = root.getWidth(), h = root.getHeight(); if (w == 0 || h == 0) return;
    int cam = bar || full ? w : w * 4 / 5, m = w * 15 / 1000;
    column.setLayoutParams(new FrameLayout.LayoutParams(cam, h, Gravity.LEFT | Gravity.TOP));
    FrameLayout.LayoutParams p = bar ? new FrameLayout.LayoutParams(w - 2 * m, h * 17 / 100, Gravity.BOTTOM | Gravity.LEFT) : new FrameLayout.LayoutParams(w - w * 4 / 5, h, Gravity.RIGHT | Gravity.TOP);
    if (bar) p.setMargins(m, 0, m, m);
    if (wide) p = new FrameLayout.LayoutParams(w, h); // the weather covers the camera (which goes on recording underneath)
    web.setLayoutParams(p); web.setBackgroundColor(bar && !wide ? Color.TRANSPARENT : Color.rgb(17, 18, 22));
    split.run(); ui.post(fit);
  } };
  private void look(boolean b) { bar = b; prefs.edit().putString("izgled", b ? "traka" : "obicno").apply(); arrange.run(); tell(); }
  private void tell() { web.evaluateJavascript("window.ekranIzgled&&ekranIzgled('" + (bar ? "traka" : "obicno") + "');window.ekranGlasStanje&&ekranGlasStanje(" + voice.on() + ")", null); }
  // ---- voice: "Jarvis, upali lampice" ----
  private boolean mayListen() { return checkSelfPermission("android.permission.RECORD_AUDIO") == android.content.pm.PackageManager.PERMISSION_GRANTED; }
  private void voice(boolean on) {
    if (on && !mayListen()) { requestPermissions(new String[] { "android.permission.RECORD_AUDIO" }, 7); return; } // the answer comes below
    if (on && !voice.start()) { on = false; Toast.makeText(this, "Na tabletu nema usluge za prepoznavanje govora (aplikacija Google).", Toast.LENGTH_LONG).show(); }
    if (!on) voice.stop();
    prefs.edit().putBoolean("glas", on).apply(); tell();
    if (on) Toast.makeText(this, "Slušam. Reci: Jarvis, upali lampice.", Toast.LENGTH_LONG).show();
  }
  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (code != 7) return;
    if (results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) voice(true);
    else Toast.makeText(this, "Bez dopuštenja za mikrofon glas ne radi. Dopusti ga u postavkama tableta, pod Aplikacije.", Toast.LENGTH_LONG).show();
  }
  private final Runnable split = new Runnable() { @Override public void run() { // the clock takes half of what a 16 : 9 picture on three quarters of the screen would leave, the camera the rest
    int w = column.getWidth(), h = column.getHeight(); if (w == 0 || h == 0) return;
    int room = full || bar ? 0 : (h - root.getWidth() * 27 / 64) / 2; boolean on = room >= dp(60);
    LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) clock.getLayoutParams(); p.height = on ? room : 0; clock.setLayoutParams(p); clock.setVisibility(on ? View.VISIBLE : View.GONE); keys.setVisibility(on ? View.GONE : View.VISIBLE);
    if (on) { float s = Math.min(room * 0.7f, w * 0.17f); time.setTextSize(TypedValue.COMPLEX_UNIT_PX, s); day.setTextSize(TypedValue.COMPLEX_UNIT_PX, s * 0.32f); }
  } };
  private void full(boolean on) {
    if (!on && editing) { editing = false; prefs.edit().putString("podrucje", zones.get()).apply(); motion.set(Clips.level(prefs), zones.get()); Toast.makeText(this, "Područje je spremljeno.", Toast.LENGTH_SHORT).show(); }
    zones.setVisibility(on && editing ? View.VISIBLE : View.GONE); hint.setVisibility(on && editing ? View.VISIBLE : View.GONE); back.setText(on && editing ? "Gotovo" : "‹  Natrag");
    full = on; web.setVisibility(on ? View.GONE : failed ? View.INVISIBLE : View.VISIBLE); back.setVisibility(on ? View.VISIBLE : View.GONE);
    ui.removeCallbacks(hideGear); gear.setVisibility(on || status.getVisibility() == View.VISIBLE ? View.VISIBLE : View.GONE); if (on) ui.postDelayed(hideGear, 6000);
    arrange.run();
  }
  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
  private final Runnable hideGear = new Runnable() { @Override public void run() { if (status.getVisibility() == View.GONE) gear.setVisibility(View.GONE); } };

  // ---- the whole screen, without the bars of Android ----
  @Override public void onWindowFocusChanged(boolean on) {
    super.onWindowFocusChanged(on);
    if (on) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
      | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  @Override public void onBackPressed() { if (clips.isOpen()) clips.close(); else if (full) full(false); /* a wall screen: Back must not close it (Home still does) */ }

  // ---- Jarvis's page ----
  /** The page keeps its pairing with Jarvis here too: the WebView's own memory did not survive updates of the app. (Called on the WebView's thread.) */
  private final class Keep {
    @android.webkit.JavascriptInterface public String citaj() { return prefs.getString("veza", ""); }
    @android.webkit.JavascriptInterface public void pisi(String v) { if (v != null && v.length() < 600) prefs.edit().putString("veza", v).apply(); }
    /** The place of the weather forecast, given when the app is built ("name;latitude;longitude"). */
    @android.webkit.JavascriptInterface public String mjesto() {
      String[] p = Config.PLACE.split(";"); if (p.length != 3) return "";
      try { return new org.json.JSONObject().put("n", p[0]).put("lat", Double.parseDouble(p[1])).put("lon", Double.parseDouble(p[2])).toString(); } catch (Exception e) { return ""; }
    }
    /** The page over the whole screen (the weather) or back in its place. */
    @android.webkit.JavascriptInterface public void cijeli(final boolean on) { ui.post(new Runnable() { @Override public void run() { if (wide != on) { wide = on; arrange.run(); } } }); }
  }
  private void page() {
    web.addJavascriptInterface(new Keep(), "ekranApp"); // only the wall page is ever loaded here (see own())
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setGeolocationEnabled(false); s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); s.setTextZoom(100);
    s.setCacheMode(WebSettings.LOAD_NO_CACHE); web.clearCache(true); // always the newest page; the pairing is kept elsewhere (DOM storage)
    web.setVerticalScrollBarEnabled(false);
    web.setWebViewClient(new WebViewClient() {
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { if ("ekran-app".equals(r.getUrl().getScheme())) { String what = r.getUrl().getSchemeSpecificPart(); if ("glas".equals(what)) voice(!voice.on()); else look("traka".equals(what)); return true; } return !own(r.getUrl()); } // (Android 7+) nothing but the wall page opens here
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) again(); }
      @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) again(); }
      @Override public void onPageFinished(WebView v, String url) { if (!failed && !full) v.setVisibility(View.VISIBLE); tell(); }
      public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail x) { ui.post(new Runnable() { @Override public void run() { recreate(); } }); return true; } // low memory: start again instead of closing
    });
    open();
  }
  private static boolean own(Uri u) { Uri p = Uri.parse(Config.PAGE); return "https".equals(u.getScheme()) && p.getHost().equals(u.getHost()) && p.getPath().equals(u.getPath()); }
  private void open() { failed = false; web.loadUrl(Config.PAGE + "?app=3&uski=1&glas=1&t=" + System.currentTimeMillis() / 60000 + (bar ? "&izgled=traka" : "") + (Config.PROXY.isEmpty() ? "" : "#p=" + Uri.encode(Config.PROXY))); }
  private void again() { failed = true; if (!full) web.setVisibility(View.INVISIBLE); ui.removeCallbacks(reopen); ui.postDelayed(reopen, 10000); }
  private final Runnable reopen = new Runnable() { @Override public void run() { web.loadUrl("about:blank"); open(); } };

  // ---- camera ----
  private void startCamera() { stopCamera(); if (ready) { camera = new Camera(prefs, view.getHolder().getSurface(), this, rec); camera.start(); } }
  private void stopCamera() { if (camera != null) { camera.end(); camera = null; } }
  @Override public void surfaceCreated(SurfaceHolder h) { ready = true; startCamera(); }
  @Override public void surfaceChanged(SurfaceHolder h, int f, int w, int he) { }
  @Override public void surfaceDestroyed(SurfaceHolder h) { ready = false; stopCamera(); }
  @Override public void status(final String t) { ui.post(new Runnable() { @Override public void run() { status.setText(t); status.setVisibility(t.isEmpty() ? View.GONE : View.VISIBLE); gear.setVisibility(t.isEmpty() ? View.GONE : View.VISIBLE); } }); }
  @Override public void size(final int w, final int h) { ui.post(new Runnable() { @Override public void run() { if (w > 0 && h > 0) { vw = w; vh = h; fit.run(); } } }); }
  private final Runnable fit = new Runnable() { @Override public void run() { // the whole picture; only beside the clock it fills its field, when at most a seventh of it is lost at the sides
    int w = left.getWidth(), h = left.getHeight(); if (w == 0 || h == 0) return;
    int nw = w, nh = Math.round((float) w * vh / vw); if (nh > h) { nh = h; nw = Math.round((float) h * vw / vh); }
    int wide = Math.round((float) h * vw / vh); if (!bar && !full && wide > w && wide * 6 <= w * 7) { nw = wide; nh = h; }
    FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) view.getLayoutParams(); int at = bar && !full ? Gravity.TOP | Gravity.CENTER_HORIZONTAL : Gravity.CENTER; // above the bar as much as it can be
    if (p.width == nw && p.height == nh && p.gravity == at) return;
    p.width = nw; p.height = nh; p.gravity = at; view.setLayoutParams(p); zones.setLayoutParams(new FrameLayout.LayoutParams(nw, nh, at));
  } };

  private EditText field(LinearLayout box, String label, String value, int type) {
    TextView t = new TextView(this); t.setText(label); t.setPadding(0, dp(10), 0, 0); box.addView(t);
    EditText e = new EditText(this); e.setText(value); e.setInputType(type); e.setSingleLine(true); box.addView(e); return e;
  }
  private void settings() {
    LinearLayout box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(dp(24), dp(4), dp(24), 0);
    int text = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
    final EditText host = field(box, "Adresa kamere (kao u tinyCamu)", prefs.getString("host", Config.CAMERA), text | InputType.TYPE_TEXT_VARIATION_URI);
    final EditText user = field(box, "Korisničko ime", prefs.getString("user", "admin"), text);
    final EditText pass = field(box, "Lozinka kamere", prefs.getString("pass", ""), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    final EditText url = field(box, "RTSP adresa (ostavi prazno, aplikacija je nađe sama)", prefs.getString("url", ""), text | InputType.TYPE_TEXT_VARIATION_URI);
    ScrollView sc = new ScrollView(this); sc.addView(box);
    new AlertDialog.Builder(this).setTitle("Postavke kamere").setView(sc).setNegativeButton("Odustani", null)
      .setPositiveButton("Spremi", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) {
        String u = url.getText().toString().trim();
        if (!u.isEmpty() && !u.startsWith("rtsp://")) u = "rtsp://" + u;
        prefs.edit().putString("host", host.getText().toString().trim()).putString("user", user.getText().toString().trim()).putString("pass", pass.getText().toString()).putString("url", u).remove("found").apply();
        startCamera();
      } }).show();
  }
  @Override protected void onResume() { super.onResume(); web.onResume(); tick.run(); shot.run(); watch.run(); if (prefs.getBoolean("glas", false) && mayListen() && !voice.on()) { voice.start(); tell(); } }
  @Override protected void onPause() { ui.removeCallbacks(tick); ui.removeCallbacks(shot); ui.removeCallbacks(watch); voice.stop(); clips.pause(); web.onPause(); super.onPause(); }
  @Override protected void onDestroy() { ui.removeCallbacksAndMessages(null); stopCamera(); voice.end(); clips.close(); rec.end(); eye.quitSafely(); web.destroy(); super.onDestroy(); }
}
